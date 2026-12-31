/**
 * Centralized tunable physics parameters for Desi Drive 3D (Phase 2 Open World).
 */
export const DEFAULT_PHYSICS_CONFIG = {
  gravity: -9.81,
  fixedTimeStep: 1 / 60,
  maxSubSteps: 3,

  // Chassis geometry & mass (tuned for realistic dive, squat, roll & bounce)
  chassis: {
    mass: 1280,
    width: 1.84,
    height: 0.56,
    length: 4.28,
    visualYOffset: -0.02,
    linearDamping: 0.025,
    angularDamping: 0.24,
  },

  // 4-wheel RaycastVehicle layout (car faces +Z, +X is left, -X is right)
  wheels: {
    radius: 0.34,
    width: 0.24,
    frontZ: 1.38,
    rearZ: -1.34,
    trackHalfWidth: 0.84,
    connectionY: -0.06,
    // Slightly supple suspension so pitch/squat/roll and speed-breaker bounce feel alive
    suspensionStiffness: 35,
    suspensionRestLength: 0.37,
    dampingCompression: 2.5,
    dampingRelaxation: 3.4,
    maxSuspensionTravel: 0.32,
    maxSuspensionForce: 95000,
    rollInfluence: 0.19,
    // Progressive lateral grip (smooth controllable slide on DRIFT, never a 180° snap!)
    frontFrictionSlip: 3.25,
    rearFrictionSlip: 3.10,
    driftRearFrictionSlip: 1.92,
    customSlidingRotationalSpeed: -30,
  },

  // Anti-roll bars balance realistic body lean against roll-over safety
  antiRoll: {
    frontStiffness: 5100,
    rearStiffness: 4100,
  },

  // Speed-sensitive steering (smooth exponential attenuation)
  steering: {
    maxAngleLowSpeed: 0.50,
    maxAngleHighSpeed: 0.15,
    speedFalloffKmh: 105,
    steerRate: 4.6,
    returnRate: 6.2,
    wheelModeRate: 14.0,
  },

  // Drivetrain, progressive braking, and controllable handbrake drift
  drivetrain: {
    driveType: 'RWD_BIASED',
    frontTorqueSplit: 0.36,
    rearTorqueSplit: 0.64,
    peakEngineForce: 6800,
    reverseEngineForce: 3300,
    maxBrakeForce: 54,         // Progressive ABS-balanced braking (never dead-stops instantaneously!)
    brakeRampRate: 4.4,        // Brake builds smoothly over ~0.22s
    handbrakeForce: 58,        // Allows rear wheels to rotate slightly for silky power-slides
    driftBlendInRate: 3.6,     // Smooth drift entry (~0.28s)
    driftBlendOutRate: 2.9,    // Smooth recovery out of drift (~0.34s)
    driftYawDamping: 0.88,     // Gentle counter-damping prevents snap 180° spin-outs
    topSpeedKmh: 185,
    reverseMaxKmh: 40,
    aeroDragCoeff: 0.41,
    rollingResistance: 140,
    downforceCoeff: 2.2,
    engineBrakeForce: 200,
  },

  // Surface-dependent grip & rolling drag modifiers
  surfaces: {
    asphalt: { grip: 1.0, drag: 140, bump: 0.0 },
    plaza: { grip: 0.98, drag: 145, bump: 0.0 },
    speed_breaker: { grip: 0.94, drag: 165, bump: 0.0 },
    dirt: { grip: 0.76, drag: 280, bump: 1.0 },
    grass: { grip: 0.62, drag: 420, bump: 1.5 },
  },

  // Automatic 5-speed gearbox + Reverse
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
  suspensionRestLength: { min: 0.24, max: 0.50, step: 0.01, label: 'Ride Height' },
  maxAngleLowSpeed: { min: 0.32, max: 0.65, step: 0.01, label: 'Steering Angle' },
  gripMultiplier: { min: 0.60, max: 1.35, step: 0.05, label: 'Tire Grip' },
};
