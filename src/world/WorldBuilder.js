import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WORLD_CONFIG, SURFACE_TYPES } from './worldConfig.js';
import {
  createAsphaltTextures,
  createSpeedBreakerTexture,
  createGrassTexture,
  createGuardrailTexture,
  createGantrySignTexture,
  createBreakerWarningTexture,
} from './textures.js';

/**
 * Builds the entire daytime NH-44 test highway loop (visuals + matching cannon-es colliders):
 *  - Custom GLSL atmospheric sky dome with glowing sun disc & soft high clouds
 *  - PBR Hemisphere + texel-snapped following DirectionalLight shadow + PMREM env reflections
 *  - Continuous asphalt highway ribbon with lane markings & tire wear tracks
 *  - Overlapping static Box physics slabs (zero seam snagging, zero tunneling on hills)
 *  - 2 smooth raised cosine speed breakers with hazard stripes, approach bars & warning signs
 *  - Corrugated W-beam guardrails, posts, delineators, and glancing barrier colliders
 *  - Seamless rolling terrain skirt + distant low-poly hills + instanced trees/pylons/lamps/gantry
 */
export class WorldBuilder {
  constructor(scene, renderer, physicsWorld, roadSpline, isMobile = false) {
    this.scene = scene;
    this.renderer = renderer;
    this.physicsWorld = physicsWorld;
    this.spline = roadSpline;
    this.isMobile = isMobile;
    this.maxAniso = Math.min(isMobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());

    this.sunLight = null;
    this.hemiLight = null;
    this.shadowFrustumHalf = isMobile ? 34 : 44;
    this.shadowMapSize = isMobile ? 1024 : 2048;
    this._sunDir = new THREE.Vector3(...WORLD_CONFIG.atmosphere.sunDirection).normalize();
    this._snapVec = new THREE.Vector3();

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
  }

  build() {
    this._setupAtmosphereAndLighting();
    this._buildSkyDome();
    this._buildTerrainSkirt();
    this._buildHighwayRibbonAndPhysics();
    this._buildSpeedBreakers();
    this._buildGuardrailsAndDelineators();
    this._buildStartGantry();
    this._buildScenery();
  }

  _setupAtmosphereAndLighting() {
    const atm = WORLD_CONFIG.atmosphere;
    this.scene.fog = new THREE.Fog(atm.fogColor, atm.fogNear, atm.fogFar);
    this.scene.background = new THREE.Color(atm.horizonColor);

    // Lightweight PBR environment map for crisp metallic paint, glass, and guardrail reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.65;
    pmrem.dispose();

    // Hemisphere fill (azure sky above, warm Indian plateau ground bounce below)
    this.hemiLight = new THREE.HemisphereLight(
      atm.hemiSkyColor,
      atm.hemiGroundColor,
      0.85
    );
    this.scene.add(this.hemiLight);

    // Primary sunlight with texel-snapped PCFSoft shadows following the car
    this.sunLight = new THREE.DirectionalLight(atm.sunColor, 2.35);
    this.sunLight.position.copy(this._sunDir).multiplyScalar(110);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 230;
    const h = this.shadowFrustumHalf;
    this.sunLight.shadow.camera.left = -h;
    this.sunLight.shadow.camera.right = h;
    this.sunLight.shadow.camera.top = h;
    this.sunLight.shadow.camera.bottom = -h;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;

    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  _buildSkyDome() {
    const atm = WORLD_CONFIG.atmosphere;
    const skyGeo = new THREE.SphereGeometry(860, 28, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(atm.horizonColor) },
        uZenith: { value: new THREE.Color(atm.zenithColor) },
        uSunDir: { value: this._sunDir.clone() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.58));

          // Subtle warm sunlit horizon band
          float band = exp(-h * 7.5) * 0.22;
          col += vec3(1.0, 0.94, 0.84) * band;

          // Sun halo + crisp solar disc
          float sunDot = max(dot(dir, uSunDir), 0.0);
          col += vec3(1.0, 0.92, 0.72) * pow(sunDot, 16.0) * 0.35;
          col += vec3(1.0, 0.97, 0.90) * smoothstep(0.9965, 0.9992, sunDot) * 1.4;

          // Soft procedural fair-weather cloud wisps
          if (dir.y > 0.04) {
            vec2 uv = dir.xz / (dir.y + 0.18);
            float c1 = sin(uv.x * 2.1 + 0.4) * cos(uv.y * 1.7 - 0.6);
            float c2 = sin(uv.x * 4.3 - uv.y * 2.8) * 0.5;
            float cloud = smoothstep(0.28, 0.82, c1 + c2);
            col = mix(col, vec3(0.98, 0.99, 1.0), cloud * 0.28 * smoothstep(0.04, 0.28, dir.y));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.worldGroup.add(sky);
  }

  _buildTerrainSkirt() {
    // Covers the entire highway loop generously with vertex colors hugging road height
    const minX = -220;
    const maxX = 580;
    const minZ = -480;
    const maxZ = 580;
    const segX = this.isMobile ? 84 : 112;
    const segZ = this.isMobile ? 84 : 112;

    const width = maxX - minX;
    const depth = maxZ - minZ;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    geo.translate((minX + maxX) * 0.5, 0, (minZ + maxZ) * 0.5);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cRoadEdge = new THREE.Color(0xbfa67a); // dry warm sandy verge next to asphalt
    const cGrass = new THREE.Color(0x7c8f4f);
    const cGrassDry = new THREE.Color(0xa19b58);
    const cHill = new THREE.Color(0x888664);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.spline.getTerrainHeightAt(x, z);
      pos.setY(i, y);

      const { distance } = this.spline.findNearest(x, z);
      if (distance < 16) {
        tmp.copy(cRoadEdge).lerp(cGrass, THREE.MathUtils.smoothstep(distance, 8.5, 16));
      } else {
        const patch = 0.5 + 0.5 * Math.sin(x * 0.018 + z * 0.014);
        tmp.copy(cGrass).lerp(cGrassDry, patch * 0.65);
        tmp.lerp(cHill, THREE.MathUtils.smoothstep(y, 8, 22));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const grassTex = createGrassTexture();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: grassTex,
      roughness: 0.96,
      metalness: 0.0,
    });

    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.worldGroup.add(terrain);
  }

