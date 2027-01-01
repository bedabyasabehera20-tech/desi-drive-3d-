import * as THREE from 'three';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { RoadSpline } from '../world/RoadSpline.js';
import { OpenWorldData } from '../world/OpenWorldData.js';
import { WindSystem } from '../world/WindSystem.js';
import { WorldBuilder } from '../world/WorldBuilder.js';
import { VehicleController } from '../vehicle/VehicleController.js';
import { ParticleSystem } from '../fx/ParticleSystem.js';
import { PostFX } from '../fx/PostFX.js';
import { InputManager } from '../controls/InputManager.js';
import { CameraController } from '../controls/CameraController.js';
import { EngineAudio } from '../ui/EngineAudio.js';
import { HUD } from '../ui/HUD.js';
import { SystemRegistry } from '../systems/SystemHooks.js';
import { WORLD_CONFIG } from '../world/worldConfig.js';

const LIGHTING_ORDER = ['evening', 'day', 'night'];

/**
 * Core Phase 3 orchestrator unifying physics, continuous open world, lake shader,
 * NPCs, wind shaders, driver interior, particle pools, UnrealBloomPass + Color Grading,
 * Day / Golden Evening / Night lighting toggle, and AUTO / HIGH / LOW graphics control.
 */
export class GameEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.isMobile =
      window.matchMedia('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      1300
    );

    this.systems = new SystemRegistry();
    this.physicsWorld = new PhysicsWorld(DEFAULT_PHYSICS_CONFIG);
    this.roadSpline = new RoadSpline(WORLD_CONFIG.controlPoints);
    this.openWorld = new OpenWorldData(this.roadSpline, WORLD_CONFIG);
    this.wind = new WindSystem();

    this.world = new WorldBuilder(
      this.scene,
      this.renderer,
      this.physicsWorld,
      this.roadSpline,
      this.openWorld,
      this.wind,
      this.isMobile
    );
    this.world.build();

    this.vehicle = new VehicleController(
      this.physicsWorld,
      this.scene,
      this.roadSpline,
      this.openWorld,
      WORLD_CONFIG,
      DEFAULT_PHYSICS_CONFIG
    );

    this.particles = new ParticleSystem(this.scene, this.wind, this.isMobile);
    this.postFX = new PostFX(this.renderer, this.scene, this.camera, this.isMobile);

    this.lightingIdx = 0; // default: Golden Late-Afternoon / Evening!
    this.activePreset = WORLD_CONFIG.lightingModes.evening;
    this.postFX.applyLightingPreset(this.activePreset);
    this.particles.applyLightingPreset(this.activePreset);

    this._applyQuality('auto');

    this.input = new InputManager();
    this.camCtrl = new CameraController(this.camera, this.openWorld);
    this.camCtrl.attachCanvas(this.canvas);
    this.audio = new EngineAudio();

    this.hud = new HUD(this.input, {
      onStart: () => this._startDriving(),
      onToggleCamera: () => this._toggleCamera(),
      onToggleMute: () => this.audio.toggleMute(),
      onReset: () => this._resetVehicle(),
      onFlipUpright: () => this._flipUpright(),
      onCycleLighting: () => this._cycleLighting(),
      onTuningChange: (partial) => this.vehicle.applyTuning(partial),
      onResetTuning: () => this._resetTuning(),
      onQualityChange: (mode) => this._applyQuality(mode),
    });
    this.hud.syncTuningUI(this.vehicle.physics.tuning);
    this.hud.syncLightingUI(this.activePreset.label);

    this.input.onToggleCamera = () => this._toggleCamera();
    this.input.onResetVehicle = () => this._resetVehicle();
    this.input.onFlipUpright = () => this._flipUpright();
    this.input.onCycleLighting = () => this._cycleLighting();
    this.input.onToggleSteeringMode = () => {
      this.input.toggleSteeringMode();
      this.hud.syncSteeringModeUI();
    };
    this.input.onToggleMute = () => {
      const muted = this.audio.toggleMute();
      this.hud.syncAudioUI(muted);
    };

    this.systemContext = {
      scene: this.scene,
      physicsWorld: this.physicsWorld,
      roadSpline: this.roadSpline,
      openWorld: this.openWorld,
      world: this.world,
      vehicle: this.vehicle,
      hud: this.hud,
      state: this.systems.state,
    };

    window.__DESI_DRIVE__ = {
      getTelemetry: () => ({ ...this.vehicle.getTelemetry() }),
      getPosition: () => ({
        x: +this.vehicle.getPosition().x.toFixed(2),
        y: +this.vehicle.getPosition().y.toFixed(2),
        z: +this.vehicle.getPosition().z.toFixed(2),
      }),
      getLightingMode: () => this.activePreset.label,
      getCameraMode: () => this.camCtrl.mode,
      getOrbitState: () => this.camCtrl.getOrbitState(),
      getSteeringMode: () => this.input.steeringMode,
      getDrawCalls: () => this.renderer.info.render.calls,
      getTriangles: () => this.renderer.info.render.triangles,
      getNPCCount: () => (this.world.npcSystem ? this.world.npcSystem.npcs.length : 0),
      isSUVLoaded: () => !!this.vehicle.mesh.suvLoaded,
    };

    this.drivingStarted = false;
    this._rafId = 0;
    this._lastTime = performance.now();

    this._onResize = this._onResize.bind(this);
    this._loop = this._loop.bind(this);
    window.addEventListener('resize', this._onResize);
    this._onResize();

    this.world.update(0, this.vehicle.getPosition());
    this.camCtrl.snap(this.vehicle);
  }

  start() {
    this._lastTime = performance.now();
    this._rafId = requestAnimationFrame(this._loop);
  }

  _startDriving() {
    this.drivingStarted = true;
    this.audio.unlock();
    this.camCtrl.setHeroMode(false);
    this.camCtrl.snap(this.vehicle);
    if (this.isMobile && screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  }

  _toggleCamera() {
    const mode = this.camCtrl.toggleMode();
    this.hud.syncCameraUI(mode);
  }

  _resetVehicle() {
    this.vehicle.resetToNearestRoad();
    this.particles.clear();
    this.camCtrl.snap(this.vehicle);
  }

  _flipUpright() {
    this.vehicle.flipUpright();
    this.camCtrl.snap(this.vehicle);
  }

  _cycleLighting() {
    this.lightingIdx = (this.lightingIdx + 1) % LIGHTING_ORDER.length;
    const mode = LIGHTING_ORDER[this.lightingIdx];
    this.activePreset = this.world.applyLightingMode(mode);
    this.postFX.applyLightingPreset(this.activePreset);
    this.particles.applyLightingPreset(this.activePreset);
    this.hud.syncLightingUI(this.activePreset.label);
  }

  _resetTuning() {
    const w = DEFAULT_PHYSICS_CONFIG.wheels;
    const defaults = {
      suspensionStiffness: w.suspensionStiffness,
      dampingCompression: w.dampingCompression,
      dampingRelaxation: w.dampingRelaxation,
      suspensionRestLength: w.suspensionRestLength,
      maxAngleLowSpeed: DEFAULT_PHYSICS_CONFIG.steering.maxAngleLowSpeed,
      gripMultiplier: 1.0,
    };
    this.vehicle.applyTuning(defaults);
    this.hud.syncTuningUI(this.vehicle.physics.tuning);
  }

  _applyQuality(mode) {
    const dpr = window.devicePixelRatio || 1;
    let targetDpr;
    if (mode === 'eco' || mode === 'low') {
      targetDpr = 1.0;
      this.renderer.shadowMap.enabled = false;
      this.postFX.setEnabled(false);
      this.world.setGlowLightsEnabled(false);
    } else if (mode === 'high') {
      targetDpr = Math.min(dpr, 1.75);
      this.renderer.shadowMap.enabled = true;
      this.postFX.setEnabled(true);
      this.world.setGlowLightsEnabled(true);
    } else {
      // Crisp HD mobile & desktop sharpness capped cleanly at 1.75
      targetDpr = Math.min(dpr, 1.75);
      this.renderer.shadowMap.enabled = true;
      this.postFX.setEnabled(true);
      this.world.setGlowLightsEnabled(true);
    }
    this._targetDpr = targetDpr;
    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.postFX.resize(window.innerWidth, window.innerHeight);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this._targetDpr || Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(w, h, false);
    this.postFX.resize(w, h);
  }

  _loop(now) {
    this._rafId = requestAnimationFrame(this._loop);
    const rawDt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    const dt = Math.min(rawDt, 0.08);

    const inputState = this.drivingStarted
      ? this.input.sample(dt)
      : { throttle: 0, brake: 0, steer: 0, handbrake: false, directSteer: false };

    this.physicsWorld.step(dt, (fixedDt) => {
      this.vehicle.stepPhysics(fixedDt, inputState, this.systems.state.weather);
    });

    this.systems.update(dt, this.systemContext);
    this.vehicle.syncVisuals(dt, this.activePreset);
    this.world.update(dt, this.vehicle.getPosition());
    this.camCtrl.update(dt, this.vehicle);
    this.particles.update(dt, this.camera, this.vehicle);
    this.audio.update(this.vehicle.getTelemetry());
    this.hud.update(this.vehicle.getTelemetry(), rawDt, now);
    this.postFX.render();
  }

  dispose() {
    cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this.camCtrl.detachCanvas();
    this.input.dispose();
    this.renderer.dispose();
  }
}
