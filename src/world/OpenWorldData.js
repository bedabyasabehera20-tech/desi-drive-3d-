import * as THREE from 'three';
import { WORLD_CONFIG, SURFACE_TYPES } from './worldConfig.js';
import { TerrainNoise } from './TerrainNoise.js';

/**
 * Unified 1.6 km x 1.6 km open-world spatial database:
 *  - Multi-octave heightfield + scenic carved Lake/River basin with shallow drive-in beach
 *  - Strict 25m road-corridor flattening buffer -> zero mountain clipping
 *  - Driveable Bridge height & surface checks
 *  - Live getWaterDepthAt(x, z) for GLSL shoreline foam & vehicle hydrodynamic drag/splashes
 */
export class OpenWorldData {
  constructor(roadSpline, config = WORLD_CONFIG) {
    this.spline = roadSpline;
    this.config = config;
    this.noise = new TerrainNoise(442026);

    this.trails = config.dirtTrails.map((t) => {
      const pts = t.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
      const length = curve.getLength();
      const samples = [];
      const count = 64;
      for (let i = 0; i <= count; i++) {
        const u = i / count;
        const pos = curve.getPointAt(u);
        const tangent = curve.getTangentAt(u).normalize();
        const right = new THREE.Vector3()
          .crossVectors(tangent, new THREE.Vector3(0, 1, 0))
          .normalize();
        samples.push({ u, pos, tangent, right, left: right.clone().negate() });
      }
      return { name: t.name, width: t.width, curve, length, samples };
    });

    this.plaza = config.petrolPlaza;
    this.water = config.water;
    this.bridge = config.bridge;
  }

  getPlazaDistance(x, z) {
    const p = this.plaza;
    const dx = Math.max(0, Math.abs(x - p.centerX) - p.halfWidth);
    const dz = Math.max(0, Math.abs(z - p.centerZ) - p.halfLength);
    return Math.hypot(dx, dz);
  }

  /**
   * Normalized distance to the scenic organic Lake & River channel (< 1.0 = inside basin).
   */
  getLakeFactor(x, z) {
    const w = this.water;
    // Slight sinusoidal river bend so shoreline feels completely natural & scenic
    const bend = Math.sin((z - w.lakeCenterZ) * 0.016) * 20;
    const nx = (x - (w.lakeCenterX + bend)) / w.lakeRadiusX;
    const nz = (z - w.lakeCenterZ) / w.lakeRadiusZ;
    return Math.hypot(nx, nz);
  }

  /**
   * Distance to the arched driveable Bridge footprint (0 = on bridge deck).
   */
  isOnBridge(x, z) {
    const b = this.bridge;
    return (
      x >= b.startX - 4 &&
      x <= b.endX + 4 &&
      Math.abs(z - b.zCenter) <= b.width * 0.55
    );
  }

  /**
   * Exact arched bridge deck elevation at world X (matches visual & static Box ramp slabs).
   */
  getBridgeDeckHeight(x) {
    const b = this.bridge;
    const t = THREE.MathUtils.clamp((x - b.startX) / (b.endX - b.startX), 0, 1);
    return Math.sin(t * Math.PI) * b.deckHeight + 0.1;
  }

