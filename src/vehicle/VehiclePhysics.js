import * as CANNON from 'cannon-es';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';

/**
 * 4-wheel RaycastVehicle physics simulation (Phase 3 Stability + Water Physics):
 *  - Lowered Center of Mass via raised chassis collision Box offset (+0.18m) -> resists flipping
 *    and eliminates belly-snagging on grass hills, riverbanks, and trails!
 *  - Active anti-flip stabilizing torque + auto-recovery upright if flipped upside down
 *  - Auto wheel-unstick impulse if GAS/REV is held while speed is ~0 for > 0.75s
 *  - Shallow water hydrodynamic drag, buoyancy lift & gentle wave suspension bounce
 *  - Progressive controllable handbrake drift + glancing wall-scrape momentum preservation
 */
export class VehiclePhysics {
  constructor(physicsWorld, config = DEFAULT_PHYSICS_CONFIG, openWorldData = null, roadSpline = null) {
    this.physicsWorld = physicsWorld;
    this.openWorld = openWorldData;
    this.roadSpline = roadSpline;
    this.config = structuredClone(config);
    this.tuning = {
      suspensionStiffness: this.config.wheels.suspensionStiffness,
      dampingCompression: this.config.wheels.dampingCompression,
      dampingRelaxation: this.config.wheels.dampingRelaxation,
      suspensionRestLength: this.config.wheels.suspensionRestLength,
      maxAngleLowSpeed: this.config.steering.maxAngleLowSpeed,
      gripMultiplier: 1.0,
    };

    const { chassis, wheels } = this.config;
    const chassisShape = new CANNON.Box(
      new CANNON.Vec3(chassis.width * 0.5, chassis.height * 0.5, chassis.length * 0.5)
    );
    this.chassisBody = new CANNON.Body({
      mass: chassis.mass,
      material: physicsWorld.materials.chassis,
      linearDamping: chassis.linearDamping,
      angularDamping: chassis.angularDamping,
      allowSleep: false,
    });
    // Offset collision hull UP relative to body origin -> higher belly clearance + LOWER CoM!
    this.chassisBody.addShape(
      chassisShape,
      new CANNON.Vec3(0, chassis.shapeOffsetY || 0.18, 0)
    );

    // Low-friction glancing wall-scrape handler
    this._lastVelX = 0;
    this._lastVelZ = 0;
    this._lastScrapeTime = 0;
    this.chassisBody.addEventListener('collide', (e) => {
      const other = e.body;
      if (!other || !other.userData || other.userData.surface !== 'barrier') return;
      const now = performance.now();
      if (now - this._lastScrapeTime < 80) return;

      const preSpeed = Math.hypot(this._lastVelX, this._lastVelZ);
      if (preSpeed < 3.5) return;
      const contact = e.contact;
      const n = contact.ni;
      const sign = contact.bi === this.chassisBody ? 1 : -1;
      const nx = n.x * sign;
      const nz = n.z * sign;
      const nLen = Math.hypot(nx, nz);
      if (nLen < 0.2) return;
      const unx = nx / nLen;
      const unz = nz / nLen;
      const dotN = this._lastVelX * unx + this._lastVelZ * unz;
      if (Math.abs(dotN) / preSpeed < 0.78) {
        this._lastScrapeTime = now;
        const tx = this._lastVelX - dotN * unx;
        const tz = this._lastVelZ - dotN * unz;
        const bounce = Math.min(4.2, Math.max(1.2, Math.abs(dotN) * 0.35));
        this.chassisBody.velocity.x = tx * 0.90 + unx * bounce;
        this.chassisBody.velocity.z = tz * 0.90 + unz * bounce;
        this.chassisBody.angularVelocity.y *= 0.45;
      }
    });

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const rayDir = new CANNON.Vec3(0.00025, -1, 0.00025).unit();
    const wheelOptions = {
      radius: wheels.radius,
      directionLocal: rayDir,
      suspensionStiffness: wheels.suspensionStiffness,
      suspensionRestLength: wheels.suspensionRestLength,
      frictionSlip: wheels.frontFrictionSlip,
      dampingRelaxation: wheels.dampingRelaxation,
      dampingCompression: wheels.dampingCompression,
      maxSuspensionForce: wheels.maxSuspensionForce,
      rollInfluence: wheels.rollInfluence,
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      maxSuspensionTravel: wheels.maxSuspensionTravel,
      customSlidingRotationalSpeed: wheels.customSlidingRotationalSpeed,
      useCustomSlidingRotationalSpeed: true,
    };

    const wheelCoords = [
      [wheels.trackHalfWidth, wheels.connectionY, wheels.frontZ, true],
      [-wheels.trackHalfWidth, wheels.connectionY, wheels.frontZ, true],
      [wheels.trackHalfWidth, wheels.connectionY, wheels.rearZ, false],
      [-wheels.trackHalfWidth, wheels.connectionY, wheels.rearZ, false],
    ];
    for (const [x, y, z, isFrontWheel] of wheelCoords) {
      this.vehicle.addWheel({
        ...wheelOptions,
        chassisConnectionPointLocal: new CANNON.Vec3(x, y, z),
        isFrontWheel,
        frictionSlip: isFrontWheel ? wheels.frontFrictionSlip : wheels.rearFrictionSlip,
      });
    }
    this.vehicle.addToWorld(physicsWorld.world);

    this.steerAngleNorm = 0;
    this.currentSteerRad = 0;
    this.brakeBlend = 0;
    this.driftBlend = 0;
    this.gear = 1;
    this.rpm = this.config.gearbox.idleRpm;
    this.shiftTimer = 0;
    this.reverseHoldTimer = 0;
    this.stuckTimer = 0;
    this.flippedTimer = 0;
    this.waterTime = 0;
    this.waterDepth = 0;
    this.speedKmh = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.surface = 'asphalt';
    this.isDrifting = false;
    this.isBraking = false;
    this.isReversing = false;
    this.isFlipped = false;
    this.suspensionImpact = 0;
    this._prevSuspComp = [0, 0, 0, 0];

    this._forwardWorld = new CANNON.Vec3();
    this._rightWorld = new CANNON.Vec3();
    this._upWorld = new CANNON.Vec3();
    this._localForward = new CANNON.Vec3(0, 0, 1);
    this._localLeft = new CANNON.Vec3(1, 0, 0);
    this._localUp = new CANNON.Vec3(0, 1, 0);
    this._tempForce = new CANNON.Vec3();
    this._tempPoint = new CANNON.Vec3();

    this.telemetry = {
      speedKmh: 0,
      signedSpeedKmh: 0,
      rpm: this.config.gearbox.idleRpm,
      rpmRatio: 0,
      gear: 1,
      gearLabel: '1',
      throttle: 0,
      brake: 0,
      brakeBlend: 0,
      handbrake: false,
      steerNorm: 0,
      steerRad: 0,
      isDrifting: false,
      isBraking: false,
      isReversing: false,
      isShifting: false,
      isFlipped: false,
      isStuck: false,
      lateralSlip: 0,
      groundedWheels: 4,
      suspensionImpact: 0,
      surface: 'asphalt',
      isOffRoad: false,
      waterDepth: 0,
    };
  }

