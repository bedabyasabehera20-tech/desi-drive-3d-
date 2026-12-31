import * as THREE from 'three';

/**
 * Global wind physics controller driving vertex-shader sway on all instanced trees,
 * foliage crowns, bushes, grass tufts, and roadside cloth flags/banners.
 */
export class WindSystem {
  constructor() {
    this.uniforms = {
      uWindTime: { value: 0 },
      uWindDir: { value: new THREE.Vector2(0.84, 0.54).normalize() },
      uWindStrength: { value: 1.0 },
    };
  }

  update(dt) {
    this.uniforms.uWindTime.value += dt;
    // Natural gust modulation (slow sweeping gusts + gentle micro ripple)
    const t = this.uniforms.uWindTime.value;
    this.uniforms.uWindStrength.value =
      0.78 + 0.34 * Math.sin(t * 0.48) + 0.16 * Math.sin(t * 1.17 + 1.2);
  }

  /**
   * Inject gentle height-weighted vertex sway into a MeshStandardMaterial
   * (compatible with InstancedMesh!). Root stays grounded while upper canopy/tips sway.
   */
  applyFoliageSway(material, amplitude = 0.24, heightScale = 0.22, startHeight = 0.5) {
    const shared = this.uniforms;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = shared.uWindTime;
      shader.uniforms.uWindDir = shared.uWindDir;
      shader.uniforms.uWindStrength = shared.uWindStrength;
      shader.uniforms.uSwayAmp = { value: amplitude };
      shader.uniforms.uSwayHeightScale = { value: heightScale };
      shader.uniforms.uSwayStart = { value: startHeight };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;
           uniform vec2 uWindDir;
           uniform float uWindStrength;
           uniform float uSwayAmp;
           uniform float uSwayHeightScale;
           uniform float uSwayStart;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 windRef = position;
           #ifdef USE_INSTANCING
             float instSeed = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
           #else
             float instSeed = 0.0;
           #endif
           float hWeight = clamp((position.y - uSwayStart) * uSwayHeightScale, 0.0, 1.5);
           float gust = sin(uWindTime * 2.1 + instSeed + position.y * 0.4) * 0.65
                      + sin(uWindTime * 3.7 + instSeed * 1.9) * 0.35;
           float disp = gust * hWeight * uSwayAmp * uWindStrength;
           transformed.x += uWindDir.x * disp;
           transformed.z += uWindDir.y * disp;`
        );
    };
    material.customProgramCacheKey = () => `wind_foliage_${amplitude}_${startHeight}`;
    return material;
  }

  /**
   * Inject cloth flag / banner wave animation pinned at local X = 0 (flagpole edge).
   */
  applyClothWave(material, amplitude = 0.22) {
    const shared = this.uniforms;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = shared.uWindTime;
      shader.uniforms.uWindStrength = shared.uWindStrength;
      shader.uniforms.uFlagAmp = { value: amplitude };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;
           uniform float uWindStrength;
           uniform float uFlagAmp;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float edgeFactor = clamp(uv.x, 0.0, 1.0);
           float ripple = sin(uv.x * 8.5 - uWindTime * 5.2 + uv.y * 2.2) * 0.72
                        + sin(uv.x * 15.0 - uWindTime * 8.4) * 0.28;
           transformed.z += ripple * edgeFactor * uFlagAmp * uWindStrength;
           transformed.y += cos(uv.x * 6.0 - uWindTime * 4.5) * edgeFactor * 0.05 * uWindStrength;`
        );
    };
    material.customProgramCacheKey = () => `wind_cloth_${amplitude}`;
    return material;
  }
}
