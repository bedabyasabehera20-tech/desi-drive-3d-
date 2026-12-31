/**
 * Single-source-of-truth configuration for the Desi Drive 3D open-world valley.
 * Powers visual terrain, CANNON.Heightfield, paved NH-44 loop, dirt village trails,
 * Petrol Pump / Rest Plaza, cliff guardrails, and future Phase 3 Traffic/Fuel hooks.
 */
export const WORLD_CONFIG = {
  // Continuous open-world heightmap dimensions (1.6 km x 1.6 km valley ringed by mountains)
  terrain: {
    centerX: 175,
    centerZ: 50,
    worldSize: 1600,
    gridRes: 128,             // 128x128 quads => elementSize = 12.5m (fast mobile Heightfield + rich peaks!)
    roadClearanceBuffer: 25,  // Guaranteed minimum flat/gentle clearance buffer from every road corridor
    valleyHalfRadius: 340,    // Inside this basin, rolling meadows & gentle hills invite free off-roading
    mountainStartRadius: 430, // Natural rocky ridges rise beyond this distance around the valley
    mountainMaxHeight: 155,
  },

  // Main paved NH-44 loop cross-section (meters)
  roadWidth: 14.0,            // 2 x 4.5m lanes + 2 x 2.5m shoulders
  laneOffset: 2.25,
  shoulderWidth: 2.4,
  barrierOffset: 7.55,
  barrierHeight: 0.78,

  // Spline sampling resolution
  roadSegments: 320,
  physicsSlabCount: 220,
  physicsSlabDepth: 1.6,
  physicsSlabOverlap: 0.35,

  // Guardrails ONLY on 2 scenic outer cliff/embankment curves — >85% of the highway is wide open!
  cliffGuardrails: [
    { uStart: 0.215, uEnd: 0.275, side: -1, label: 'North Crest Outer Embankment' },
    { uStart: 0.745, uEnd: 0.805, side: -1, label: 'South Ridge Outer Embankment' },
  ],

  // 2 smooth cosine-profile speed breakers on main & back straights
  speedBreakers: [
    {
      name: 'Breaker 1 — Main Straight',
      u: 0.145,
      length: 4.4,
      height: 0.17,
      slices: 10,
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

  // Closed paved NH-44 loop control points (X, Y elevation, Z)
  controlPoints: [
    [0, 0.0, 0],          // Start / Finish gantry straight (heading +Z)
    [0, 0.0, 105],        // Flat straight past Petrol Pump & approaching Breaker 1
    [0, 0.3, 220],        // Gentle rise entering north sweeping turn
    [35, 2.8, 325],
    [130, 6.2, 375],      // North crest overlooking the valley & hills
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

  // 3 branching dirt / village trails departing seamlessly from open highway exits
  dirtTrails: [
    {
      name: 'West Meadow Trail',
      width: 7.4,
      points: [
        [-4, 0.0, 108],
        [-38, 0.6, 130],
        [-95, 2.6, 118],
        [-152, 4.5, 42],
        [-145, 3.8, -58],
        [-92, 1.8, -142],
        [-30, 0.4, -155],
        [4, 0.3, -158],
      ],
    },
    {
      name: 'North Hill Viewpoint Loop',
      width: 6.8,
      points: [
        [120, 5.8, 370],
        [135, 8.2, 425],
        [185, 13.5, 468],
        [248, 12.2, 445],
        [268, 8.6, 392],
        [248, 7.1, 358],
      ],
    },
    {
      name: 'East Village Orchard Road',
      width: 7.2,
      points: [
        [348, 0.2, -52],
        [398, 0.8, -32],
        [458, 2.4, 24],
        [478, 3.5, 112],
        [442, 2.8, 198],
        [388, 1.6, 224],
        [356, 1.5, 212],
      ],
    },
  ],

  // Roadside Petrol Pump & Rest Plaza ("DESI FUEL · 24/7") off main straight (right/outer side = -X!)
  // Wide open drive-in entry & exit apron connected directly to NH-44 highway
  petrolPlaza: {
    name: 'DESI FUEL • 24/7',
    centerX: -30,
    centerZ: 56,
    elevation: 0.0,
    halfWidth: 23,      // X extent: -53 .. -7 (flush right next to road shoulder at -7m!)
    halfLength: 32,     // Z extent: +24 .. +88 (generous angled entry & exit ramps!)
    fuelZone: {
      centerX: -27,
      centerZ: 56,
      halfWidth: 10,
      halfLength: 11,
    },
  },

  // Stylized village huts along the East Village Orchard Road
  villageHuts: [
    { x: 472, z: -8, rot: 0.45, color: 0xe6cfa8 },
    { x: 498, z: 46, rot: -0.2, color: 0xd9a074 },
    { x: 504, z: 122, rot: 0.8, color: 0xe2d5be },
    { x: 462, z: 222, rot: -0.6, color: 0xd49a6a },
    { x: -176, z: 14, rot: 0.3, color: 0xe5d4b7 },
  ],

  // Spawn right before the Start/Finish gantry facing +Z straight past the Petrol Pump & Breaker 1
  spawn: {
    u: 0.982,
    laneOffset: 2.25,
    elevationClearance: 0.82,
  },

  // Scenery density (batched via InstancedMesh for locked 60 FPS on mobile)
  scenery: {
    treeCount: 280,
    rockCount: 150,
    lampSpacingMeters: 62,
  },

  // Daytime atmospheric sunlit Indian valley palette with smooth mountain haze
  atmosphere: {
    horizonColor: 0xd8e8f5,
    zenithColor: 0x3b80cf,
    fogColor: 0xd2e3f2,
    fogNear: 185,
    fogFar: 860,
    sunDirection: [0.46, 0.58, 0.66],
    sunColor: 0xfff2d8,
    hemiSkyColor: 0xaad2ff,
    hemiGroundColor: 0x867a52,
  },
};

export const SURFACE_TYPES = {
  ASPHALT: 'asphalt',
  PLAZA: 'plaza',
  DIRT: 'dirt',
  GRASS: 'grass',
  SHOULDER: 'shoulder',
  SPEED_BREAKER: 'speed_breaker',
  BARRIER: 'barrier',
};