  setTransform(position, quaternion) {
    this.chassisBody.position.set(position.x, position.y, position.z);
    this.chassisBody.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    this.chassisBody.velocity.setZero();
    this.chassisBody.angularVelocity.setZero();
    this.chassisBody.force.setZero();
    this.chassisBody.torque.setZero();
    this.steerAngleNorm = 0;
    this.currentSteerRad = 0;
    this.brakeBlend = 0;
    this.driftBlend = 0;
    this.gear = 1;
    this.rpm = this.config.gearbox.idleRpm;
    this.shiftTimer = 0;
    this.reverseHoldTimer = 0;
    this.stuckTimer = 0;
    this.flippedTimer = 0;
    this.suspensionImpact = 0;
    this._lastVelX = 0;
    this._lastVelZ = 0;
    for (let i = 0; i < 4; i++) {
      this.vehicle.applyEngineForce(0, i);
      this.vehicle.setBrake(0, i);
      this.vehicle.setSteeringValue(0, i);
      const w = this.vehicle.wheelInfos[i];
      w.deltaRotation = 0;
      w.skidInfo = 1;
      w.sliding = false;
      this._prevSuspComp[i] = 0;
    }
    this.chassisBody.wakeUp();
    this.vehicle.updateVehicle(this.config.fixedTimeStep);
  }

