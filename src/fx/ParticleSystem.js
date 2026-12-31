import * as THREE from 'three';
import { createDustParticleTexture } from '../world/textures.js';

/**
 * Unified lightweight InstancedMesh particle pool (zero per-frame heap allocs!)
 * Renders all 5 requested effects in just 2 draw calls total:
 *  1. Off-road dirt/grass dust kick-up
 *  2. Drift & hard-brake tire smoke
 *  3. Car exhaust puffs (from dual chrome tailpipes)
 *  4. Water splash spray in the scenic lake/river
 *  5. Slow drifting wind-blown leaves & sunlit dust motes floating in the air
 */
export class ParticleSystem {
  constructor(scene, windSystem, isMobile = false) {
    this.scene = scene;
    this.wind = windSystem;
    this.maxCount = isMobile ? 120 : 180;
    this.cursor = 0;

    const geo = new THREE.PlaneGeometry(1.0, 1.0);
    const mat = new THREE.MeshBasicMaterial({
      map: createDustParticleTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxCount);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.pool = [];
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const initColor = new THREE.Color(0xffffff);
    for (let i = 0; i < this.maxCount; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, initColor);
      this.pool.push({
        active: false,
        life: 0,
        maxLife: 0.7,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        size: 0.6,
        grow: 1.4,
        gravity: 0,
      });
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.scene.add(this.mesh);

    // Ambient sunlit wind-blown dust motes & leaves (soft tiny discs!)
    this.moteCount = isMobile ? 32 : 48;
    const moteGeo = new THREE.CircleGeometry(0.055, 6);
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xffe8bf,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, this.moteCount);
    this.moteMesh.frustumCulled = false;
    this.motes = [];
    const leafColors = [new THREE.Color(0xdcb464), new THREE.Color(0x88a84e), new THREE.Color(0xffe6b8)];
    for (let i = 0; i < this.moteCount; i++) {
      this.motes.push({
        ox: (Math.random() - 0.5) * 44,
        oy: 0.8 + Math.random() * 9.5,
        oz: (Math.random() - 0.5) * 44,
        phase: Math.random() * Math.PI * 2,
        speed: 0.8 + Math.random() * 1.4,
      });
      this.moteMesh.setColorAt(i, leafColors[i % leafColors.length]);
    }
    if (this.moteMesh.instanceColor) this.moteMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.moteMesh);

    this._colors = {
      dirt: new THREE.Color(0xc8a878),
      grass: new THREE.Color(0xa6a468),
      smoke: new THREE.Color(0xe4e7eb),
      exhaust: new THREE.Color(0xbac0c8),
      water: new THREE.Color(0xe8fbff),
    };

