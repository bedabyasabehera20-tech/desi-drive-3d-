import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WORLD_CONFIG, SURFACE_TYPES } from './worldConfig.js';
import {
  createAsphaltTextures,
  createSpeedBreakerTexture,
  createTerrainNoiseTexture,
  createDirtRoadTexture,
  createPlazaConcreteTexture,
  createFuelCanopyTexture,
  createGuardrailTexture,
  createGantrySignTexture,
  createBreakerWarningTexture,
} from './textures.js';

/**
 * Builds the continuous 1.6 km x 1.6 km open-world driving environment:
 *  - Continuous heightmap terrain (visual BufferGeometry + matching CANNON.Heightfield!)
 *  - Strict 25m road-corridor flattening mask -> zero mountain clipping onto any road!
 *  - Height + slope vertex coloring (dirt shoulders, lush grass, scrub, rocky cliffs, misty peaks)
 *  - Paved NH-44 loop (wide open exits, NO continuous guardrails!) + 2 smooth speed breakers
 *  - Short W-beam guardrails ONLY on 2 cliff/embankment outer curves
 *  - 3 branching dusty dirt/village trails
 *  - Drive-in Desi Fuel 24/7 Petrol Pump & Rest Plaza
 *  - Multi-tiered realistic trees, granite boulders & village huts (batched InstancedMesh)
 */
export class WorldBuilder {
  constructor(scene, renderer, physicsWorld, roadSpline, openWorldData, isMobile = false) {
    this.scene = scene;
    this.renderer = renderer;
    this.physicsWorld = physicsWorld;
    this.spline = roadSpline;
    this.openWorld = openWorldData;
    this.isMobile = isMobile;
    this.maxAniso = Math.min(isMobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());

    this.sunLight = null;
    this.hemiLight = null;
    this.shadowFrustumHalf = isMobile ? 34 : 46;
    this.shadowMapSize = isMobile ? 1024 : 2048;
    this._sunDir = new THREE.Vector3(...WORLD_CONFIG.atmosphere.sunDirection).normalize();
    this._snapVec = new THREE.Vector3();

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
  }

  build() {
    this._setupAtmosphereAndLighting();
    this._buildSkyDome();
    this._buildContinuousTerrainAndHeightfield();
    this._buildHighwayRibbonAndPhysics();
    this._buildSpeedBreakers();
    this._buildDirtTrails();
    this._buildPetrolPlaza();
    this._buildCliffGuardrails();
    this._buildStartGantry();
    this._buildScenery();
  }

  _setupAtmosphereAndLighting() {
    const atm = WORLD_CONFIG.atmosphere;
    // Soft horizon sky-to-fog blending across the 1.6km valley basin
    this.scene.fog = new THREE.Fog(atm.fogColor, atm.fogNear, atm.fogFar);
    this.scene.background = new THREE.Color(atm.horizonColor);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.62;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight(
      atm.hemiSkyColor,
      atm.hemiGroundColor,
      0.88
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(atm.sunColor, 2.35);
    this.sunLight.position.copy(this._sunDir).multiplyScalar(120);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 25;
    this.sunLight.shadow.camera.far = 250;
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
    const skyGeo = new THREE.SphereGeometry(980, 28, 16);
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
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.54));

          // Warm misty horizon scattering so mountains melt seamlessly into sky
          float band = exp(-h * 8.0) * 0.24;
          col += vec3(0.98, 0.94, 0.86) * band;

