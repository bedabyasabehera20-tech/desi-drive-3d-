import * as CANNON from 'cannon-es';
import { DEFAULT_PHYSICS_CONFIG } from '../physics/physicsConfig.js';

/**
 * 4-wheel RaycastVehicle physics simulation with:
 *  - tunable suspension stiffness, damping, ride height, steering angle & grip
 *  - speed-sensitive steering attenuation (smooth falloff at highway speed)
 *  - front & rear anti-roll bar forces (prevents flipping on corners & speed breakers)
 *  - automatic 5-speed gearbox + Reverse with shift hysteresis & RPM simulation
 *  - rear handbrake drift (locks rear wheels + drops rear frictionSlip cleanly)
 *  - aerodynamic drag, rolling resistance, and speed-dependent downforce
 *
 * Right-handed convention (verified on cannon-es 0.20.0):
 *  - Car forward = +Z, up = +Y, left = +X, right = -X
 *  - Negative engineForce drives FORWARD (+Z); positive drives REVERSE (-Z)
 *  - Positive steeringValue turns LEFT (+X); negative turns RIGHT (-X)
 */
export class VehiclePhysics {
  constructor(physicsWorld, config = DEFAULT_PHYSICS_CONFIG) {
    this.physicsWorld = physicsWorld;
    // Deep clone tunable settings so live sliders & reset never mutate defaults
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

    // Lowered center of mass box gives planted, realistic cornering dive/squat/roll
    const chassisShape = new CANNON.Box(
      new CANNON.Vec3(chassis.width * 0.5, chassis.height * 0.5, chassis.length * 0.5)
    );
    this.chassisBody = new CANNON.Body({
      mass: chassis.mass,
      material: physicsWorld.materials.chassis,
      shape: chassisShape,
      linearDamping: chassis.linearDamping,
      angularDamping: chassis.angularDamping,
      allowSleep: false,
    });

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.chassisBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelOptions = {
      radius: wheels.radius,
      directionLocal: new CANNON.Vec3(0, -1, 0),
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

    // Wheel order: 0 = FL, 1 = FR, 2 = RL, 3 = RR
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

    // Drivetrain / steering runtime state
    this.steerAngleNorm = 0;        // -1 (left) to +1 (right)
    this.currentSteerRad = 0;
    this.gear = 1;                  // -1 = Reverse, 0 = Neutral, 1..5 = Forward
    this.rpm = this.config.gearbox.idleRpm;
    this.shiftTimer = 0;
    this.reverseHoldTimer = 0;
    this.speedKmh = 0;
    this.forwardSpeed = 0;          // signed m/s along car +Z
    this.lateralSpeed = 0;          // signed m/s along car +X
    this.isDrifting = false;
    this.isBraking = false;
    this.isReversing = false;
    this.suspensionImpact = 0;      // pulse emitted when hitting speed breakers
    this._prevSuspComp = [0, 0, 0, 0];

    // Pre-allocated scratch vectors (zero GC in physics loop)
    this._forwardWorld = new CANNON.Vec3();
    this._rightWorld = new CANNON.Vec3();
    this._upWorld = new CANNON.Vec3();
    this._localForward = new CANNON.Vec3(0, 0, 1);
    this._localLeft = new CANNON.Vec3(1, 0, 0);
    this._localUp = new CANNON.Vec3(0, 1, 0);
    this._tempForce = new CANNON.Vec3();
    this._tempPoint = new CANNON.Vec3();

    // Public read-only telemetry snapshot consumed by HUD, Audio, Camera, and SystemHooks
    this.telemetry = {
      speedKmh: 0,
      signedSpeedKmh: 0,
      rpm: this.config.gearbox.idleRpm,
      rpmRatio: 0,
      gear: 1,
      gearLabel: '1',
      throttle: 0,
      brake: 0,
      handbrake: false,
      steerNorm: 0,
      steerRad: 0,
      isDrifting: false,
      isBraking: false,
      isReversing: false,
      isShifting: false,
      lateralSlip: 0,
      groundedWheels: 4,
      suspensionImpact: 0,
    };
  }

  /**
   * Place car upright at a spawn transform (Three.js or cannon-es Vector3 / Quaternion).
   */
  setTransform(position, quaternion) {
    this.chassisBody.position.set(position.x, position.y, position.z);
    this.chassisBody.quaternion.set(
      quaternion.x,
      quaternion.y,
      quaternion.z,
      quaternion.w
    );
    this.chassisBody.velocity.setZero();
    this.chassisBody.angularVelocity.setZero();
    this.chassisBody.force.setZero();
    this.chassisBody.torque.setZero();

    this.steerAngleNorm = 0;
    this.currentSteerRad = 0;
    this.gear = 1;
    this.rpm = this.config.gearbox.idleRpm;
    this.shiftTimer = 0;
    this.reverseHoldTimer = 0;
    this.suspensionImpact = 0;

    for (let i = 0; i < 4; i++) {
      this.vehicle.applyEngineForce(0, i);
      this.vehicle.setBrake(0, i);
      this.vehicle.setSteeringValue(0, i);
      this._prevSuspComp[i] = 0;
    }
    this.vehicle.updateVehicle(this.config.fixedTimeStep);
  }

  /**
   * Apply a live tuning update from the HUD Tuning Drawer.
   */
  applyTuning(partial) {
    Object.assign(this.tuning, partial);
    // Keep rebound damping proportional whenever user tweaks compression damping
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

  /**
   * Fixed-timestep physics tick invoked before `world.step(fixedDt)`.
   * @param {number} dt fixed timestep (1/60)
   * @param {{throttle:number, brake:number, steer:number, handbrake:boolean, directSteer?:boolean}} input
   * @param {number} weatherGripMultiplier multiplier from Weather hook (1.0 = dry daytime)
   */
  update(dt, input, weatherGripMultiplier = 1.0) {
    const { chassis, wheels, steering, drivetrain, gearbox, antiRoll } = this.config;
    const body = this.chassisBody;

    // Basis vectors in world space
    body.quaternion.vmult(this._localForward, this._forwardWorld);
    body.quaternion.vmult(this._localLeft, this._rightWorld); // +X local = left
    body.quaternion.vmult(this._localUp, this._upWorld);

    // Velocity projections
    this.forwardSpeed = body.velocity.dot(this._forwardWorld);
    this.lateralSpeed = body.velocity.dot(this._rightWorld);
    const totalSpeedMs = Math.hypot(this.forwardSpeed, this.lateralSpeed);
    this.speedKmh = totalSpeedMs * 3.6;

    // --- 1. Speed-sensitive steering ---
    // Input steer: -1 = left, +1 = right.
    const steerInput = Math.max(-1, Math.min(1, input.steer));
    const rate = input.directSteer
      ? steering.wheelModeRate
      : Math.abs(steerInput) > Math.abs(this.steerAngleNorm)
        ? steering.steerRate
        : steering.returnRate;
    const alpha = Math.min(1, rate * dt);
    this.steerAngleNorm += (steerInput - this.steerAngleNorm) * alpha;
    if (Math.abs(steerInput) < 0.001 && Math.abs(this.steerAngleNorm) < 0.004) {
      this.steerAngleNorm = 0;
    }

    // Smooth falloff from low-speed nimble turn to high-speed calm highway stability
    const speedT = 1 - Math.exp(-this.speedKmh / steering.speedFalloffKmh);
    const maxAngle =
      this.tuning.maxAngleLowSpeed +
      (steering.maxAngleHighSpeed - this.tuning.maxAngleLowSpeed) * speedT;

    // Slight negative sign because +steeringValue turns toward +X (LEFT)
    this.currentSteerRad = -this.steerAngleNorm * maxAngle;
    this.vehicle.setSteeringValue(this.currentSteerRad, 0);
    this.vehicle.setSteeringValue(this.currentSteerRad, 1);

    // --- 2. Throttle / Brake / Reverse state machine ---
    let throttle = Math.max(0, Math.min(1, input.throttle));
    let brake = Math.max(0, Math.min(1, input.brake));
    const handbrake = !!input.handbrake;

    let engineForceTotal = 0;
    let frontBrake = 0;
    let rearBrake = 0;
    this.isBraking = false;
    this.isReversing = false;

    if (this.forwardSpeed > 1.2) {
      // Moving forward: brake pedal slows the car, throttle accelerates
      this.reverseHoldTimer = 0;
      if (this.gear < 1) this.gear = 1;
      if (brake > 0.05) {
        frontBrake = drivetrain.maxBrakeForce * 1.25 * brake;
        rearBrake = drivetrain.maxBrakeForce * 0.85 * brake;
        this.isBraking = true;
      }
      if (throttle > 0.01 && brake < 0.15) {
        engineForceTotal = this._computeForwardDriveForce(throttle, dt);
      } else if (throttle < 0.05 && brake < 0.05) {
        // Subtle natural engine braking on lift-off
        this._applyLongitudinalForce(-drivetrain.engineBrakeForce);
      }
    } else if (this.forwardSpeed < -0.8) {
      // Currently reversing: brake pedal continues reverse if held; throttle brakes forward
      if (brake > 0.05 && throttle < 0.05) {
        this.gear = -1;
        this.isReversing = true;
        if (this.speedKmh < drivetrain.reverseMaxKmh) {
          engineForceTotal = -drivetrain.reverseEngineForce * brake; // negative = reverse force below
        }
      } else if (throttle > 0.05) {
        frontBrake = drivetrain.maxBrakeForce * 1.2 * throttle;
        rearBrake = drivetrain.maxBrakeForce * 0.9 * throttle;
        this.isBraking = true;
        this.isReversing = true;
      }
    } else {
      // Near standstill: throttle goes forward (1st), holding brake shifts smoothly into Reverse
      if (throttle > 0.05) {
        this.reverseHoldTimer = 0;
        this.gear = 1;
        engineForceTotal = this._computeForwardDriveForce(throttle, dt);
      } else if (brake > 0.15) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.22 || this.gear === -1) {
          this.gear = -1;
          this.isReversing = true;
          engineForceTotal = -drivetrain.reverseEngineForce * brake;
        } else {
          frontBrake = drivetrain.maxBrakeForce * brake;
          rearBrake = drivetrain.maxBrakeForce * brake;
          this.isBraking = true;
        }
      } else {
        this.reverseHoldTimer = 0;
        if (this.gear === -1) this.gear = 1;
        // Soft parking hold when no pedals pressed so car doesn't creep on gentle hills
        frontBrake = 16;
        rearBrake = 16;
      }
    }

    // Handbrake locks rear wheels & trims engine torque slightly for controllable drifts
    if (handbrake) {
      rearBrake = Math.max(rearBrake, drivetrain.handbrakeForce);
      if (engineForceTotal > 0) engineForceTotal *= 0.45;
      this.isBraking = this.isBraking || Math.abs(this.forwardSpeed) > 1.0;
    }

    // Update automatic gearbox RPM & shift logic
    this._updateGearbox(dt, throttle, brake, handbrake);

    // Apply wheel forces (cannon-es: NEGATIVE force propels forward +Z!)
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

    // --- 3. Dynamic tire grip (handbrake drift + tuning + weather hook) ---
    const combinedGrip = this.tuning.gripMultiplier * weatherGripMultiplier;
    const frontSlip = wheels.frontFrictionSlip * combinedGrip;
    const speedDriftEase = this.speedKmh > 25 ? 1.0 : 0.72;
    const rearSlipTarget = handbrake
      ? wheels.driftRearFrictionSlip * combinedGrip * speedDriftEase
      : wheels.rearFrictionSlip * combinedGrip;

    this.vehicle.wheelInfos[0].frictionSlip = frontSlip;
    this.vehicle.wheelInfos[1].frictionSlip = frontSlip;
    this.vehicle.wheelInfos[2].frictionSlip +=
      (rearSlipTarget - this.vehicle.wheelInfos[2].frictionSlip) * Math.min(1, 14 * dt);
    this.vehicle.wheelInfos[3].frictionSlip = this.vehicle.wheelInfos[2].frictionSlip;

    // --- 4. Aerodynamic drag, rolling resistance & speed-dependent downforce ---
    const vSq = totalSpeedMs * totalSpeedMs;
    if (totalSpeedMs > 0.1) {
      const dragMag = drivetrain.aeroDragCoeff * vSq + drivetrain.rollingResistance;
      const invSpeed = 1 / totalSpeedMs;
      this._tempForce.set(
        -body.velocity.x * invSpeed * dragMag,
        -drivetrain.downforceCoeff * vSq,
        -body.velocity.z * invSpeed * dragMag
      );
      body.applyForce(this._tempForce);
    }

    // --- 5. Anti-roll bar + suspension impact detection (speed breakers!) ---
    this._applyAntiRoll(0, 1, antiRoll.frontStiffness);
    this._applyAntiRoll(2, 3, antiRoll.rearStiffness);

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
    if (maxSpike > 0.75) {
      this.suspensionImpact = Math.min(1, maxSpike / 2.2);
    } else {
      this.suspensionImpact = Math.max(0, this.suspensionImpact - dt * 5.5);
    }

    // Detect clean lateral slip / drift state
    const slipAngle =
      totalSpeedMs > 4.0 ? Math.abs(Math.atan2(this.lateralSpeed, Math.abs(this.forwardSpeed) + 0.5)) : 0;
    this.isDrifting =
      groundedWheels >= 2 &&
      totalSpeedMs > 5.2 &&
      (slipAngle > 0.16 || (handbrake && Math.abs(this.steerAngleNorm) > 0.18));

    // Gentle upright stabilization when airborne or extreme roll (> 60 deg)
    if (groundedWheels === 0) {
      body.angularVelocity.x *= 0.985;
      body.angularVelocity.z *= 0.985;
    }

    // Update telemetry snapshot
    const t = this.telemetry;
    t.speedKmh = Math.round(this.speedKmh);
    t.signedSpeedKmh = this.forwardSpeed * 3.6;
    t.rpm = Math.round(this.rpm);
    t.rpmRatio = Math.max(
      0,
      Math.min(1, (this.rpm - gearbox.idleRpm) / (gearbox.redlineRpm - gearbox.idleRpm))
    );
    t.gear = this.gear;
    t.gearLabel = this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : String(this.gear);
    t.throttle = throttle;
    t.brake = brake;
    t.handbrake = handbrake;
    t.steerNorm = this.steerAngleNorm;
    t.steerRad = this.currentSteerRad;
    t.isDrifting = this.isDrifting;
    t.isBraking = this.isBraking;
    t.isReversing = this.isReversing;
    t.isShifting = this.shiftTimer > 0;
    t.lateralSlip = slipAngle;
    t.groundedWheels = groundedWheels;
    t.suspensionImpact = this.suspensionImpact;
  }