  /**
   * FIX / Recovery button:
   *  - Lifts car +1.8m upward, resets quaternion completely flat/upright, zeroes all linear/angular velocity.
   *  - If flipped, stuck, or off-road at low speed / edge-trapped, nudges cleanly onto nearest highway road center!
   */
  flipUpright(forceNearestRoad = false) {
    const body = this.chassisBody;
    body.quaternion.vmult(this._localForward, this._forwardWorld);
    const totalSpeedMs = Math.hypot(body.velocity.x, body.velocity.y, body.velocity.z);
    const nearest = this.roadSpline
      ? this.roadSpline.findNearest(body.position.x, body.position.z)
      : null;
    const roadDist = nearest ? nearest.distance : 0;
    const nearEdgeOrOffRoad = roadDist > 6.2;
    const isTrapped =
      forceNearestRoad ||
      this.isFlipped ||
      this.stuckTimer > 0.25 ||
      (totalSpeedMs < 3.0 && nearEdgeOrOffRoad);

    const q = new CANNON.Quaternion();
    if (isTrapped && nearest) {
      const f = nearest.sample;
      const yaw = Math.atan2(f.forward.x, f.forward.z);
      q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
      this.setTransform({ x: f.position.x, y: f.position.y + 1.8, z: f.position.z }, q);
      return;
    }

    const yaw = Math.atan2(this._forwardWorld.x, this._forwardWorld.z);
    q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    const groundY = this.openWorld
      ? this.openWorld.getDrivableHeight(body.position.x, body.position.z)
      : body.position.y;
    const baseY = Math.max(body.position.y, groundY);
    const targetY = Math.min(groundY + 3.2, baseY + 1.8);
    this.setTransform({ x: body.position.x, y: targetY, z: body.position.z }, q);
  }

  applyTuning(partial) {
    Object.assign(this.tuning, partial);
    if (partial.dampingCompression !== undefined && partial.dampingRelaxation === undefined) {
      this.tuning.dampingRelaxation = +(partial.dampingCompression * 1.35).toFixed(2);
    }
    for (let i = 0; i < 4; i++) {
      const w = this.vehicle.wheelInfos[i];
      w.suspensionStiffness = this.tuning.suspensionStiffness;
      w.dampingCompression = this.tuning.dampingCompression;
      w.dampingRelaxation = this.tuning.dampingRelaxation;
      w.suspensionRestLength = this.tuning.suspensionRestLength;
    }
  }

