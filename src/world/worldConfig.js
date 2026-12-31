/**
 * Single-source-of-truth configuration for the daytime NH-44 test highway loop.
 * Used by both visual Three.js builders and cannon-es static collision generators.
 */
export const WORLD_CONFIG = {
  // Highway cross-section (meters)
  roadWidth: 14.0,          // Total paved asphalt width (2 x 4.5m lanes + 2 x 2.5m shoulders)
  laneOffset: 2.25,         // Center of each driving lane from centerline (used by Traffic hook)
  shoulderWidth: 2.4,
  barrierOffset: 7.45,      // Guardrail distance from centerline (just outside asphalt edge)
  barrierHeight: 0.78,

  // Spline sampling resolution
  roadSegments: 320,        // Smooth visual ribbon subdivisions
  physicsSlabCount: 220,    // Overlapping thick oriented Box slabs for smooth hill transitions
  physicsSlabDepth: 1.6,    // Thickness downward so high-speed wheels never tunnel
  physicsSlabOverlap: 0.35, // Extra overlap along forward axis to seal concave seams

  // Two smooth cosine-profile speed breakers placed on straight sections
  speedBreakers: [
    {
      name: 'Breaker 1 — Main Straight',
      // Normalized position u in [0, 1) around closed loop
      u: 0.145,
      length: 4.4,    // along driving direction (gentle, punchy realistic hump)
      height: 0.17,   // peak height (m)
      slices: 10,     // smooth physics ramp prisms along hump
      warningAheadMeters: 42,
    },
    {
      name: 'Breaker 2 — Back Straight',
      u: 0.645,
      length: 4.4,
      height: 0.17,
      slices: 10,
      warningAheadMeters: 42,
    },
  ],

  // Closed daytime highway loop control points (X, Y elevation, Z)
  // Designed with two long straights, wide sweeping corners, and gentle rolling hills (< 5.5° grade)
  controlPoints: [
    [0, 0.0, 0],          // Start / Finish gantry straight (heading +Z)
    [0, 0.0, 105],        // Flat straight approaching Speed Breaker 1
    [0, 0.3, 220],        // Gentle rise entering north sweeping turn
    [35, 2.8, 325],
    [130, 6.2, 375],      // North crest overlooking the valley
    [245, 7.2, 360],
    [335, 4.6, 285],      // Smooth downhill sweep to east straight
    [360, 1.4, 175],
    [350, 0.2, 65],       // Back straight (flat for Speed Breaker 2)
    [345, 0.2, -55],
    [315, 2.4, -170],     // Gentle south climb
    [235, 5.2, -255],
    [125, 4.2, -275],     // Wide south sweeping curve
    [32, 1.2, -210],
    [0, 0.0, -105],       // Merging straight back into Start / Finish
  ],

  // Spawn placement right before Start gantry facing +Z through the arch
  spawn: {
    u: 0.982,
    laneOffset: 2.25,     // Indian left-hand lane (-2.25 offset)
    elevationClearance: 0.82,
  },

  // Scenery density (lightweight InstancedMesh)
  scenery: {
    treeCount: 190,
    pylonCount: 18,
    hillCount: 28,
    lampSpacingMeters: 48,
    delineatorSpacingMeters: 16,
    kmMarkerSpacingMeters: 150,
  },

  // Daytime atmospheric palette (HSL-harmonized sunlit Indian plateau)
  atmosphere: {
    horizonColor: 0xdcebf7,
    zenithColor: 0x4389d6,
    fogColor: 0xd6e6f4,
    fogNear: 120,
    fogFar: 640,
    sunDirection: [0.46, 0.62, 0.64],
    sunColor: 0xfff3dc,
    hemiSkyColor: 0xaad2ff,
    hemiGroundColor: 0x8f7e58,
  },
};

export const SURFACE_TYPES = {
  ASPHALT: 'asphalt',
  SHOULDER: 'shoulder',
  SPEED_BREAKER: 'speed_breaker',
  GRASS: 'grass',
  BARRIER: 'barrier',
};