    this._exhaustTimer = 0;
    this._wheelTimer = 0;
    this._dummyPos = new THREE.Vector3();
    this._dummyQuat = new THREE.Quaternion();
    this._dummyScale = new THREE.Vector3();
    this._dummyMat = new THREE.Matrix4();
    this._tempWorld = new THREE.Vector3();
    this._moteColorDay = new THREE.Color(0xffe8c0);
    this._moteMat = moteMat;
  }

  _spawn(x, y, z, vx, vy, vz, size, grow, maxLife, gravity, color) {
    const p = this.pool[this.cursor];
    p.active = true;
    p.life = 0;
    p.maxLife = maxLife;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size;
    p.grow = grow;
    p.gravity = gravity;
    this.mesh.setColorAt(this.cursor, color);
    this.cursor = (this.cursor + 1) % this.maxCount;
  }

  update(dt, camera, vehicleController) {
    const tel = vehicleController.getTelemetry();
    const v = vehicleController.physics.vehicle;
    const carPos = vehicleController.getPosition();
    const carQuat = vehicleController.getQuaternion();
    const windDir = this.wind.uniforms.uWindDir.value;
    const windStr = this.wind.uniforms.uWindStrength.value;

    // 1. Wheel particles: Water splash, Off-road dirt/grass dust, or Asphalt drift smoke
    this._wheelTimer += dt;
    const inWater = tel.waterDepth > 0.06 && tel.speedKmh > 6;
    const offRoad = !inWater && tel.isOffRoad && tel.speedKmh > 10;
    const hardBrake = !inWater && !tel.isOffRoad && tel.isBraking && tel.brakeBlend > 0.6 && tel.speedKmh > 38;
    const driftSmoke = !inWater && !tel.isOffRoad && (tel.isDrifting || hardBrake);

    if ((inWater || offRoad || driftSmoke) && this._wheelTimer >= (inWater ? 0.036 : 0.048)) {
      this._wheelTimer = 0;
      const wheelIndices = inWater ? [0, 1, 2, 3] : [2, 3];
      for (const idx of wheelIndices) {
        const w = v.wheelInfos[idx];
        if (!w.isInContact && !inWater) continue;
        const hp = w.raycastResult.hitPointWorld;
        if (inWater) {
          this._spawn(
            hp.x + (Math.random() - 0.5) * 0.4,
            hp.y + 0.25,
            hp.z + (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 2.8,
            2.2 + Math.min(3.5, tel.speedKmh * 0.06) + Math.random() * 1.4,
            (Math.random() - 0.5) * 2.8,
            0.65 + Math.min(0.6, tel.speedKmh * 0.01),
            1.6,
            0.55,
            -7.5,
            this._colors.water
          );
        } else if (offRoad) {
          this._spawn(
            hp.x + (Math.random() - 0.5) * 0.3,
            hp.y + 0.22,
            hp.z + (Math.random() - 0.5) * 0.3,
            windDir.x * windStr * 0.8 + (Math.random() - 0.5) * 1.1,
            0.85 + Math.random() * 0.9,
            windDir.y * windStr * 0.8 + (Math.random() - 0.5) * 1.1,
            0.78 + Math.min(0.7, tel.speedKmh * 0.009),
            1.7,
            0.78,
            0,
            tel.surface === 'grass' ? this._colors.grass : this._colors.dirt
          );
        } else {
          this._spawn(
            hp.x + (Math.random() - 0.5) * 0.25,
            hp.y + 0.18,
            hp.z + (Math.random() - 0.5) * 0.25,
            (Math.random() - 0.5) * 0.9,
            0.7 + Math.random() * 0.6,
            (Math.random() - 0.5) * 0.9,
            0.52,
            1.6,
            0.52,
            0,
            this._colors.smoke
          );
        }
      }
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }

    // 2. Dual chrome exhaust puffs (subtle idle wisps, thicker under throttle!)
    this._exhaustTimer += dt;
    const exhaustInterval = tel.throttle > 0.3 ? 0.075 : 0.22;
    if (this._exhaustTimer >= exhaustInterval) {
      this._exhaustTimer = 0;
      for (const side of [-0.52, 0.52]) {
        this._tempWorld.set(side, -0.05, -2.28).applyQuaternion(carQuat).add(carPos);
        this._spawn(
          this._tempWorld.x,
          this._tempWorld.y,
          this._tempWorld.z,
          (Math.random() - 0.5) * 0.45 + windDir.x * 0.5,
          0.35 + Math.random() * 0.4,
          (Math.random() - 0.5) * 0.45 + windDir.y * 0.5,
          tel.throttle > 0.3 ? 0.28 : 0.18,
          1.8,
          0.42,
          0,
          this._colors.exhaust
        );
      }
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }

    // 3. Billboard update facing camera
    let dirty = false;
    this._dummyQuat.copy(camera.quaternion);
    for (let i = 0; i < this.maxCount; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      dirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this._dummyMat.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this._dummyMat);
        continue;
      }
      const t = p.life / p.maxLife;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const sc = p.size * (0.65 + t * p.grow) * (1.0 - t * 0.52);
      this._dummyPos.set(p.x, p.y, p.z);
      this._dummyScale.set(sc, sc, sc);
      this._dummyMat.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
      this.mesh.setMatrixAt(i, this._dummyMat);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;

    // 4. Slow drifting wind-blown leaves & sunlit dust motes orbiting player view
    const tNow = this.wind.uniforms.uWindTime.value;
    for (let i = 0; i < this.moteCount; i++) {
      const m = this.motes[i];
      m.ox += windDir.x * windStr * m.speed * dt * 2.2;
      m.oz += windDir.y * windStr * m.speed * dt * 2.2;
      if (m.ox > 22) m.ox -= 44;
      if (m.ox < -22) m.ox += 44;
      if (m.oz > 22) m.oz -= 44;
      if (m.oz < -22) m.oz += 44;
      this._dummyPos.set(
        carPos.x + m.ox,
        carPos.y + m.oy + Math.sin(tNow * 1.4 + m.phase) * 0.45,
        carPos.z + m.oz
      );
      this._dummyScale.set(1, 1, 1);
      this._dummyMat.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
      this.moteMesh.setMatrixAt(i, this._dummyMat);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
  }

  applyLightingPreset(preset) {
    this._moteMat.opacity = preset.label === 'NIGHT' ? 0.16 : preset.label === 'GOLDEN' ? 0.62 : 0.36;
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.maxCount; i++) {
      this.pool[i].active = false;
      this.mesh.setMatrixAt(i, zero);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
