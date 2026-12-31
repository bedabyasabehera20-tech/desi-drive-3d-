import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { WORLD_CONFIG, SURFACE_TYPES } from './worldConfig.js';
import {
  createAsphaltTextures,
  createSpeedBreakerTexture,
  createTerrainNoiseTexture,
  createDirtRoadTexture,
  createGuardrailTexture,
  createGantrySignTexture,
  createBreakerWarningTexture,
} from './textures.js';
import {
  buildSharedArchMaterials,
  buildDetailedBuilding,
  buildDetailedPetrolPlaza,
  buildLakeBridge,
  createMultiBranchTrunkGeometry,
} from './ProceduralModels.js';
import { WaterSystem } from './WaterSystem.js';
import { NPCSystem } from './NPCSystem.js';

/**
 * Phase 3 Open-World Builder combining all 8 3D realism systems:
 *  - Continuous 1.6 km x 1.6 km heightmap terrain (smooth off-road transitions + CANNON.Heightfield)
 *  - Carved scenic Lake/River with custom GLSL animated Water Shader & arched driveable Bridge
 *  - Detailed Petrol Pump + Hoses + Trusses + Dhaba + Village Bazaar (pillars, arches, emissive windows)
 *  - Instanced 42 NPCs, multi-branch trees, bushes, grass tufts, boulders, fences & km milestones
 *  - Vertex-shader wind sway on foliage, grass & cloth flags
 *  - Day / Golden Evening / Night lighting presets with soft PCF shadows & emissive glows
 */
