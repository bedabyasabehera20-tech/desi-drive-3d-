import { TUNING_LIMITS } from '../physics/physicsConfig.js';

/**
 * Mobile-first landscape automotive HUD & touch controls overlay:
 *  - Bottom-center compact instrument cluster (KM/H radial arc + numerals, segmented RPM bar, Gear R/N/1-5)
 *  - Left thumb zone: Left/Right buttons OR toggleable rotating on-screen Steering Wheel
 *  - Right thumb zone: Accelerator, Brake/Reverse, and Handbrake (multi-touch pointer captured)
 *  - Top bar: Discreet brand/FPS readout + quick utility strip (Camera, Steer Mode, Audio, Reset, Tune, Fullscreen)
 *  - Collapsible Suspension/Steering/Grip live Tuning Drawer
 *  - Live-3D translucent Tap-to-Drive splash + mobile portrait rotate prompt
 */
export class HUD {
  constructor(inputManager, callbacks) {
    this.input = inputManager;
    this.cb = callbacks; // { onStart, onToggleCamera, onToggleMute, onReset, onTuningChange, onQualityChange }

    this.root = document.getElementById('hud-root');
    this.fpsSamples = [];
    this._lastFpsUpdate = 0;
    this._rpmSegments = [];
    this._wheelPointerId = null;
    this._wheelStartAngle = 0;
    this._wheelBaseSteer = 0;
    this._lastSpeed = -1;
    this._lastGear = '';
    this._lastRpmBucket = -1;
    this._tuningOpen = false;
    this._qualityMode = 'auto';

    this._render();
    this._bindControls();
    this.syncSteeringModeUI();
  }

