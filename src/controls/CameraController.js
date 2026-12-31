import * as THREE from 'three';

/**
 * Dual-mode automotive camera controller with 360° touch & mouse free-look orbit:
 *  - Drag anywhere on the open canvas (ignores UI buttons/pedals/steering/drawers)
 *    to orbit 360° horizontally and adjust pitch vertically around the car.
 *  - Auto-recenter: after releasing drag, smoothly eases back behind the car
 *    after 2.5 seconds ONLY while driving forward; while stationary, holds angle!
 *  - Modes: 'chase' (spring-damped velocity-blended chase) | 'hood' (clean hood cam)
 */
export class CameraController {
  constructor(camera, openWorldData) {
    this.camera = camera;
    this.openWorld = openWorldData;
    this.mode = 'chase';
    this.heroMode = true;
    this.heroAngle = 0.0;

    this.baseFov = 62;
    this.hoodFov = 70;
    this.maxChaseFov = 76;

    // 360° Free-look orbit state
    this.orbitYaw = 0;         // radians around car (0 = directly behind car)
    this.orbitPitch = 0;       // additive vertical pitch offset
    this.isDragging = false;
    this.dragIdleTimer = 0;
    this.recenterDelaySec = 2.5;
    this._activePointerId = null;
    this._lastPtrX = 0;
    this._lastPtrY = 0;

    this._currentPos = new THREE.Vector3();
    this._currentLook = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._velHoriz = new THREE.Vector3();
    this._heading = new THREE.Vector3(0, 0, 1);
    this._initialized = false;

    this._boundCanvas = null;
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
  }

