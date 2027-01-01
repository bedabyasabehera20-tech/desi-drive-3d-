import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Lightweight subtle post-processing stack:
 *  - RenderPass -> UnrealBloomPass (high threshold golden glow around lamps/headlights/sun)
 *  - Custom Color Grading ShaderPass (warm golden highlights, deep cool shadows, crisp contrast)
 *  - OutputPass (applies ACESFilmicToneMapping + sRGB conversion)
 *
 * Automatically bypassed cleanly when Graphics mode is ECO/LOW for locked mobile FPS!
 */
export class PostFX {
  constructor(renderer, scene, camera, isMobile = false) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.isMobile = isMobile;
    this.enabled = true;

    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    // Use half-res bloom target on mobile for silky GPU fillrate!
    const bloomScale = isMobile ? 0.5 : 0.75;

    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * bloomScale)), Math.max(1, Math.floor(h * bloomScale))),
      0.2,  // subtle glow ONLY on emissive headlights/lamps
      0.35, // tight soft halo
      1.15  // threshold -> eliminates white glare on SUV rear/roof!
    );
    this.composer.addPass(this.bloomPass);

    // Subtle cinematic color grading pass (warm golden highlights, cool shadow tint, delicate vignette)
    const gradeShader = {
      uniforms: {
        tDiffuse: { value: null },
        uWarmth: { value: 0.08 },
        uContrast: { value: 1.07 },
        uVignette: { value: 0.16 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uWarmth;
        uniform float uContrast;
        uniform float uVignette;
        varying vec2 vUv;
        void main() {
          vec4 tex = texture2D(tDiffuse, vUv);
          vec3 col = tex.rgb;
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));

          // Warm golden sunlit highlights + deep cool shadows
          vec3 shadowTint = mix(vec3(0.95, 0.98, 1.04), vec3(1.0), smoothstep(0.0, 0.45, lum));
          vec3 highTint = mix(vec3(1.0), vec3(1.0 + uWarmth, 1.0 + uWarmth * 0.45, 1.0 - uWarmth * 0.55), smoothstep(0.35, 1.0, lum));
          col *= shadowTint * highTint;

          // Subtle crisp contrast around mid-gray
          col = (col - 0.5) * uContrast + 0.5;

          // Gentle cinematic edge vignette
          vec2 d = vUv - 0.5;
          float vig = 1.0 - dot(d, d) * uVignette;
          col *= clamp(vig, 0.75, 1.0);

          gl_FragColor = vec4(max(col, 0.0), tex.a);
        }
      `,
    };
    this.gradePass = new ShaderPass(gradeShader);
    this.composer.addPass(this.gradePass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  setEnabled(flag) {
    this.enabled = !!flag;
  }

  applyLightingPreset(preset) {
    this.bloomPass.strength = preset.bloomStrength;
    this.bloomPass.radius = 0.35;
    this.bloomPass.threshold = 1.15;
    this.gradePass.uniforms.uWarmth.value = preset.gradeWarmth;
    this.gradePass.uniforms.uContrast.value = preset.gradeContrast;
    this.renderer.toneMappingExposure = preset.exposure;
  }

  resize(width, height) {
    const dpr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, Math.max(1, height));
    const scale = this.isMobile ? 0.5 : 0.75;
    this.bloomPass.setSize(
      Math.max(1, Math.floor(width * scale * dpr)),
      Math.max(1, Math.floor(height * scale * dpr))
    );
  }

  render() {
    if (this.enabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
