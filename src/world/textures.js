import * as THREE from 'three';

function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Matte dry daytime highway asphalt PBR texture set (albedo, roughness, bump).
 */
export function createAsphaltTextures(maxAnisotropy = 4) {
  const w = 512;
  const h = 512;
  const rand = mulberry32(4401);

  const albedoCanvas = createCanvas(w, h);
  const actx = albedoCanvas.getContext('2d');
  const roughCanvas = createCanvas(w, h);
  const rctx = roughCanvas.getContext('2d');
  const bumpCanvas = createCanvas(w, h);
  const bctx = bumpCanvas.getContext('2d');

  // Dry matte warm-charcoal asphalt
  actx.fillStyle = '#2e3136';
  actx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#e6e6e6';
  rctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  // Paved dusty shoulders
  const shoulderW = w * 0.155;
  actx.fillStyle = '#3d4043';
  actx.fillRect(0, 0, shoulderW, h);
  actx.fillRect(w - shoulderW, 0, shoulderW, h);
  rctx.fillStyle = '#f2f2f2';
  rctx.fillRect(0, 0, shoulderW, h);
  rctx.fillRect(w - shoulderW, 0, shoulderW, h);

  // Subtle matte tire wear darkening
  const tireBands = [0.27, 0.39, 0.61, 0.73];
  for (const bx of tireBands) {
    const cx = bx * w;
    const grad = actx.createLinearGradient(cx - 26, 0, cx + 26, 0);
    grad.addColorStop(0, 'rgba(18,20,23,0)');
    grad.addColorStop(0.5, 'rgba(18,20,23,0.28)');
    grad.addColorStop(1, 'rgba(18,20,23,0)');
    actx.fillStyle = grad;
    actx.fillRect(cx - 26, 0, 52, h);

    const rgrad = rctx.createLinearGradient(cx - 24, 0, cx + 24, 0);
    rgrad.addColorStop(0, 'rgba(205,205,205,0)');
    rgrad.addColorStop(0.5, 'rgba(198,198,198,0.35)');
    rgrad.addColorStop(1, 'rgba(205,205,205,0)');
    rctx.fillStyle = rgrad;
    rctx.fillRect(cx - 24, 0, 48, h);
  }

  // Fine mineral aggregate speckle
  for (let i = 0; i < 18000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const s = rand() < 0.85 ? 1.5 : 2.5;
    const v = 38 + Math.floor(rand() * 34);
    const tint = rand() < 0.2 ? 6 : 0;
    actx.fillStyle = `rgba(${v + tint},${v + tint * 0.5},${v},0.48)`;
    actx.fillRect(x, y, s, s);
    const bv = 105 + Math.floor(rand() * 55);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.45)`;
    bctx.fillRect(x, y, s, s);
  }

  // Subtle tar patch streaks
  actx.strokeStyle = 'rgba(22,23,26,0.28)';
  actx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const sx = shoulderW + rand() * (w - shoulderW * 2);
    actx.beginPath();
    actx.moveTo(sx, 0);
    actx.bezierCurveTo(
      sx + (rand() - 0.5) * 14, h * 0.35,
      sx + (rand() - 0.5) * 14, h * 0.7,
      sx, h
    );
    actx.stroke();
  }

  // Solid outer edge lines + shoulder amber rumble tabs
  const lineW = 11;
  actx.fillStyle = '#ebedf0';
  actx.fillRect(shoulderW - lineW * 0.5, 0, lineW, h);
  actx.fillRect(w - shoulderW - lineW * 0.5, 0, lineW, h);
  actx.fillStyle = 'rgba(226, 178, 56, 0.38)';
  for (let y = 0; y < h; y += 64) {
    actx.fillRect(10, y + 10, 14, 24);
    actx.fillRect(w - 24, y + 10, 14, 24);
  }

  // Dashed yellow-amber highway divider
  actx.fillStyle = '#f2c94c';
  const dashW = 11;
  actx.fillRect(w * 0.5 - dashW * 0.5, 36, dashW, 184);
  actx.fillRect(w * 0.5 - dashW * 0.5, 292, dashW, 184);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.min(4, maxAnisotropy);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = Math.min(4, maxAnisotropy);

  return { map, roughnessMap, bumpMap };
}

/**
 * High-visibility yellow/black hazard stripes for speed breakers.
 */
export function createSpeedBreakerTexture(maxAnisotropy = 4) {
  const c = createCanvas(512, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b1d21';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#f5be19';
  const stripes = 8;
  const sw = 512 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.beginPath();
    ctx.moveTo(i * sw, 256);
    ctx.lineTo(i * sw + sw * 0.5, 256);
    ctx.lineTo(i * sw + sw * 0.9, 0);
    ctx.lineTo(i * sw + sw * 0.4, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(20,20,20,0.22)';
  ctx.fillRect(0, 0, 512, 26);
  ctx.fillRect(0, 230, 512, 26);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Neutral high-frequency organic ground noise texture multiplied onto
 * height + slope-based terrain vertex colors (eliminates flat plastic look!).
 */
export function createTerrainNoiseTexture(maxAnisotropy = 4) {
  const size = 256;
  const rand = mulberry32(9912);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 4.2;
    const v = 192 + Math.floor(rand() * 58);
    ctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.34)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine grit speckles for close-up ground speed sensation
  for (let i = 0; i < 5000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 155 + Math.floor(rand() * 85);
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(96, 96);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Dusty sunbaked Indian village dirt trail with soft feathered alpha edges and tire ruts.
 */
export function createDirtRoadTexture(maxAnisotropy = 4) {
  const w = 256;
  const h = 256;
  const rand = mulberry32(3107);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');

  // Clear transparent edges so trail blends naturally into grass!
  ctx.clearRect(0, 0, w, h);

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(156, 121, 82, 0.0)');
  grad.addColorStop(0.14, 'rgba(156, 121, 82, 0.92)');
  grad.addColorStop(0.5, 'rgba(176, 138, 94, 0.98)');
  grad.addColorStop(0.86, 'rgba(156, 121, 82, 0.92)');
  grad.addColorStop(1.0, 'rgba(156, 121, 82, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Darker compacted wheel tracks
  for (const bx of [0.32, 0.68]) {
    const cx = bx * w;
    const rg = ctx.createLinearGradient(cx - 24, 0, cx + 24, 0);
    rg.addColorStop(0, 'rgba(112, 82, 52, 0)');
    rg.addColorStop(0.5, 'rgba(112, 82, 52, 0.42)');
    rg.addColorStop(1, 'rgba(112, 82, 52, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(cx - 24, 0, 48, h);
  }

  // Scattered gravel pebbles inside road bounds
  for (let i = 0; i < 4200; i++) {
    const x = 22 + rand() * (w - 44);
    const y = rand() * h;
    const v = 90 + Math.floor(rand() * 90);
    ctx.fillStyle = `rgba(${v + 28},${v + 8},${v - 20},0.34)`;
    ctx.fillRect(x, y, rand() < 0.8 ? 2 : 3.5, rand() < 0.8 ? 2 : 3.5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Clean weathered concrete apron texture for the Petrol Pump / Rest Plaza.
 */
export function createPlazaConcreteTexture(maxAnisotropy = 4) {
  const size = 256;
  const rand = mulberry32(7211);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#8b8e91';
  ctx.fillRect(0, 0, size, size);

  // Subtle expansion joint grid
  ctx.strokeStyle = 'rgba(60, 62, 66, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
  }

  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 120 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgba(${v},${v},${v - 2},0.32)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Saffron / amber Indian highway fuel station canopy fascia sign.
 */
export function createFuelCanopyTexture() {
  const c = createCanvas(1024, 160);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#14448c';
  ctx.fillRect(0, 0, 1024, 160);
  ctx.fillStyle = '#e85a2a';
  ctx.fillRect(0, 0, 1024, 46);
  ctx.fillStyle = '#f5be19';
  ctx.fillRect(0, 134, 1024, 26);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 62px sans-serif';
  ctx.fillText('DESI FUEL  •  24/7 REST PLAZA', 512, 112);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft radial cloud sprite for off-road dusty tire plumes & drift smoke.
 */
export function createDustParticleTexture() {
  const c = createCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.5, 'rgba(240,234,224,0.38)');
  g.addColorStop(1, 'rgba(240,234,224,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createGuardrailTexture() {
  const c = createCanvas(256, 64);
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0.0, '#c8d0d8');
  grad.addColorStop(0.22, '#eef2f5');
  grad.addColorStop(0.45, '#8c96a2');
  grad.addColorStop(0.55, '#d8dfe6');
  grad.addColorStop(0.78, '#eef2f5');
  grad.addColorStop(1.0, '#7c8590');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#5c646d';
  for (let x = 32; x < 256; x += 64) ctx.fillRect(x - 2, 28, 4, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGantrySignTexture() {
  const c = createCanvas(1024, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d6338';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#f4f7f5';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 220);

  ctx.fillStyle = '#f5be19';
  ctx.fillRect(54, 62, 136, 132);
  ctx.fillStyle = '#11161b';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NH', 122, 118);
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText('44', 122, 174);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = 'bold 72px sans-serif';
  ctx.fillText('DESI DRIVE 3D', 230, 118);

  ctx.fillStyle = '#d7eee2';
  ctx.font = 'bold 25px sans-serif';
  ctx.fillText('OPEN WORLD VALLEY  •  FUEL PLAZA  •  OFF-ROAD TRAILS', 230, 180);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBreakerWarningTexture() {
  const c = createCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8f9fa';
  ctx.fillRect(0, 0, 256, 256);
  ctx.beginPath();
  ctx.moveTo(128, 18);
  ctx.lineTo(240, 224);
  ctx.lineTo(16, 224);
  ctx.closePath();
  ctx.fillStyle = '#f7f8f9';
  ctx.fill();
  ctx.lineWidth = 20;
  ctx.strokeStyle = '#d62828';
  ctx.stroke();
  ctx.fillStyle = '#1a1d21';
  ctx.fillRect(58, 180, 140, 12);
  ctx.beginPath();
  ctx.arc(128, 180, 38, Math.PI, 0, false);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