  /**
   * Bind touch & mouse drag listeners strictly to the WebGL canvas so UI buttons,
   * pedals, steering wheel, and the tuning drawer keep priority untouched.
   */
  attachCanvas(canvas) {
    if (this._boundCanvas === canvas) return;
    this.detachCanvas();
    this._boundCanvas = canvas;
    canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  detachCanvas() {
    if (!this._boundCanvas) return;
    this._boundCanvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this._boundCanvas = null;
  }

  _onPointerDown(e) {
    if (this.heroMode || this._activePointerId !== null) return;
    // Ignore secondary right/middle mouse buttons
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this._activePointerId = e.pointerId;
    this._lastPtrX = e.clientX;
    this._lastPtrY = e.clientY;
    this.isDragging = true;
    this.dragIdleTimer = 0;
  }

  _onPointerMove(e) {
    if (e.pointerId !== this._activePointerId || !this.isDragging) return;
    const dx = e.clientX - this._lastPtrX;
    const dy = e.clientY - this._lastPtrY;
    this._lastPtrX = e.clientX;
    this._lastPtrY = e.clientY;

    const sens = e.pointerType === 'touch' ? 0.0068 : 0.0052;
    this.orbitYaw -= dx * sens;
    // Keep yaw wrapped gracefully around [-PI, PI]
    while (this.orbitYaw > Math.PI) this.orbitYaw -= Math.PI * 2;
    while (this.orbitYaw < -Math.PI) this.orbitYaw += Math.PI * 2;

    this.orbitPitch = THREE.MathUtils.clamp(
      this.orbitPitch + dy * sens * 0.8,
      -0.22,
      0.85
    );
    this.dragIdleTimer = 0;
  }

  _onPointerUp(e) {
    if (e.pointerId !== this._activePointerId) return;
    this._activePointerId = null;
    this.isDragging = false;
    this.dragIdleTimer = 0;
  }

  toggleMode() {
    this.mode = this.mode === 'chase' ? 'hood' : 'chase';
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.dragIdleTimer = 0;
    return this.mode;
  }

  setMode(mode) {
    this.mode = mode === 'hood' ? 'hood' : 'chase';
  }

  setHeroMode(active) {
    this.heroMode = active;
    if (!active) {
      this._initialized = false;
      this.orbitYaw = 0;
      this.orbitPitch = 0;
    }
  }

  snap(vehicleController) {
    this._initialized = false;
    this.update(1 / 60, vehicleController);
  }

  getOrbitState() {
    return {
      yawDeg: Math.round((this.orbitYaw * 180) / Math.PI),
      pitchDeg: Math.round((this.orbitPitch * 180) / Math.PI),
      dragging: this.isDragging,
    };
  }

  update(dt, vehicleController) {
    const carPos = vehicleController.getPosition();
    const carQuat = vehicleController.getQuaternion();
    const body = vehicleController.physics.chassisBody;
    const tel = vehicleController.getTelemetry();

    this._forward.set(0, 0, 1).applyQuaternion(carQuat);
    this._right.set(-1, 0, 0).applyQuaternion(carQuat);

    // Subtle slow showcase framing on Splash screen (car on right half clear of card)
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

    // Smart auto-recenter timer: ONLY recenter after 2.5s when driving forward!
    if (!this.isDragging) {
      const hasOrbit = Math.abs(this.orbitYaw) > 0.005 || Math.abs(this.orbitPitch) > 0.005;
      if (hasOrbit && tel.signedSpeedKmh > 4.0) {
        this.dragIdleTimer += dt;
        if (this.dragIdleTimer >= this.recenterDelaySec) {
          const ease = 1 - Math.exp(-3.2 * dt);
          this.orbitYaw *= 1 - ease;
          this.orbitPitch *= 1 - ease;
          if (Math.abs(this.orbitYaw) < 0.006) this.orbitYaw = 0;
          if (Math.abs(this.orbitPitch) < 0.006) this.orbitPitch = 0;
        }
      } else if (tel.signedSpeedKmh <= 4.0) {
        // Stationary: preserve player's free-look angle indefinitely
        this.dragIdleTimer = 0;
      }
    }

    // --- Hood Camera (with smooth glance look when dragging) ---
    if (this.mode === 'hood') {
      const localAnchor = vehicleController.mesh.hoodAnchorLocal;
      this._desiredPos.copy(localAnchor).applyQuaternion(carQuat).add(carPos);

      const glanceYaw = THREE.MathUtils.clamp(this.orbitYaw, -1.9, 1.9);
      const lookLocal = new THREE.Vector3(
        Math.sin(glanceYaw) * 18.0 + tel.steerNorm * 1.2,
        0.56 - this.orbitPitch * 8.0,
        Math.cos(glanceYaw) * 18.0
      );
      this._desiredLook.copy(lookLocal).applyQuaternion(carQuat).add(carPos);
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

    // --- Chase Camera with full 360° orbit yaw + vertical pitch ---
    this._velHoriz.set(body.velocity.x, 0, body.velocity.z);
    const speedMs = this._velHoriz.length();
    if (speedMs > 2.2 && tel.signedSpeedKmh > -1.0 && Math.abs(this.orbitYaw) < 0.08) {
      this._velHoriz.normalize();
      this._heading.copy(this._forward).lerp(this._velHoriz, 0.30).normalize();
    } else {
      this._heading.copy(this._forward);
    }

    // Apply 360° horizontal orbit around Y axis to base chase heading
    const cosY = Math.cos(this.orbitYaw);
    const sinY = Math.sin(this.orbitYaw);
    const dirX = this._heading.x * cosY + this._heading.z * sinY;
    const dirZ = -this._heading.x * sinY + this._heading.z * cosY;

    const baseDist = 7.45 + Math.min(1.4, tel.speedKmh * 0.009);
    const pitchAngle = THREE.MathUtils.clamp(0.32 + this.orbitPitch, 0.12, 1.18);
    const horizDist = Math.cos(pitchAngle) * baseDist;
    const height = Math.max(1.15, Math.sin(pitchAngle) * baseDist + 0.72);

    this._desiredPos.set(
      carPos.x - dirX * horizDist,
      carPos.y + height,
      carPos.z - dirZ * horizDist
    );

    // Clamp above continuous heightmap terrain so camera never clips underground
    const groundY = this.openWorld.getDrivableHeight(
      this._desiredPos.x,
      this._desiredPos.z
    );
    if (this._desiredPos.y < groundY + 0.85) {
      this._desiredPos.y = groundY + 0.85;
    }

    // When directly behind car (default driving view), aim slightly forward so exhaust tips clear HUD cluster
    const lookAheadFactor = Math.max(0, cosY) * 5.8;
    const lookYOffset = THREE.MathUtils.lerp(0.65, 0.05, Math.max(0, cosY));
    this._desiredLook.set(
      carPos.x + dirX * lookAheadFactor,
      carPos.y + lookYOffset,
      carPos.z + dirZ * lookAheadFactor
    );

    if (!this._initialized) {
      this._currentPos.copy(this._desiredPos);
      this._currentLook.copy(this._desiredLook);
      this._initialized = true;
    } else {
      const posRate = this.isDragging ? 18.0 : 8.5;
      const lookRate = this.isDragging ? 20.0 : 13.5;
      this._currentPos.lerp(this._desiredPos, 1 - Math.exp(-posRate * dt));
      this._currentLook.lerp(this._desiredLook, 1 - Math.exp(-lookRate * dt));
    }

    this.camera.position.copy(this._currentPos);
    this.camera.lookAt(this._currentLook);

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