          // Sun disc + Mie halo
          float sunDot = max(dot(dir, uSunDir), 0.0);
          col += vec3(1.0, 0.92, 0.72) * pow(sunDot, 16.0) * 0.34;
          col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9965, 0.9992, sunDot) * 1.45;

          // Soft fair-weather cirrus clouds
          if (dir.y > 0.05) {
            vec2 uv = dir.xz / (dir.y + 0.16);
            float c1 = sin(uv.x * 2.0 + 0.5) * cos(uv.y * 1.8 - 0.4);
            float c2 = sin(uv.x * 4.5 - uv.y * 2.9) * 0.48;
            float cloud = smoothstep(0.28, 0.84, c1 + c2);
            col = mix(col, vec3(0.98, 0.99, 1.0), cloud * 0.26 * smoothstep(0.05, 0.28, dir.y));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.worldGroup.add(new THREE.Mesh(skyGeo, skyMat));
  }

  /**
   * Builds BOTH the visual 1600m x 1600m heightmap mesh AND the exact matching
   * CANNON.Heightfield collider from the same grid matrix!
   *
   * Axis mapping verified in Node on cannon-es 0.20.0:
   *   hfBody.position = (minX, 0, maxZ), quat = rotateX(-PI/2)
   *   matrix[ix][iy] corresponds to world (minX + ix * elem, maxZ - iy * elem)
   */
  _buildContinuousTerrainAndHeightfield() {
    const tc = WORLD_CONFIG.terrain;
    const size = tc.worldSize;
    const res = tc.gridRes;
    const elem = size / res;
    const minX = tc.centerX - size * 0.5;
    const maxZ = tc.centerZ + size * 0.5;

    // 1. Sample shared height matrix once
    const heights = Array.from({ length: res + 1 }, () => new Array(res + 1));
    for (let ix = 0; ix <= res; ix++) {
      const wx = minX + ix * elem;
      for (let iy = 0; iy <= res; iy++) {
        const wz = maxZ - iy * elem;
        heights[ix][iy] = this.openWorld.getTerrainHeight(wx, wz);
      }
    }

    // 2. Add exact matching CANNON.Heightfield so off-road fields, dirt trails & mountains are 100% driveable!
    const hfShape = new CANNON.Heightfield(heights, { elementSize: elem });
    const hfBody = new CANNON.Body({
      mass: 0,
      material: this.physicsWorld.materials.road,
      shape: hfShape,
      position: new CANNON.Vec3(minX, 0, maxZ),
    });
    hfBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    hfBody.userData = { surface: SURFACE_TYPES.GRASS };
    this.physicsWorld.addBody(hfBody);

    // 3. Build matching visual BufferGeometry (exact vertex match with physics heightfield!)
    const vertCount = (res + 1) * (res + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = [];

    for (let iy = 0; iy <= res; iy++) {
      const wz = maxZ - iy * elem;
      for (let ix = 0; ix <= res; ix++) {
        const wx = minX + ix * elem;
        const idx = iy * (res + 1) + ix;
        positions[idx * 3] = wx;
        positions[idx * 3 + 1] = heights[ix][iy];
        positions[idx * 3 + 2] = wz;
        uvs[idx * 2] = ix / res;
        uvs[idx * 2 + 1] = iy / res;
      }
    }

    for (let iy = 0; iy < res; iy++) {
      for (let ix = 0; ix < res; ix++) {
        const a = iy * (res + 1) + ix;
        const b = a + 1;
        const c = a + (res + 1);
        const d = c + 1;
        // Normal facing +Y: (b - a) = +X, (c - a) = -Z => (+X) x (-Z) = +Y!
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    // 4. Realistic height + slope-based vertex coloring
    const norms = geo.attributes.normal;
    const colors = new Float32Array(vertCount * 3);

    const cShoulder = new THREE.Color(0xb89c72);   // warm dusty dirt shoulder
    const cMeadow = new THREE.Color(0x5f7a3e);     // lush valley grass
    const cDryGrass = new THREE.Color(0x8e914e);   // sunlit dry plateau grass
    const cScrub = new THREE.Color(0x767452);      // foothill sage/scrub
    const cRock = new THREE.Color(0x6c6862);       // rugged granite cliff slope
    const cPeak = new THREE.Color(0xa6b0b6);       // misty high alpine ridge
    const tmp = new THREE.Color();

    for (let i = 0; i < vertCount; i++) {
      const wx = positions[i * 3];
      const wy = positions[i * 3 + 1];
      const wz = positions[i * 3 + 2];
      const ny = Math.max(0, Math.min(1, norms.getY(i)));
      const slope = 1.0 - ny; // 0 = flat, >0.25 = steep hillside, >0.42 = sheer rock

      // Base organic grass blend across meadows
      const patch =
        0.5 + 0.5 * this.openWorld.noise.fbm(wx * 0.014 + 2.3, wz * 0.014 - 5.1, 2);
      tmp.copy(cMeadow).lerp(cDryGrass, patch * 0.62);

      // Subtle warm dirt soil transition near paved highway & dirt trails
      const clearance = this.openWorld.getClearanceFromCorridors(wx, wz);
      if (clearance < 9.0) {
        const dirtBlend = 1.0 - THREE.MathUtils.smoothstep(clearance, 1.0, 9.0);
        tmp.lerp(cShoulder, dirtBlend * 0.78);
      }

      // Slope-driven foothill scrub -> rugged granite rock cliffs
      const scrubT = THREE.MathUtils.smoothstep(slope, 0.05, 0.16);
      tmp.lerp(cScrub, scrubT * 0.55);

      const rockT = THREE.MathUtils.smoothstep(slope, 0.12, 0.28);
      tmp.lerp(cRock, rockT * 0.92);

      // High-altitude misty limestone peaks
      const peakT = THREE.MathUtils.smoothstep(wy, 58, 128);
      tmp.lerp(cPeak, peakT * (0.45 + 0.35 * (1.0 - slope)));

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: createTerrainNoiseTexture(this.maxAniso),
      roughness: 0.96,
      metalness: 0.0,
    });

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.worldGroup.add(terrainMesh);
  }

  _buildHighwayRibbonAndPhysics() {
    const segs = WORLD_CONFIG.roadSegments;
    const halfW = WORLD_CONFIG.roadWidth * 0.5;
    const texSet = createAsphaltTextures(this.maxAniso);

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

      // Soft sloped paved shoulder skirt merging cleanly into flattened heightfield
      const skirtL = pL.clone().addScaledVector(frame.left, 1.35);
      skirtL.y -= 0.16;
      const skirtR = pR.clone().addScaledVector(frame.right, 1.35);
      skirtR.y -= 0.16;

      verts.push(
        skirtL.x, skirtL.y, skirtL.z,
        pL.x, pL.y, pL.z,
        pR.x, pR.y, pR.z,
        skirtR.x, skirtR.y, skirtR.z
      );
      uvs.push(0, vCoord, 0, vCoord, 1, vCoord, 1, vCoord);

      if (i < segs) {
        const b = i * 4;
        const n = (i + 1) * 4;
        // Verified winding order: (-X) x (+Z) = +Y (UP!)
        indices.push(b + 0, b + 1, n + 0, b + 1, n + 1, n + 0);
        indices.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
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
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.worldGroup.add(roadMesh);

    // Overlapping thick static Box slabs for silky smooth highway asphalt contact
    const slabCount = WORLD_CONFIG.physicsSlabCount;
    const slabDepth = WORLD_CONFIG.physicsSlabDepth;
    const overlap = WORLD_CONFIG.physicsSlabOverlap;
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < slabCount; i++) {
      const f0 = this.spline.sample(i / slabCount);
      const f1 = this.spline.sample((i + 1) / slabCount);
      const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
      const chord = f1.position.clone().sub(f0.position);
      const fwd = chord.clone().normalize();
      const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
      const left = right.clone().negate();
      const slabUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const quat = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(left, slabUp, fwd)
      );
      const center = mid.clone().addScaledVector(slabUp, -slabDepth * 0.5);

      this.physicsWorld.addStaticBox({
        position: center,
        quaternion: quat,
        halfExtents: {
          x: halfW + 0.65,
          y: slabDepth * 0.5,
          z: chord.length() * 0.5 + overlap,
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
      roughness: 0.78,
      metalness: 0.04,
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
      polygonOffsetFactor: -2,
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

      const verts = [];
      const uvs = [];
      const indices = [];
      for (let i = 0; i <= slices * 2; i++) {
        const t = i / (slices * 2);
        const frame = this.spline.sample(sb.u + (-halfLen + t * sb.length) / totalLen);
        const h = sb.height * 0.5 * (1 - Math.cos(t * Math.PI * 2));
        const pL = frame.position.clone().addScaledVector(frame.left, halfW);
        const pR = frame.position.clone().addScaledVector(frame.right, halfW);
        pL.y += h + 0.015;
        pR.y += h + 0.015;
        verts.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
        uvs.push(0, t, 1, t);
        if (i < slices * 2) {
          const b = i * 2;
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

      // Physics ramp slices matching exact cosine hump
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
        const fwd = chord.clone().normalize();
        const right = new THREE.Vector3().crossVectors(fwd, upVec).normalize();
        const left = right.clone().negate();
        const sUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
        const quat = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(left, sUp, fwd)
        );
        const center = mid.clone().addScaledVector(sUp, -rampDepth * 0.5);
        this.physicsWorld.addStaticBox({
          position: center,
          quaternion: quat,
          halfExtents: { x: halfW, y: rampDepth * 0.5, z: chord.length() * 0.5 + 0.08 },
          material: 'road',
          surface: SURFACE_TYPES.SPEED_BREAKER,
        });
      }

      // Advance warning rumble bars & roadside warning triangle
      for (const ahead of [10, 14, 18]) {
        const f = this.spline.sample(sb.u - ahead / totalLen);
        const bar = new THREE.Mesh(
          new THREE.PlaneGeometry(WORLD_CONFIG.roadWidth * 0.68, 0.36),
          barMat
        );
        bar.position.copy(f.position);
        bar.position.y += 0.025;
        bar.quaternion.copy(f.quaternion);
        bar.rotateX(-Math.PI / 2);
        this.worldGroup.add(bar);
      }

      const signFrame = this.spline.sample(sb.u - sb.warningAheadMeters / totalLen);
      const signGroup = new THREE.Group();
      signGroup.position.copy(signFrame.position);
      signGroup.position.addScaledVector(signFrame.left, WORLD_CONFIG.roadWidth * 0.5 + 1.5);
      signGroup.quaternion.copy(signFrame.quaternion);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.7, 8), poleMat);
      post.position.y = 1.35;
      post.castShadow = true;
      signGroup.add(post);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), warnMat);
      board.position.set(0, 2.75, -0.06);
      board.rotation.y = Math.PI;
      board.castShadow = true;
      signGroup.add(board);
      this.worldGroup.add(signGroup);
    }
  }

  /**
   * Renders the 3 feathered dusty village / dirt roads hugging the flattened terrain heightfield.
   */
  _buildDirtTrails() {
    const dirtTex = createDirtRoadTexture(this.maxAniso);
    const dirtMat = new THREE.MeshStandardMaterial({
      map: dirtTex,
      transparent: true,
      roughness: 0.98,
      metalness: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    for (const trail of this.openWorld.trails) {
      const segs = 72;
      const halfW = trail.width * 0.5 + 0.8;
      const verts = [];
      const uvs = [];
      const indices = [];

      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const pos = trail.curve.getPointAt(u);
        const tangent = trail.curve.getTangentAt(u).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
        const left = right.clone().negate();

        const pL = pos.clone().addScaledVector(left, halfW);
        const pR = pos.clone().addScaledVector(right, halfW);
        pL.y = this.openWorld.getTerrainHeight(pL.x, pL.z) + 0.055;
        pR.y = this.openWorld.getTerrainHeight(pR.x, pR.z) + 0.055;

        const v = (u * trail.length) / 8.0;
        verts.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
        uvs.push(0, v, 1, v);

        if (i < segs) {
          const b = i * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, dirtMat);
      mesh.receiveShadow = true;
      this.worldGroup.add(mesh);
    }
  }

  /**
   * Builds the drive-in Desi Fuel 24/7 Petrol Pump & Rest Plaza off the main straight.
   * Wide open entry & exit aprons directly connected to the NH-44 highway!
   */
  _buildPetrolPlaza() {
    const p = WORLD_CONFIG.petrolPlaza;
    const group = new THREE.Group();
    group.position.set(p.centerX, p.elevation, p.centerZ);

    // 1. Wide flat concrete apron slab flush with road edge
    const apronMat = new THREE.MeshStandardMaterial({
      map: createPlazaConcreteTexture(this.maxAniso),
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(p.halfWidth * 2, p.halfLength * 2),
      apronMat
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = 0.02;
    apron.receiveShadow = true;
    group.add(apron);

    // Matching solid concrete Box collider under plaza apron
    this.physicsWorld.addStaticBox({
      position: { x: p.centerX, y: p.elevation - 0.5, z: p.centerZ },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      halfExtents: { x: p.halfWidth, y: 0.5, z: p.halfLength },
      material: 'road',
      surface: SURFACE_TYPES.PLAZA,
    });

    // Subtle yellow entry bay arrows/stripes painted on apron
    const bayMat = new THREE.MeshBasicMaterial({
      color: 0xf2c94c,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const bz of [-16, 0, 16]) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 8), bayMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(-14, 0.04, bz);
      group.add(stripe);
    }

    // 2. Fuel Canopy Roof + Fascia Signboard + Columns
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xf4f6f8,
      roughness: 0.45,
      metalness: 0.25,
    });
    const fasciaMat = new THREE.MeshStandardMaterial({
      map: createFuelCanopyTexture(),
      roughness: 0.35,
      metalness: 0.15,
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15, 0.55, 22), canopyMat);
    roof.position.set(2, 5.4, 0);
    roof.castShadow = true;
    roof.receiveShadow = true;
    group.add(roof);

    // Bright branded fascias on East (highway side) & South/North approaches
    const fEast = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 22.2), fasciaMat);
    fEast.position.set(9.55, 5.65, 0);
    group.add(fEast);
    const fWest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 22.2), fasciaMat);
    fWest.position.set(-5.55, 5.65, 0);
    group.add(fWest);
    const fSouth = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.45, 0.18), fasciaMat);
    fSouth.position.set(2, 5.65, -11.05);
    group.add(fSouth);
    const fNorth = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.45, 0.18), fasciaMat);
    fNorth.position.set(2, 5.65, 11.05);
    group.add(fNorth);

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0xd9e0e8,
      metalness: 0.65,
      roughness: 0.35,
    });
    const islandMat = new THREE.MeshStandardMaterial({ color: 0xbec3c9, roughness: 0.8 });
    const pumpRedMat = new THREE.MeshStandardMaterial({ color: 0xd93822, roughness: 0.35 });
    const pumpBlueMat = new THREE.MeshStandardMaterial({ color: 0x1652a8, roughness: 0.35 });

    // 2 fuel dispenser islands (wide lanes between them so driving straight through is super easy!)
    for (const iz of [-5.8, 5.8]) {
      const island = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.24, 6.4), islandMat);
      island.position.set(2, 0.12, iz);
      island.receiveShadow = true;
      group.add(island);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 5.3, 10), pillarMat);
      pillar.position.set(2, 2.7, iz);
      pillar.castShadow = true;
      group.add(pillar);

      for (const dz of [-1.7, 1.7]) {
        const pump = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, 1.75, 0.62),
          dz < 0 ? pumpRedMat : pumpBlueMat
        );
        pump.position.set(2, 1.0, iz + dz);
        pump.castShadow = true;
        group.add(pump);
      }

      // Low-friction glancing obstacle collider around island center
      this.physicsWorld.addStaticBox({
        position: { x: p.centerX + 2, y: p.elevation + 1.0, z: p.centerZ + iz },
        quaternion: { x: 0, y: 0, z: 0, w: 1 },
        halfExtents: { x: 0.9, y: 1.1, z: 2.6 },
        material: 'barrier',
        surface: SURFACE_TYPES.BARRIER,
      });
    }

    // 3. Cozy roadside Rest Stop / Dhaba building on far western edge of plaza
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xeee2cc, roughness: 0.85 });
    const roofTrimMat = new THREE.MeshStandardMaterial({ color: 0xe85a2a, roughness: 0.5 });
    const shop = new THREE.Mesh(new THREE.BoxGeometry(9.5, 4.1, 20.0), wallMat);
    shop.position.set(-15.5, 2.05, 0);
    shop.castShadow = true;
    shop.receiveShadow = true;
    group.add(shop);

    const shopAwning = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, 20.4), roofTrimMat);
    shopAwning.position.set(-9.5, 3.25, 0);
    shopAwning.castShadow = true;
    group.add(shopAwning);

    const shopWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.9, 13.5),
      new THREE.MeshStandardMaterial({ color: 0x1a3044, roughness: 0.15, metalness: 0.45 })
    );
    shopWindow.position.set(-10.7, 1.7, 0);
    group.add(shopWindow);

    this.physicsWorld.addStaticBox({
      position: { x: p.centerX - 15.5, y: p.elevation + 2.05, z: p.centerZ },
      quaternion: { x: 0, y: 0, z: 0, w: 1 },
      halfExtents: { x: 4.8, y: 2.1, z: 10.1 },
      material: 'barrier',
      surface: SURFACE_TYPES.BARRIER,
    });

    // Highway tall pylon totem sign visible from afar
    const totemPole = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.2, 0.6), new THREE.MeshStandardMaterial({ color: 0x14448c, roughness: 0.4 }));
    totemPole.position.set(17.5, 4.1, -26);
    totemPole.castShadow = true;
    group.add(totemPole);
    const totemCap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.9, 0.75), new THREE.MeshStandardMaterial({ color: 0xe85a2a, emissive: 0x6b2208, emissiveIntensity: 0.4, roughness: 0.3 }));
    totemCap.position.set(17.5, 7.6, -26);
    group.add(totemCap);

    this.worldGroup.add(group);
  }

  /**
   * Short W-beam guardrails ONLY on specific outer embankment/cliff curves.
   * >85% of the highway remains completely open for free off-road exploration!
   */
  _buildCliffGuardrails() {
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
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });

    const offset = WORLD_CONFIG.barrierOffset;
    const totalLen = this.spline.totalLength;
    const upVec = new THREE.Vector3(0, 1, 0);

    for (const run of WORLD_CONFIG.cliffGuardrails) {
      const segs = 24;
      const verts = [];
      const uvs = [];
      const indices = [];

      for (let i = 0; i <= segs; i++) {
        const u = THREE.MathUtils.lerp(run.uStart, run.uEnd, i / segs);
        const f = this.spline.sample(u);
        const dir = run.side > 0 ? f.right : f.left;
        const p = f.position.clone().addScaledVector(dir, offset);
        const v = ((u - run.uStart) * totalLen) / 4.0;
        verts.push(p.x, p.y + 0.44, p.z, p.x, p.y + 0.80, p.z);
        uvs.push(v, 0, v, 1);

        if (i < segs) {
          const b = i * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }

        // Steel posts & red curve delineators
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.92, 0.11), postMat);
        post.position.copy(p).addScaledVector(dir, 0.08);
        post.position.y += 0.44;
        post.quaternion.copy(f.quaternion);
        this.worldGroup.add(post);

        if (i % 2 === 0) {
          const refl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.08), reflRedMat);
          refl.position.copy(p).addScaledVector(dir, -0.06);
          refl.position.y += 0.68;
          refl.quaternion.copy(f.quaternion);
          this.worldGroup.add(refl);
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

      // Zero-friction glancing barrier colliders
      const cSegs = 12;
      for (let i = 0; i < cSegs; i++) {
        const u0 = THREE.MathUtils.lerp(run.uStart, run.uEnd, i / cSegs);
        const u1 = THREE.MathUtils.lerp(run.uStart, run.uEnd, (i + 1) / cSegs);
        const f0 = this.spline.sample(u0);
        const f1 = this.spline.sample(u1);
        const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
        const chord = f1.position.clone().sub(f0.position);
        const fwd = chord.clone().normalize();
        const right = new THREE.Vector3().crossVectors(fwd, upVec).normalize();
        const left = right.clone().negate();
        const bUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
        const quat = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(left, bUp, fwd)
        );
        const bPos = mid.clone().addScaledVector(run.side > 0 ? right : left, offset + 0.35);
        bPos.y += 0.65;
        this.physicsWorld.addStaticBox({
          position: bPos,
          quaternion: quat,
          halfExtents: { x: 0.35, y: 0.78, z: chord.length() * 0.5 + 0.25 },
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

    const board = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 2.3, 0.16),
      new THREE.MeshStandardMaterial({
        map: createGantrySignTexture(),
        roughness: 0.4,
        metalness: 0.1,
      })
    );
    board.position.set(0, height - 0.45, -0.34);
    board.castShadow = true;
    gantry.add(board);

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
        polygonOffsetFactor: -2,
      })
    );
    startLine.position.set(0, 0.025, 0);
    startLine.rotation.x = -Math.PI / 2;
    gantry.add(startLine);

    this.worldGroup.add(gantry);
  }

  /**
   * Batched InstancedMesh scenery strictly respecting all road, dirt trail & plaza clearance corridors:
   *  - Multi-tiered realistic broadleaf trees (trunk + 3 staggered foliage crowns!)
   *  - Faceted granite hillside boulders
   *  - Subtle village huts along East Orchard Road & West Trail
   *  - Highway solar lamp posts
   */
  _buildScenery() {
    const sc = WORLD_CONFIG.scenery;
    const tc = WORLD_CONFIG.terrain;
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1. Multi-tiered realistic trees (4 draw calls total for ~280 lush layered trees!)
    const treeCount = this.isMobile ? Math.floor(sc.treeCount * 0.72) : sc.treeCount;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 3.6, 7);
    trunkGeo.translate(0, 1.8, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.94 });

    const tier1Geo = new THREE.DodecahedronGeometry(2.4, 0);
    tier1Geo.scale(1.25, 0.72, 1.2);
    tier1Geo.translate(0, 3.55, 0);

    const tier2Geo = new THREE.DodecahedronGeometry(1.9, 0);
    tier2Geo.scale(1.1, 0.78, 1.1);
    tier2Geo.translate(0.35, 4.95, 0.15);

    const tier3Geo = new THREE.DodecahedronGeometry(1.25, 0);
    tier3Geo.scale(1.0, 0.85, 1.0);
    tier3Geo.translate(-0.22, 6.05, -0.18);

    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const t1 = new THREE.InstancedMesh(tier1Geo, foliageMat, treeCount);
    const t2 = new THREE.InstancedMesh(tier2Geo, foliageMat, treeCount);
    const t3 = new THREE.InstancedMesh(tier3Geo, foliageMat, treeCount);
    trunks.castShadow = !this.isMobile;
    t1.castShadow = true;
    t1.receiveShadow = true;
    t2.castShadow = !this.isMobile;

    const basePalette = [0x3d682d, 0x4b7734, 0x5a8338, 0x355c2b, 0x678a3e];
    const tmpCol = new THREE.Color();
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    let placed = 0;
    let guard = 0;
    while (placed < treeCount && guard < treeCount * 14) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 1020;
      const z = tc.centerZ + (rand() - 0.5) * 1020;
      const clearance = this.openWorld.getClearanceFromCorridors(x, z);
      // Keep strict clearance outside paved road, dirt trails, and Petrol Plaza!
      if (clearance < 10.5) continue;

      const y = this.openWorld.getTerrainHeight(x, z);
      // Keep trees in valley & lower foothills, not clinging on sheer alpine cliffs
      if (y > 46) continue;

      const s = 0.72 + rand() * 1.15;
      pos.set(x, y - 0.16, z);
      quat.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
      scl.set(s, s * (0.85 + rand() * 0.4), s);
      mat4.compose(pos, quat, scl);

      trunks.setMatrixAt(placed, mat4);
      t1.setMatrixAt(placed, mat4);
      t2.setMatrixAt(placed, mat4);
      t3.setMatrixAt(placed, mat4);

      const base = basePalette[placed % basePalette.length];
      tmpCol.setHex(base);
      t1.setColorAt(placed, tmpCol);
      t2.setColorAt(placed, tmpCol.clone().offsetHSL(0.01, 0.03, 0.05));
      t3.setColorAt(placed, tmpCol.clone().offsetHSL(0.02, 0.05, 0.10));
      placed++;
    }
    trunks.count = t1.count = t2.count = t3.count = placed;
    [trunks, t1, t2, t3].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.worldGroup.add(m);
    });

    // 2. Faceted granite boulders scattered across off-road hillsides & trail edges
    const rockCount = this.isMobile ? Math.floor(sc.rockCount * 0.65) : sc.rockCount;
    const rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x7b7872,
      roughness: 0.94,
      flatShading: true,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    let rPlaced = 0;
    guard = 0;
    while (rPlaced < rockCount && guard < rockCount * 12) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 1080;
      const z = tc.centerZ + (rand() - 0.5) * 1080;
      if (this.openWorld.getClearanceFromCorridors(x, z) < 12.0) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      const sx = 0.7 + rand() * 2.4;
      const sy = 0.45 + rand() * 1.15;
      const sz = 0.7 + rand() * 2.1;
      pos.set(x, y - 0.25 * sy, z);
      quat.setFromEuler(new THREE.Euler(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5));
      scl.set(sx, sy, sz);
      mat4.compose(pos, quat, scl);
      rocks.setMatrixAt(rPlaced, mat4);
      rPlaced++;
    }
    rocks.count = rPlaced;
    rocks.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(rocks);

    // 3. Cozy roadside village huts along East Orchard & West trails
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xb4532a, roughness: 0.85, flatShading: true });
    for (const hut of WORLD_CONFIG.villageHuts) {
      const hy = this.openWorld.getTerrainHeight(hut.x, hut.z);
      const hGroup = new THREE.Group();
      hGroup.position.set(hut.x, hy, hut.z);
      hGroup.rotation.y = hut.rot;
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 3.6, 5.2),
        new THREE.MeshStandardMaterial({ color: hut.color, roughness: 0.9 })
      );
      wall.position.y = 1.8;
      wall.castShadow = !this.isMobile;
      hGroup.add(wall);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(5.5, 2.5, 4), roofMat);
      roof.position.y = 4.7;
      roof.rotation.y = Math.PI / 4;
      hGroup.add(roof);
      this.worldGroup.add(hGroup);
    }

    // 4. Sparse highway solar lamp posts along main loop outer rim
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
      // Skip placing lamp posts inside the Petrol Pump drive-in gap!
      const side = i % 2 === 0 ? 1 : -1;
      pos.copy(f.position).addScaledVector(side > 0 ? f.right : f.left, WORLD_CONFIG.barrierOffset + 1.2);
      if (this.openWorld.getPlazaDistance(pos.x, pos.z) < 4.5) {
        mat4.makeScale(0, 0, 0);
      } else {
        quat.copy(f.quaternion);
        if (side > 0) quat.multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, Math.PI));
        scl.set(1, 1, 1);
        mat4.compose(pos, quat, scl);
      }
      poles.setMatrixAt(i, mat4);
      arms.setMatrixAt(i, mat4);
    }
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(poles);
    this.worldGroup.add(arms);
  }

  /**
   * Moves directional sun shadow frustum with the player car snapped to texel grid.
   */
  update(playerPos) {
    if (!this.sunLight) return;
    const frustumSize = this.shadowFrustumHalf * 2;
    const texelSize = frustumSize / this.shadowMapSize;
    const sx = Math.round(playerPos.x / texelSize) * texelSize;
    const sy = Math.round(playerPos.y / texelSize) * texelSize;
    const sz = Math.round(playerPos.z / texelSize) * texelSize;
    this._snapVec.set(sx, sy, sz);
    this.sunLight.target.position.copy(this._snapVec);
    this.sunLight.position.copy(this._snapVec).addScaledVector(this._sunDir, 120);
  }
}
