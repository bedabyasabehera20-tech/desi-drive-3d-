import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as CANNON from 'cannon-es';
import { WORLD_CONFIG, SURFACE_TYPES } from './worldConfig.js';

const ASSETS_BASE = `${import.meta.env.BASE_URL}assets/`;
import {
  createSpeedBreakerTexture,
  createRockTextures,
  createGuardrailTexture,
  createGantrySignTexture,
  createBreakerWarningTexture,
} from './textures.js';
import {
  buildSharedArchMaterials,
  buildDetailedBuilding,
  buildDetailedPetrolPlaza,
  buildLakeBridge,
} from './ProceduralModels.js';
import { WaterSystem } from './WaterSystem.js';
import { NPCSystem } from './NPCSystem.js';

/**
 * Phase 3+ Open-World Builder combining realistic HDRI sky & reflections,
 * real PBR Road/Grass/Dirt textures, beveled highway shoulders, complete static colliders,
 * GLSL lake water, NPCs, wind & lighting modes.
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
    this.maxAniso = Math.max(1, renderer.capabilities.getMaxAnisotropy());
    this.textureLoader = new THREE.TextureLoader();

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
    this.skyMesh = null;
    this.pmremGenerator = null;
    this._envRT = null;
    this._hdriTex = null;
    this._hdriEnvRT = null;
    this._rockTex = null;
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
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.scene.fog = new THREE.Fog(0xdcb08e, 155, 820);
    this.scene.background = new THREE.Color(0xf2b57e);

    // Load real Golden Bay HDRI panoramic sky & reflections via RGBELoader + PMREMGenerator
    const rgbeLoader = new RGBELoader();
    rgbeLoader.load(
      `${ASSETS_BASE}golden_bay_1k.hdr`,
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        this._hdriTex = hdrTex;
        if (this._hdriEnvRT) this._hdriEnvRT.dispose();
        this._hdriEnvRT = this.pmremGenerator.fromEquirectangular(hdrTex);
        this.scene.environment = this._hdriEnvRT.texture;
        this._applyHdriForMode(this.lightingMode);
      },
      undefined,
      (err) => {
        console.warn('Could not load golden_bay_1k.hdr, using procedural sky fallback:', err);
      }
    );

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

  _createAtmosphericSkyMaterial(isEnvBake = false) {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: !isEnvBake ? false : true,
      fog: false,
      uniforms: {
        uHorizon: { value: new THREE.Color(0xf2b57e) },
        uZenith: { value: new THREE.Color(0x2d5b9e) },
        uGround: { value: new THREE.Color(0x4d4336) },
        uSunDir: { value: this._sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xffc985) },
        uStarAlpha: { value: 0.0 },
        uIsEnvBake: { value: isEnvBake ? 1.0 : 0.0 },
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
        uniform vec3 uGround;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uStarAlpha;
        uniform float uIsEnvBake;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * vnoise(p);
            p *= 2.03;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float elev = dir.y;
          float h = clamp(elev, 0.0, 1.0);

          // Rayleigh atmospheric optical depth curve (deep rich zenith -> scattered horizon)
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.44));
          // Subtle cyan-blue mid-sky atmospheric scatter band
          vec3 midScatter = mix(uHorizon, uZenith, 0.52);
          col = mix(col, midScatter, smoothstep(0.0, 0.25, h) * (1.0 - smoothstep(0.25, 0.72, h)) * 0.22);

          // Warm horizon aerosol scattering & atmospheric belt
          float horizonBelt = exp(-abs(elev) * 6.2);
          vec3 scatterTint = mix(uHorizon, uSunColor, 0.45);
          col += scatterTint * horizonBelt * mix(0.32, 0.14, uStarAlpha);

          // Henyey-Greenstein Mie forward scattering glow around sun/moon
          float mu = max(dot(dir, normalize(uSunDir)), 0.0);
          float g = 0.78;
          float mie = (1.0 - g * g) / (4.0 * 3.14159 * pow(max(1.0 + g * g - 2.0 * g * mu, 0.05), 1.5));
          col += uSunColor * min(mie * 0.11, 0.95) * (1.0 - uStarAlpha * 0.55);
          // Crisp soft sun halo + solar disc
          col += uSunColor * pow(mu, 28.0) * 0.42;
          float disc = smoothstep(0.9982, 0.99945, mu);
          float limb = smoothstep(0.995, 0.9991, mu) * 0.35;
          col += mix(uSunColor, vec3(1.0, 0.99, 0.95), 0.75) * (disc * (uIsEnvBake > 0.5 ? 1.85 : 2.65) + limb);

          // Multi-octave fair-weather atmospheric clouds illuminated toward the sun
          if (elev > 0.035) {
            vec2 cuv = dir.xz / (elev + 0.19) * 1.15;
            float cl = fbm(cuv * 1.0 + vec2(0.4, -0.7));
            float clDetail = fbm(cuv * 2.4 - vec2(1.2, 0.3));
            float density = smoothstep(0.44, 0.80, cl * 0.72 + clDetail * 0.36);
            float cloudAlpha = density * smoothstep(0.035, 0.24, elev) * (1.0 - uStarAlpha * 0.76);
            vec3 sunLit = mix(vec3(0.98, 0.96, 0.94), uSunColor * 1.18, 0.38 + 0.45 * pow(mu, 3.0));
            vec3 cloudShade = mix(uZenith * 0.85, uHorizon * 0.92, 0.65);
            vec3 cloudCol = mix(cloudShade, sunLit, clamp(0.42 + pow(mu, 2.0) * 0.52, 0.0, 1.0));
            col = mix(col, cloudCol, cloudAlpha * 0.56);
          }

          // Twinkling night sky stars
          if (uStarAlpha > 0.01 && elev > 0.06 && uIsEnvBake < 0.5) {
            vec2 starCell = floor(dir.xz / (elev + 0.22) * 185.0);
            float s = hash(starCell);
            if (s > 0.992) {
              float tw = 0.65 + 0.35 * sin(s * 913.0);
              col += vec3(0.84, 0.91, 1.0) * uStarAlpha * smoothstep(0.06, 0.42, elev) * 1.18 * tw;
            }
          }

          // Realistic ground/horizon reflection bounce for lower hemisphere of PMREM env map!
          if (elev < 0.0) {
            float gBlend = smoothstep(0.0, -0.45, elev);
            vec3 gBounce = mix(uHorizon * 0.58, uGround, gBlend);
            col = mix(col, gBounce, uIsEnvBake > 0.5 ? 0.98 : smoothstep(0.0, -0.18, elev));
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  _buildSkyDome() {
    const skyGeo = new THREE.SphereGeometry(990, 36, 20);
    this.skyMat = this._createAtmosphericSkyMaterial(false);
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.worldGroup.add(this.skyMesh);
  }

  _applyHdriForMode(mode) {
    const preset = WORLD_CONFIG.lightingModes[mode] || WORLD_CONFIG.lightingModes.evening;
    if (this._hdriEnvRT) {
      this.scene.environment = this._hdriEnvRT.texture;
    }
    if (mode === 'evening' && this._hdriTex) {
      this.scene.background = this._hdriTex;
      this.scene.backgroundBlurriness = 0;
      this.scene.backgroundIntensity = 0.70;
      this.scene.environmentIntensity = 0.62;
      if (this.skyMesh) this.skyMesh.visible = false;
    } else {
      this.scene.background = new THREE.Color(preset.horizonColor);
      this.scene.backgroundIntensity = 1.0;
      this.scene.environmentIntensity = mode === 'night' ? preset.envIntensity * 0.72 : 0.65;
      if (this.skyMesh) this.skyMesh.visible = true;
    }
  }

  _bakeEnvironmentFromSky(preset) {
    if (!this.pmremGenerator || this._hdriEnvRT) return;
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(24, 24, 16);
    const envMat = this._createAtmosphericSkyMaterial(true);
    envMat.uniforms.uHorizon.value.setHex(preset.horizonColor);
    envMat.uniforms.uZenith.value.setHex(preset.zenithColor);
    envMat.uniforms.uGround.value.setHex(preset.hemiGroundColor).multiplyScalar(1.05);
    envMat.uniforms.uSunDir.value.copy(this._sunDir);
    envMat.uniforms.uSunColor.value.setHex(preset.sunColor);
    envMat.uniforms.uStarAlpha.value = preset.starAlpha;
    envScene.add(new THREE.Mesh(envGeo, envMat));

    const newRT = this.pmremGenerator.fromScene(envScene, 0.02);
    if (this._envRT) this._envRT.dispose();
    this._envRT = newRT;
    this.scene.environment = newRT.texture;
    envGeo.dispose();
    envMat.dispose();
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

    if (this.skyMat) {
      this.skyMat.uniforms.uHorizon.value.setHex(preset.horizonColor);
      this.skyMat.uniforms.uZenith.value.setHex(preset.zenithColor);
      this.skyMat.uniforms.uGround.value.setHex(preset.hemiGroundColor).multiplyScalar(0.72);
      this.skyMat.uniforms.uSunDir.value.copy(this._sunDir);
      this.skyMat.uniforms.uSunColor.value.setHex(preset.sunColor);
      this.skyMat.uniforms.uStarAlpha.value = preset.starAlpha;
    }

    // Use real Golden Bay HDRI reflections (and background in Golden mode), with fallback pre-load
    if (this._hdriEnvRT) {
      this._applyHdriForMode(mode);
    } else {
      this.scene.background = new THREE.Color(preset.horizonColor);
      if (this.skyMesh) this.skyMesh.visible = true;
      this._bakeEnvironmentFromSky(preset);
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
    geo.setAttribute('uv1', new THREE.BufferAttribute(uvs.slice(), 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const norms = geo.attributes.normal;
    const colors = new Float32Array(vertCount * 3);
    // Neutral bright vertex colors paired with terrainMat.color (#7cb356) for crisp lush meadow grass!
    const cSand = new THREE.Color(0xf4ead2);
    const cShoulder = new THREE.Color(0xd9cdb4);
    const cMeadow = new THREE.Color(0xf0f7ea);
    const cDryGrass = new THREE.Color(0xfff5d6);
    const cScrub = new THREE.Color(0xcfd4b8);
    const cRock = new THREE.Color(0xdcdad4);
    const cPeak = new THREE.Color(0xeef2f6);
    const tmp = new THREE.Color();

    for (let i = 0; i < vertCount; i++) {
      const wx = positions[i * 3];
      const wy = positions[i * 3 + 1];
      const wz = positions[i * 3 + 2];
      const ny = Math.max(0, Math.min(1, norms.getY(i)));
      const slope = 1.0 - ny;

      const patch = 0.5 + 0.5 * this.openWorld.noise.fbm(wx * 0.014 + 2.3, wz * 0.014 - 5.1, 2);
      tmp.copy(cMeadow).lerp(cDryGrass, patch * 0.45);

      // Sandy shoreline beach transition around the lake!
      if (wy < this.openWorld.water.waterLevel + 0.85) {
        const sandT = 1.0 - THREE.MathUtils.smoothstep(wy, this.openWorld.water.waterLevel - 0.1, this.openWorld.water.waterLevel + 0.85);
        tmp.lerp(cSand, sandT * 0.88);
      }

      const clearance = this.openWorld.getClearanceFromCorridors(wx, wz);
      if (clearance < 9.0 && wy >= this.openWorld.water.waterLevel + 0.4) {
        const dirtBlend = 1.0 - THREE.MathUtils.smoothstep(clearance, 1.0, 9.0);
        tmp.lerp(cShoulder, dirtBlend * 0.55);
      }

      tmp.lerp(cScrub, THREE.MathUtils.smoothstep(slope, 0.06, 0.18) * 0.45);
      tmp.lerp(cRock, THREE.MathUtils.smoothstep(slope, 0.13, 0.30) * 0.92);
      tmp.lerp(cPeak, THREE.MathUtils.smoothstep(wy, 56, 125) * (0.45 + 0.35 * (1.0 - slope)));

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const grassDiff = this.textureLoader.load(`${ASSETS_BASE}grass_ground_diff_1k.jpg`);
    grassDiff.colorSpace = THREE.SRGBColorSpace;
    grassDiff.wrapS = THREE.RepeatWrapping;
    grassDiff.wrapT = THREE.RepeatWrapping;
    grassDiff.repeat.set(288, 288);
    grassDiff.anisotropy = this.maxAniso;

    const grassAo = this.textureLoader.load(`${ASSETS_BASE}grass_ground_ao_1k.jpg`);
    grassAo.wrapS = THREE.RepeatWrapping;
    grassAo.wrapT = THREE.RepeatWrapping;
    grassAo.repeat.set(288, 288);
    grassAo.anisotropy = this.maxAniso;

    this._rockTex = createRockTextures(this.maxAniso);

    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0x7cb356,
      vertexColors: true,
      map: grassDiff,
      aoMap: grassAo,
      aoMapIntensity: 0.72,
      roughness: 0.92,
      metalness: 0.0,
    });
    const rockMap = this._rockTex.map;
    terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRockMap = { value: rockMap };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrWorldPos;
           varying vec3 vTerrNormal;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
           vTerrNormal = normalize(normal);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uRockMap;
           varying vec3 vTerrWorldPos;
           varying vec3 vTerrNormal;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           // Lift & green-balance the turf photo so grass looks crisp lush #7cb356 (never muddy brown!)
           diffuseColor.rgb = vec3(diffuseColor.r * 0.92, diffuseColor.g * 1.65, diffuseColor.b * 0.95) * 1.38;
           float rockSlope = smoothstep(0.11, 0.30, 1.0 - max(vTerrNormal.y, 0.0));
           float peakMask = smoothstep(46.0, 102.0, vTerrWorldPos.y) * 0.48;
           float rWeight = clamp(max(rockSlope, peakMask), 0.0, 1.0);
           if (rWeight > 0.01) {
             vec3 nAbs = abs(vTerrNormal);
             nAbs = max(nAbs, vec3(0.001));
             nAbs /= (nAbs.x + nAbs.y + nAbs.z);
             float rScale = 0.024;
             vec3 rXZ = texture2D(uRockMap, vTerrWorldPos.xz * rScale).rgb;
             vec3 rXY = texture2D(uRockMap, vTerrWorldPos.xy * rScale).rgb;
             vec3 rZY = texture2D(uRockMap, vTerrWorldPos.zy * rScale).rgb;
             vec3 rockCol = rXZ * nAbs.y + rXY * nAbs.z + rZY * nAbs.x;
             float highSnow = smoothstep(82.0, 132.0, vTerrWorldPos.y) * smoothstep(0.68, 0.90, vTerrNormal.y);
             rockCol = mix(rockCol, vec3(0.84, 0.88, 0.92), highSnow * 0.55);
             diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, rWeight * 0.92);
           }`
        );
    };
    terrainMat.customProgramCacheKey = () => 'terrain_grass_green_pbr_v4';

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.worldGroup.add(terrainMesh);
  }

  _buildHighwayRibbonAndPhysics() {
    const segs = WORLD_CONFIG.roadSegments;
    const halfW = WORLD_CONFIG.roadWidth * 0.5;

    const roadColor = this.textureLoader.load(`${ASSETS_BASE}Road007_1K-JPG_Color.jpg`);
    roadColor.colorSpace = THREE.SRGBColorSpace;
    roadColor.wrapS = THREE.RepeatWrapping;
    roadColor.wrapT = THREE.RepeatWrapping;
    roadColor.anisotropy = this.maxAniso;

    const roadRough = this.textureLoader.load(`${ASSETS_BASE}Road007_1K-JPG_Roughness.jpg`);
    roadRough.wrapS = THREE.RepeatWrapping;
    roadRough.wrapT = THREE.RepeatWrapping;
    roadRough.anisotropy = this.maxAniso;

    const verts = [];
    const uvs = [];
    const indices = [];
    const totalLen = this.spline.totalLength;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const f = this.spline.sample(u);
      const pL = f.position.clone().addScaledVector(f.left, halfW);
      const pR = f.position.clone().addScaledVector(f.right, halfW);
      const vCoord = (u * totalLen) / 14.0;

      // Wide beveled outer visual skirt blending seamlessly down into dirt shoulder
      const skirtL = pL.clone().addScaledVector(f.left, 2.5);
      skirtL.y -= 0.14;
      const skirtR = pR.clone().addScaledVector(f.right, 2.5);
      skirtR.y -= 0.14;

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
      map: roadColor,
      roughnessMap: roadRough,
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

    // Smooth beveled shoulder ramp slabs on BOTH sides of NH-44 -> zero ledge snagging!
    const rampCount = Math.floor(slabCount * 0.5);
    const rampWidth = 3.6;
    const halfRampW = rampWidth * 0.5;
    const rampThick = 0.55;
    const halfRampThick = rampThick * 0.5;
    const tiltRad = 0.22; // ~12.6° gentle downward slope into terrain
    const zAxis = new THREE.Vector3(0, 0, 1);

    for (let i = 0; i < rampCount; i++) {
      const f0 = this.spline.sample(i / rampCount);
      const f1 = this.spline.sample((i + 1) / rampCount);
      const mid = f0.position.clone().add(f1.position).multiplyScalar(0.5);
      const chord = f1.position.clone().sub(f0.position);
      const fwd = chord.clone().normalize();
      const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
      const left = right.clone().negate();
      const slabUp = new THREE.Vector3().crossVectors(right, fwd).normalize();
      const baseQuat = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(left, slabUp, fwd)
      );

      for (const side of [1, -1]) {
        const sideDir = side > 0 ? left : right;
        const probeX = mid.x + sideDir.x * (halfW + 1.8);
        const probeZ = mid.z + sideDir.z * (halfW + 1.8);
        // Keep Petrol Plaza driveway entrance perfectly flat & flush
        if (this.openWorld.getPlazaDistance(probeX, probeZ) < 2.2) continue;

        const tiltQuat = new THREE.Quaternion().setFromAxisAngle(zAxis, -side * tiltRad);
        const rampQuat = baseQuat.clone().multiply(tiltQuat);
        const worldOut = new THREE.Vector3(side, 0, 0).applyQuaternion(rampQuat);
        const rampUp = new THREE.Vector3(0, 1, 0).applyQuaternion(rampQuat);

        const hinge = mid
          .clone()
          .addScaledVector(sideDir, halfW + 0.45)
          .addScaledVector(slabUp, -0.015);
        const rampCenter = hinge
          .addScaledVector(worldOut, halfRampW)
          .addScaledVector(rampUp, -halfRampThick);

        this.physicsWorld.addStaticBox({
          position: rampCenter,
          quaternion: rampQuat,
          halfExtents: { x: halfRampW, y: halfRampThick, z: chord.length() * 0.5 + 0.48 },
          material: 'road',
          surface: SURFACE_TYPES.SHOULDER,
        });
      }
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
    const dirtDiff = this.textureLoader.load(`${ASSETS_BASE}raked_dirt_diff_1k.jpg`);
    dirtDiff.colorSpace = THREE.SRGBColorSpace;
    dirtDiff.wrapS = THREE.RepeatWrapping;
    dirtDiff.wrapT = THREE.RepeatWrapping;
    dirtDiff.anisotropy = this.maxAniso;

    const dirtArm = this.textureLoader.load(`${ASSETS_BASE}raked_dirt_arm_1k.jpg`);
    dirtArm.wrapS = THREE.RepeatWrapping;
    dirtArm.wrapT = THREE.RepeatWrapping;
    dirtArm.anisotropy = this.maxAniso;

    // Lightweight feathered horizontal alpha gradient so dirt trail borders melt into grass
    const aCanvas = document.createElement('canvas');
    aCanvas.width = 64;
    aCanvas.height = 4;
    const actx = aCanvas.getContext('2d');
    const ag = actx.createLinearGradient(0, 0, 64, 0);
    ag.addColorStop(0.0, '#000000');
    ag.addColorStop(0.16, '#ffffff');
    ag.addColorStop(0.84, '#ffffff');
    ag.addColorStop(1.0, '#000000');
    actx.fillStyle = ag;
    actx.fillRect(0, 0, 64, 4);
    const dirtAlpha = new THREE.CanvasTexture(aCanvas);
    dirtAlpha.wrapS = THREE.ClampToEdgeWrapping;
    dirtAlpha.wrapT = THREE.RepeatWrapping;

    const dirtMat = new THREE.MeshStandardMaterial({
      map: dirtDiff,
      aoMap: dirtArm,
      aoMapIntensity: 0.78,
      roughnessMap: dirtArm,
      roughness: 1.0,
      metalness: 0.0,
      alphaMap: dirtAlpha,
      transparent: true,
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
      geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs.slice(), 2));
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

      const colWorld = new THREE.Vector3(side * (span * 0.5), height * 0.5, 0)
        .applyQuaternion(f.quaternion)
        .add(f.position);
      this.physicsWorld.addStaticBox({
        position: colWorld,
        quaternion: f.quaternion,
        halfExtents: { x: 0.38, y: height * 0.5, z: 0.38 },
        material: 'barrier',
        surface: SURFACE_TYPES.BARRIER,
      });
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

    // Wooden post-and-rail fences bordering west meadow trail edge + glancing static collider
    const fenceGroup = new THREE.Group();
    const fenceCount = 14;
    for (let i = 0; i < fenceCount; i++) {
      const fx = -16 - i * 3.8;
      const fz = 114 + i * 1.4;
      const fy = this.openWorld.getTerrainHeight(fx, fz);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.15, 0.16), this.sharedArch.wood);
      post.position.set(fx, fy + 0.55, fz);
      fenceGroup.add(post);
      if (i < fenceCount - 1) {
        for (const ry of [0.42, 0.86]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.1, 0.08), this.sharedArch.wood);
          rail.position.set(fx - 1.9, fy + ry, fz + 0.7);
          rail.rotation.y = -0.35;
          fenceGroup.add(rail);
        }
      }
    }
    const fStartX = -16;
    const fStartZ = 114;
    const fEndX = -16 - (fenceCount - 1) * 3.8;
    const fEndZ = 114 + (fenceCount - 1) * 1.4;
    const fMidX = (fStartX + fEndX) * 0.5;
    const fMidZ = (fStartZ + fEndZ) * 0.5;
    const fMidY = this.openWorld.getTerrainHeight(fMidX, fMidZ);
    const fLen = Math.hypot(fEndX - fStartX, fEndZ - fStartZ);
    const fYaw = Math.atan2(-(fEndZ - fStartZ), fEndX - fStartX);
    this.physicsWorld.addStaticBox({
      position: { x: fMidX, y: fMidY + 0.6, z: fMidZ },
      quaternion: new THREE.Quaternion().setFromAxisAngle(yAxis, fYaw),
      halfExtents: { x: fLen * 0.5 + 0.2, y: 0.7, z: 0.22 },
      material: 'barrier',
      surface: SURFACE_TYPES.BARRIER,
    });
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

  async _loadCleanGltf(loader, filename) {
    const res = await fetch(`${ASSETS_BASE}${filename}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${filename}`);
    const json = await res.json();

    // Strip missing *_Normal.png references so GLTFLoader triggers ZERO 404 errors
    if (Array.isArray(json.images)) {
      const missingIdx = new Set();
      json.images.forEach((im, idx) => {
        if (im.uri && /_Normal\.png$/i.test(im.uri)) missingIdx.add(idx);
      });
      if (missingIdx.size > 0) {
        const badTexIdx = new Set();
        (json.textures || []).forEach((t, idx) => {
          if (missingIdx.has(t.source)) badTexIdx.add(idx);
        });
        (json.materials || []).forEach((m) => {
          if (m.normalTexture && badTexIdx.has(m.normalTexture.index)) {
            delete m.normalTexture;
          }
        });
        const neutralPng =
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        json.images = json.images.map((im) =>
          im.uri && /_Normal\.png$/i.test(im.uri) ? { uri: neutralPng } : im
        );
      }
    }

    return new Promise((resolve, reject) => {
      loader.parse(JSON.stringify(json), ASSETS_BASE, resolve, reject);
    });
  }

  _instanceGltfAsset(gltf, placements, opts = {}) {
    if (!placements.length) return;
    gltf.scene.updateMatrixWorld(true);
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    gltf.scene.traverse((child) => {
      if (!child.isMesh) return;
      const geom = child.geometry.clone();
      geom.applyMatrix4(child.matrixWorld);

      const srcMat = Array.isArray(child.material) ? child.material[0] : child.material;
      const matName = srcMat?.name || child.name || '';
      const isFoliage = opts.forceFoliage || /leaf|leaves|grass|flower/i.test(matName);

      const mat = srcMat ? srcMat.clone() : new THREE.MeshStandardMaterial({ color: 0xffffff });
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.anisotropy = Math.min(4, this.maxAniso);
        mat.map.needsUpdate = true;
      }

      if (isFoliage) {
        mat.alphaTest = 0.5;
        mat.transparent = false;
        mat.depthWrite = true;
        mat.side = THREE.DoubleSide;
        mat.roughness = 0.82;
        mat.metalness = 0.0;
        this.wind.applyFoliageSway(
          mat,
          opts.swayAmp ?? 0.22,
          opts.swayHeightScale ?? 0.35,
          opts.swayStart ?? 0.4
        );
      } else {
        mat.side = THREE.DoubleSide;
        mat.roughness = 0.94;
        mat.metalness = 0.0;
      }

      const inst = new THREE.InstancedMesh(geom, mat, placements.length);
      inst.castShadow = isFoliage ? opts.castLeafShadow ?? true : !this.isMobile;
      inst.receiveShadow = true;

      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        pos.set(p.x, p.y, p.z);
        quat.setFromAxisAngle(yAxis, p.rotY);
        scl.set(p.s, p.sy ?? p.s, p.s);
        mat4.compose(pos, quat, scl);
        inst.setMatrixAt(i, mat4);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.worldGroup.add(inst);
    });
  }

  _buildNatureInstancing() {
    const sc = WORLD_CONFIG.scenery;
    const tc = WORLD_CONFIG.terrain;
    let seed = 2026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const TREE_FILES = [
      'MapleTree_1.gltf',
      'MapleTree_5.gltf',
      'BirchTree_1.gltf',
      'BirchTree_2.gltf',
      'BirchTree_3.gltf',
    ];

    // 1. Pre-compute deterministic tree placements strictly outside road/trail/plaza/lake corridors
    //    AND synchronously register upright cylinder trunk colliders!
    const treeCount = this.isMobile ? 165 : 240;
    const variantPlacements = TREE_FILES.map(() => []);
    let placed = 0;
    let guard = 0;
    while (placed < treeCount && guard < treeCount * 16) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 980;
      const z = tc.centerZ + (rand() - 0.5) * 980;
      if (this.openWorld.getClearanceFromCorridors(x, z) < 11.5) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      if (y > 46 || y < this.openWorld.water.waterLevel + 0.5) continue;

      const s = 0.95 + rand() * 0.72;
      const sy = s * (0.9 + rand() * 0.28);
      const rotY = rand() * Math.PI * 2;
      const vIdx = placed % TREE_FILES.length;
      variantPlacements[vIdx].push({ x, y: y - 0.14, z, rotY, s, sy });

      // Solid glancing cylinder trunk collider -> car cannot drive through tree trunks!
      this.physicsWorld.addStaticCylinder({
        position: { x, y: y + 2.2 * sy, z },
        radius: 0.34 * s,
        height: 4.8 * sy,
        material: 'barrier',
        surface: SURFACE_TYPES.BARRIER,
      });
      placed++;
    }

    // 2. Pre-compute real Grass_Small.gltf and Flower_1_Clump.gltf placements
    const grassCount = this.isMobile ? 260 : 420;
    const grassPlacements = [];
    guard = 0;
    while (grassPlacements.length < grassCount && guard < grassCount * 8) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 580;
      const z = tc.centerZ + (rand() - 0.5) * 580;
      if (this.openWorld.getClearanceFromCorridors(x, z) < 3.4) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      if (y > 26 || y < this.openWorld.water.waterLevel + 0.3) continue;
      const s = 1.25 + rand() * 1.15;
      grassPlacements.push({ x, y: y - 0.04, z, rotY: rand() * Math.PI * 2, s, sy: s * (0.8 + rand() * 0.5) });
    }

    const flowerCount = this.isMobile ? 110 : 180;
    const flowerPlacements = [];
    guard = 0;
    while (flowerPlacements.length < flowerCount && guard < flowerCount * 8) {
      guard++;
      const x = tc.centerX + (rand() - 0.5) * 540;
      const z = tc.centerZ + (rand() - 0.5) * 540;
      if (this.openWorld.getClearanceFromCorridors(x, z) < 3.8) continue;
      const y = this.openWorld.getTerrainHeight(x, z);
      if (y > 24 || y < this.openWorld.water.waterLevel + 0.35) continue;
      const s = 0.85 + rand() * 0.65;
      flowerPlacements.push({ x, y: y - 0.03, z, rotY: rand() * Math.PI * 2, s, sy: s });
    }

    // 3. Load real GLTF tree, grass & flower assets asynchronously and instance cleanly!
    const gltfLoader = new GLTFLoader();
    TREE_FILES.forEach((file, idx) => {
      this._loadCleanGltf(gltfLoader, file)
        .then((gltf) => {
          this._instanceGltfAsset(gltf, variantPlacements[idx], {
            swayAmp: 0.24,
            swayHeightScale: 0.2,
            swayStart: 1.8,
            castLeafShadow: true,
          });
        })
        .catch((err) => console.warn(`Could not load ${file}:`, err));
    });

    this._loadCleanGltf(gltfLoader, 'Grass_Small.gltf')
      .then((gltf) => {
        this._instanceGltfAsset(gltf, grassPlacements, {
          forceFoliage: true,
          swayAmp: 0.14,
          swayHeightScale: 2.0,
          swayStart: 0.03,
          castLeafShadow: false,
        });
      })
      .catch((err) => console.warn('Could not load Grass_Small.gltf:', err));

    this._loadCleanGltf(gltfLoader, 'Flower_1_Clump.gltf')
      .then((gltf) => {
        this._instanceGltfAsset(gltf, flowerPlacements, {
          forceFoliage: true,
          swayAmp: 0.16,
          swayHeightScale: 1.5,
          swayStart: 0.05,
          castLeafShadow: false,
        });
      })
      .catch((err) => console.warn('Could not load Flower_1_Clump.gltf:', err));

    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    // 4. Stratified Weathered Granite Boulders (with Rock PBR albedo + normal map!)
    const rockCount = this.isMobile ? Math.floor(sc.rockCount * 0.65) : sc.rockCount;
    const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
    const rp = rockGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i);
      const n = 0.86 + 0.24 * Math.sin(vx * 2.1 + vz * 1.7) * Math.cos(vy * 2.4 - vx * 1.1);
      rp.setXYZ(i, vx * n, vy * n, vz * n);
    }
    rockGeo.computeVertexNormals();
    const rockTex = this._rockTex || createRockTextures(this.maxAniso);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xa49e96,
      map: rockTex.map,
      normalMap: rockTex.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughness: 0.94,
      metalness: 0.02,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    rocks.castShadow = !this.isMobile;
    rocks.receiveShadow = true;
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