  _computeForwardDriveForce(throttle, dt) {
    const { drivetrain, gearbox } = this.config;
    if (this.speedKmh >= drivetrain.topSpeedKmh) return 0;

    // Brief realistic torque cut during automatic upshift
    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      return drivetrain.peakEngineForce * 0.18 * throttle;
    }

    // Gear-ratio torque curve (snappy launch in 1st, long cruising pulls in 4th/5th)
    const g = Math.max(1, Math.min(5, this.gear));
    const ratioScale = [0, 1.0, 0.78, 0.60, 0.46, 0.36][g];
    // Torque curve peaks around 55-82% RPM and tapers gracefully at redline
    const normRpm = Math.max(0, Math.min(1.08, this.rpm / gearbox.redlineRpm));
    const torqueCurve = 0.72 + 0.38 * Math.sin(Math.min(1, normRpm) * Math.PI * 0.88);
    // Slight high-speed taper toward topSpeedKmh
    const topFade = 1 - Math.pow(Math.min(1, this.speedKmh / drivetrain.topSpeedKmh), 2.8);
    return drivetrain.peakEngineForce * ratioScale * torqueCurve * Math.max(0, topFade) * throttle;
  }

  _updateGearbox(dt, throttle, brake, handbrake) {
    const { gearbox, wheels } = this.config;
    const absSpeedKmh = Math.abs(this.forwardSpeed) * 3.6;

    if (this.gear === -1) {
      const wheelRpm = (Math.abs(this.forwardSpeed) / (2 * Math.PI * wheels.radius)) * 60;
      const targetRpm = Math.max(
        gearbox.idleRpm + brake * 900,
        wheelRpm * gearbox.reverseRatio * gearbox.finalDrive
      );
      this.rpm += (Math.min(gearbox.maxRpm, targetRpm) - this.rpm) * Math.min(1, 10 * dt);
      return;
    }

    // Predictable automatic upshift / downshift bands with hysteresis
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
    const targetRpm = Math.min(
      gearbox.maxRpm,
      Math.max(freeRev, coupledRpm + (handbrake && throttle > 0.2 ? 950 : 0))
    );
    const rpmLerp = targetRpm > this.rpm ? 9.5 : 6.2;
    this.rpm += (targetRpm - this.rpm) * Math.min(1, rpmLerp * dt);
  }

  _applyLongitudinalForce(mag) {
    this._tempForce.set(
      this._forwardWorld.x * mag,
      this._forwardWorld.y * mag,
      this._forwardWorld.z * mag
    );
    this.chassisBody.applyForce(this._tempForce);
  }

  _applyAntiRoll(leftIdx, rightIdx, stiffness) {
    const wl = this.vehicle.wheelInfos[leftIdx];
    const wr = this.vehicle.wheelInfos[rightIdx];
    let travelL = 1.0;
    let travelR = 1.0;
    if (wl.isInContact) {
      travelL = Math.max(0, Math.min(1, wl.suspensionLength / wl.suspensionRestLength));
    }
    if (wr.isInContact) {
      travelR = Math.max(0, Math.min(1, wr.suspensionLength / wr.suspensionRestLength));
    }
    const antiRollForce = (travelL - travelR) * stiffness;

    if (wl.isInContact) {
      this._tempForce.set(
        this._upWorld.x * -antiRollForce,
        this._upWorld.y * -antiRollForce,
        this._upWorld.z * -antiRollForce
      );
      this._tempPoint.copy(wl.chassisConnectionPointWorld).vsub(this.chassisBody.position);
      this.chassisBody.applyForce(this._tempForce, this._tempPoint);
    }
    if (wr.isInContact) {
      this._tempForce.set(
        this._upWorld.x * antiRollForce,
        this._upWorld.y * antiRollForce,
        this._upWorld.z * antiRollForce
      );
      this._tempPoint.copy(wr.chassisConnectionPointWorld).vsub(this.chassisBody.position);
      this.chassisBody.applyForce(this._tempForce, this._tempPoint);
    }
  }
}
