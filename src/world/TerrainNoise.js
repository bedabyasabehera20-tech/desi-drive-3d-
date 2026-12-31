/**
 * Fast, deterministic 2D gradient / value noise with fBM and ridged multifractal octaves.
 * Zero external dependencies — built for fast terrain generation on mobile CPUs.
 */
export class TerrainNoise {
  constructor(seed = 442026) {
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;

    // Deterministic Fisher-Yates shuffle
    let s = seed >>> 0;
    const rand = () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];

    // 8 unit gradient directions for smooth non-blocky hills
    this.grads = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [0.7071, 0.7071], [-0.7071, 0.7071],
      [0.7071, -0.7071], [-0.7071, -0.7071],
    ];
  }

  _fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  _gradDot(hash, x, y) {
    const g = this.grads[hash & 7];
    return g[0] * x + g[1] * y;
  }

  /**
   * Smooth 2D gradient noise in approximately [-1, 1].
   */
  noise2D(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;

    const X = xi & 255;
    const Y = yi & 255;

    const u = this._fade(xf);
    const v = this._fade(yf);

    const aa = this.perm[this.perm[X] + Y];
    const ab = this.perm[this.perm[X] + Y + 1];
    const ba = this.perm[this.perm[X + 1] + Y];
    const bb = this.perm[this.perm[X + 1] + Y + 1];

    const x1 =
      this._gradDot(aa, xf, yf) +
      u * (this._gradDot(ba, xf - 1, yf) - this._gradDot(aa, xf, yf));
    const x2 =
      this._gradDot(ab, xf, yf - 1) +
      u * (this._gradDot(bb, xf - 1, yf - 1) - this._gradDot(ab, xf, yf - 1));

    return x1 + v * (x2 - x1);
  }

  /**
   * Multi-octave fractal Brownian motion in roughly [-1, 1].
   */
  fbm(x, y, octaves = 4, lacunarity = 2.04, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise2D(x * freq, y * freq);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  }

  /**
   * Ridged multifractal noise in [0, 1] for crisp rocky mountain crests & ridges.
   */
  ridged(x, y, octaves = 4) {
    let sum = 0;
    let amp = 0.55;
    let freq = 1;
    let weight = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1.0 - Math.abs(this.noise2D(x * freq, y * freq));
      n = n * n * weight;
      weight = Math.max(0.15, Math.min(1.0, n * 1.6));
      sum += n * amp;
      norm += amp;
      freq *= 2.1;
      amp *= 0.48;
    }
    return norm > 0 ? sum / norm : 0;
  }
}
