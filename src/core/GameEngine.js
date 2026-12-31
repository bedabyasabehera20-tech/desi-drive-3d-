import * as THREE from 'three';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { RoadSpline } from '../world/RoadSpline.js';
import { WorldBuilder } from '../world/WorldBuilder.js';
import { VehicleController } from '../vehicle/VehicleController.js';
import { InputManager } from '../controls/InputManager.js';
import { CameraController } from '../controls/CameraController.js';
import { EngineAudio } from '../ui/EngineAudio.js';
import { HUD } from '../ui/HUD.js';
import { SystemRegistry } from '../systems/SystemHooks.js';
import { WORLD_CONFIG } from '../world/worldConfig.js';

/**
 * Core game orchestrator connecting renderer, physics, world, vehicle,
 * input, cameras, Web Audio, HUD, and modular Phase 2+ system hooks.
 */
export class GameEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.isMobile =
      window.matchMedia('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    // 1. WebGLRenderer tuned for locked 60 FPS on Android Chrome
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this._applyQuality('auto');

    // 2. Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      1100
    );

    // 3. Modular Core Systems
    this.systems = new SystemRegistry();
    this.physicsWorld = new PhysicsWorld(DEFAULT_PHYSICS_CONFIG);
    this.roadSpline = new RoadSpline(WORLD_CONFIG.controlPoints);
    this.world = new WorldBuilder(
      this.scene,
      this.renderer,
      this.physicsWorld,
      this.roadSpline,
      this.isMobile
    );
    this.world.build();

    this.vehicle = new VehicleController(
      this.physicsWorld,
      this.scene,
      this.roadSpline,
      WORLD_CONFIG,
      DEFAULT_PHYSICS_CONFIG
    );

    this.input = new InputManager();
    this.camCtrl = new CameraController(this.camera, this.roadSpline);
    this.audio = new EngineAudio();

    this.hud = new HUD(this.input, {
      onStart: () => this._startDriving(),
      onToggleCamera: () => this._toggleCamera(),
      onToggleMute: () => this.audio.toggleMute(),
      onReset: () => this._resetVehicle(),
      onTuningChange: (partial) => this.vehicle.applyTuning(partial),
      onResetTuning: () => this._resetTuning(),
      onQualityChange: (mode) => this._applyQuality(mode),
    });
    this.hud.syncTuningUI(this.vehicle.physics.tuning);

    // Wire keyboard shortcuts
    this.input.onToggleCamera = () => this._toggleCamera();
    this.input.onResetVehicle = () => this._resetVehicle();
    this.input.onToggleSteeringMode = () => {
      this.input.toggleSteeringMode();
      this.hud.syncSteeringModeUI();
    };
    this.input.onToggleMute = () => {
      const muted = this.audio.toggleMute();
      this.hud.syncAudioUI(muted);
    };

    // Context exposed to future Phase 2+ Weather / Traffic / Fuel systems
    this.systemContext = {
      scene: this.scene,
      physicsWorld: this.physicsWorld,
      roadSpline: this.roadSpline,
      world: this.world,
      vehicle: this.vehicle,
      hud: this.hud,
      state: this.systems.state,
    };

    // Lightweight read-only debug handle for testing
    window.__DESI_DRIVE__ = {
      getTelemetry: () => ({ ...this.vehicle.getTelemetry() }),
      getPosition: () => ({
        x: +this.vehicle.getPosition().x.toFixed(2),
        y: +this.vehicle.getPosition().y.toFixed(2),
        z: +this.vehicle.getPosition().z.toFixed(2),
      }),
      getCameraMode: () => this.camCtrl.mode,
      getSteeringMode: () => this.input.steeringMode,
      getDrawCalls: () => this.renderer.info.render.calls,
      getTriangles: () => this.renderer.info.render.triangles,
      getRoadLength: () => Math.round(this.roadSpline.totalLength),
    };

    this.drivingStarted = false;
    this._rafId = 0;
    this._lastTime = performance.now();

    this._onResize = this._onResize.bind(this);
    this._loop = this._loop.bind(this);
    window.addEventListener('resize', this._onResize);
    this._onResize();

    // Prime camera and first sunlit shadow frame
    this.world.update(this.vehicle.getPosition());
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

    // Optional fullscreen hint on Android Chrome on user gesture (fails gracefully if disallowed)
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
    this.camCtrl.snap(this.vehicle);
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
    if (mode === 'eco') {
      targetDpr = 1.0;
      this.renderer.shadowMap.enabled = false;
    } else if (mode === 'high') {
      targetDpr = Math.min(dpr, 2.0);
      this.renderer.shadowMap.enabled = true;
    } else {
      targetDpr = Math.min(dpr, this.isMobile ? 1.45 : 1.75);
      this.renderer.shadowMap.enabled = true;
    }
    this.renderer.setPixelRatio(targetDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _loop(now) {
    this._rafId = requestAnimationFrame(this._loop);

    const rawDt = (now - this._lastTime) * 0.001;
    this._lastTime = now;
    const dt = Math.min(rawDt, 0.08);

    // 1. Sample unified touch/keyboard controls
    const inputState = this.drivingStarted
      ? this.input.sample(dt)
      : { throttle: 0, brake: 0, steer: 0, handbrake: false, directSteer: false };

    // 2. Step fixed-timestep cannon-es physics (1/60s accumulator)
    this.physicsWorld.step(dt, (fixedDt) => {
      this.vehicle.stepPhysics(fixedDt, inputState, this.systems.state.weather);
    });

    // 3. Update modular Phase 2+ hooks (Weather / Traffic / Fuel)
    this.systems.update(dt, this.systemContext);

    // 4. Sync Three.js car body, suspension wheels, lights, skid marks & texel-snapped sun shadow
    this.vehicle.syncVisuals(dt, this.systems.state.weather);
    this.world.update(this.vehicle.getPosition());

    // 5. Update active camera, Web Audio synth, and telemetry HUD
    this.camCtrl.update(dt, this.vehicle);
    this.audio.update(this.vehicle.getTelemetry());
    this.hud.update(this.vehicle.getTelemetry(), rawDt, now);

    // 6. Render frame
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this.input.dispose();
    this.renderer.dispose();
  }
}
