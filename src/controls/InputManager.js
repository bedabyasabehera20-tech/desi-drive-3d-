/**
 * Unified input controller combining multi-touch mobile controls
 * (Left/Right steering buttons OR toggleable rotating Steering Wheel,
 * Accelerator, Brake/Reverse, Handbrake) with full desktop keyboard fallback.
 */
export class InputManager {
  constructor() {
    this.keys = new Set();

    // Multi-touch active pointer tracking per logical control
    this.touchState = {
      left: false,
      right: false,
      throttle: false,
      brake: false,
      handbrake: false,
    };

    // Steering wheel drag state (-1 left to +1 right)
    this.wheelSteer = 0;
    this.wheelActive = false;
    this.steeringMode = this._loadSteeringMode(); // 'buttons' | 'wheel'

    // One-shot action callbacks wired by GameEngine
    this.onToggleCamera = null;
    this.onResetVehicle = null;
    this.onToggleSteeringMode = null;
    this.onToggleMute = null;

    // Unified output state read each physics tick
    this.state = {
      throttle: 0,
      brake: 0,
      steer: 0, // -1 = left, +1 = right
      handbrake: false,
      directSteer: false,
    };

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  _loadSteeringMode() {
    try {
      const saved = window.localStorage.getItem('desi-drive-steer-mode');
      return saved === 'wheel' ? 'wheel' : 'buttons';
    } catch {
      return 'buttons';
    }
  }

  setSteeringMode(mode) {
    this.steeringMode = mode === 'wheel' ? 'wheel' : 'buttons';
    this.wheelSteer = 0;
    this.wheelActive = false;
    this.touchState.left = false;
    this.touchState.right = false;
    try {
      window.localStorage.setItem('desi-drive-steer-mode', this.steeringMode);
    } catch {
      // Ignore storage quota / privacy mode issues
    }
  }

  toggleSteeringMode() {
    this.setSteeringMode(this.steeringMode === 'buttons' ? 'wheel' : 'buttons');
    return this.steeringMode;
  }

  setTouchControl(control, pressed) {
    if (control in this.touchState) {
      this.touchState[control] = pressed;
    }
  }

  setWheelSteer(normalized, active) {
    this.wheelSteer = Math.max(-1, Math.min(1, normalized));
    this.wheelActive = active;
  }

  _onKeyDown(e) {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (e.repeat) {
      this.keys.add(code);
      return;
    }
    this.keys.add(code);

    if (code === 'KeyC' && this.onToggleCamera) this.onToggleCamera();
    if (code === 'KeyR' && this.onResetVehicle) this.onResetVehicle();
    if (code === 'KeyU' && this.onFlipUpright) this.onFlipUpright();
    if (code === 'KeyL' && this.onCycleLighting) this.onCycleLighting();
    if (code === 'KeyV' && this.onToggleSteeringMode) this.onToggleSteeringMode();
    if (code === 'KeyM' && this.onToggleMute) this.onToggleMute();
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
  }

  _onBlur() {
    this.keys.clear();
    for (const k of Object.keys(this.touchState)) {
      this.touchState[k] = false;
    }
    this.wheelSteer = 0;
    this.wheelActive = false;
  }

  /**
   * Computes normalized frame input state from touch controls + keyboard fallback.
   */
  sample(dt) {
    const kUp = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const kDown = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const kLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const kRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const kHandbrake = this.keys.has('Space');

    const throttle = this.touchState.throttle || kUp ? 1 : 0;
    const brake = this.touchState.brake || kDown ? 1 : 0;
    const handbrake = this.touchState.handbrake || kHandbrake;

    // Smooth auto-center spring-back for steering wheel when thumb lifts
    if (!this.wheelActive && Math.abs(this.wheelSteer) > 0.001) {
      this.wheelSteer *= Math.max(0, 1 - 11.5 * dt);
      if (Math.abs(this.wheelSteer) < 0.01) this.wheelSteer = 0;
    }

    let steer = 0;
    let directSteer = false;

    if (this.steeringMode === 'wheel' && (this.wheelActive || Math.abs(this.wheelSteer) > 0.01)) {
      steer = this.wheelSteer;
      directSteer = true;
    } else {
      const goLeft = this.touchState.left || kLeft;
      const goRight = this.touchState.right || kRight;
      steer = (goRight ? 1 : 0) - (goLeft ? 1 : 0);
    }

    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.steer = steer;
    this.state.handbrake = handbrake;
    this.state.directSteer = directSteer;

    return this.state;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }
}
