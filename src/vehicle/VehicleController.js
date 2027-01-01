import { VehiclePhysics } from './VehiclePhysics.js';
import { VehicleMesh } from './VehicleMesh.js';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';

export class VehicleController {
  constructor(physicsWorld, scene, roadSpline, openWorldData, worldConfig, config = DEFAULT_PHYSICS_CONFIG) {
    this.physics = new VehiclePhysics(physicsWorld, config, openWorldData, roadSpline);
    this.mesh = new VehicleMesh(scene, config);
    this.roadSpline = roadSpline;
    this.openWorld = openWorldData;
    this.worldConfig = worldConfig;
    this.spawnAtStart();
  }

  spawnAtStart() {
    const spawn = this.worldConfig.spawn;
    const frame = this.roadSpline.sample(spawn.u);
    frame.position.addScaledVector(frame.right, -spawn.laneOffset);
    frame.position.y += spawn.elevationClearance;
    this.physics.setTransform(frame.position, frame.quaternion);
    this.mesh.clearSkidMarks();
    this.mesh.sync(this.physics, 0, null);
  }

  resetToNearestRoad() {
    const pos = this.physics.chassisBody.position;
    const nearest = this.roadSpline.findNearest(pos.x, pos.z);
    const frame = this.roadSpline.sample(nearest.sample.u);
    frame.position.addScaledVector(frame.right, -this.worldConfig.spawn.laneOffset);
    frame.position.y += this.worldConfig.spawn.elevationClearance;
    this.physics.setTransform(frame.position, frame.quaternion);
    this.mesh.sync(this.physics, 0, null);
  }

  flipUpright() {
    this.physics.flipUpright();
    this.mesh.sync(this.physics, 0, null);
  }

  stepPhysics(fixedDt, inputState, weatherState) {
    const gripMul = weatherState ? weatherState.gripMultiplier : 1.0;
    this.physics.update(fixedDt, inputState, gripMul);
  }

  syncVisuals(frameDt, lightingPreset) {
    this.mesh.sync(this.physics, frameDt, lightingPreset);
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
