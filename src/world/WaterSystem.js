import * as THREE from 'three';

/**
 * Custom GLSL Water Shader with:
 *  - Animated multi-directional ripples & surface wave normals
 *  - Fresnel sky / horizon / sun-moon specular reflections (auto-tracks Golden/Day/Night!)
 *  - Crisp animated shoreline foam computed from baked vertex depth (zero depth-pass cost!)
 *  - Smooth shallow turquoise-emerald -> deeper teal-sapphire absorption
 */
export class WaterSystem {
  constructor(openWorldData) {
    this.openWorld = openWorldData;
    this.waterConfig = openWorldData.water;
    this.mesh = null;
    this.material = null;
  }

  build(scene) {
    const wc = this.waterConfig;
    const width = wc.lakeRadiusX * 2.55;
    const depth = wc.lakeRadiusZ * 2.4;
    const segX = 48;
    const segZ = 64;

    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    geo.translate(wc.lakeCenterX, wc.waterLevel, wc.lakeCenterZ);

    // Precompute water depth at each vertex for blazing-fast mobile shoreline foam & tint
    const pos = geo.attributes.position;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      const bedY = this.openWorld.getTerrainHeight(wx, wz);
      depths[i] = Math.max(-0.4, wc.waterLevel - bedY);
    }
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uShallowColor: { value: new THREE.Color(0x3ba89f) },
        uDeepColor: { value: new THREE.Color(0x134e6f) },
        uSkyColor: { value: new THREE.Color(0xf2b57e) },
        uSunDir: { value: new THREE.Vector3(-0.62, 0.34, 0.71).normalize() },
        uSunColor: { value: new THREE.Color(0xffd296) },
        uFogColor: { value: new THREE.Color(0xdcb08e) },
        uFogNear: { value: 155 },
        uFogFar: { value: 820 },
      },
      vertexShader: `
        attribute float aDepth;
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vWaveH;

        void main() {
          vec3 p = position;
          float shoreDamp = smoothstep(-0.05, 0.45, aDepth);
          float w1 = sin(p.x * 0.19 + uTime * 1.6) * cos(p.z * 0.15 + uTime * 1.2);
          float w2 = sin(p.x * 0.37 - p.z * 0.29 + uTime * 2.4) * 0.45;
          float wave = (w1 + w2) * 0.065 * shoreDamp;
          p.y += wave;
          vWaveH = wave;
          vDepth = aDepth;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uSkyColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;

        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vWaveH;

        void main() {
          if (vDepth < -0.04) discard;

          vec2 uv = vWorldPos.xz;
          // Perturbed analytical wave normal
          float nx = cos(uv.x * 0.42 + uTime * 2.1) * 0.08 + sin(uv.y * 0.65 - uTime * 2.6) * 0.05;
          float nz = sin(uv.y * 0.38 + uTime * 1.8) * 0.08 + cos(uv.x * 0.58 + uTime * 2.3) * 0.05;
          vec3 N = normalize(vec3(nx, 1.0, nz));
          vec3 V = normalize(cameraPosition - vWorldPos);

          // Schlick Fresnel sky reflection
          float ndotv = max(dot(N, V), 0.0);
          float fresnel = 0.06 + 0.94 * pow(1.0 - ndotv, 4.0);

          // Depth absorption color
          float depthT = clamp(vDepth / 1.25, 0.0, 1.0);
          vec3 waterBase = mix(uShallowColor, uDeepColor, depthT);

          // Glittering solar / lunar specular highlight
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.35;
          float broadGlint = pow(max(dot(N, H), 0.0), 18.0) * 0.20;

          vec3 col = mix(waterBase, uSkyColor, clamp(fresnel * 0.72, 0.08, 0.76));
          col += uSunColor * (spec + broadGlint);

          // Animated shoreline lapping foam band
          float foamNoise = sin(uv.x * 1.3 + uTime * 2.8) * cos(uv.y * 1.1 - uTime * 2.2);
          float foamEdge = smoothstep(0.32 + foamNoise * 0.08, 0.02, vDepth);
          float crestFoam = smoothstep(0.055, 0.095, vWaveH) * 0.25;
          col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foamEdge * 0.68 + crestFoam, 0.0, 0.78));

          // Distance atmospheric fog matching scene
          float dist = length(cameraPosition - vWorldPos);
          float fogT = smoothstep(uFogNear, uFogFar, dist);
          col = mix(col, uFogColor, fogT);

          float alpha = clamp(0.46 + depthT * 0.44 + foamEdge * 0.28, 0.0, 0.92);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  applyLightingPreset(preset) {
    if (!this.material) return;
    const u = this.material.uniforms;
    u.uSkyColor.value.setHex(preset.horizonColor);
    u.uSunColor.value.setHex(preset.sunColor);
    u.uSunDir.value.set(...preset.sunDirection).normalize();
    u.uFogColor.value.setHex(preset.fogColor);
    u.uFogNear.value = preset.fogNear;
    u.uFogFar.value = preset.fogFar;
    if (preset.label === 'NIGHT') {
      u.uShallowColor.value.setHex(0x164459);
      u.uDeepColor.value.setHex(0x091e30);
    } else if (preset.label === 'GOLDEN') {
      u.uShallowColor.value.setHex(0x3a9992);
      u.uDeepColor.value.setHex(0x164666);
    } else {
      u.uShallowColor.value.setHex(0x41b7aa);
      u.uDeepColor.value.setHex(0x16597c);
    }
  }

  update(dt) {
    if (this.material) {
      this.material.uniforms.uTime.value += dt;
    }
  }
}