  _buildHighwayRibbonAndPhysics() {
    const segs = WORLD_CONFIG.roadSegments;
    const halfW = WORLD_CONFIG.roadWidth * 0.5;
    const texSet = createAsphaltTextures(this.maxAniso);

    // 1. Continuous closed asphalt visual ribbon (+ tiny side curb skirt)
    const verts = [];
    const uvs = [];
    const indices = [];
    const totalLen = this.spline.totalLength;
    const tileMeters = 12.0;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const frame = this.spline.sample(u);
      const pL = frame.position.clone().addScaledVector(frame.left, halfW);
      const pR = frame.position.clone().addScaledVector(frame.right, halfW);
      const vCoord = (u * totalLen) / tileMeters;

      // Slight drop on outer skirt edge vertices so grass never exposes air gap on hills
      const skirtL = pL.clone().addScaledVector(frame.left, 0.55);
      skirtL.y -= 0.45;
      const skirtR = pR.clone().addScaledVector(frame.right, 0.55);
      skirtR.y -= 0.45;

      verts.push(
        skirtL.x, skirtL.y, skirtL.z,
        pL.x, pL.y, pL.z,
        pR.x, pR.y, pR.z,
        skirtR.x, skirtR.y, skirtR.z
      );
      uvs.push(
        0, vCoord,
        0, vCoord,
        1, vCoord,
        1, vCoord
      );

      if (i < segs) {
        const b = i * 4;
        const n = (i + 1) * 4;
        // Winding order checked: (pR - pL) x (nextPL - pL) = (-X) x (+Z) = +Y (UP!)
        // Left shoulder bank
        indices.push(b + 0, b + 1, n + 0, b + 1, n + 1, n + 0);
        // Main asphalt road surface
        indices.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
        // Right shoulder bank
        indices.push(b + 2, b + 3, n + 2, b + 3, n + 3, n + 2);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const roadMat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      roughnessMap: texSet.roughnessMap,
      bumpMap: texSet.bumpMap,
      bumpScale: 0.025,
      roughness: 1.0,
      metalness: 0.0,
    });

    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.worldGroup.add(roadMesh);

