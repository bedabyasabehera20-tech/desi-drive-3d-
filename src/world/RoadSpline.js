import * as THREE from 'three';
import { WORLD_CONFIG } from './worldConfig.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Arc-length-parameterized closed highway spline.
 * Serves as the single source of truth for:
 *  - visual asphalt ribbon, guardrails, terrain skirt, signage
 *  - cannon-es road & guardrail colliders
 *  - future Phase 2 Traffic lane queries (`sampleAtDistance(s, laneOffset)`)
 */
export class RoadSpline {
  constructor(controlPoints = WORLD_CONFIG.controlPoints) {
    const pts = controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
    this.totalLength = this.curve.getLength();

    // Scratch vectors to keep queries allocation-free if needed
    this._p = new THREE.Vector3();
    this._t = new THREE.Vector3();

    // Precompute lookup table for fast terrain-height & nearest-road queries
    this.lutCount = 240;
    this.lut = [];
    for (let i = 0; i < this.lutCount; i++) {
      const u = i / this.lutCount;
      this.lut.push(this.sample(u));
    }
  }

  /**
   * Sample position, tangent (forward), right, up, and rotation quaternion at normalized u in [0, 1).
   * Right-handed convention: car forward = +Z, up = +Y, left = +X, right = -X.
   */
  sample(u, target = null) {
    const wrappedU = ((u % 1) + 1) % 1;
    const position = target?.position || new THREE.Vector3();
    const forward = target?.forward || new THREE.Vector3();
    const right = target?.right || new THREE.Vector3();
    const left = target?.left || new THREE.Vector3();
    const up = target?.up || new THREE.Vector3();

    this.curve.getPointAt(wrappedU, position);
    this.curve.getTangentAt(wrappedU, forward).normalize();

    // Horizontal road banking = 0 so road is cleanly level laterally like a test highway
    right.crossVectors(forward, WORLD_UP);
    if (right.lengthSq() < 1e-6) {
      right.set(-1, 0, 0);
    } else {
      right.normalize();
    }
    left.copy(right).negate();
    up.crossVectors(right, forward).normalize();

    // Quaternion mapping local (+X=left, +Y=up, +Z=forward) to world basis
    const mat = new THREE.Matrix4().makeBasis(left, up, forward);
    const quaternion = target?.quaternion || new THREE.Quaternion();
    quaternion.setFromRotationMatrix(mat);

    // Compute approximate signed curvature for delineator placement / AI speed hints
    const du = 1 / 240;
    this.curve.getTangentAt(((wrappedU - du) % 1 + 1) % 1, this._p);
    this.curve.getTangentAt((wrappedU + du) % 1, this._t);
    const turnVec = this._t.sub(this._p);
    const curvature = turnVec.length() / (2 * du * this.totalLength);

    return {
      u: wrappedU,
      distance: wrappedU * this.totalLength,
      position,
      forward,
      right,
      left,
      up,
      quaternion,
      curvature,
    };
  }

  /**
   * Sample by arc-length distance `s` (meters) with optional lateral `laneOffset`
   * (positive = right side of road, negative = left side of road).
   * Directly usable by future AI Traffic vehicles.
   */
  sampleAtDistance(s, laneOffset = 0) {
    const u = ((s / this.totalLength) % 1 + 1) % 1;
    const frame = this.sample(u);
    if (laneOffset !== 0) {
      frame.position.addScaledVector(frame.right, laneOffset);
    }
    return frame;
  }

  /**
   * Returns closest road point info to world (x, z), used for seamless terrain shaping
   * and safe vegetation placement (ensuring trees never spawn on the highway!).
   */
  findNearest(x, z) {
    let bestDistSq = Infinity;
    let bestSample = this.lut[0];
    for (let i = 0; i < this.lutCount; i++) {
      const s = this.lut[i];
      const dx = x - s.position.x;
      const dz = z - s.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestSample = s;
      }
    }
    return {
      sample: bestSample,
      distance: Math.sqrt(bestDistSq),
    };
  }

  /**
   * Returns the world terrain height at (x, z) so the ground plane smoothly hugs the highway
   * hills with zero floating gaps and rolls gently away into the plateau countryside.
   */
  getTerrainHeightAt(x, z) {
    const { sample, distance } = this.findNearest(x, z);
    const roadY = sample.position.y - 0.08;
    const clearRadius = WORLD_CONFIG.roadWidth * 0.5 + 3.2;

    if (distance <= clearRadius) {
      // Slightly below asphalt ribbon so terrain never z-fights through the road surface
      return sample.position.y - 0.24;
    }

    // Smooth blend from highway embankment to gentle countryside undulation
    const blend = THREE.MathUtils.smoothstep(distance, clearRadius, clearRadius + 46);
    const undulation =
      Math.sin(x * 0.011) * Math.cos(z * 0.009) * 3.8 +
      Math.sin((x + z) * 0.0055) * 4.5 +
      Math.cos(x * 0.024 - z * 0.019) * 1.1;

    // Outside far rim, gently lift into rolling plateau horizon
    const rimLift = THREE.MathUtils.smoothstep(distance, 160, 420) * 18.0;

    return THREE.MathUtils.lerp(roadY, undulation * 0.85 + 0.4, blend) + rimLift;
  }

  /**
   * Compute speed breaker bump elevation delta at normalized position `u` (if inside a breaker).
   */
  getSpeedBreakerHeightAtU(u) {
    for (const sb of WORLD_CONFIG.speedBreakers) {
      let delta = u - sb.u;
      if (delta > 0.5) delta -= 1;
      if (delta < -0.5) delta += 1;
      const distMeters = delta * this.totalLength;
      const halfLen = sb.length * 0.5;
      if (Math.abs(distMeters) <= halfLen) {
        // Raised smooth cosine bell curve: zero slope at entry/exit for silky tire contact!
        const t = (distMeters + halfLen) / sb.length; // 0..1
        return sb.height * 0.5 * (1 - Math.cos(t * Math.PI * 2));
      }
    }
    return 0;
  }
}