export class WorldBuilder {
  constructor(scene, renderer, physicsWorld, roadSpline, openWorldData, windSystem, isMobile = false) {
    this.scene = scene;
    this.renderer = renderer;
    this.physicsWorld = physicsWorld;
    this.spline = roadSpline;
    this.openWorld = openWorldData;
    this.wind = windSystem;
    this.isMobile = isMobile;
    this.maxAniso = Math.min(isMobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    this.emissiveEntries = [];
    this.glowLights = [];
    this.lightingMode = 'evening';
    this.glowLightsEnabled = true;

    this.shadowFrustumHalf = isMobile ? 36 : 48;
    this.shadowMapSize = isMobile ? 1024 : 2048;
    this._sunDir = new THREE.Vector3(-0.62, 0.34, 0.71).normalize();
    this._snapVec = new THREE.Vector3();

    this.waterSystem = new WaterSystem(openWorldData);
    this.npcSystem = null;
    this.sharedArch = null;
    this.skyMat = null;
  }

  registerEmissive(mat, nightScale = 1.0) {
    this.emissiveEntries.push({ mat, nightScale });
  }

  addGlowLight(x, y, z, color, intensity, distance) {
    const pl = new THREE.PointLight(color, intensity, distance, 2.0);
    pl.position.set(x, y, z);
    pl.userData.baseIntensity = intensity;
    this.scene.add(pl);
    this.glowLights.push(pl);
  }

  build() {
    this.sharedArch = buildSharedArchMaterials(this.maxAniso);
    this.registerEmissive(this.sharedArch.warmWindow, 1.3);
    this.registerEmissive(this.sharedArch.ledWhite, 1.6);
    this.registerEmissive(this.sharedArch.lampBulb, 1.85);

    this._setupLighting();
    this._buildSkyDome();
    this._buildContinuousTerrainAndHeightfield();
    this._buildHighwayRibbonAndPhysics();
    this._buildSpeedBreakers();
    this._buildDirtTrails();
    this.waterSystem.build(this.scene);
    this.worldGroup.add(buildLakeBridge(WORLD_CONFIG.bridge, this.openWorld, this.sharedArch, this.physicsWorld));
    this.worldGroup.add(
      buildDetailedPetrolPlaza(
        WORLD_CONFIG.petrolPlaza,
        this.sharedArch,
        (m, s) => this.registerEmissive(m, s),
        (x, y, z, c, i, d) => this.addGlowLight(x, y, z, c, i, d),
        this.physicsWorld
      )
    );
    this._buildVillageBazaarAndHuts();
    this._buildCliffGuardrails();
    this._buildStartGantry();
    this._buildStreetLampsAndProps();
    this._buildWindFlags();
    this._buildNatureInstancing();

    this.npcSystem = new NPCSystem(this.scene, this.openWorld, WORLD_CONFIG);

    // Apply default Golden Late-Afternoon / Evening cinematic preset!
    this.applyLightingMode('evening');
  }

  _setupLighting() {
    // Build natural outdoor sky/ground PMREM environment (eliminates RoomEnvironment white studio softboxes!)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(20, 16, 12);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uSky: { value: new THREE.Color(0x6b9ad4) },
        uHorizon: { value: new THREE.Color(0xebc9a6) },
        uGround: { value: new THREE.Color(0x4f4a3c) },
      },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uSky; uniform vec3 uHorizon; uniform vec3 uGround; varying vec3 vD; void main(){ vec3 c = vD.y > 0.0 ? mix(uHorizon, uSky, pow(vD.y, 0.55)) : mix(uHorizon, uGround, clamp(-vD.y * 2.5, 0.0, 1.0)); gl_FragColor = vec4(c * 0.9, 1.0); }`,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));
    const envTex = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environment = envTex;
    envGeo.dispose();
    envMat.dispose();
    pmrem.dispose();

    this.scene.fog = new THREE.Fog(0xdcb08e, 155, 820);
    this.scene.background = new THREE.Color(0xf2b57e);

    this.hemiLight = new THREE.HemisphereLight(0x8ea9e6, 0x6e4e34, 0.78);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffb86c, 2.65);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 25;
    this.sunLight.shadow.camera.far = 260;
    const h = this.shadowFrustumHalf;
    this.sunLight.shadow.camera.left = -h;
    this.sunLight.shadow.camera.right = h;
    this.sunLight.shadow.camera.top = h;
    this.sunLight.shadow.camera.bottom = -h;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  _buildSkyDome() {
    const skyGeo = new THREE.SphereGeometry(990, 28, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(0xf2b57e) },
        uZenith: { value: new THREE.Color(0x2d5b9e) },
        uSunDir: { value: this._sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xffc985) },
        uStarAlpha: { value: 0.0 },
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
        uniform vec3 uSunColor;
        uniform float uStarAlpha;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.52));

          float band = exp(-h * 7.5) * 0.25;
          col += uSunColor * band * 0.45;

          float sunDot = max(dot(dir, uSunDir), 0.0);
          col += uSunColor * pow(sunDot, 14.0) * 0.36;
          col += vec3(1.0, 0.98, 0.92) * smoothstep(0.996, 0.9992, sunDot) * 1.65;

          // Subtle fair-weather clouds
          if (dir.y > 0.04) {
            vec2 uv = dir.xz / (dir.y + 0.16);
            float c1 = sin(uv.x * 2.0 + 0.5) * cos(uv.y * 1.8 - 0.4);
            float c2 = sin(uv.x * 4.5 - uv.y * 2.9) * 0.48;
            float cloud = smoothstep(0.30, 0.84, c1 + c2);
            vec3 cloudCol = mix(vec3(0.98, 0.96, 0.94), uHorizon * 1.08, 0.42);
            col = mix(col, cloudCol, cloud * 0.26 * (1.0 - uStarAlpha * 0.72) * smoothstep(0.04, 0.28, dir.y));
          }

          // Twinkling night sky stars
          if (uStarAlpha > 0.01 && dir.y > 0.08) {
            vec2 starCell = floor(dir.xz / (dir.y + 0.22) * 165.0);
            float s = hash(starCell);
            if (s > 0.993) {
              col += vec3(0.85, 0.92, 1.0) * uStarAlpha * smoothstep(0.08, 0.45, dir.y) * 1.1;
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.worldGroup.add(new THREE.Mesh(skyGeo, this.skyMat));
  }

  applyLightingMode(mode) {
    const preset = WORLD_CONFIG.lightingModes[mode] || WORLD_CONFIG.lightingModes.evening;
    this.lightingMode = mode;

    this._sunDir.set(...preset.sunDirection).normalize();
    this.sunLight.color.setHex(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;
    this.hemiLight.color.setHex(preset.hemiSkyColor);
    this.hemiLight.groundColor.setHex(preset.hemiGroundColor);
    this.hemiLight.intensity = preset.hemiIntensity;
    this.scene.environmentIntensity = preset.envIntensity;

    this.scene.fog.color.setHex(preset.fogColor);
    this.scene.fog.near = preset.fogNear;
    this.scene.fog.far = preset.fogFar;
    this.scene.background.setHex(preset.horizonColor);

    if (this.skyMat) {
      this.skyMat.uniforms.uHorizon.value.setHex(preset.horizonColor);
      this.skyMat.uniforms.uZenith.value.setHex(preset.zenithColor);
      this.skyMat.uniforms.uSunDir.value.copy(this._sunDir);
      this.skyMat.uniforms.uSunColor.value.setHex(preset.sunColor);
      this.skyMat.uniforms.uStarAlpha.value = preset.starAlpha;
    }

    for (const entry of this.emissiveEntries) {
      entry.mat.emissiveIntensity = preset.emissiveBoost * entry.nightScale;
    }

    const lightScale = preset.label === 'DAY' ? 0.0 : preset.label === 'GOLDEN' ? 0.45 : 1.0;
    for (const pl of this.glowLights) {
      pl.intensity = this.glowLightsEnabled ? pl.userData.baseIntensity * lightScale : 0;
    }

    this.waterSystem.applyLightingPreset(preset);
    return preset;
  }

  setGlowLightsEnabled(enabled) {
    this.glowLightsEnabled = !!enabled;
    const preset = WORLD_CONFIG.lightingModes[this.lightingMode];
    const lightScale = preset.label === 'DAY' ? 0.0 : preset.label === 'GOLDEN' ? 0.45 : 1.0;
    for (const pl of this.glowLights) {
      pl.intensity = this.glowLightsEnabled ? pl.userData.baseIntensity * lightScale : 0;
    }
  }

  _buildContinuousTerrainAndHeightfield() {
    const tc = WORLD_CONFIG.terrain;
    const size = tc.worldSize;
    const res = tc.gridRes;
    const elem = size / res;
    const minX = tc.centerX - size * 0.5;
    const maxZ = tc.centerZ + size * 0.5;

    const raw = Array.from({ length: res + 1 }, () => new Array(res + 1));
    for (let ix = 0; ix <= res; ix++) {
      const wx = minX + ix * elem;
      for (let iy = 0; iy <= res; iy++) {
        const wz = maxZ - iy * elem;
        raw[ix][iy] = this.openWorld.getTerrainHeight(wx, wz);
      }
    }

    // Gentle 1-pass Laplacian smoothing ONLY on off-road hills to eliminate sharp snag triangles!
    const heights = Array.from({ length: res + 1 }, (_, ix) =>
      Array.from({ length: res + 1 }, (_, iy) => {
        if (ix === 0 || iy === 0 || ix === res || iy === res) return raw[ix][iy];
        const wx = minX + ix * elem;
        const wz = maxZ - iy * elem;
        if (this.openWorld.getClearanceFromCorridors(wx, wz) < 8) return raw[ix][iy];
        const avg = (raw[ix - 1][iy] + raw[ix + 1][iy] + raw[ix][iy - 1] + raw[ix][iy + 1]) * 0.25;
        return raw[ix][iy] * 0.65 + avg * 0.35;
      })
    );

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
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const norms = geo.attributes.normal;
    const colors = new Float32Array(vertCount * 3);
    const cSand = new THREE.Color(0xcab082);
    const cShoulder = new THREE.Color(0xb69a6e);
    const cMeadow = new THREE.Color(0x557338);
    const cDryGrass = new THREE.Color(0x888d49);
    const cScrub = new THREE.Color(0x73704d);
    const cRock = new THREE.Color(0x64605b);
    const cPeak = new THREE.Color(0xa6b2b8);
    const tmp = new THREE.Color();

    for (let i = 0; i < vertCount; i++) {
      const wx = positions[i * 3];
      const wy = positions[i * 3 + 1];
      const wz = positions[i * 3 + 2];
      const ny = Math.max(0, Math.min(1, norms.getY(i)));
      const slope = 1.0 - ny;

      const patch = 0.5 + 0.5 * this.openWorld.noise.fbm(wx * 0.014 + 2.3, wz * 0.014 - 5.1, 2);
      tmp.copy(cMeadow).lerp(cDryGrass, patch * 0.58);

      // Sandy shoreline beach transition around the lake!
      if (wy < this.openWorld.water.waterLevel + 0.85) {
        const sandT = 1.0 - THREE.MathUtils.smoothstep(wy, this.openWorld.water.waterLevel - 0.1, this.openWorld.water.waterLevel + 0.85);
        tmp.lerp(cSand, sandT * 0.92);
      }

      const clearance = this.openWorld.getClearanceFromCorridors(wx, wz);
      if (clearance < 9.0 && wy >= this.openWorld.water.waterLevel + 0.4) {
        const dirtBlend = 1.0 - THREE.MathUtils.smoothstep(clearance, 1.0, 9.0);
        tmp.lerp(cShoulder, dirtBlend * 0.72);
      }

      tmp.lerp(cScrub, THREE.MathUtils.smoothstep(slope, 0.05, 0.16) * 0.52);
      tmp.lerp(cRock, THREE.MathUtils.smoothstep(slope, 0.12, 0.28) * 0.94);
      tmp.lerp(cPeak, THREE.MathUtils.smoothstep(wy, 56, 125) * (0.45 + 0.35 * (1.0 - slope)));

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const tTex = createTerrainNoiseTexture(this.maxAniso);
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: tTex.map,
      normalMap: tTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.95,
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

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const f = this.spline.sample(u);
      const pL = f.position.clone().addScaledVector(f.left, halfW);
      const pR = f.position.clone().addScaledVector(f.right, halfW);
      const vCoord = (u * totalLen) / 12.0;

      const skirtL = pL.clone().addScaledVector(f.left, 1.45);
      skirtL.y -= 0.12;
      const skirtR = pR.clone().addScaledVector(f.right, 1.45);
      skirtR.y -= 0.12;

      verts.push(skirtL.x, skirtL.y, skirtL.z, pL.x, pL.y, pL.z, pR.x, pR.y, pR.z, skirtR.x, skirtR.y, skirtR.z);
      uvs.push(0, vCoord, 0, vCoord, 1, vCoord, 1, vCoord);
      if (i < segs) {
        const b = i * 4;
        const n = (i + 1) * 4;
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
      normalMap: texSet.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 1.0,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.worldGroup.add(roadMesh);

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
        halfExtents: { x: halfW + 0.65, y: slabDepth * 0.5, z: chord.length() * 0.5 + overlap },
        material: 'road',
        surface: SURFACE_TYPES.ASPHALT,
      });
    }
  }

  _buildSpeedBreakers() {
    const sbMat = new THREE.MeshStandardMaterial({ map: createSpeedBreakerTexture(this.maxAniso), roughness: 0.78 });
    const warnMat = new THREE.MeshStandardMaterial({ map: createBreakerWarningTexture(), roughness: 0.45, side: THREE.DoubleSide });
    const barMat = new THREE.MeshBasicMaterial({ color: 0xf4f5f7, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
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
        const f = this.spline.sample(sb.u + (-halfLen + t * sb.length) / totalLen);
        const h = sb.height * 0.5 * (1 - Math.cos(t * Math.PI * 2));
        const pL = f.position.clone().addScaledVector(f.left, halfW);
        const pR = f.position.clone().addScaledVector(f.right, halfW);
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

      for (let i = 0; i < slices; i++) {
        const t0 = i / slices, t1 = (i + 1) / slices;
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
        const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, sUp, fwd));
        this.physicsWorld.addStaticBox({
          position: mid.clone().addScaledVector(sUp, -0.275),
          quaternion: quat,
          halfExtents: { x: halfW, y: 0.275, z: chord.length() * 0.5 + 0.08 },
          material: 'road',
          surface: SURFACE_TYPES.SPEED_BREAKER,
        });
      }

      for (const ahead of [10, 14, 18]) {
        const f = this.spline.sample(sb.u - ahead / totalLen);
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_CONFIG.roadWidth * 0.68, 0.36), barMat);
        bar.position.copy(f.position);
        bar.position.y += 0.025;
        bar.quaternion.copy(f.quaternion);
        bar.rotateX(-Math.PI / 2);
        this.worldGroup.add(bar);
      }

      const sf = this.spline.sample(sb.u - sb.warningAheadMeters / totalLen);
      const sg = new THREE.Group();
      sg.position.copy(sf.position).addScaledVector(sf.left, WORLD_CONFIG.roadWidth * 0.5 + 1.5);
      sg.quaternion.copy(sf.quaternion);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.7, 8), this.sharedArch.steelTruss);
      post.position.y = 1.35;
      post.castShadow = true;
      sg.add(post);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), warnMat);
      board.position.set(0, 2.75, -0.06);
      board.rotation.y = Math.PI;
      sg.add(board);
      this.worldGroup.add(sg);
    }
  }

  _buildDirtTrails() {
    const dirtMat = new THREE.MeshStandardMaterial({
      map: createDirtRoadTexture(this.maxAniso),
      transparent: true,
      roughness: 0.98,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const trail of this.openWorld.trails) {
      const segs = 64;
      const halfW = trail.width * 0.5 + 0.9;
      const verts = [];
      const uvs = [];
      const indices = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const pos = trail.curve.getPointAt(u);
        const tangent = trail.curve.getTangentAt(u).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
        const pL = pos.clone().addScaledVector(right.clone().negate(), halfW);
        const pR = pos.clone().addScaledVector(right, halfW);
        pL.y = this.openWorld.getTerrainHeight(pL.x, pL.z) + 0.06;
        pR.y = this.openWorld.getTerrainHeight(pR.x, pR.z) + 0.06;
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

  _buildVillageBazaarAndHuts() {
    for (const cfg of WORLD_CONFIG.villageBuildings) {
      const y = this.openWorld.getTerrainHeight(cfg.x, cfg.z);
      const bMesh = buildDetailedBuilding(
        { ...cfg, y },
        this.sharedArch,
        (m, s) => this.registerEmissive(m, s),
        this.physicsWorld
      );
      this.worldGroup.add(bMesh);
    }
    // Warm bazaar cluster glow light for Golden/Night atmosphere
    this.addGlowLight(478, 5.5, 48, 0xffbe68, 22, 54);
    this.addGlowLight(472, 5.5, 130, 0xffc87a, 18, 46);
  }

  _buildCliffGuardrails() {
    const railMat = new THREE.MeshStandardMaterial({ map: createGuardrailTexture(), metalness: 0.65, roughness: 0.36, side: THREE.DoubleSide });
    const reflMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xdd2218, emissiveIntensity: 0.8, roughness: 0.25 });
    this.registerEmissive(reflMat, 1.4);

    const offset = WORLD_CONFIG.barrierOffset;
    const totalLen = this.spline.totalLength;
    const upVec = new THREE.Vector3(0, 1, 0);

    for (const run of WORLD_CONFIG.cliffGuardrails) {
      const segs = 24;
      const verts = [], uvs = [], indices = [];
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
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.92, 0.11), this.sharedArch.darkMetal);
        post.position.copy(p).addScaledVector(dir, 0.08);
        post.position.y += 0.44;
        post.quaternion.copy(f.quaternion);
        this.worldGroup.add(post);
        if (i % 2 === 0) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.08), reflMat);
          r.position.copy(p).addScaledVector(dir, -0.06);
          r.position.y += 0.68;
          r.quaternion.copy(f.quaternion);
          this.worldGroup.add(r);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      this.worldGroup.add(new THREE.Mesh(geo, railMat));

      const cSegs = 12;
      for (let i = 0; i < cSegs; i++) {
        const f0 = this.spline.sample(THREE.MathUtils.lerp(run.uStart, run.uEnd, i / cSegs));
        const f1 = this.spline.sample(THREE.MathUtils.lerp(run.uStart, run.uEnd, (i + 1) / cSegs));
        const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
        const chord = f1.position.clone().sub(f0.position);
        const fwd = chord.clone().normalize();
        const right = new THREE.Vector3().crossVectors(fwd, upVec).normalize();
        const left = right.clone().negate();
        const bUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
        const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, bUp, fwd));
        this.physicsWorld.addStaticBox({
          position: mid.clone().addScaledVector(run.side > 0 ? right : left, offset + 0.35).add(new THREE.Vector3(0, 0.65, 0)),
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
    const span = WORLD_CONFIG.roadWidth + 2.8;
    const height = 6.2;

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, height, 10), this.sharedArch.steelTruss);
      col.position.set(side * (span * 0.5), height * 0.5, 0);
      col.castShadow = true;
      gantry.add(col);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, 0.55, 0.55), this.sharedArch.steelTruss);
    beam.position.set(0, height - 0.15, 0);
    beam.castShadow = true;
    gantry.add(beam);

    const signMat = new THREE.MeshStandardMaterial({
      map: createGantrySignTexture(),
      emissive: 0xdff5e8,
      emissiveMap: createGantrySignTexture(),
      emissiveIntensity: 0.25,
      roughness: 0.38,
    });
    this.registerEmissive(signMat, 0.65);
    const board = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.3, 0.16), signMat);
    board.position.set(0, height - 0.45, -0.34);
    board.castShadow = true;
    gantry.add(board);

    const cc = document.createElement('canvas');
    cc.width = 512; cc.height = 64;
    const cctx = cc.getContext('2d');
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      cctx.fillStyle = (x + y) % 2 === 0 ? '#f4f6f8' : '#1b1f23';
      cctx.fillRect(x * 32, y * 32, 32, 32);
    }
    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_CONFIG.roadWidth - 0.6, 1.4),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cc), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    );
    startLine.position.set(0, 0.025, 0);
    startLine.rotation.x = -Math.PI / 2;
    gantry.add(startLine);
    this.worldGroup.add(gantry);
  }

  _buildStreetLampsAndProps() {
    const sc = WORLD_CONFIG.scenery;
    const lampCount = Math.floor(this.spline.totalLength / sc.lampSpacingMeters);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 7.2, 6);
    poleGeo.translate(0, 3.6, 0);
    const armGeo = new THREE.BoxGeometry(1.65, 0.12, 0.24);
    armGeo.translate(0.75, 7.15, 0);
    const bulbGeo = new THREE.BoxGeometry(0.55, 0.14, 0.28);
    bulbGeo.translate(1.38, 7.04, 0);

    const poles = new THREE.InstancedMesh(poleGeo, this.sharedArch.darkMetal, lampCount);
    const arms = new THREE.InstancedMesh(armGeo, this.sharedArch.darkMetal, lampCount);
    const bulbs = new THREE.InstancedMesh(bulbGeo, this.sharedArch.lampBulb, lampCount);

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < lampCount; i++) {
      const f = this.spline.sample(i / lampCount);
      const side = i % 2 === 0 ? 1 : -1;
      pos.copy(f.position).addScaledVector(side > 0 ? f.right : f.left, WORLD_CONFIG.barrierOffset + 1.2);
      if (this.openWorld.getPlazaDistance(pos.x, pos.z) < 5.0 || this.openWorld.isOnBridge(pos.x, pos.z)) {
        mat4.makeScale(0, 0, 0);
      } else {
        quat.copy(f.quaternion);
        if (side > 0) quat.multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, Math.PI));
        mat4.compose(pos, quat, scl);
      }
      poles.setMatrixAt(i, mat4);
      arms.setMatrixAt(i, mat4);
      bulbs.setMatrixAt(i, mat4);
    }
    [poles, arms, bulbs].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      this.worldGroup.add(m);
    });

    // Painted Indian highway white/yellow kilometer milestone markers
    const kmCount = 12;
    const kmBaseGeo = new THREE.BoxGeometry(0.45, 0.55, 0.22);
    const kmTopGeo = new THREE.CylinderGeometry(0.225, 0.225, 0.22, 8, 1, false, 0, Math.PI);
    kmTopGeo.rotateX(Math.PI / 2);
    const kmBaseMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.78 });
    const kmTopMat = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.65 });
    const kmBases = new THREE.InstancedMesh(kmBaseGeo, kmBaseMat, kmCount);
    const kmTops = new THREE.InstancedMesh(kmTopGeo, kmTopMat, kmCount);
    for (let i = 0; i < kmCount; i++) {
      const f = this.spline.sample(i / kmCount + 0.03);
      pos.copy(f.position).addScaledVector(f.left, WORLD_CONFIG.roadWidth * 0.5 + 1.65);
      pos.y += 0.275;
      mat4.compose(pos, f.quaternion, scl);
      kmBases.setMatrixAt(i, mat4);
      pos.y += 0.275;
      mat4.compose(pos, f.quaternion, scl);
      kmTops.setMatrixAt(i, mat4);
    }
    kmBases.instanceMatrix.needsUpdate = true;
    kmTops.instanceMatrix.needsUpdate = true;
    this.worldGroup.add(kmBases);
    this.worldGroup.add(kmTops);

    // Wooden post-and-rail fences bordering west meadow trail edge
    const fenceGroup = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const fx = -16 - i * 3.8;
      const fz = 114 + i * 1.4;
      const fy = this.openWorld.getTerrainHeight(fx, fz);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.15, 0.16), this.sharedArch.wood);
      post.position.set(fx, fy + 0.55, fz);
      fenceGroup.add(post);
      if (i < 13) {
        for (const ry of [0.42, 0.86]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.1, 0.08), this.sharedArch.wood);
          rail.position.set(fx - 1.9, fy + ry, fz + 0.7);
          rail.rotation.y = -0.35;
          fenceGroup.add(rail);
        }
      }
    }
    this.worldGroup.add(fenceGroup);
  }

  _buildWindFlags() {
    const flagGeo = new THREE.PlaneGeometry(1.75, 0.95, 8, 2);
    flagGeo.translate(0.88, 0, 0); // pin left edge at X=0 (pole!)

    for (const fl of WORLD_CONFIG.flags) {
      const fy = this.openWorld.getTerrainHeight(fl.x, fl.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 5.2, 6), this.sharedArch.steelTruss);
      pole.position.set(fl.x, fy + 2.6, fl.z);
      pole.castShadow = true;
      this.worldGroup.add(pole);

      const clothMat = this.wind.applyClothWave(
        new THREE.MeshStandardMaterial({ color: fl.color, roughness: 0.75, side: THREE.DoubleSide }),
        0.26
      );
      const cloth = new THREE.Mesh(flagGeo, clothMat);
      cloth.position.set(fl.x, fy + 4.65, fl.z);
      cloth.rotation.y = 0.45;
      this.worldGroup.add(cloth);
    }
  }

  _buildNatureInstancing() {
    const sc = WORLD_CONFIG.scenery;
    const tc = WORLD_CONFIG.terrain;
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // 1. Multi-branch trees + WIND-SWAYING layered foliage clusters!
    const treeCount = this.isMobile ? Math.floor(sc.treeCount * 0.72) : sc.treeCount;
    const trunkGeo = createMultiBranchTrunkGeometry();
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c422c,
      map: this.sharedArch.wood.map,
      roughness: 0.94,
    });

    const tier1Geo = new THREE.DodecahedronGeometry(2.35, 0);
    tier1Geo.scale(1.28, 0.72, 1.2);
    tier1Geo.translate(0.1, 3.85, 0.0);

    const tier2Geo = new THREE.DodecahedronGeometry(1.9, 0);
    tier2Geo.scale(1.12, 0.78, 1.1);
    tier2Geo.translate(0.55, 5.25, 0.18);

    const tier3Geo = new THREE.DodecahedronGeometry(1.25, 0);
    tier3Geo.scale(1.0, 0.85, 1.0);
    tier3Geo.translate(-0.35, 6.25, -0.22);

    const foliageMat = this.wind.applyFoliageSway(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }),
      0.34, 0.22, 2.2
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const t1 = new THREE.InstancedMesh(tier1Geo, foliageMat, treeCount);
    const t2 = new THREE.InstancedMesh(tier2Geo, foliageMat, treeCount);
    const t3 = new THREE.InstancedMesh(tier3Geo, foliageMat, treeCount);
    t1.castShadow = true;
    t1.receiveShadow = true;
    t2.castShadow = !this.isMobile;

    const treePalette = [0x3d682d, 0x4b7734, 0x5a8338, 0x355c2b, 0x678a3e];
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
      if (this.openWorld.getClearanceFromCorridors(x, z) < 11.0) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      if (y > 46 || y < this.openWorld.water.waterLevel + 0.5) continue;

      const s = 0.72 + rand() * 1.15;
      pos.set(x, y - 0.16, z);
      quat.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
      scl.set(s, s * (0.85 + rand() * 0.4), s);
      mat4.compose(pos, quat, scl);

      trunks.setMatrixAt(placed, mat4);
      t1.setMatrixAt(placed, mat4);
      t2.setMatrixAt(placed, mat4);
      t3.setMatrixAt(placed, mat4);

      tmpCol.setHex(treePalette[placed % treePalette.length]);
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

    // 2. Wind-swaying Instanced Bushes
    const bushCount = this.isMobile ? Math.floor(sc.bushCount * 0.7) : sc.bushCount;
    const bushGeo = new THREE.DodecahedronGeometry(0.95, 0);
    bushGeo.scale(1.25, 0.68, 1.15);
    bushGeo.translate(0, 0.45, 0);
    const bushMat = this.wind.applyFoliageSway(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }),
      0.16, 0.75, 0.05
    );
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    let bPlaced = 0;
    guard = 0;
    while (bPlaced < bushCount && guard < bushCount * 10) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 900;
      const z = tc.centerZ + (rand() - 0.5) * 900;
      if (this.openWorld.getClearanceFromCorridors(x, z) < 6.0) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      if (y > 32 || y < this.openWorld.water.waterLevel + 0.35) continue;
      const s = 0.65 + rand() * 0.85;
      pos.set(x, y - 0.1, z);
      quat.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
      scl.set(s, s, s);
      mat4.compose(pos, quat, scl);
      bushes.setMatrixAt(bPlaced, mat4);
      bushes.setColorAt(bPlaced, tmpCol.setHex(treePalette[bPlaced % treePalette.length]).offsetHSL(0.02, -0.05, 0.03));
      bPlaced++;
    }
    bushes.count = bPlaced;
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    this.worldGroup.add(bushes);

    // 3. Wind-swaying Instanced Tall Grass Tufts (adds lush meadow depth!)
    const grassCount = this.isMobile ? Math.floor(sc.grassTuftCount * 0.62) : sc.grassTuftCount;
    const tuftGeo = new THREE.ConeGeometry(0.32, 0.85, 4);
    tuftGeo.translate(0, 0.4, 0);
    const tuftMat = this.wind.applyFoliageSway(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide }),
      0.22, 1.35, 0.05
    );
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, grassCount);
    let gPlaced = 0;
    guard = 0;
    while (gPlaced < grassCount && guard < grassCount * 8) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 620;
      const z = tc.centerZ + (rand() - 0.5) * 620;
      if (this.openWorld.getClearanceFromCorridors(x, z) < 3.5) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      if (y > 22 || y < this.openWorld.water.waterLevel + 0.3) continue;
      const s = 0.7 + rand() * 0.9;
      pos.set(x, y - 0.08, z);
      quat.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
      scl.set(s, s * (0.7 + rand() * 0.8), s);
      mat4.compose(pos, quat, scl);
      tufts.setMatrixAt(gPlaced, mat4);
      tufts.setColorAt(gPlaced, tmpCol.setHex(gPlaced % 2 === 0 ? 0x6f8b3c : 0x9b9b4f));
      gPlaced++;
    }
    tufts.count = gPlaced;
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    this.worldGroup.add(tufts);

    // 4. Faceted Granite Boulders
    const rockCount = this.isMobile ? Math.floor(sc.rockCount * 0.65) : sc.rockCount;
    const rockGeo = new THREE.DodecahedronGeometry(1.4, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7b7872, roughness: 0.94, flatShading: true });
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
  }

  update(dt, playerPos) {
    this.wind.update(dt);
    this.waterSystem.update(dt);
    if (this.npcSystem) this.npcSystem.update(dt);

    if (!this.sunLight) return;
    const frustumSize = this.shadowFrustumHalf * 2;
    const texelSize = frustumSize / this.shadowMapSize;
    this._snapVec.set(
      Math.round(playerPos.x / texelSize) * texelSize,
      Math.round(playerPos.y / texelSize) * texelSize,
      Math.round(playerPos.z / texelSize) * texelSize
    );
    this.sunLight.target.position.copy(this._snapVec);
    this.sunLight.position.copy(this._snapVec).addScaledVector(this._sunDir, 120);
  }
}
