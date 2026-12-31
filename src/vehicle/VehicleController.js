import { VehiclePhysics } from './VehiclePhysics.js';
import { VehicleMesh } from './VehicleMesh.js';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';

/**
 * Facade joining VehiclePhysics, VehicleMesh, spawn/reset logic,
 * and clean hooks for CameraController, Audio, HUD, and SystemRegistry.
 */
export class VehicleController {
  constructor(physicsWorld, scene, roadSpline, worldConfig, config = DEFAULT_PHYSICS_CONFIG) {
    this.physics = new VehiclePhysics(physicsWorld, config);
    this.mesh = new VehicleMesh(scene, config);
    this.roadSpline = roadSpline;
    this.worldConfig = worldConfig;

    this.spawnAtStart();
  }

  spawnAtStart() {
    const spawn = this.worldConfig.spawn;
    const frame = this.roadSpline.sample(spawn.u);
    // Offset laterally into the Indian left-hand highway lane
    frame.position.addScaledVector(frame.right, -spawn.laneOffset);
    frame.position.y += spawn.elevationClearance;
    this.physics.setTransform(frame.position, frame.quaternion);
    this.mesh.clearSkidMarks();
    this.mesh.sync(this.physics, 0, false);
  }

  /**
   * Recover car upright onto the closest point along the highway loop.
   */
  resetToNearestRoad() {
    const pos = this.physics.chassisBody.position;
    const nearest = this.roadSpline.findNearest(pos.x, pos.z);
    const frame = this.roadSpline.sample(nearest.sample.u);
    frame.position.addScaledVector(frame.right, -this.worldConfig.spawn.laneOffset);
    frame.position.y += this.worldConfig.spawn.elevationClearance;
    this.physics.setTransform(frame.position, frame.quaternion);
    this.mesh.sync(this.physics, 0, false);
  }

  stepPhysics(fixedDt, inputState, weatherState) {
    const gripMul = weatherState ? weatherState.gripMultiplier : 1.0;
    this.physics.update(fixedDt, inputState, gripMul);
  }

  syncVisuals(frameDt, weatherState) {
    const lightsOn = weatherState ? weatherState.headlightsOn : false;
    this.mesh.sync(this.physics, frameDt, lightsOn);
  }

  applyTuning(partial) {
    this.physics.applyTuning(partial);
  }

  getTelemetry() {
    return this.physics.telemetry;
  }

  getPosition() {
    return this.mesh.root.position;
  }

  getQuaternion() {
    return this.mesh.root.quaternion;
  }
}