  update(dt, input, weatherGripMultiplier = 1.0) {
    const { wheels, steering, drivetrain, antiRoll, surfaces, water } = this.config;
    const body = this.chassisBody;

    this._lastVelX = body.velocity.x;
    this._lastVelZ = body.velocity.z;

    body.quaternion.vmult(this._localForward, this._forwardWorld);
    body.quaternion.vmult(this._localLeft, this._rightWorld);
    body.quaternion.vmult(this._localUp, this._upWorld);

    this.forwardSpeed = body.velocity.dot(this._forwardWorld);
    this.lateralSpeed = body.velocity.dot(this._rightWorld);
    const totalSpeedMs = Math.hypot(this.forwardSpeed, this.lateralSpeed);
    this.speedKmh = totalSpeedMs * 3.6;

    // Live surface & water depth check
    this.waterDepth = this.openWorld
      ? this.openWorld.getWaterDepthAt(body.position.x, body.position.z, body.position.y)
      : 0;
    this.surface = this.openWorld
      ? this.openWorld.getSurfaceAt(body.position.x, body.position.z, body.position.y)
      : 'asphalt';
    const surfProps = surfaces[this.surface] || surfaces.asphalt;
    const isOffRoad = this.surface === 'dirt' || this.surface === 'grass' || this.surface === 'water';

    // --- 1. Flip detection, auto-recovery & anti-flip stabilizing torque ---
    this.isFlipped = this._upWorld.y < 0.25;
    if (this._upWorld.y < 0.15) {
      this.flippedTimer += dt;
      if (this.flippedTimer > 1.5) {
        this.flipUpright();
        return;
      }
    } else {
      this.flippedTimer = 0;
      // Active subtle upright assist when side tilt exceeds ~40° at speed
      if (this._upWorld.y < 0.76 && totalSpeedMs > 2.5) {
        const rightCross = new CANNON.Vec3();
        this._upWorld.cross(new CANNON.Vec3(0, 1, 0), rightCross);
        const k = (0.76 - this._upWorld.y) * 19500;
        body.torque.x += rightCross.x * k;
        body.torque.z += rightCross.z * k;
      }
    }

    // --- 2. Speed-sensitive steering ---
    const steerInput = Math.max(-1, Math.min(1, input.steer));
    const rate = input.directSteer
      ? steering.wheelModeRate
      : Math.abs(steerInput) > Math.abs(this.steerAngleNorm)
        ? steering.steerRate
        : steering.returnRate;
    this.steerAngleNorm += (steerInput - this.steerAngleNorm) * Math.min(1, rate * dt);
    if (Math.abs(steerInput) < 0.001 && Math.abs(this.steerAngleNorm) < 0.004) {
      this.steerAngleNorm = 0;
    }

    const speedT = 1 - Math.exp(-this.speedKmh / steering.speedFalloffKmh);
    const maxAngle =
      this.tuning.maxAngleLowSpeed +
      (steering.maxAngleHighSpeed - this.tuning.maxAngleLowSpeed) * speedT;
    this.currentSteerRad = -this.steerAngleNorm * maxAngle;
    this.vehicle.setSteeringValue(this.currentSteerRad, 0);
    this.vehicle.setSteeringValue(this.currentSteerRad, 1);

    // --- 3. Progressive Throttle / Brake / Reverse & Smooth Drift Blend ---
    const throttle = Math.max(0, Math.min(1, input.throttle));
    const brakeInput = Math.max(0, Math.min(1, input.brake));
    const handbrake = !!input.handbrake;

    const brakeRate = brakeInput > this.brakeBlend ? drivetrain.brakeRampRate : 9.0;
    this.brakeBlend += (brakeInput - this.brakeBlend) * Math.min(1, brakeRate * dt);
    const driftRate = handbrake ? drivetrain.driftBlendInRate : drivetrain.driftBlendOutRate;
    this.driftBlend += ((handbrake ? 1 : 0) - this.driftBlend) * Math.min(1, driftRate * dt);

    let engineForceTotal = 0;
    let frontBrake = 0;
    let rearBrake = 0;
    this.isBraking = false;
    this.isReversing = false;

    if (this.forwardSpeed > 1.2) {
      this.reverseHoldTimer = 0;
      if (this.gear < 1) this.gear = 1;
      if (brakeInput > 0.04) {
        const sScale = isOffRoad ? 0.8 : 1.0;
        frontBrake = drivetrain.maxBrakeForce * 1.2 * this.brakeBlend * sScale;
        rearBrake = drivetrain.maxBrakeForce * 0.8 * this.brakeBlend * sScale;
        this.isBraking = true;
      }
      if (throttle > 0.01 && brakeInput < 0.15) {
        engineForceTotal = this._computeForwardDriveForce(throttle, dt);
      } else if (throttle < 0.05 && brakeInput < 0.05) {
        this._applyLongitudinalForce(-drivetrain.engineBrakeForce);
      }
    } else if (this.forwardSpeed < -0.8) {
      if (brakeInput > 0.05 && throttle < 0.05) {
        this.gear = -1;
        this.isReversing = true;
        if (this.speedKmh < drivetrain.reverseMaxKmh) {
          engineForceTotal = -drivetrain.reverseEngineForce * brakeInput;
        }
      } else if (throttle > 0.05) {
        frontBrake = drivetrain.maxBrakeForce * 1.15 * throttle;
        rearBrake = drivetrain.maxBrakeForce * 0.85 * throttle;
        this.isBraking = true;
        this.isReversing = true;
      }
    } else {
      if (throttle > 0.05) {
        this.reverseHoldTimer = 0;
        this.gear = 1;
        engineForceTotal = this._computeForwardDriveForce(throttle, dt);
      } else if (brakeInput > 0.15) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.22 || this.gear === -1) {
          this.gear = -1;
          this.isReversing = true;
          engineForceTotal = -drivetrain.reverseEngineForce * brakeInput;
        } else {
          frontBrake = drivetrain.maxBrakeForce * this.brakeBlend;
          rearBrake = drivetrain.maxBrakeForce * this.brakeBlend;
          this.isBraking = true;
        }
      } else {
        this.reverseHoldTimer = 0;
        if (this.gear === -1) this.gear = 1;
        frontBrake = 14;
        rearBrake = 14;
      }
    }

    // Automatic unstick assist if player holds GAS/REV while stuck at ~0 km/h
    const tryingToMove = (throttle > 0.4 || brakeInput > 0.4) && !handbrake;
    if (tryingToMove && this.speedKmh < 2.2 && !this.isFlipped) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.75) {
        const pushDir = throttle > brakeInput ? 1 : -1;
        body.applyForce(
          new CANNON.Vec3(
            this._forwardWorld.x * pushDir * 6800,
            4200, // gentle lift breaks chassis free from any hill crease/lip
            this._forwardWorld.z * pushDir * 6800
          )
        );
      }
    } else {
      this.stuckTimer = 0;
    }

    if (this.driftBlend > 0.01) {
      rearBrake = Math.max(rearBrake, drivetrain.handbrakeForce * this.driftBlend);
      if (engineForceTotal > 0) engineForceTotal *= 1 - 0.35 * this.driftBlend;
      if (handbrake && totalSpeedMs > 1.2) this.isBraking = true;
    }

    this._updateGearbox(dt, throttle, brakeInput, handbrake);

    const frontShare = engineForceTotal * drivetrain.frontTorqueSplit;
    const rearShare = engineForceTotal * drivetrain.rearTorqueSplit;
    this.vehicle.applyEngineForce(-frontShare * 0.5, 0);
    this.vehicle.applyEngineForce(-frontShare * 0.5, 1);
    this.vehicle.applyEngineForce(-rearShare * 0.5, 2);
    this.vehicle.applyEngineForce(-rearShare * 0.5, 3);
    this.vehicle.setBrake(frontBrake, 0);
    this.vehicle.setBrake(frontBrake, 1);
    this.vehicle.setBrake(rearBrake, 2);
    this.vehicle.setBrake(rearBrake, 3);

    // --- 4. Surface grip + Aero + Shallow Water Hydrodynamics ---
    const combinedGrip = this.tuning.gripMultiplier * weatherGripMultiplier * surfProps.grip;
    const frontSlip = wheels.frontFrictionSlip * combinedGrip;
    const baseRearSlip = wheels.rearFrictionSlip * combinedGrip;
    const driftRearSlip = wheels.driftRearFrictionSlip * combinedGrip;
    const rearSlip = baseRearSlip + (driftRearSlip - baseRearSlip) * this.driftBlend;

    this.vehicle.wheelInfos[0].frictionSlip = frontSlip;
    this.vehicle.wheelInfos[1].frictionSlip = frontSlip;
    this.vehicle.wheelInfos[2].frictionSlip = rearSlip;
    this.vehicle.wheelInfos[3].frictionSlip = rearSlip;

    const vSq = totalSpeedMs * totalSpeedMs;
    if (totalSpeedMs > 0.1) {
      const dragMag = drivetrain.aeroDragCoeff * vSq + surfProps.drag;
      const invSpeed = 1 / totalSpeedMs;
      this._tempForce.set(
        -body.velocity.x * invSpeed * dragMag,
        -drivetrain.downforceCoeff * vSq,
        -body.velocity.z * invSpeed * dragMag
      );
      body.applyForce(this._tempForce);
    }

    // Hydrodynamic drag + gentle buoyancy & wave bob inside shallow river/lake water!
    if (this.waterDepth > 0.04) {
      this.waterTime += dt;
      const clampedDepth = Math.min(1.25, this.waterDepth);
      const hydroDrag = water.dragFactor * clampedDepth * totalSpeedMs * (1 + totalSpeedMs * 0.08);
      if (totalSpeedMs > 0.2) {
        const invS = 1 / totalSpeedMs;
        body.applyForce(
          new CANNON.Vec3(
            -body.velocity.x * invS * hydroDrag,
            0,
            -body.velocity.z * invS * hydroDrag
          )
        );
      }
      const waveBob = Math.sin(this.waterTime * 3.8 + body.position.x * 0.4) * 1400 * clampedDepth;
      const buoyancy = Math.max(0, water.buoyancyForce * (clampedDepth - 0.15) * 0.45 + waveBob);
      body.applyForce(new CANNON.Vec3(0, buoyancy, 0));
    } else if (isOffRoad && totalSpeedMs > 3.0) {
      const microBump =
        Math.sin(body.position.x * 1.4 + body.position.z * 1.1) *
        surfProps.bump *
        Math.min(1, totalSpeedMs / 18) *
        750;
      body.applyForce(new CANNON.Vec3(0, microBump, 0));
    }

    // --- 5. Slip angle & smooth yaw stabilization ---
    // (Stability handled physically by lowered CoM + tuned rollInfluence: 0.14;
    //  avoids stale chassisConnectionPointWorld torque feedback on Heightfield terrain!)

    let groundedWheels = 0;
    let maxSpike = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.vehicle.wheelInfos[i];
      if (w.isInContact) groundedWheels++;
      const comp = Math.max(0, w.suspensionRestLength - w.suspensionLength);
      const compRate = (comp - this._prevSuspComp[i]) / dt;
      if (compRate > maxSpike) maxSpike = compRate;
      this._prevSuspComp[i] = comp;
    }
    this.suspensionImpact =
      maxSpike > 0.65 ? Math.min(1, maxSpike / 2.0) : Math.max(0, this.suspensionImpact - dt * 5.0);

    const slipAngle =
      totalSpeedMs > 4.0
        ? Math.abs(Math.atan2(this.lateralSpeed, Math.abs(this.forwardSpeed) + 0.6))
        : 0;
    this.isDrifting =
      groundedWheels >= 2 &&
      totalSpeedMs > 5.0 &&
      (slipAngle > 0.15 || (this.driftBlend > 0.3 && Math.abs(this.steerAngleNorm) > 0.15));

    if (groundedWheels >= 2 && (this.driftBlend > 0.15 || slipAngle > 0.25)) {
      if (Math.abs(body.angularVelocity.y) > 1.6) {
        body.angularVelocity.y *= drivetrain.driftYawDamping;
      } else if (slipAngle > 0.42) {
        body.angularVelocity.y *= 0.94;
      }
    }

    if (groundedWheels === 0) {
      body.angularVelocity.x *= 0.97;
      body.angularVelocity.z *= 0.97;
    }

    const t = this.telemetry;
    t.speedKmh = Math.round(this.speedKmh);
    t.signedSpeedKmh = this.forwardSpeed * 3.6;
    t.rpm = Math.round(this.rpm);
    t.rpmRatio = Math.max(0, Math.min(1, (this.rpm - this.config.gearbox.idleRpm) / (this.config.gearbox.redlineRpm - this.config.gearbox.idleRpm)));
    t.gear = this.gear;
    t.gearLabel = this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : String(this.gear);
    t.throttle = throttle;
    t.brake = brakeInput;
    t.brakeBlend = this.brakeBlend;
    t.handbrake = handbrake;
    t.steerNorm = this.steerAngleNorm;
    t.steerRad = this.currentSteerRad;
    t.isDrifting = this.isDrifting;
    t.isBraking = this.isBraking;
    t.isReversing = this.isReversing;
    t.isShifting = this.shiftTimer > 0;
    t.isFlipped = this.isFlipped;
    t.isStuck = this.stuckTimer > 0.7;
    t.lateralSlip = slipAngle;
    t.groundedWheels = groundedWheels;
    t.suspensionImpact = this.suspensionImpact;
    t.surface = this.surface;
    t.isOffRoad = isOffRoad;
    t.waterDepth = this.waterDepth;
  }

  _computeForwardDriveForce(throttle, dt) {
    const { drivetrain, gearbox } = this.config;
    if (this.speedKmh >= drivetrain.topSpeedKmh) return 0;
    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      return drivetrain.peakEngineForce * 0.16 * throttle;
    }
    const g = Math.max(1, Math.min(5, this.gear));
    const ratioScale = [0, 1.0, 0.78, 0.60, 0.46, 0.36][g];
    const normRpm = Math.max(0, Math.min(1.08, this.rpm / gearbox.redlineRpm));
    const torqueCurve = 0.72 + 0.38 * Math.sin(Math.min(1, normRpm) * Math.PI * 0.88);
    const topFade = 1 - Math.pow(Math.min(1, this.speedKmh / drivetrain.topSpeedKmh), 2.8);
    return drivetrain.peakEngineForce * ratioScale * torqueCurve * Math.max(0, topFade) * throttle;
  }

  _updateGearbox(dt, throttle, brake, handbrake) {
    const { gearbox, wheels } = this.config;
    const absSpeedKmh = Math.abs(this.forwardSpeed) * 3.6;
    if (this.gear === -1) {
      const wheelRpm = (Math.abs(this.forwardSpeed) / (2 * Math.PI * wheels.radius)) * 60;
      const targetRpm = Math.max(gearbox.idleRpm + brake * 900, wheelRpm * gearbox.reverseRatio * gearbox.finalDrive);
      this.rpm += (Math.min(gearbox.maxRpm, targetRpm) - this.rpm) * Math.min(1, 10 * dt);
      return;
    }
    if (this.gear >= 1 && this.shiftTimer <= 0) {
      const upSpeed = gearbox.upshiftSpeeds[this.gear];
      const downSpeed = gearbox.downshiftSpeeds[this.gear];
      if (this.gear < 5 && absSpeedKmh > upSpeed && !handbrake) {
        this.gear++;
        this.shiftTimer = gearbox.shiftDuration;
      } else if (this.gear > 1 && absSpeedKmh < downSpeed) {
        this.gear--;
      }
    }
    const ratio = gearbox.gearRatios[Math.max(1, this.gear)] || gearbox.gearRatios[1];
    const wheelRpm = (Math.abs(this.forwardSpeed) / (2 * Math.PI * wheels.radius)) * 60;
    const coupledRpm = wheelRpm * ratio * gearbox.finalDrive;
    const freeRev = gearbox.idleRpm + throttle * 1650;
    const targetRpm = Math.min(gearbox.maxRpm, Math.max(freeRev, coupledRpm + (handbrake && throttle > 0.2 ? 950 : 0)));
    this.rpm += (targetRpm - this.rpm) * Math.min(1, (targetRpm > this.rpm ? 9.5 : 6.0) * dt);
  }

  _applyLongitudinalForce(mag) {
    this._tempForce.set(this._forwardWorld.x * mag, this._forwardWorld.y * mag, this._forwardWorld.z * mag);
    this.chassisBody.applyForce(this._tempForce);
  }

  _applyAntiRoll(leftIdx, rightIdx, stiffness) {
    const wl = this.vehicle.wheelInfos[leftIdx];
    const wr = this.vehicle.wheelInfos[rightIdx];
    const travelL = wl.isInContact ? Math.max(0, Math.min(1, wl.suspensionLength / wl.suspensionRestLength)) : 1.0;
    const travelR = wr.isInContact ? Math.max(0, Math.min(1, wr.suspensionLength / wr.suspensionRestLength)) : 1.0;
    const f = (travelL - travelR) * stiffness;
    // Correct anti-roll sign: when right compresses (travelR < travelL => f > 0),
    // push LEFT UP (+f) and RIGHT DOWN (-f) to keep the chassis level & flip-resistant!
    if (wl.isInContact) {
      this._tempForce.set(this._upWorld.x * f, this._upWorld.y * f, this._upWorld.z * f);
      this._tempPoint.copy(wl.chassisConnectionPointWorld).vsub(this.chassisBody.position);
      this.chassisBody.applyForce(this._tempForce, this._tempPoint);
    }
    if (wr.isInContact) {
      this._tempForce.set(-this._upWorld.x * f, -this._upWorld.y * f, -this._upWorld.z * f);
      this._tempPoint.copy(wr.chassisConnectionPointWorld).vsub(this.chassisBody.position);
      this.chassisBody.applyForce(this._tempForce, this._tempPoint);
    }
  }
}
