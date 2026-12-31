/**
 * Centralized tunable physics parameters for Desi Drive 3D (Phase 3 Realism).
 *
 * Anti-flip & Off-road stability engineering:
 *  - Physics chassis collision Box is offset UP (+0.18m) above the body's origin (CoM),
 *    giving ~0.50m smooth underbody belly clearance over grass hills & riverbanks
 *    while lowering the Center of Mass for planted, flip-resistant rally stability!
 */
export const DEFAULT_PHYSICS_CONFIG = {
  gravity: -9.81,
  fixedTimeStep: 1 / 60,
  maxSubSteps: 3,

  chassis: {
    mass: 1320,
    width: 1.84,
    height: 0.44,          // Slimmer hull box raised off the ground -> zero snagging!
    length: 4.24,
    shapeOffsetY: 0.18,    // Raises collision belly, LOWERS physical Center of Mass!
    visualYOffset: 0.08,   // Aligns sleek car body flush over tires & wheel wells
    linearDamping: 0.025,
    angularDamping: 0.28,
  },

  wheels: {
    radius: 0.34,
    width: 0.24,
    frontZ: 1.38,
    rearZ: -1.34,
    trackHalfWidth: 0.85,
    connectionY: 0.04,     // Matched to raised shape offset for natural stance
    suspensionStiffness: 36,
    suspensionRestLength: 0.39,
    dampingCompression: 2.8,
    dampingRelaxation: 3.8,
    maxSuspensionTravel: 0.34,
    maxSuspensionForce: 105000,
    rollInfluence: 0.14,   // Lowered roll torque dramatically resists high-speed flips
    frontFrictionSlip: 3.25,
    rearFrictionSlip: 3.12,
    driftRearFrictionSlip: 1.98,
    customSlidingRotationalSpeed: -30,
  },

  antiRoll: {
    frontStiffness: 5800,
    rearStiffness: 4600,
  },

  steering: {
    maxAngleLowSpeed: 0.50,
    maxAngleHighSpeed: 0.15,
    speedFalloffKmh: 105,
    steerRate: 4.6,
    returnRate: 6.2,
    wheelModeRate: 14.0,
  },

  drivetrain: {
    driveType: 'RWD_BIASED',
    frontTorqueSplit: 0.38,
    rearTorqueSplit: 0.62,
    peakEngineForce: 7200,
    reverseEngineForce: 3400,
    maxBrakeForce: 56,
    brakeRampRate: 4.4,
    handbrakeForce: 58,
    driftBlendInRate: 3.5,
    driftBlendOutRate: 2.9,
    driftYawDamping: 0.88,
    topSpeedKmh: 185,
    reverseMaxKmh: 40,
    aeroDragCoeff: 0.40,
    rollingResistance: 135,
    downforceCoeff: 2.4,
    engineBrakeForce: 195,
  },

  // Surface-dependent grip & rolling drag modifiers
  surfaces: {
    asphalt: { grip: 1.0, drag: 135, bump: 0.0 },
    plaza: { grip: 0.98, drag: 140, bump: 0.0 },
    bridge: { grip: 0.96, drag: 142, bump: 0.0 },
    speed_breaker: { grip: 0.94, drag: 160, bump: 0.0 },
    dirt: { grip: 0.78, drag: 250, bump: 0.75 },
    grass: { grip: 0.66, drag: 360, bump: 1.05 },
    water: { grip: 0.72, drag: 280, bump: 0.45 },
  },

  // Shallow water hydrodynamic tuning
  water: {
    dragFactor: 950,       // Hydrodynamic quadratic drag per (depth * v^2)
    buoyancyForce: 14500,  // Gentle upward lift & wave bobbing per meter depth
  },

  gearbox: {
    idleRpm: 850,
    redlineRpm: 6800,
    maxRpm: 7200,
    shiftDuration: 0.22,
    gearRatios: [0, 3.62, 2.28, 1.56, 1.16, 0.89],
    reverseRatio: 3.35,
    finalDrive: 3.85,
    upshiftSpeeds: [0, 34, 64, 98, 136, 999],
    downshiftSpeeds: [0, 0, 24, 50, 82, 118],
  },
};

export const TUNING_LIMITS = {
  suspensionStiffness: { min: 20, max: 75, step: 1, label: 'Suspension Stiffness' },
  dampingCompression: { min: 1.5, max: 6.5, step: 0.1, label: 'Damping' },
  suspensionRestLength: { min: 0.28, max: 0.52, step: 0.01, label: 'Ride Height' },
  maxAngleLowSpeed: { min: 0.32, max: 0.65, step: 0.01, label: 'Steering Angle' },
  gripMultiplier: { min: 0.60, max: 1.35, step: 0.05, label: 'Tire Grip' },
};
