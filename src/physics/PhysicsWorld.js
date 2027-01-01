import * as CANNON from 'cannon-es';
import { DEFAULT_PHYSICS_CONFIG } from './physicsConfig.js';

/**
 * Wraps the cannon-es physics world with fixed-timestep accumulation,
 * tuned contact materials, and static highway/barrier collider builders.
 */
export class PhysicsWorld {
  constructor(config = DEFAULT_PHYSICS_CONFIG) {
    this.config = config;
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, config.gravity, 0),
    });

    // SAPBroadphase scales much better than NaiveBroadphase for a long highway loop
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.defaultContactMaterial.friction = 0.0;
    this.world.defaultContactMaterial.restitution = 0.05;
    this.world.solver.iterations = 8;

    // Shared surface materials
    this.materials = {
      road: new CANNON.Material('road'),
      barrier: new CANNON.Material('barrier'),
      chassis: new CANNON.Material('chassis'),
      wheel: new CANNON.Material('wheel'),
    };

    // Road-chassis contact (if car ever bottoms out on a speed breaker or rolls)
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.materials.chassis, this.materials.road, {
        friction: 0.35,
        restitution: 0.04,
      })
    );

    // Guardrail/obstacle contact: zero friction so the car scrapes & glances cleanly without dead-stopping
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.materials.chassis, this.materials.barrier, {
        friction: 0.0,
        restitution: 0.22,
        contactEquationStiffness: 1e6,
        contactEquationRelaxation: 4,
      })
    );

    // Wheel-road material (RaycastVehicle uses its own frictionSlip, this covers any fallback)
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.materials.wheel, this.materials.road, {
        friction: 0.5,
        restitution: 0.0,
        contactEquationStiffness: 1e6,
      })
    );

    // Fallback safety floor far below terrain (Box avoids cannon-es Plane raycast quirk)
    const safetyFloor = new CANNON.Body({
      mass: 0,
      material: this.materials.road,
      shape: new CANNON.Box(new CANNON.Vec3(2500, 1, 2500)),
      position: new CANNON.Vec3(0, -19, 0),
    });
    safetyFloor.userData = { surface: 'ground' };
    this.world.addBody(safetyFloor);

    this.staticBodies = [];
    this.accumulator = 0;
  }

  /**
   * Add a static oriented box collider aligned by a Three.js or cannon-es quaternion.
   */
  addStaticBox({
    position,
    quaternion,
    halfExtents,
    material = 'road',
    surface = 'asphalt',
  }) {
    const body = new CANNON.Body({
      mass: 0,
      material: this.materials[material] || this.materials.road,
      shape: new CANNON.Box(
        new CANNON.Vec3(halfExtents.x, halfExtents.y, halfExtents.z)
      ),
      position: new CANNON.Vec3(position.x, position.y, position.z),
      quaternion: new CANNON.Quaternion(
        quaternion.x,
        quaternion.y,
        quaternion.z,
        quaternion.w
      ),
    });
    body.userData = { surface };
    this.world.addBody(body);
    this.staticBodies.push(body);
    return body;
  }

  /**
   * Add a static upright cylinder collider (used for tree trunks so cars deflect cleanly).
   */
  addStaticCylinder({
    position,
    radius = 0.42,
    height = 5.0,
    material = 'barrier',
    surface = 'barrier',
  }) {
    const body = new CANNON.Body({
      mass: 0,
      material: this.materials[material] || this.materials.barrier,
      shape: new CANNON.Cylinder(radius, radius * 1.15, height, 6),
      position: new CANNON.Vec3(position.x, position.y, position.z),
    });
    body.userData = { surface };
    this.world.addBody(body);
    this.staticBodies.push(body);
    return body;
  }

  /**
   * Add a static collision body directly.
   */
  addBody(body) {
    this.world.addBody(body);
    return body;
  }

  /**
   * Fixed-timestep step with frame dt clamping to prevent mobile tab-switch spikes.
   * Calls optional `onSubStep(fixedDt)` before each physics tick so anti-roll & drivetrain
   * stay locked to the physics clock.
   */
  step(frameDt, onSubStep) {
    const clampedDt = Math.min(frameDt, 0.08);
    const fixedDt = this.config.fixedTimeStep;
    this.accumulator += clampedDt;

    let steps = 0;
    while (this.accumulator >= fixedDt && steps < this.config.maxSubSteps) {
      if (onSubStep) onSubStep(fixedDt);
      this.world.step(fixedDt);
      this.accumulator -= fixedDt;
      steps++;
    }

    // Drop excess leftover time if device temporarily stalled
    if (this.accumulator > fixedDt * 2) {
      this.accumulator = 0;
    }

    return steps;
  }

  /**
   * Dynamic surface hook for future Weather module.
   */
  setRoadFriction(multiplier) {
    const cm = this.world.getContactMaterial(
      this.materials.chassis,
      this.materials.road
    );
    if (cm) cm.friction = 0.35 * multiplier;
  }
}
