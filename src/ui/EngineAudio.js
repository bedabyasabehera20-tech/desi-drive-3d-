/**
 * Smooth, layered procedural Web Audio engine & environment synthesizer (Phase 2).
 * Zero external audio files — unlocks cleanly on the DRIVE tap on Android Chrome.
 *
 * Layers:
 *  - Warm engine fundamental (sine sub-rumble + triangle body + softly detuned sawtooth + 2nd harmonic)
 *    shaped through dual cascaded low-pass biquad filters with throttle-load bloom & gear-shift drop
 *  - Soft tire screech (asphalt drift / hard braking only)
 *  - Dedicated warm gravel / dirt rumble noise when driving off-road
 *  - Subtle highway wind rush above 55 km/h
 *  - Tactile low-end suspension thump over speed breakers
 */
export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;

    this.masterGain = null;
    this.oscSub = null;
    this.oscBody = null;
    this.oscWarm = null;
    this.oscHarm = null;
    this.filter1 = null;
    this.filter2 = null;
    this.engineGain = null;
    this.skidGain = null;
    this.gravelGain = null;
    this.windGain = null;

    this._lastGear = 1;
    this._shiftDropTimer = 0;
    this._lastThumpTime = 0;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.36;
      this.masterGain.connect(this.ctx.destination);

      // Dual cascaded low-pass filters remove harsh sawtooth buzz completely!
      this.filter1 = this.ctx.createBiquadFilter();
      this.filter1.type = 'lowpass';
      this.filter1.frequency.value = 260;
      this.filter1.Q.value = 1.4;

      this.filter2 = this.ctx.createBiquadFilter();
      this.filter2.type = 'lowpass';
      this.filter2.frequency.value = 440;
      this.filter2.Q.value = 0.7;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.12;

      // Sub idle rumble (0.5x)
      this.oscSub = this.ctx.createOscillator();
      this.oscSub.type = 'sine';
      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.48;
      this.oscSub.connect(subGain).connect(this.filter1);

      // Warm cylinder body (1.0x)
      this.oscBody = this.ctx.createOscillator();
      this.oscBody.type = 'triangle';
      const bodyGain = this.ctx.createGain();
      bodyGain.gain.value = 0.42;
      this.oscBody.connect(bodyGain).connect(this.filter1);

      // Gently detuned rich sawtooth (heavily smoothed by dual LPFs)
      this.oscWarm = this.ctx.createOscillator();
      this.oscWarm.type = 'sawtooth';
      const warmGain = this.ctx.createGain();
      warmGain.gain.value = 0.16;
      this.oscWarm.connect(warmGain).connect(this.filter1);

      // Subtle upper harmonic sheen (2.0x)
      this.oscHarm = this.ctx.createOscillator();
      this.oscHarm.type = 'triangle';
      const harmGain = this.ctx.createGain();
      harmGain.gain.value = 0.12;
      this.oscHarm.connect(harmGain).connect(this.filter1);

      this.filter1.connect(this.filter2);
      this.filter2.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.oscSub.start();
      this.oscBody.start();
      this.oscWarm.start();
      this.oscHarm.start();

      // Shared seamless pink-tinted noise buffer for skid, gravel & wind
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.22) * 1.4));
      }

      // 1. Soft asphalt tire screech
      const skidSource = this.ctx.createBufferSource();
      skidSource.buffer = noiseBuf;
      skidSource.loop = true;
      const skidFilter = this.ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1480;
      skidFilter.Q.value = 4.2;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      skidSource.connect(skidFilter).connect(this.skidGain).connect(this.masterGain);
      skidSource.start();

      // 2. Warm gravel / off-road dirt texture
      const gravelSource = this.ctx.createBufferSource();
      gravelSource.buffer = noiseBuf;
      gravelSource.loop = true;
      const gravelFilter = this.ctx.createBiquadFilter();
      gravelFilter.type = 'bandpass';
      gravelFilter.frequency.value = 520;
      gravelFilter.Q.value = 1.6;
      this.gravelGain = this.ctx.createGain();
      this.gravelGain.gain.value = 0;
      gravelSource.connect(gravelFilter).connect(this.gravelGain).connect(this.masterGain);
      gravelSource.start();

      // 3. Smooth highway wind rush
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = noiseBuf;
      windSource.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 390;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSource.connect(windFilter).connect(this.windGain).connect(this.masterGain);
      windSource.start();

      this.unlocked = true;
    } catch {
      // Gracefully skip on restricted audio environments
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.36,
        this.ctx.currentTime,
        0.04
      );
    }
    return this.muted;
  }

  update(telemetry) {
    if (!this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Detect upshift to trigger smooth brief torque-dip & acoustic exhale
    if (telemetry.gear > this._lastGear && telemetry.gear >= 2) {
      this._shiftDropTimer = 0.22;
      this._playShiftPop();
    }
    this._lastGear = telemetry.gear;
    if (this._shiftDropTimer > 0) {
      this._shiftDropTimer = Math.max(0, this._shiftDropTimer - 0.016);
    }

    // Smooth non-linear RPM pitch curve (purrs low at idle, sings warmly near redline)
    const rpmNorm = Math.max(0, Math.min(1.05, telemetry.rpm / 6800));
    const baseFreq = 46 + Math.pow(rpmNorm, 0.92) * 148;
    const tc = this._shiftDropTimer > 0 ? 0.07 : 0.055;

    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, tc);
    this.oscBody.frequency.setTargetAtTime(baseFreq, now, tc);
    this.oscWarm.frequency.setTargetAtTime(baseFreq * 1.005, now, tc);
    this.oscHarm.frequency.setTargetAtTime(baseFreq * 2.0, now, tc);

    // Filter bloom opens smoothly with RPM & throttle load
    const cutoff1 = 165 + rpmNorm * 480 + telemetry.throttle * 260;
    const cutoff2 = 290 + rpmNorm * 720 + telemetry.throttle * 340;
    this.filter1.frequency.setTargetAtTime(cutoff1, now, 0.06);
    this.filter2.frequency.setTargetAtTime(cutoff2, now, 0.06);

    const idleLevel = 0.095;
    const loadVol =
      telemetry.isShifting || this._shiftDropTimer > 0.08
        ? 0.075
        : idleLevel + telemetry.throttle * 0.14 + rpmNorm * 0.07;
    this.engineGain.gain.setTargetAtTime(loadVol, now, 0.055);

    // Tire screech on asphalt drift or hard braking (never on grass/dirt!)
    const hardBrakeAsphalt =
      !telemetry.isOffRoad && telemetry.isBraking && telemetry.brakeBlend > 0.65 && telemetry.speedKmh > 28;
    const skidTarget =
      !telemetry.isOffRoad && (telemetry.isDrifting || hardBrakeAsphalt)
        ? Math.min(0.14, 0.035 + telemetry.lateralSlip * 0.22 + (hardBrakeAsphalt ? 0.04 : 0))
        : 0;
    this.skidGain.gain.setTargetAtTime(skidTarget, now, 0.07);

    // Gravel / off-road dirt roar
    const gravelTarget = telemetry.isOffRoad
      ? Math.min(0.24, (telemetry.speedKmh / 65) * (telemetry.surface === 'grass' ? 0.22 : 0.18))
      : 0;
    this.gravelGain.gain.setTargetAtTime(gravelTarget, now, 0.09);

    // Smooth highway wind rush
    const windTarget = Math.max(0, Math.min(0.11, ((telemetry.speedKmh - 52) / 135) * 0.11));
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.14);

    // Suspension thump over speed breakers
    if (telemetry.suspensionImpact > 0.42 && now - this._lastThumpTime > 0.24) {
      this._lastThumpTime = now;
      this._playThump(telemetry.suspensionImpact);
    }
  }

  _playShiftPop() {
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(48, this.ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.09, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.11);
      osc.connect(gain).connect(this.masterGain);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.12);
    } catch {
      // ignore transient error
    }
  }

  _playThump(strength) {
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(108, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(40, this.ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.2 * strength, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.14);
      osc.connect(gain).connect(this.masterGain);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.15);
    } catch {
      // ignore transient error
    }
  }
}
