import * as THREE from 'three';
import { WORLD_CONFIG, SURFACE_TYPES } from './worldConfig.js';
import { TerrainNoise } from './TerrainNoise.js';

/**
 * Single source of truth for the entire 1.6 km x 1.6 km open-world terrain,
 * road corridor flattening (strict 25m clearance buffer -> zero mountain clipping!),
 * surface type detection (asphalt / plaza / dirt / grass), and scenery clearance checks.
 */
export class OpenWorldData {
  constructor(roadSpline, config = WORLD_CONFIG) {
    this.spline = roadSpline;
    this.config = config;
    this.noise = new TerrainNoise(442026);

    // Precompute smooth curves & fast spatial lookup tables for all 3 branching dirt trails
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
        const left = right.clone().negate();
        const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
        samples.push({ u, pos, tangent, right, left, up });
      }
      return { name: t.name, width: t.width, curve, length, samples };
    });

    // Quick bounding box of plaza for fast queries
    this.plaza = config.petrolPlaza;
  }

  /**
   * Distance from (x, z) to the Petrol Pump / Rest Plaza flat apron rectangle (0 inside).
   */
  getPlazaDistance(x, z) {
    const p = this.plaza;
    const dx = Math.max(0, Math.abs(x - p.centerX) - p.halfWidth);
    const dz = Math.max(0, Math.abs(z - p.centerZ) - p.halfLength);
    return Math.hypot(dx, dz);
  }

  /**
   * Nearest point on any of the 3 dirt trails.
   */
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

  /**
   * Unflattened natural valley & outer mountain range heightfield (multi-octave fBM + ridged peaks).
   */
  getNaturalHeight(x, z) {
    const t = this.config.terrain;
    const dx = x - t.centerX;
    const dz = z - t.centerZ;
    const radial = Math.hypot(dx, dz);

    // Gentle rolling open-world meadows inside the valley basin
    const meadow =
      this.noise.fbm(x * 0.0042, z * 0.0042, 4) * 7.5 +
      this.noise.fbm(x * 0.011 + 19.3, z * 0.011 - 7.1, 3) * 2.2;

    // Scenic low foothill swells scattered between valley and mountain wall
    const foothillMask = THREE.MathUtils.smoothstep(radial, 240, 440);
    const foothills =
      (0.45 + 0.55 * this.noise.fbm(x * 0.003 + 4.2, z * 0.003 + 11.7, 3)) *
      foothillMask *
      22.0;

    // Dramatic continuous mountain ring rising beyond mountainStartRadius
    // Use angular modulation so peaks form natural ridges & passes, never a uniform donut!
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
    const detail = this.noise.fbm(x * 0.015, z * 0.015, 2) * 3.2;

    const mountains =
      Math.pow(mtnRamp, 1.35) * (0.28 + ridged * 0.92) * t.mountainMaxHeight * passMod +
      mtnRamp * detail;

    return meadow * 0.65 + foothills + mountains;
  }

  /**
   * Authoritative continuous terrain height at (x, z) used by BOTH the Three.js mesh
   * and the cannon-es CANNON.Heightfield collider.
   *
   * Guarantees a strict 25m road-corridor clearance flattening buffer around:
   *  - the main paved NH-44 highway loop
   *  - all 3 branching dirt / village roads
   *  - the Petrol Pump / Rest Plaza apron
   * -> ZERO mountain or hill clipping onto any road!
   */
  getTerrainHeight(x, z) {
    const buffer = this.config.terrain.roadClearanceBuffer;
    const naturalY = this.getNaturalHeight(x, z);

    let y = naturalY;

    // 1. Paved NH-44 Highway Loop corridor flattening
    const roadNear = this.spline.findNearest(x, z);
    const roadHalfW = this.config.roadWidth * 0.5;
    const roadFlatEdge = roadHalfW + 3.5;
    const roadClearEnd = roadHalfW + buffer;

    if (roadNear.distance < roadClearEnd) {
      // Slightly recess heightfield directly beneath the paved asphalt Box slabs so they sit flush on top
      const targetRoadY =
        roadNear.distance < roadHalfW + 0.6
          ? roadNear.sample.position.y - 0.14
          : roadNear.sample.position.y - 0.04;
      const t = THREE.MathUtils.smoothstep(roadNear.distance, roadFlatEdge, roadClearEnd);
      y = THREE.MathUtils.lerp(targetRoadY, y, t);
    }

    // 2. Branching Dirt / Village Roads corridor flattening
    const trailNear = this.findNearestTrail(x, z);
    const trailFlatEdge = trailNear.halfWidth + 4.5;
    const trailClearEnd = trailNear.halfWidth + buffer;

    if (trailNear.distance < trailClearEnd) {
      const targetTrailY = trailNear.y - 0.02;
      const t = THREE.MathUtils.smoothstep(trailNear.distance, trailFlatEdge, trailClearEnd);
      if (trailNear.distance <= trailFlatEdge && roadNear.distance >= roadFlatEdge) {
        y = targetTrailY;
      } else if (roadNear.distance >= roadFlatEdge) {
        y = THREE.MathUtils.lerp(targetTrailY, y, t);
      }
    }

    // 3. Petrol Pump / Rest Plaza flat concrete apron
    const plazaDist = this.getPlazaDistance(x, z);
    if (plazaDist < buffer) {
      const t = THREE.MathUtils.smoothstep(plazaDist, 4.0, buffer);
      const plazaY = this.plaza.elevation - 0.03;
      if (plazaDist <= 4.0) {
        y = plazaY;
      } else {
        y = THREE.MathUtils.lerp(plazaY, y, t);
      }
    }

    return y;
  }

  /**
   * Returns the physical surface type under world (x, z) for grip, rolling drag, dust & audio!
   */
  getSurfaceAt(x, z) {
    // Check speed breakers first
    const roadNear = this.spline.findNearest(x, z);
    const roadHalfW = this.config.roadWidth * 0.5;
    if (roadNear.distance <= roadHalfW) {
      if (this.spline.getSpeedBreakerHeightAtU(roadNear.sample.u) > 0.02) {
        return SURFACE_TYPES.SPEED_BREAKER;
      }
      return SURFACE_TYPES.ASPHALT;
    }

    // Check Petrol Pump concrete apron
    if (this.getPlazaDistance(x, z) <= 1.2) {
      return SURFACE_TYPES.PLAZA;
    }

    // Check 3 branching dirt roads
    const trailNear = this.findNearestTrail(x, z);
    if (trailNear.distance <= trailNear.halfWidth + 0.8) {
      return SURFACE_TYPES.DIRT;
    }

    return SURFACE_TYPES.GRASS;
  }

  /**
   * Minimum horizontal clearance distance to ANY road, dirt trail, or Petrol Pump plaza.
   * Used to guarantee trees, rocks, and huts NEVER spawn inside driving corridors.
   */
  getClearanceFromCorridors(x, z) {
    const roadDist = this.spline.findNearest(x, z).distance - this.config.roadWidth * 0.5;
    const trailNear = this.findNearestTrail(x, z);
    const trailDist = trailNear.distance - trailNear.halfWidth;
    const plazaDist = this.getPlazaDistance(x, z);
    return Math.min(roadDist, trailDist, plazaDist);
  }

  /**
   * Returns exact ground surface height at (x, z) including road slab & dirt height.
   */
  getDrivableHeight(x, z) {
    const roadNear = this.spline.findNearest(x, z);
    if (roadNear.distance <= this.config.roadWidth * 0.5 + 0.5) {
      return roadNear.sample.position.y;
    }
    if (this.getPlazaDistance(x, z) <= 1.0) {
      return this.plaza.elevation;
    }
    return this.getTerrainHeight(x, z);
  }
}