  _render() {
    const tuningRows = Object.entries(TUNING_LIMITS)
      .map(
        ([key, meta]) => `
        <label class="tune-row">
          <div class="tune-row-head">
            <span>${meta.label}</span>
            <span class="tune-val" id="tune-val-${key}">—</span>
          </div>
          <input
            type="range"
            class="tune-slider"
            id="tune-${key}"
            min="${meta.min}"
            max="${meta.max}"
            step="${meta.step}"
          />
        </label>`
      )
      .join('');

    this.root.innerHTML = `
      <!-- Live-3D Splash Screen -->
      <section id="splash-overlay" class="splash-overlay" aria-label="Start screen">
        <div class="splash-card">
          <p class="splash-eyebrow">OPEN WORLD VALLEY • NH-44 &amp; TRAILS</p>
          <h1 class="splash-title">DESI DRIVE <span>3D</span></h1>
          <p class="splash-sub">
            Drive freely across the highway loop, branching village dirt trails, Desi Fuel Plaza, and surrounding mountain hills with tuned 4-wheel RaycastVehicle physics.
          </p>
          <button id="btn-drive" class="btn-drive" type="button">
            <span>DRIVE</span>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path fill="currentColor" d="M8 5v14l11-7z"/>
            </svg>
          </button>
          <p class="splash-hints">
            Drag screen: 360° orbit &nbsp;|&nbsp; Touch: Steer &amp; Pedals &nbsp;|&nbsp; Keys: WASD • Space drift • C cam • R reset
          </p>
        </div>
      </section>

      <!-- Portrait Orientation Guide (only visible on small portrait phones) -->
      <div id="rotate-overlay" class="rotate-overlay" aria-live="polite">
        <div class="rotate-card">
          <svg class="rotate-icon" viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
            <rect x="18" y="8" width="28" height="48" rx="4" fill="none" stroke="currentColor" stroke-width="3"/>
            <circle cx="32" cy="48" r="2.2" fill="currentColor"/>
          </svg>
          <h2>Rotate to Landscape</h2>
          <p>Desi Drive 3D is tuned for 60 FPS landscape driving on mobile Chrome.</p>
        </div>
      </div>

      <!-- Top Bar (hidden on splash) -->
      <header id="hud-topbar" class="hud-topbar hidden">
        <div class="top-left">
          <span class="brand-badge">DD<span class="accent">3D</span></span>
          <span id="fps-badge" class="fps-badge" title="Live frame rate">60 FPS</span>
          <span id="surface-badge" class="surface-badge" title="Current road surface">ASPHALT</span>
        </div>

        <nav class="top-actions" aria-label="Vehicle and display controls">
          <button id="btn-time" class="icon-btn time-btn" type="button" title="Time of Day (L)" aria-label="Toggle Day, Golden Evening, or Night">
            <span id="time-label">GOLDEN</span>
          </button>
          <button id="btn-cam" class="icon-btn" type="button" title="Switch Camera (C)" aria-label="Switch camera">
            <span id="cam-label">CHASE</span>
          </button>
          <button id="btn-steer-mode" class="icon-btn" type="button" title="Toggle Steering Mode (V)" aria-label="Toggle steering wheel or buttons">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/>
              <path d="M4.2 10.5h15.6M12 10.5v9.5" stroke="currentColor" stroke-width="2" fill="none"/>
              <circle cx="12" cy="10.5" r="2" fill="currentColor"/>
            </svg>
            <span id="steer-label">BTN</span>
          </button>
          <button id="btn-audio" class="icon-btn" type="button" title="Mute Audio (M)" aria-label="Toggle audio">
            <svg id="audio-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.48 4.48 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z"/>
            </svg>
          </button>
          <button id="btn-upright" class="icon-btn" type="button" title="Flip Car Upright (U)" aria-label="Flip car upright">
            <span>FIX</span>
          </button>
          <button id="btn-reset" class="icon-btn" type="button" title="Reset Car to Road (R)" aria-label="Reset vehicle">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" d="M4 12a8 8 0 1 0 2.3-5.6L4 9m0-5v5h5"/>
            </svg>
          </button>
          <button id="btn-tune" class="icon-btn" type="button" title="Suspension & Handling Tuning" aria-label="Open tuning drawer">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 7h10m4 0h2M4 17h4m4 0h8M14 5v4M8 15v4"/>
            </svg>
          </button>
          <button id="btn-fs" class="icon-btn" type="button" title="Fullscreen" aria-label="Toggle fullscreen">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>
            </svg>
          </button>
        </nav>
      </header>

      <!-- Collapsible Live Physics Tuning Drawer -->
      <aside id="tune-drawer" class="tune-drawer hidden" aria-label="Physics tuning">
        <div class="tune-head">
          <h3>SETUP &amp; SUSPENSION</h3>
          <button id="btn-tune-close" class="tune-close" type="button" aria-label="Close tuning">&times;</button>
        </div>
        ${tuningRows}
        <div class="tune-footer">
          <div class="tune-quality">
            <span>Graphics</span>
            <button id="btn-quality" class="quality-chip" type="button">AUTO</button>
          </div>
          <button id="btn-tune-reset" class="btn-tune-reset" type="button">Defaults</button>
        </div>
      </aside>

      <!-- Automotive Instrument Cluster (Bottom Center) -->
      <section id="hud-cluster" class="hud-cluster hidden" aria-label="Vehicle telemetry">
        <div class="rpm-bar-wrap">
          <div class="rpm-ticks">
            <span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span class="red">7</span>
          </div>
          <div id="rpm-track" class="rpm-track"></div>
        </div>

        <div class="cluster-main">
          <div class="speed-gauge">
            <svg class="speed-arc-svg" viewBox="0 0 120 72" aria-hidden="true">
              <path class="arc-bg" d="M 14 62 A 48 48 0 0 1 106 62" />
              <path id="speed-arc-fill" class="arc-fill" d="M 14 62 A 48 48 0 0 1 106 62" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" />
            </svg>
            <div class="speed-readout">
              <span id="hud-speed" class="speed-num">0</span>
              <span class="speed-unit">KM/H</span>
            </div>
          </div>

          <div class="gear-panel">
            <span class="gear-caption">GEAR</span>
            <span id="hud-gear" class="gear-value">1</span>
            <div class="status-lamps">
              <span id="lamp-drift" class="lamp">DRIFT</span>
              <span id="lamp-brk" class="lamp">BRK</span>
            </div>
          </div>
        </div>
      </section>

      <!-- Left Thumb Controls (Steering Buttons OR Toggleable Steering Wheel) -->
      <div id="controls-left" class="controls-left hidden">
        <div id="steer-buttons" class="steer-buttons">
          <button id="btn-left" class="ctrl-btn steer-btn" type="button" aria-label="Steer left">
            <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
              <path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/>
            </svg>
          </button>
          <button id="btn-right" class="ctrl-btn steer-btn" type="button" aria-label="Steer right">
            <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
              <path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/>
            </svg>
          </button>
        </div>

        <div id="steer-wheel-wrap" class="steer-wheel-wrap hidden" aria-label="Touch steering wheel">
          <div id="steer-wheel" class="steer-wheel" role="slider" aria-label="Steering wheel" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0">
            <svg viewBox="0 0 180 180" width="144" height="144" aria-hidden="true">
              <!-- Outer leather rim -->
              <circle cx="90" cy="90" r="76" fill="rgba(16,20,26,0.42)" stroke="rgba(235,240,248,0.88)" stroke-width="16"/>
              <circle cx="90" cy="90" r="68" fill="none" stroke="rgba(10,12,16,0.55)" stroke-width="2"/>
              <!-- Center 12 o'clock motorsport stripe -->
              <rect x="83" y="6" width="14" height="18" rx="3" fill="#e85a2a"/>
              <!-- Sculpted spokes -->
              <path d="M22 92h44l10 14H28z" fill="rgba(210,218,228,0.82)"/>
              <path d="M158 92h-44l-10 14h48z" fill="rgba(210,218,228,0.82)"/>
              <path d="M80 112h20l6 52H74z" fill="rgba(210,218,228,0.82)"/>
              <!-- Horn pad -->
              <circle cx="90" cy="94" r="24" fill="#171b22" stroke="rgba(255,255,255,0.28)" stroke-width="2"/>
              <text x="90" y="99" text-anchor="middle" fill="#e85a2a" font-family="Rajdhani,sans-serif" font-weight="700" font-size="14" letter-spacing="1.5">DD</text>
            </svg>
          </div>
        </div>
      </div>

      <!-- Right Thumb Controls (Pedals + Handbrake Drift) -->
      <div id="controls-right" class="controls-right hidden">
        <button id="btn-handbrake" class="ctrl-btn hb-btn" type="button" aria-label="Handbrake drift">
          <span class="hb-icon">P</span>
          <span class="hb-label">DRIFT</span>
        </button>
        <div class="pedal-row">
          <button id="btn-brake" class="ctrl-btn pedal-btn brake-pedal" type="button" aria-label="Brake or reverse">
            <span class="pedal-grooves"></span>
            <span class="pedal-label">BRK</span>
          </button>
          <button id="btn-gas" class="ctrl-btn pedal-btn gas-pedal" type="button" aria-label="Accelerator">
            <span class="pedal-grooves"></span>
            <span class="pedal-label">GAS</span>
          </button>
        </div>
      </div>
    `;

    // Build 20 crisp LED RPM bar segments
    const track = document.getElementById('rpm-track');
    for (let i = 0; i < 20; i++) {
      const seg = document.createElement('span');
      seg.className = i >= 16 ? 'rpm-seg red' : i >= 12 ? 'rpm-seg amber' : 'rpm-seg';
      track.appendChild(seg);
      this._rpmSegments.push(seg);
    }

    // Cache hot DOM refs so update() never calls getElementById every frame
    this.el = {
      splash: document.getElementById('splash-overlay'),
      topbar: document.getElementById('hud-topbar'),
      cluster: document.getElementById('hud-cluster'),
      controlsLeft: document.getElementById('controls-left'),
      controlsRight: document.getElementById('controls-right'),
      steerButtons: document.getElementById('steer-buttons'),
      steerWheelWrap: document.getElementById('steer-wheel-wrap'),
      steerWheel: document.getElementById('steer-wheel'),
      steerLabel: document.getElementById('steer-label'),
      camLabel: document.getElementById('cam-label'),
      timeLabel: document.getElementById('time-label'),
      uprightBtn: document.getElementById('btn-upright'),
      fpsBadge: document.getElementById('fps-badge'),
      surfaceBadge: document.getElementById('surface-badge'),
      speedNum: document.getElementById('hud-speed'),
      speedArc: document.getElementById('speed-arc-fill'),
      gearVal: document.getElementById('hud-gear'),
      lampDrift: document.getElementById('lamp-drift'),
      lampBrk: document.getElementById('lamp-brk'),
      tuneDrawer: document.getElementById('tune-drawer'),
      audioBtn: document.getElementById('btn-audio'),
      qualityBtn: document.getElementById('btn-quality'),
    };
  }

