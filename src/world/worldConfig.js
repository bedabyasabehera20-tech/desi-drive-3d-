/**
 * Single-source-of-truth configuration for Desi Drive 3D (Phase 3 Lifelike Open World).
 * Features: NH-44 loop, Desi Fuel Plaza & Dhaba, Village Bazaar, scenic Lake/River with
 * shallow drive-in shoreline + arched driveable Bridge, 3 dirt trails, and cliff guardrails.
 */
export const WORLD_CONFIG = {
  terrain: {
    centerX: 175,
    centerZ: 50,
    worldSize: 1600,
    gridRes: 128,
    roadClearanceBuffer: 25,
    valleyHalfRadius: 340,
    mountainStartRadius: 430,
    mountainMaxHeight: 155,
  },

  roadWidth: 14.0,
  laneOffset: 2.25,
  shoulderWidth: 2.4,
  barrierOffset: 7.55,
  barrierHeight: 0.78,

  roadSegments: 320,
  physicsSlabCount: 220,
  physicsSlabDepth: 1.6,
  physicsSlabOverlap: 0.35,

  // Guardrails ONLY on 2 scenic outer embankment curves — >85% wide open!
  cliffGuardrails: [
    { uStart: 0.215, uEnd: 0.275, side: -1, label: 'North Crest Outer Embankment' },
    { uStart: 0.745, uEnd: 0.805, side: -1, label: 'South Ridge Outer Embankment' },
  ],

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

  controlPoints: [
    [0, 0.0, 0],
    [0, 0.0, 105],
    [0, 0.3, 220],
    [35, 2.8, 325],
    [130, 6.2, 375],
    [245, 7.2, 360],
    [335, 4.6, 285],
    [360, 1.4, 175],
    [350, 0.2, 65],
    [345, 0.2, -55],
    [315, 2.4, -170],
    [235, 5.2, -255],
    [125, 4.2, -275],
    [32, 1.2, -210],
    [0, 0.0, -105],
  ],

  // Scenic Lake & Winding River right inside the sunlit valley (visible straight from highway!)
  water: {
    waterLevel: -0.35,      // Y surface elevation
    bedDepth: -1.60,        // Gentle wadeable max depth (~1.25m deep max!)
    lakeCenterX: 168,
    lakeCenterZ: 68,
    lakeRadiusX: 78,
    lakeRadiusZ: 122,
    // Shallow beach access channel extending toward west highway so players splash straight in!
    beachRampCenterX: 98,
    beachRampCenterZ: 22,
  },

  // Driveable Arched Concrete/Stone Bridge spanning straight across the lake at Z = 98
  // Connects west meadow bank (X=68) to east meadow bank (X=268)!
  bridge: {
    zCenter: 98,
    startX: 72,
    endX: 264,
    width: 10.2,
    deckHeight: 2.35,
    rampLength: 32,
  },

  // Branching dirt / village roads including the Lake Crossroad approach!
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
    {
      name: 'Lake Crossroad Approach',
      width: 8.6,
      points: [
        [5, 0.0, 98],
        [42, 0.0, 98],
        [72, 0.1, 98],
      ],
    },
    {
      name: 'Lake Crossroad East',
      width: 8.6,
      points: [
        [264, 0.2, 98],
        [305, 0.2, 98],
        [345, 0.2, 98],
      ],
    },
  ],

  // Roadside Petrol Pump & Rest Plaza + Dhaba ("DESI FUEL · 24/7")
  petrolPlaza: {
    name: 'DESI FUEL • 24/7',
    centerX: -32,
    centerZ: 56,
    elevation: 0.0,
    halfWidth: 25,
    halfLength: 34,
    fuelZone: {
      centerX: -27,
      centerZ: 56,
      halfWidth: 10,
      halfLength: 11,
    },
  },

  // Village Bazaar & Detailed Architectural Houses (East Village + West Trail + Lake overlook)
  villageBuildings: [
    { x: 472, z: -8, rot: Math.PI * 0.55, type: 'bazaar_shop', label: 'CHAI & SNACKS', color: 0xe8d0a9, awning: 0xd94826 },
    { x: 492, z: 42, rot: -Math.PI * 0.48, type: 'house', label: '', color: 0xdfbe9a, awning: 0x1c6e8c },
    { x: 500, z: 96, rot: -Math.PI * 0.52, type: 'bazaar_shop', label: 'AUTO REPAIR', color: 0xe4dcc8, awning: 0x1e6f4a },
    { x: 486, z: 152, rot: -Math.PI * 0.40, type: 'house', label: '', color: 0xd9a87c, awning: 0xc97b18 },
    { x: 454, z: 226, rot: Math.PI * 0.9, type: 'bazaar_shop', label: 'DESI BAZAAR', color: 0xebd7b8, awning: 0x9b2c2c },
    { x: -178, z: 14, rot: 0.25, type: 'house', label: '', color: 0xe5d4b7, awning: 0x2a6f97 },
    { x: -168, z: -68, rot: 0.65, type: 'bazaar_shop', label: 'HIGHWAY CHAI', color: 0xead4ae, awning: 0xd95f18 },
  ],

  // Roadside cloth flag banners (animated with global wind vertex shader!)
  flags: [
    { x: -10, z: 25, color: 0xe85a2a },
    { x: -10, z: 87, color: 0xf5be19 },
    { x: 64, z: 90, color: 0x1d70b8 },
    { x: 274, z: 90, color: 0xe85a2a },
    { x: 455, z: 36, color: 0xf5be19 },
    { x: 468, z: 118, color: 0x289944 },
  ],

  spawn: {
    u: 0.982,
    laneOffset: 2.25,
    elevationClearance: 0.72,
  },

  scenery: {
    treeCount: 270,
    bushCount: 240,
    grassTuftCount: 520,
    rockCount: 150,
    lampSpacingMeters: 56,
  },

  // Dynamic Time-of-Day lighting presets (Golden Evening default!)
  lightingModes: {
    evening: {
      label: 'GOLDEN',
      horizonColor: 0xf2b57e,
      zenithColor: 0x2d5b9e,
      fogColor: 0xdcb08e,
      fogNear: 155,
      fogFar: 820,
      sunDirection: [-0.62, 0.34, 0.71],
      sunColor: 0xffb86c,
      sunIntensity: 2.65,
      hemiSkyColor: 0x8ea9e6,
      hemiGroundColor: 0x6e4e34,
      hemiIntensity: 0.78,
      envIntensity: 0.56,
      emissiveBoost: 0.95,
      headlightsOn: true,
      bloomStrength: 0.06,
      gradeWarmth: 0.06,
      gradeContrast: 1.08,
      exposure: 1.02,
      starAlpha: 0.0,
    },
    day: {
      label: 'DAY',
      horizonColor: 0xd8e8f5,
      zenithColor: 0x3b80cf,
      fogColor: 0xd2e3f2,
      fogNear: 185,
      fogFar: 880,
      sunDirection: [0.46, 0.62, 0.63],
      sunColor: 0xfff3dc,
      sunIntensity: 2.3,
      hemiSkyColor: 0xaad2ff,
      hemiGroundColor: 0x867a52,
      hemiIntensity: 0.90,
      envIntensity: 0.65,
      emissiveBoost: 0.12,
      headlightsOn: false,
      bloomStrength: 0.08,
      gradeWarmth: 0.02,
      gradeContrast: 1.04,
      exposure: 1.04,
      starAlpha: 0.0,
    },
    night: {
      label: 'NIGHT',
      horizonColor: 0x2c426b,
      zenithColor: 0x0f1c38,
      fogColor: 0x23365a,
      fogNear: 120,
      fogFar: 680,
      sunDirection: [0.42, 0.58, -0.68],
      sunColor: 0xb4d0fa,
      sunIntensity: 1.55,
      hemiSkyColor: 0x678ad1,
      hemiGroundColor: 0x3b4456,
      hemiIntensity: 1.38,
      envIntensity: 0.78,
      emissiveBoost: 1.85,
      headlightsOn: true,
      bloomStrength: 0.30,
      gradeWarmth: -0.04,
      gradeContrast: 1.06,
      exposure: 1.22,
      starAlpha: 1.0,
    },
  },
};

export const SURFACE_TYPES = {
  ASPHALT: 'asphalt',
  PLAZA: 'plaza',
  BRIDGE: 'bridge',
  DIRT: 'dirt',
  GRASS: 'grass',
  WATER: 'water',
  SHOULDER: 'shoulder',
  SPEED_BREAKER: 'speed_breaker',
  BARRIER: 'barrier',
};
