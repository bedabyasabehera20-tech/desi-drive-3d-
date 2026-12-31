/**
 * Lightweight zero-asset procedural Web Audio engine synthesizer.
 * Unlocks cleanly on first user tap (Android Chrome policy compliant).
 * Synthesizes:
 *  - Dual-harmonic engine purr mapped smoothly to RPM & throttle load
 *  - Filtered wind rush above 60 km/h
 *  - Tire screech noise during drift / hard braking
 *  - Subtle suspension thump impulse on speed breakers
 */
export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.unlocked = false;

    this.masterGain = null;
    this.osc1 = null;
    this.osc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.skidGain = null;
    this.windGain = null;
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
      this.masterGain.gain.value = this.muted ? 0 : 0.34;
      this.masterGain.connect(this.ctx.destination);

      // Engine harmonic oscillator pair
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 340;
      this.engineFilter.Q.value = 2.6;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.08;

      this.osc1 = this.ctx.createOscillator();
      this.osc1.type = 'sawtooth';
      this.osc1.frequency.value = 56;

      this.osc2 = this.ctx.createOscillator();
      this.osc2.type = 'triangle';
      this.osc2.frequency.value = 112;

      this.osc1.connect(this.engineFilter);
      this.osc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.osc1.start();
      this.osc2.start();

      // Shared white noise buffer for tire skid & wind rush
      const bufferSize = this.ctx.sampleRate * 1.5;
      const noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const skidSource = this.ctx.createBufferSource();
      skidSource.buffer = noiseBuf;
      skidSource.loop = true;
      const skidFilter = this.ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1650;
      skidFilter.Q.value = 5.5;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      skidSource.connect(skidFilter);
      skidFilter.connect(this.skidGain);
      this.skidGain.connect(this.masterGain);
      skidSource.start();

      const windSource = this.ctx.createBufferSource();
      windSource.buffer = noiseBuf;
      windSource.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 480;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSource.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSource.start();

      this.unlocked = true;
    } catch {
      // Gracefully skip audio on restricted devices
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.34,
        this.ctx.currentTime,
        0.04
      );
    }
    return this.muted;
  }

  update(telemetry) {
    if (!this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Engine pitch & timbre mapped smoothly to RPM + throttle load
    const baseFreq = 38 + (telemetry.rpm / 7000) * 142;
    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.osc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.045);
    const cutoff = 220 + telemetry.rpmRatio * 880 + telemetry.throttle * 280;
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    const loadVol = telemetry.isShifting
      ? 0.06
      : 0.08 + telemetry.throttle * 0.14 + telemetry.rpmRatio * 0.08;
    this.engineGain.gain.setTargetAtTime(loadVol, now, 0.05);

    // Tire skid hiss when drifting or locking handbrake
    const skidTarget =
      telemetry.isDrifting || (telemetry.handbrake && telemetry.speedKmh > 18)
        ? Math.min(0.18, 0.05 + telemetry.lateralSlip * 0.28)
        : 0;
    this.skidGain.gain.setTargetAtTime(skidTarget, now, 0.06);

    // Highway wind rush
    const windTarget = Math.max(0, Math.min(0.13, ((telemetry.speedKmh - 45) / 140) * 0.13));
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.12);

    // Tactile suspension thump when hitting speed breakers
    if (telemetry.suspensionImpact > 0.42 && now - this._lastThumpTime > 0.24) {
      this._lastThumpTime = now;
      this._playThump(telemetry.suspensionImpact);
    }
  }

  _playThump(strength) {
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(42, this.ctx.currentTime + 0.11);
      gain.gain.setValueAtTime(0.22 * strength, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.13);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.14);
    } catch {
      // ignore transient audio stop errors
    }
  }
}