  _bindControls() {
    // Start button
    document.getElementById('btn-drive').addEventListener('click', () => {
      this.el.splash.classList.add('hidden');
      this.el.topbar.classList.remove('hidden');
      this.el.cluster.classList.remove('hidden');
      this.el.controlsLeft.classList.remove('hidden');
      this.el.controlsRight.classList.remove('hidden');
      if (this.cb.onStart) this.cb.onStart();
    });

    // Multi-touch pointer-captured button bindings
    this._bindHoldButton('btn-left', 'left');
    this._bindHoldButton('btn-right', 'right');
    this._bindHoldButton('btn-gas', 'throttle');
    this._bindHoldButton('btn-brake', 'brake');
    this._bindHoldButton('btn-handbrake', 'handbrake');

    // Touch Steering Wheel (radial drag with dead-center horizontal fallback)
    const wheel = this.el.steerWheel;
    wheel.addEventListener('pointerdown', (e) => {
      if (this._wheelPointerId !== null) return;
      e.preventDefault();
      this._wheelPointerId = e.pointerId;
      wheel.setPointerCapture(e.pointerId);
      wheel.classList.add('active');
      this._wheelBaseSteer = this.input.wheelSteer;
      this._wheelStartAngle = this._pointerAngle(e, wheel);
      this._updateWheelFromPointer(e, wheel);
    });

    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._wheelPointerId) return;
      e.preventDefault();
      this._updateWheelFromPointer(e, wheel);
    });

    const releaseWheel = (e) => {
      if (e.pointerId !== this._wheelPointerId) return;
      this._wheelPointerId = null;
      wheel.classList.remove('active');
      this.input.setWheelSteer(this.input.wheelSteer, false);
    };
    wheel.addEventListener('pointerup', releaseWheel);
    wheel.addEventListener('pointercancel', releaseWheel);

    // Top bar utility buttons
    document.getElementById('btn-time').addEventListener('click', () => {
      if (this.cb.onCycleLighting) this.cb.onCycleLighting();
    });

    document.getElementById('btn-cam').addEventListener('click', () => {
      if (this.cb.onToggleCamera) this.cb.onToggleCamera();
    });

    document.getElementById('btn-steer-mode').addEventListener('click', () => {
      this.input.toggleSteeringMode();
      this.syncSteeringModeUI();
    });

    document.getElementById('btn-audio').addEventListener('click', () => {
      if (this.cb.onToggleMute) {
        const muted = this.cb.onToggleMute();
        this.syncAudioUI(muted);
      }
    });

    document.getElementById('btn-upright').addEventListener('click', () => {
      if (this.cb.onFlipUpright) this.cb.onFlipUpright();
    });

    document.getElementById('btn-reset').addEventListener('click', () => {
      if (this.cb.onReset) this.cb.onReset();
    });

    document.getElementById('btn-tune').addEventListener('click', () => {
      this._tuningOpen = !this._tuningOpen;
      this.el.tuneDrawer.classList.toggle('hidden', !this._tuningOpen);
    });

    document.getElementById('btn-tune-close').addEventListener('click', () => {
      this._tuningOpen = false;
      this.el.tuneDrawer.classList.add('hidden');
    });

    document.getElementById('btn-fs').addEventListener('click', () => {
      this._toggleFullscreen();
    });

    // Tuning sliders
    for (const key of Object.keys(TUNING_LIMITS)) {
      const slider = document.getElementById(`tune-${key}`);
      const valEl = document.getElementById(`tune-val-${key}`);
      slider.addEventListener('input', () => {
        const val = parseFloat(slider.value);
        valEl.textContent = this._formatTuningValue(key, val);
        if (this.cb.onTuningChange) this.cb.onTuningChange({ [key]: val });
      });
    }

    document.getElementById('btn-tune-reset').addEventListener('click', () => {
      if (this.cb.onResetTuning) this.cb.onResetTuning();
    });

    document.getElementById('btn-quality').addEventListener('click', () => {
      this._qualityMode =
        this._qualityMode === 'auto' ? 'high' : this._qualityMode === 'high' ? 'low' : 'auto';
      this.el.qualityBtn.textContent = this._qualityMode.toUpperCase();
      if (this.cb.onQualityChange) this.cb.onQualityChange(this._qualityMode);
    });
  }

  _bindHoldButton(elementId, controlName) {
    const btn = document.getElementById(elementId);
    const activePointers = new Set();

    const press = (e) => {
      e.preventDefault();
      activePointers.add(e.pointerId);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unsupported
      }
      btn.classList.add('active');
      this.input.setTouchControl(controlName, true);
    };

    const release = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        btn.classList.remove('active');
        this.input.setTouchControl(controlName, false);
      }
    };

    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _pointerAngle(e, el) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    return Math.atan2(e.clientY - cy, e.clientX - cx);
  }

  _updateWheelFromPointer(e, el) {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);

    let norm;
    if (dist < 22) {
      // Smooth horizontal fallback if finger starts near horn pad
      norm = dx / (rect.width * 0.42);
    } else {
      const ang = Math.atan2(dy, dx);
      let delta = ang - this._wheelStartAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      norm = this._wheelBaseSteer + delta / (Math.PI * 0.58);
    }
    this.input.setWheelSteer(norm, true);
  }

  _toggleFullscreen() {
    const doc = document;
    const el = document.documentElement;
    if (!doc.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          }
        })
        .catch(() => {});
    } else if (doc.fullscreenElement && doc.exitFullscreen) {
      doc.exitFullscreen().catch(() => {});
    }
  }

  _formatTuningValue(key, val) {
    if (key === 'maxAngleLowSpeed') return `${Math.round((val * 180) / Math.PI)}°`;
    if (key === 'suspensionRestLength') return `${val.toFixed(2)}m`;
    if (key === 'gripMultiplier') return `${Math.round(val * 100)}%`;
    if (key === 'suspensionStiffness') return `${Math.round(val)}`;
    return val.toFixed(1);
  }

  syncTuningUI(tuning) {
    for (const key of Object.keys(TUNING_LIMITS)) {
      const val = tuning[key];
      if (val === undefined) continue;
      const slider = document.getElementById(`tune-${key}`);
      const valEl = document.getElementById(`tune-val-${key}`);
      if (slider) slider.value = String(val);
      if (valEl) valEl.textContent = this._formatTuningValue(key, val);
    }
  }

  syncSteeringModeUI() {
    const isWheel = this.input.steeringMode === 'wheel';
    this.el.steerButtons.classList.toggle('hidden', isWheel);
    this.el.steerWheelWrap.classList.toggle('hidden', !isWheel);
    this.el.steerLabel.textContent = isWheel ? 'WHEEL' : 'BTN';
  }

  syncCameraUI(mode) {
    this.el.camLabel.textContent = mode === 'hood' ? 'HOOD' : 'CHASE';
  }

  syncLightingUI(label) {
    if (this.el.timeLabel) this.el.timeLabel.textContent = label;
  }

  syncAudioUI(muted) {
    this.el.audioBtn.classList.toggle('muted', muted);
  }

  /**
   * Lightweight per-frame telemetry DOM refresh (skips unchanged strings/attributes).
   */
  update(telemetry, frameDt, nowMs) {
    // 1. Speedometer digits & radial arc
    if (telemetry.speedKmh !== this._lastSpeed) {
      this._lastSpeed = telemetry.speedKmh;
      this.el.speedNum.textContent = String(telemetry.speedKmh);
      const ratio = Math.min(1, telemetry.speedKmh / 190);
      this.el.speedArc.style.strokeDashoffset = String((1 - ratio) * 100);
    }

    // 2. Gear indicator
    if (telemetry.gearLabel !== this._lastGear) {
      this._lastGear = telemetry.gearLabel;
      this.el.gearVal.textContent = telemetry.gearLabel;
      this.el.gearVal.classList.toggle('reverse', telemetry.gear === -1);
    }

    // 3. 20-segment RPM bar
    const lit = Math.round(telemetry.rpmRatio * 20);
    if (lit !== this._lastRpmBucket) {
      this._lastRpmBucket = lit;
      for (let i = 0; i < 20; i++) {
        this._rpmSegments[i].classList.toggle('lit', i < lit);
      }
      this.el.cluster.classList.toggle('redline', lit >= 18);
    }

    // 4. Micro status lamps + surface badge + flip/stuck button pulse
    this.el.lampDrift.classList.toggle('on', telemetry.isDrifting || telemetry.handbrake);
    this.el.lampBrk.classList.toggle('on', telemetry.isBraking);
    if (this.el.uprightBtn) {
      this.el.uprightBtn.classList.toggle('alert', !!(telemetry.isFlipped || telemetry.isStuck));
    }
    if (telemetry.surface !== this._lastSurface) {
      this._lastSurface = telemetry.surface;
      const label =
        telemetry.surface === 'speed_breaker'
          ? 'BUMP'
          : (telemetry.surface || 'asphalt').toUpperCase();
      this.el.surfaceBadge.textContent = label;
      this.el.surfaceBadge.classList.toggle('offroad', !!telemetry.isOffRoad && telemetry.surface !== 'water');
      this.el.surfaceBadge.classList.toggle('water', telemetry.surface === 'water');
    }

    // 5. Rotating touch steering wheel animation
    if (this.input.steeringMode === 'wheel') {
      const deg = this.input.wheelSteer * 105;
      this.el.steerWheel.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      this.el.steerWheel.setAttribute('aria-valuenow', String(Math.round(this.input.wheelSteer * 100)));
    }

    // 6. Discreet FPS badge updated twice per second
    if (frameDt > 0 && frameDt < 0.5) {
      this.fpsSamples.push(1 / frameDt);
      if (this.fpsSamples.length > 24) this.fpsSamples.shift();
    }
    if (nowMs - this._lastFpsUpdate > 450 && this.fpsSamples.length > 0) {
      this._lastFpsUpdate = nowMs;
      const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
      const rounded = Math.round(avg);
      this.el.fpsBadge.textContent = `${rounded} FPS`;
      this.el.fpsBadge.classList.toggle('warn', rounded < 45);
    }
  }
}
