import * as THREE from 'three';

/**
 * Dual-mode automotive camera controller:
 *  - 'chase': velocity-aligned spring-damped chase camera with dynamic speed FOV & look-ahead
 *  - 'hood': low-mounted hood camera looking cleanly over the front fenders & wipers
 *  - 'hero': subtle slow showcase orbit on the initial Tap-to-Drive splash screen
 */
export class CameraController {
  constructor(camera, roadSpline) {
    this.camera = camera;
    this.roadSpline = roadSpline;
    this.mode = 'chase'; // 'chase' | 'hood'
    this.heroMode = true;
    this.heroAngle = 0.55;

    this.baseFov = 62;
    this.hoodFov = 70;
    this.maxChaseFov = 76;

    this._currentPos = new THREE.Vector3();
    this._currentLook = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._velHoriz = new THREE.Vector3();
    this._heading = new THREE.Vector3(0, 0, 1);
    this._initialized = false;
  }

  toggleMode() {
    this.mode = this.mode === 'chase' ? 'hood' : 'chase';
    return this.mode;
  }

  setMode(mode) {
    this.mode = mode === 'hood' ? 'hood' : 'chase';
  }

  setHeroMode(active) {
    this.heroMode = active;
    if (!active) {
      this._initialized = false; // snap cleanly into chase behind car on DRIVE tap
    }
  }

  snap(vehicleController) {
    this._initialized = false;
    this.update(1 / 60, vehicleController);
  }

  update(dt, vehicleController) {
    const carPos = vehicleController.getPosition();
    const carQuat = vehicleController.getQuaternion();
    const body = vehicleController.physics.chassisBody;
    const tel = vehicleController.getTelemetry();

    this._forward.set(0, 0, 1).applyQuaternion(carQuat);
    this._right.set(-1, 0, 0).applyQuaternion(carQuat);

    // Subtle slow cinematic orbit on the live sunlit Tap-to-Drive splash
    // Car stays framed on the right half so the left splash card never overlaps it
    if (this.heroMode) {
      this.heroAngle += dt * 0.16;
      const sway = Math.sin(this.heroAngle) * 1.1;
      this._desiredPos.set(
        carPos.x - 2.3 + sway * 0.5,
        carPos.y + 2.05,
        carPos.z - 7.6
      );
      this._desiredLook.set(
        carPos.x + 1.85,
        carPos.y + 0.85,
        carPos.z + 5.5
      );
      if (!this._initialized) {
        this._currentPos.copy(this._desiredPos);
        this._currentLook.copy(this._desiredLook);
        this._initialized = true;
      } else {
        const s = 1 - Math.exp(-3.5 * dt);
        this._currentPos.lerp(this._desiredPos, s);
        this._currentLook.lerp(this._desiredLook, s);
      }
      this.camera.fov += (54 - this.camera.fov) * Math.min(1, 4 * dt);
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this._currentPos);
      this.camera.lookAt(this._currentLook);
      return;
    }

    if (this.mode === 'hood') {
      // Mounted crisply above the hood dome with zero cowl/wiper clipping
      const localAnchor = vehicleController.mesh.hoodAnchorLocal;
      this._desiredPos.copy(localAnchor).applyQuaternion(carQuat).add(carPos);
      this._desiredLook
        .set(tel.steerNorm * 1.4, 0.56, 20.0)
        .applyQuaternion(carQuat)
        .add(carPos);

      this.camera.position.copy(this._desiredPos);
      this.camera.lookAt(this._desiredLook);

      const speedFov = this.hoodFov + Math.min(10, tel.speedKmh * 0.065);
      if (Math.abs(speedFov - this.camera.fov) > 0.05) {
        this.camera.fov += (speedFov - this.camera.fov) * Math.min(1, 6 * dt);
        this.camera.updateProjectionMatrix();
      }
      this._initialized = true;
      return;
    }

    // --- Chase camera: velocity-blended heading + smooth spring lag ---
    this._velHoriz.set(body.velocity.x, 0, body.velocity.z);
    const speedMs = this._velHoriz.length();
    if (speedMs > 2.2 && tel.signedSpeedKmh > -1.0) {
      this._velHoriz.normalize();
      this._heading.copy(this._forward).lerp(this._velHoriz, 0.32).normalize();
    } else {
      this._heading.copy(this._forward);
    }

    const horizDist = 7.4 + Math.min(1.4, tel.speedKmh * 0.009);
    const height = 3.05 + Math.min(0.4, tel.speedKmh * 0.002);

    this._desiredPos.set(
      carPos.x - this._heading.x * horizDist + this._right.x * (tel.steerNorm * 0.55),
      carPos.y + height,
      carPos.z - this._heading.z * horizDist + this._right.z * (tel.steerNorm * 0.55)
    );

    // Ensure chase camera never clips underneath rolling terrain hills
    const minGroundY = this.roadSpline.getTerrainHeightAt(
      this._desiredPos.x,
      this._desiredPos.z
    ) + 0.85;
    if (this._desiredPos.y < minGroundY) {
      this._desiredPos.y = minGroundY;
    }

    // Aim slightly lower than roof so the entire car sits cleanly ABOVE the bottom HUD cluster
    this._desiredLook.set(
      carPos.x + this._forward.x * 5.8 + this._right.x * (tel.steerNorm * 0.9),
      carPos.y + 0.05,
      carPos.z + this._forward.z * 5.8 + this._right.z * (tel.steerNorm * 0.9)
    );

    if (!this._initialized) {
      this._currentPos.copy(this._desiredPos);
      this._currentLook.copy(this._desiredLook);
      this._initialized = true;
    } else {
      const posSmooth = 1 - Math.exp(-8.2 * dt);
      const lookSmooth = 1 - Math.exp(-13.5 * dt);
      this._currentPos.lerp(this._desiredPos, posSmooth);
      this._currentLook.lerp(this._desiredLook, lookSmooth);
    }

    this.camera.position.copy(this._currentPos);
    this.camera.lookAt(this._currentLook);

    // Visceral speed sense via smooth FOV kick
    const targetFov = THREE.MathUtils.lerp(
      this.baseFov,
      this.maxChaseFov,
      Math.min(1, tel.speedKmh / 165)
    );
    if (Math.abs(targetFov - this.camera.fov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, 5.5 * dt);
      this.camera.updateProjectionMatrix();
    }
  }
}