    // 2. Solid overlapping static Box road slabs in cannon-es
    const slabCount = WORLD_CONFIG.physicsSlabCount;
    const slabDepth = WORLD_CONFIG.physicsSlabDepth;
    const overlap = WORLD_CONFIG.physicsSlabOverlap;
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < slabCount; i++) {
      const u0 = i / slabCount;
      const u1 = (i + 1) / slabCount;
      const f0 = this.spline.sample(u0);
      const f1 = this.spline.sample(u1);

      const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
      const chord = f1.position.clone().sub(f0.position);
      const segLen = chord.length();
      const fwd = chord.clone().normalize();
      const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
      const left = right.clone().negate();
      const slabUp = new THREE.Vector3().crossVectors(right, fwd).normalize();

      const basis = new THREE.Matrix4().makeBasis(left, slabUp, fwd);
      const quat = new THREE.Quaternion().setFromRotationMatrix(basis);

      // Push slab center downward by slabDepth/2 so its TOP surface matches road Y exactly
      const center = mid.clone().addScaledVector(slabUp, -slabDepth * 0.5);

      this.physicsWorld.addStaticBox({
        position: center,
        quaternion: quat,
        halfExtents: {
          x: halfW + 1.8,
          y: slabDepth * 0.5,
          z: segLen * 0.5 + overlap,
        },
        material: 'road',
        surface: SURFACE_TYPES.ASPHALT,
      });
    }
  }

  _buildSpeedBreakers() {
    const sbTex = createSpeedBreakerTexture(this.maxAniso);
    const sbMat = new THREE.MeshStandardMaterial({
      map: sbTex,
      roughness: 0.72,
      metalness: 0.05,
    });
    const warnTex = createBreakerWarningTexture();
    const warnMat = new THREE.MeshStandardMaterial({
      map: warnTex,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const barMat = new THREE.MeshBasicMaterial({
      color: 0xf4f5f7,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      metalness: 0.7,
      roughness: 0.35,
    });

    const halfW = WORLD_CONFIG.roadWidth * 0.5 - 0.15;
    const totalLen = this.spline.totalLength;
    const upVec = new THREE.Vector3(0, 1, 0);

    for (const sb of WORLD_CONFIG.speedBreakers) {
      const halfLen = sb.length * 0.5;
      const slices = sb.slices;

      // 1. Visual smooth cosine hump mesh
      const verts = [];
      const uvs = [];
      const indices = [];

      for (let i = 0; i <= slices * 2; i++) {
        const t = i / (slices * 2); // 0..1
        const offsetMeters = -halfLen + t * sb.length;
        const u = sb.u + offsetMeters / totalLen;
        const frame = this.spline.sample(u);
        const h = sb.height * 0.5 * (1 - Math.cos(t * Math.PI * 2));

        const pL = frame.position.clone().addScaledVector(frame.left, halfW);
        const pR = frame.position.clone().addScaledVector(frame.right, halfW);
        pL.y += h + 0.012;
        pR.y += h + 0.012;

        verts.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
        uvs.push(0, t, 1, t);

        if (i < slices * 2) {
          const b = i * 2;
          // (-X) x (+Z) = +Y (UP!)
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, sbMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.worldGroup.add(mesh);

      // 2. Smooth multi-slice tilted Box physics ramp matching the cosine hump curve
      const rampDepth = 0.55;
      for (let i = 0; i < slices; i++) {
        const t0 = i / slices;
        const t1 = (i + 1) / slices;
        const f0 = this.spline.sample(sb.u + (-halfLen + t0 * sb.length) / totalLen);
        const f1 = this.spline.sample(sb.u + (-halfLen + t1 * sb.length) / totalLen);
        f0.position.y += sb.height * 0.5 * (1 - Math.cos(t0 * Math.PI * 2));
        f1.position.y += sb.height * 0.5 * (1 - Math.cos(t1 * Math.PI * 2));

        const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
        const chord = f1.position.clone().sub(f0.position);
        const len = chord.length();
        const fwd = chord.clone().normalize();
        const right = new THREE.Vector3().crossVectors(fwd, upVec).normalize();
        const left = right.clone().negate();
        const sUp = new THREE.Vector3().crossVectors(right, fwd).normalize();

        const basis = new THREE.Matrix4().makeBasis(left, sUp, fwd);
        const quat = new THREE.Quaternion().setFromRotationMatrix(basis);
        const center = mid.clone().addScaledVector(sUp, -rampDepth * 0.5);

        this.physicsWorld.addStaticBox({
          position: center,
          quaternion: quat,
          halfExtents: { x: halfW, y: rampDepth * 0.5, z: len * 0.5 + 0.08 },
          material: 'road',
          surface: SURFACE_TYPES.SPEED_BREAKER,
        });
      }

      // 3. White painted rumble warning bars 14m, 18m, 22m before breaker
      for (const ahead of [10, 14, 18]) {
        const frame = this.spline.sample(sb.u - ahead / totalLen);
        const bar = new THREE.Mesh(
          new THREE.PlaneGeometry(WORLD_CONFIG.roadWidth * 0.68, 0.36),
          barMat
        );
        bar.position.copy(frame.position);
        bar.position.y += 0.025;
        bar.quaternion.copy(frame.quaternion);
        bar.rotateX(-Math.PI / 2);
        this.worldGroup.add(bar);
      }

      // 4. Roadside warning triangle sign placed clearly on left shoulder (India traffic!)
      const signFrame = this.spline.sample(sb.u - sb.warningAheadMeters / totalLen);
      const signGroup = new THREE.Group();
      signGroup.position.copy(signFrame.position);
      signGroup.position.addScaledVector(signFrame.left, WORLD_CONFIG.roadWidth * 0.5 + 1.45);
      signGroup.quaternion.copy(signFrame.quaternion);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.7, 8), poleMat);
      post.position.y = 1.35;
      post.castShadow = true;
      signGroup.add(post);

      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), warnMat);
      board.position.set(0, 2.75, -0.06);
      board.rotation.y = Math.PI; // face approaching driver (+Z direction looks at -Z side)
      board.castShadow = true;
      signGroup.add(board);

      this.worldGroup.add(signGroup);
    }
  }

  _buildGuardrailsAndDelineators() {
    const railTex = createGuardrailTexture();
    const railMat = new THREE.MeshStandardMaterial({
      map: railTex,
      metalness: 0.65,
      roughness: 0.36,
      side: THREE.DoubleSide,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x5d656f,
      metalness: 0.72,
      roughness: 0.45,
    });
    const reflRedMat = new THREE.MeshStandardMaterial({
      color: 0xff3b30,
      emissive: 0xaa1a14,
      emissiveIntensity: 0.6,
      roughness: 0.25,
    });

    const segs = 200;
    const offset = WORLD_CONFIG.barrierOffset;
    const railBot = 0.46;
    const railTop = 0.80;
    const totalLen = this.spline.totalLength;

    // Continuous left & right corrugated steel W-beam ribbons
    for (const side of [-1, 1]) {
      const verts = [];
      const uvs = [];
      const indices = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const f = this.spline.sample(u);
        const dir = side > 0 ? f.right : f.left;
        const p = f.position.clone().addScaledVector(dir, offset);
        const v = (u * totalLen) / 4.0;
        verts.push(p.x, p.y + railBot, p.z, p.x, p.y + railTop, p.z);
        uvs.push(v, 0, v, 1);
        if (i < segs) {
          const b = i * 2;
          indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, railMat);
      mesh.castShadow = !this.isMobile;
      mesh.receiveShadow = true;
      this.worldGroup.add(mesh);
    }

    // Instanced guardrail posts & red reflective delineators
    const postCount = 240;
    const postGeo = new THREE.BoxGeometry(0.11, 0.92, 0.11);
    const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount * 2);

    const reflGeo = new THREE.BoxGeometry(0.08, 0.14, 0.08);
    const reflInst = new THREE.InstancedMesh(reflGeo, reflRedMat, postCount * 2);

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3(1, 1, 1);
    let idx = 0;
    for (let i = 0; i < postCount; i++) {
      const f = this.spline.sample(i / postCount);
      for (const side of [-1, 1]) {
        const dir = side > 0 ? f.right : f.left;
        pos.copy(f.position).addScaledVector(dir, offset + 0.08 * side * 0);
        pos.addScaledVector(dir, 0.08);
        pos.y += 0.44;
        mat4.compose(pos, f.quaternion, scale);
        postInst.setMatrixAt(idx, mat4);

        // Put reflective studs every 3rd post (~16m)
        if (i % 3 === 0) {
          pos.addScaledVector(dir, -0.14);
          pos.y += 0.24;
          mat4.compose(pos, f.quaternion, scale);
        } else {
          mat4.makeScale(0, 0, 0);
        }
        reflInst.setMatrixAt(idx, mat4);
        idx++;
      }
    }
    postInst.instanceMatrix.needsUpdate = true;
    reflInst.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(postInst);
    this.worldGroup.add(reflInst);

    // Static barrier colliders along both edges (glancing low-friction walls!)
    const colliderSegs = 120;
    for (let i = 0; i < colliderSegs; i++) {
      const u0 = i / colliderSegs;
      const u1 = (i + 1) / colliderSegs;
      const f0 = this.spline.sample(u0);
      const f1 = this.spline.sample(u1);
      const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
      const chord = f1.position.clone().sub(f0.position);
      const segLen = chord.length();
      const fwd = chord.clone().normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
      const left = right.clone().negate();
      const bUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const basis = new THREE.Matrix4().makeBasis(left, bUp, fwd);
      const quat = new THREE.Quaternion().setFromRotationMatrix(basis);

      for (const side of [-1, 1]) {
        const bPos = mid.clone().addScaledVector(side > 0 ? right : left, offset + 0.35);
        bPos.y += 0.65;
        this.physicsWorld.addStaticBox({
          position: bPos,
          quaternion: quat,
          halfExtents: { x: 0.35, y: 0.78, z: segLen * 0.5 + 0.25 },
          material: 'barrier',
          surface: SURFACE_TYPES.BARRIER,
        });
      }
    }
  }

  _buildStartGantry() {
    const f = this.spline.sample(0.0);
    const gantry = new THREE.Group();
    gantry.position.copy(f.position);
    gantry.quaternion.copy(f.quaternion);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xd0d7de,
      metalness: 0.72,
      roughness: 0.32,
    });
    const span = WORLD_CONFIG.roadWidth + 2.8;
    const height = 6.2;

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.30, height, 10),
        steelMat
      );
      col.position.set(side * (span * 0.5), height * 0.5, 0);
      col.castShadow = true;
      gantry.add(col);
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.55, 0.55), steelMat);
    beam.position.set(0, height - 0.15, 0);
    beam.castShadow = true;
    gantry.add(beam);

    const signTex = createGantrySignTexture();
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.4,
      metalness: 0.1,
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.25, 0.16), signMat);
    board.position.set(0, height - 0.45, -0.34);
    board.castShadow = true;
    gantry.add(board);

    // Subtle start/finish painted checkered strip on asphalt
    const checkCanvas = document.createElement('canvas');
    checkCanvas.width = 512;
    checkCanvas.height = 64;
    const cctx = checkCanvas.getContext('2d');
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 2; y++) {
        cctx.fillStyle = (x + y) % 2 === 0 ? '#f4f6f8' : '#1b1f23';
        cctx.fillRect(x * 32, y * 32, 32, 32);
      }
    }
    const checkTex = new THREE.CanvasTexture(checkCanvas);
    checkTex.colorSpace = THREE.SRGBColorSpace;
    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_CONFIG.roadWidth - 0.6, 1.4),
      new THREE.MeshBasicMaterial({
        map: checkTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    startLine.position.set(0, 0.02, 0);
    startLine.rotation.x = -Math.PI / 2;
    gantry.add(startLine);

    this.worldGroup.add(gantry);
  }

  _buildScenery() {
    const sc = WORLD_CONFIG.scenery;
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1. Stylized low-poly roadside trees (2 InstancedMeshes = 2 draw calls for ~190 trees!)
    const treeCount = this.isMobile ? Math.floor(sc.treeCount * 0.72) : sc.treeCount;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.30, 3.0, 6);
    trunkGeo.translate(0, 1.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4430, roughness: 0.92 });

    const canopyGeo = new THREE.IcosahedronGeometry(2.15, 0);
    canopyGeo.scale(1.15, 0.78, 1.15);
    canopyGeo.translate(0, 3.85, 0);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
    trunks.castShadow = !this.isMobile;
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    const palette = [
      new THREE.Color(0x4b7438),
      new THREE.Color(0x5c853a),
      new THREE.Color(0x6b9140),
      new THREE.Color(0x3f6835),
    ];

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    let placed = 0;
    let guard = 0;
    while (placed < treeCount && guard < treeCount * 10) {
      guard++;
      const x = -180 + rand() * 720;
      const z = -430 + rand() * 980;
      const { distance } = this.spline.findNearest(x, z);
      if (distance < 15.5 || distance > 240) continue;

      const y = this.spline.getTerrainHeightAt(x, z);
      const s = 0.78 + rand() * 1.15;
      pos.set(x, y - 0.12, z);
      quat.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
      scl.set(s, s * (0.88 + rand() * 0.35), s);
      mat4.compose(pos, quat, scl);
      trunks.setMatrixAt(placed, mat4);
      canopies.setMatrixAt(placed, mat4);
      canopies.setColorAt(placed, palette[placed % palette.length]);
      placed++;
    }
    trunks.count = placed;
    canopies.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    this.worldGroup.add(trunks);
    this.worldGroup.add(canopies);

    // 2. Solar highway lamp posts (alternating outer edge, ready for night mode!)
    const lampCount = Math.floor(this.spline.totalLength / sc.lampSpacingMeters);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 7.2, 6);
    poleGeo.translate(0, 3.6, 0);
    const armGeo = new THREE.BoxGeometry(1.5, 0.12, 0.28);
    armGeo.translate(0.7, 7.15, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6f7a85, metalness: 0.7, roughness: 0.4 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, lampCount);

    for (let i = 0; i < lampCount; i++) {
      const f = this.spline.sample(i / lampCount);
      const side = i % 2 === 0 ? 1 : -1;
      pos.copy(f.position).addScaledVector(side > 0 ? f.right : f.left, WORLD_CONFIG.barrierOffset + 1.0);
      quat.copy(f.quaternion);
      if (side > 0) quat.multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, Math.PI));
      scl.set(1, 1, 1);
      mat4.compose(pos, quat, scl);
      poles.setMatrixAt(i, mat4);
      arms.setMatrixAt(i, mat4);
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(poles);
    this.worldGroup.add(arms);

    // 3. Distant low-poly plateau ridges framing the horizon (flat-shaded atmospheric haze)
    const hillGeo = new THREE.SphereGeometry(115, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const hillMat = new THREE.MeshStandardMaterial({
      color: 0x829988,
      roughness: 1.0,
      metalness: 0.0,
      flatShading: true,
    });
    const hills = new THREE.InstancedMesh(hillGeo, hillMat, sc.hillCount);
    const cx = 175;
    const cz = 50;
    for (let i = 0; i < sc.hillCount; i++) {
      const ang = (i / sc.hillCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const dist = 500 + rand() * 140;
      const hx = cx + Math.cos(ang) * dist;
      const hz = cz + Math.sin(ang) * dist;
      const hs = 0.85 + rand() * 1.1;
      pos.set(hx, -8, hz);
      quat.setFromAxisAngle(yAxis, rand() * Math.PI);
      scl.set(hs * (1.35 + rand() * 0.9), hs * (0.28 + rand() * 0.34), hs * (0.95 + rand() * 0.45));
      mat4.compose(pos, quat, scl);
      hills.setMatrixAt(i, mat4);
    }
    hills.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(hills);

    // 4. Distant utility power pylons (authentic highway horizon landmark!)
    const pylonCount = 8;
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x7e8a94, metalness: 0.65, roughness: 0.5 });
    const pylonGeo = new THREE.CylinderGeometry(0.6, 2.2, 24, 4);
    pylonGeo.translate(0, 12, 0);
    const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonCount);
    for (let i = 0; i < pylonCount; i++) {
      const px = -120 + i * 95;
      const pz = 460 - i * 18;
      const py = this.spline.getTerrainHeightAt(px, pz);
      pos.set(px, py - 1, pz);
      quat.setFromAxisAngle(yAxis, 0.35);
      scl.set(1, 1, 1);
      mat4.compose(pos, quat, scl);
      pylons.setMatrixAt(i, mat4);
    }
    pylons.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(pylons);
  }

  /**
   * Moves the directional light shadow frustum with the player vehicle, snapped cleanly
   * to the shadow map texel grid to prevent shadow swimming/shimmering on mobile.
   */
  update(playerPos) {
    if (!this.sunLight) return;
    const frustumSize = this.shadowFrustumHalf * 2;
    const texelSize = frustumSize / this.shadowMapSize;

    // Snap target in world XZ to keep shadows locked crisp on asphalt
    const sx = Math.round(playerPos.x / texelSize) * texelSize;
    const sy = Math.round(playerPos.y / texelSize) * texelSize;
    const sz = Math.round(playerPos.z / texelSize) * texelSize;

    this._snapVec.set(sx, sy, sz);
    this.sunLight.target.position.copy(this._snapVec);
    this.sunLight.position.copy(this._snapVec).addScaledVector(this._sunDir, 110);
  }
}