  findNearestTrail(x, z) {
    let bestDistSq = Infinity;
    let bestY = 0;
    let bestHalfW = 3.5;
    for (const trail of this.trails) {
      const samples = trail.samples;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const dx = x - s.pos.x;
        const dz = z - s.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestY = s.pos.y;
          bestHalfW = trail.width * 0.5;
        }
      }
    }
    return { distance: Math.sqrt(bestDistSq), y: bestY, halfWidth: bestHalfW };
  }

  getNaturalHeight(x, z) {
    const t = this.config.terrain;
    const dx = x - t.centerX;
    const dz = z - t.centerZ;
    const radial = Math.hypot(dx, dz);

    const meadow =
      this.noise.fbm(x * 0.0040, z * 0.0040, 4) * 6.5 +
      this.noise.fbm(x * 0.0095 + 19.3, z * 0.0095 - 7.1, 3) * 1.6;

    const foothillMask = THREE.MathUtils.smoothstep(radial, 260, 450);
    const foothills =
      (0.45 + 0.55 * this.noise.fbm(x * 0.0028 + 4.2, z * 0.0028 + 11.7, 3)) *
      foothillMask *
      20.0;

    const angle = Math.atan2(dz, dx);
    const passMod =
      0.72 +
      0.28 * Math.sin(angle * 3.0 + 0.6) +
      0.16 * Math.cos(angle * 5.0 - 1.1);
    const mtnRamp = THREE.MathUtils.smoothstep(
      radial,
      t.mountainStartRadius,
      t.worldSize * 0.49
    );
    const ridged = this.noise.ridged(x * 0.0028 + 3.1, z * 0.0028 - 8.4, 4);
    const detail = this.noise.fbm(x * 0.013, z * 0.013, 2) * 2.5;

    const mountains =
      Math.pow(mtnRamp, 1.35) * (0.28 + ridged * 0.92) * t.mountainMaxHeight * passMod +
      mtnRamp * detail;

    return meadow * 0.62 + foothills + mountains;
  }

  /**
   * Authoritative continuous heightfield elevation at (x, z) including:
   *  - carved gentle shallow lake basin (wadeable depth <= 1.25m!)
   *  - strict 25m road/trail/plaza flattening buffer
   */
  getTerrainHeight(x, z) {
    const buffer = this.config.terrain.roadClearanceBuffer;
    let y = this.getNaturalHeight(x, z);

    // 1. Gently carve the scenic central Lake & River basin
    const lakeF = this.getLakeFactor(x, z);
    if (lakeF < 1.35) {
      const bankT = THREE.MathUtils.smoothstep(lakeF, 0.48, 1.26);
      const bedY = this.water.bedDepth + this.noise.fbm(x * 0.025, z * 0.025, 2) * 0.22;
      y = THREE.MathUtils.lerp(bedY, y, bankT);
    }

    // 2. Paved NH-44 highway loop flattening (flush beveled transition -> zero snag ledge!)
    const roadNear = this.spline.findNearest(x, z);
    const roadHalfW = this.config.roadWidth * 0.5;
    const roadFlatEdge = roadHalfW + 4.8;
    const roadClearEnd = roadHalfW + buffer;
    if (roadNear.distance < roadClearEnd) {
      const shoulderBlend = THREE.MathUtils.smoothstep(roadNear.distance, roadHalfW + 0.35, roadHalfW + 2.4);
      const targetRoadY = THREE.MathUtils.lerp(
        roadNear.sample.position.y - 0.08,
        roadNear.sample.position.y - 0.015,
        shoulderBlend
      );
      const t = THREE.MathUtils.smoothstep(roadNear.distance, roadFlatEdge, roadClearEnd);
      y = THREE.MathUtils.lerp(targetRoadY, y, t);
    }

    // 3. Branching dirt trails (outside the carved lake bridge span!)
    const trailNear = this.findNearestTrail(x, z);
    const trailFlatEdge = trailNear.halfWidth + 4.5;
    const trailClearEnd = trailNear.halfWidth + buffer;
    if (trailNear.distance < trailClearEnd && lakeF > 0.96) {
      const targetTrailY = trailNear.y - 0.02;
      const t = THREE.MathUtils.smoothstep(trailNear.distance, trailFlatEdge, trailClearEnd);
      if (trailNear.distance <= trailFlatEdge && roadNear.distance >= roadFlatEdge) {
        y = targetTrailY;
      } else if (roadNear.distance >= roadFlatEdge) {
        y = THREE.MathUtils.lerp(targetTrailY, y, t);
      }
    }

    // 4. Petrol Pump / Rest Plaza flat apron
    const plazaDist = this.getPlazaDistance(x, z);
    if (plazaDist < buffer) {
      const plazaY = this.plaza.elevation - 0.03;
      if (plazaDist <= 4.5) {
        y = plazaY;
      } else {
        const t = THREE.MathUtils.smoothstep(plazaDist, 4.5, buffer);
        y = THREE.MathUtils.lerp(plazaY, y, t);
      }
    }

    return y;
  }

  /**
   * Returns water depth in meters at (x, z), 0 when dry land or elevated on the driveable Bridge.
   */
  getWaterDepthAt(x, z, carY = null) {
    if (this.isOnBridge(x, z) && (carY === null || carY > this.water.waterLevel + 0.7)) {
      return 0;
    }
    const bedY = this.getTerrainHeight(x, z);
    return Math.max(0, this.water.waterLevel - bedY);
  }

  /**
   * Returns physical surface type for tire grip, drag, dust/splash particles, HUD & audio.
   */
  getSurfaceAt(x, z, carY = null) {
    if (this.isOnBridge(x, z) && (carY === null || carY > this.water.waterLevel + 0.8)) {
      return SURFACE_TYPES.BRIDGE;
    }

    const roadNear = this.spline.findNearest(x, z);
    const roadHalfW = this.config.roadWidth * 0.5;
    if (roadNear.distance <= roadHalfW) {
      if (this.spline.getSpeedBreakerHeightAtU(roadNear.sample.u) > 0.02) {
        return SURFACE_TYPES.SPEED_BREAKER;
      }
      return SURFACE_TYPES.ASPHALT;
    }

    if (this.getPlazaDistance(x, z) <= 1.2) {
      return SURFACE_TYPES.PLAZA;
    }

    // Check shallow water shoreline
    if (this.getWaterDepthAt(x, z, carY) > 0.08) {
      return SURFACE_TYPES.WATER;
    }

    const trailNear = this.findNearestTrail(x, z);
    if (trailNear.distance <= trailNear.halfWidth + 0.8) {
      return SURFACE_TYPES.DIRT;
    }

    return SURFACE_TYPES.GRASS;
  }

  /**
   * Minimum horizontal clearance distance to ANY road, trail, plaza, bridge, or lake water!
   */
  getClearanceFromCorridors(x, z) {
    const roadDist = this.spline.findNearest(x, z).distance - this.config.roadWidth * 0.5;
    const trailNear = this.findNearestTrail(x, z);
    const trailDist = trailNear.distance - trailNear.halfWidth;
    const plazaDist = this.getPlazaDistance(x, z);
    const lakeFactor = this.getLakeFactor(x, z);
    const lakeDist = (lakeFactor - 1.04) * this.water.lakeRadiusX;
    const bridgeDist = this.isOnBridge(x, z) ? -2 : 99;
    return Math.min(roadDist, trailDist, plazaDist, lakeDist, bridgeDist);
  }

  getDrivableHeight(x, z) {
    if (this.isOnBridge(x, z)) return this.getBridgeDeckHeight(x);
    const roadNear = this.spline.findNearest(x, z);
    if (roadNear.distance <= this.config.roadWidth * 0.5 + 0.5) return roadNear.sample.position.y;
    if (this.getPlazaDistance(x, z) <= 1.0) return this.plaza.elevation;
    return Math.max(this.getTerrainHeight(x, z), this.water.waterLevel - 0.15);
  }
}
