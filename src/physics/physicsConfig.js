/**
 * Centralized tunable physics parameters for Desi Drive 3D.
 * Every value can be live-adjusted via the in-game Tuning Drawer without restarting.
 */
export const DEFAULT_PHYSICS_CONFIG = {
  gravity: -9.81,
  fixedTimeStep: 1 / 60,
  maxSubSteps: 3,

  // Chassis geometry & mass (realistic compact sporty sedan / hatchback)
  chassis: {
    mass: 1280,
    width: 1.84,
    height: 0.56,
    length: 4.28,
    // Keep visual body tightly planted over the wheels (realistic sports sedan ride height)
    visualYOffset: -0.02,
    linearDamping: 0.03,
    angularDamping: 0.22,
  },

  // 4-wheel RaycastVehicle layout (car faces +Z, +X is left, -X is right)
  wheels: {
    radius: 0.34,
    width: 0.24,
    frontZ: 1.38,
    rearZ: -1.34,
    trackHalfWidth: 0.84,
    connectionY: -0.06,
    // Tunable suspension (live sliders map straight to these)
    suspensionStiffness: 42,
    suspensionRestLength: 0.36,
    dampingCompression: 3.1,
    dampingRelaxation: 4.2,
    maxSuspensionTravel: 0.28,
    maxSuspensionForce: 95000,
    rollInfluence: 0.14,
    // Base tire lateral grip (front & rear)
    frontFrictionSlip: 3.15,
    rearFrictionSlip: 2.95,
    driftRearFrictionSlip: 1.25,
    customSlidingRotationalSpeed: -30,
  },

  // Anti-roll bar stiffness (N/m equivalent) to eliminate unnatural rolling/flipping
  antiRoll: {
    frontStiffness: 6200,
    rearStiffness: 5100,
  },

  // Speed-sensitive steering (smooth exponential attenuation)
  steering: {
    maxAngleLowSpeed: 0.50,    // ~28.6° at parking / hairpin speed
    maxAngleHighSpeed: 0.14,   // ~8.0° at highway speed
    speedFalloffKmh: 105,      // speed where curve approaches high-speed limit
    steerRate: 4.8,            // input rise speed (rad-normalized/sec)
    returnRate: 6.4,           // auto-center return speed
    wheelModeRate: 14.0,       // direct feel for steering wheel drag
  },

  // Drivetrain, braking, and handbrake drift
  drivetrain: {
    driveType: 'RWD_BIASED',   // 35% front / 65% rear AWD-sport feel (super fun & controllable!)
    frontTorqueSplit: 0.35,
    rearTorqueSplit: 0.65,
    peakEngineForce: 6800,     // total peak wheel tractive force in 1st gear equivalent
    reverseEngineForce: 3200,
    maxBrakeForce: 92,         // RaycastVehicle brake per wheel (front gets 1.25x, rear 0.85x)
    handbrakeForce: 130,       // Rear wheel lock force on handbrake
    topSpeedKmh: 185,
    reverseMaxKmh: 38,
    aeroDragCoeff: 0.42,       // quadratic drag F = k * v^2
    rollingResistance: 145,    // N constant when rolling
    downforceCoeff: 2.1,       // N per (m/s)^2
    engineBrakeForce: 210,     // gentle lift-off deceleration
  },

  // Automatic 5-speed gearbox + Reverse
  gearbox: {
    idleRpm: 850,
    redlineRpm: 6800,
    maxRpm: 7200,
    upshiftRpm: 5950,
    downshiftRpm: 2550,
    shiftDuration: 0.22,       // brief torque cut during upshift
    gearRatios: [0, 3.62, 2.28, 1.56, 1.16, 0.89], // index 1..5
    reverseRatio: 3.35,
    finalDrive: 3.85,
    // Speed bands (km/h) for crisp predictable auto shifts on mobile
    upshiftSpeeds: [0, 34, 64, 98, 136, 999],
    downshiftSpeeds: [0, 0, 24, 50, 82, 118],
  },
};

/**
 * Runtime tuning parameter ranges exposed in the HUD Tuning Drawer.
 */
export const TUNING_LIMITS = {
  suspensionStiffness: { min: 20, max: 75, step: 1, label: 'Suspension Stiffness' },
  dampingCompression: { min: 1.5, max: 6.5, step: 0.1, label: 'Damping' },
  suspensionRestLength: { min: 0.22, max: 0.50, step: 0.01, label: 'Ride Height' },
  maxAngleLowSpeed: { min: 0.32, max: 0.65, step: 0.01, label: 'Steering Angle' },
  gripMultiplier: { min: 0.60, max: 1.35, step: 0.05, label: 'Tire Grip' },
};
