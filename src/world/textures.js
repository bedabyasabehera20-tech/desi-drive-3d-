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
 * Converts a grayscale height canvas into a true tangent-space PBR NormalMap texture
 * using a fast 3x3 Sobel filter (zero external image assets!).
 */
function heightToNormalTexture(heightCanvas, strength = 2.0, repeat = [1, 1], maxAniso = 4) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d');
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = createCanvas(w, h);
  const outCtx = outCanvas.getContext('2d');
  const out = outCtx.createImageData(w, h);
  const d = out.data;

  const sample = (x, y) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const tc = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const ml = sample(x - 1, y);
      const mr = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const bc = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const i = (y * w + x) * 4;
      d[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  outCtx.putImageData(out, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = Math.min(4, maxAniso);
  return tex;
}

/**
 * Rough grainy daytime highway asphalt PBR texture set (albedo + roughness + normal map).
 */
export function createAsphaltTextures(maxAnisotropy = 4) {
  const w = 512;
  const h = 512;
  const rand = mulberry32(4401);

  const albedoCanvas = createCanvas(w, h);
  const actx = albedoCanvas.getContext('2d');
  const roughCanvas = createCanvas(w, h);
  const rctx = roughCanvas.getContext('2d');
  const heightCanvas = createCanvas(w, h);
  const hctx = heightCanvas.getContext('2d');

  actx.fillStyle = '#2d3035';
  actx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#e8e8e8';
  rctx.fillRect(0, 0, w, h);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, w, h);

  const shoulderW = w * 0.155;
  actx.fillStyle = '#3c3f43';
  actx.fillRect(0, 0, shoulderW, h);
  actx.fillRect(w - shoulderW, 0, shoulderW, h);
  rctx.fillStyle = '#f2f2f2';
  rctx.fillRect(0, 0, shoulderW, h);
  rctx.fillRect(w - shoulderW, 0, shoulderW, h);

  for (const bx of [0.27, 0.39, 0.61, 0.73]) {
    const cx = bx * w;
    const grad = actx.createLinearGradient(cx - 26, 0, cx + 26, 0);
    grad.addColorStop(0, 'rgba(18,20,23,0)');
    grad.addColorStop(0.5, 'rgba(16,18,21,0.30)');
    grad.addColorStop(1, 'rgba(18,20,23,0)');
    actx.fillStyle = grad;
    actx.fillRect(cx - 26, 0, 52, h);

    const rg = rctx.createLinearGradient(cx - 24, 0, cx + 24, 0);
    rg.addColorStop(0, 'rgba(205,205,205,0)');
    rg.addColorStop(0.5, 'rgba(198,198,198,0.35)');
    rg.addColorStop(1, 'rgba(205,205,205,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(cx - 24, 0, 48, h);
  }

  for (let i = 0; i < 20000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const s = rand() < 0.85 ? 1.5 : 2.5;
    const v = 36 + Math.floor(rand() * 38);
    actx.fillStyle = `rgba(${v + (rand() < 0.2 ? 6 : 0)},${v + 2},${v},0.48)`;
    actx.fillRect(x, y, s, s);
    const hv = 90 + Math.floor(rand() * 80);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, s, s);
  }

  actx.strokeStyle = 'rgba(20,21,24,0.28)';
  actx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const sx = shoulderW + rand() * (w - shoulderW * 2);
    actx.beginPath();
    actx.moveTo(sx, 0);
    actx.bezierCurveTo(sx + (rand() - 0.5) * 14, h * 0.35, sx + (rand() - 0.5) * 14, h * 0.7, sx, h);
    actx.stroke();
  }

  const lineW = 11;
  actx.fillStyle = '#ebedf0';
  actx.fillRect(shoulderW - lineW * 0.5, 0, lineW, h);
  actx.fillRect(w - shoulderW - lineW * 0.5, 0, lineW, h);
  actx.fillStyle = 'rgba(226, 178, 56, 0.42)';
  for (let y = 0; y < h; y += 64) {
    actx.fillRect(10, y + 10, 14, 24);
    actx.fillRect(w - 24, y + 10, 14, 24);
  }
  actx.fillStyle = '#f2c94c';
  actx.fillRect(w * 0.5 - 5.5, 36, 11, 184);
  actx.fillRect(w * 0.5 - 5.5, 292, 11, 184);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heightCanvas, 1.35, [1, 1], maxAnisotropy);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;

  return { map, roughnessMap, normalMap };
}

/**
 * Weathered stone / plaster wall PBR texture set for Village Bazaar & Dhaba walls.
 */
export function createPlasterTextures(maxAnisotropy = 4) {
  const s = 256;
  const rand = mulberry32(5521);
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  const h = createCanvas(s, s);
  const hctx = h.getContext('2d');

  ctx.fillStyle = '#e5ded2';
  ctx.fillRect(0, 0, s, s);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, s, s);

  // Subtle horizontal stucco weathering + faint masonry bands
  for (let y = 0; y < s; y += 32) {
    ctx.fillStyle = 'rgba(130,115,96,0.08)';
    ctx.fillRect(0, y, s, 2);
    hctx.fillStyle = 'rgba(60,60,60,0.4)';
    hctx.fillRect(0, y, s, 2);
  }
  for (let i = 0; i < 4500; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const v = 185 + Math.floor(rand() * 58);
    ctx.fillStyle = `rgba(${v},${v - 6},${v - 14},0.22)`;
    ctx.fillRect(x, y, 3, 3);
    const hv = 95 + Math.floor(rand() * 70);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
    hctx.fillRect(x, y, 3, 3);
  }
  // Subtle damp base stain near ground
  const g = ctx.createLinearGradient(0, s * 0.72, 0, s);
  g.addColorStop(0, 'rgba(92,80,62,0)');
  g.addColorStop(1, 'rgba(92,80,62,0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, s * 0.72, s, s * 0.28);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(h, 1.4, [1, 1], maxAnisotropy);
  return { map, normalMap };
}

/**
 * Grainy timber wood PBR texture set (for bridge deck rails, jetty, dhaba tables, fences).
 */
export function createWoodTextures(maxAnisotropy = 4) {
  const s = 256;
  const rand = mulberry32(6613);
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  const h = createCanvas(s, s);
  const hctx = h.getContext('2d');

  ctx.fillStyle = '#7c5634';
  ctx.fillRect(0, 0, s, s);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, s, s);

  // Horizontal planks & fine grain fibers
  for (let y = 0; y < s; y += 32) {
    ctx.fillStyle = 'rgba(35,20,10,0.45)';
    ctx.fillRect(0, y, s, 2);
    hctx.fillStyle = 'rgb(30,30,30)';
    hctx.fillRect(0, y, s, 2);
  }
  for (let i = 0; i < 900; i++) {
    const y = rand() * s;
    const tone = rand() < 0.5 ? 'rgba(60,38,18,0.22)' : 'rgba(155,112,68,0.20)';
    ctx.fillStyle = tone;
    ctx.fillRect(0, y, s, 1 + rand() * 2);
    const hv = 100 + Math.floor(rand() * 65);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.3)`;
    hctx.fillRect(0, y, s, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(h, 1.8, [1, 1], maxAnisotropy);
  return { map, normalMap };
}

/**
 * Terracotta roof shingle tile PBR texture set.
 */
export function createTileRoofTextures(maxAnisotropy = 4) {
  const s = 256;
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  const h = createCanvas(s, s);
  const hctx = h.getContext('2d');
  const rand = mulberry32(2291);

  ctx.fillStyle = '#9c4324';
  ctx.fillRect(0, 0, s, s);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, s, s);

  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const offset = row % 2 === 0 ? 0 : 16;
    for (let x = -16; x < s + 16; x += 32) {
      const shade = Math.floor((rand() - 0.5) * 26);
      ctx.fillStyle = `rgb(${164 + shade},${72 + Math.floor(shade * 0.4)},${38 + Math.floor(shade * 0.25)})`;
      ctx.fillRect(x + offset + 1, y + 1, 30, 30);
      hctx.fillStyle = `rgb(${150 + shade},${150 + shade},${150 + shade})`;
      hctx.fillRect(x + offset + 2, y + 2, 28, 28);
    }
    ctx.fillStyle = 'rgba(40,14,6,0.45)';
    ctx.fillRect(0, y + 29, s, 3);
    hctx.fillStyle = 'rgb(40,40,40)';
    hctx.fillRect(0, y + 29, s, 3);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(h, 2.2, [2, 2], maxAnisotropy);
  return { map, normalMap };
}

export function createShopSignTexture(label, bg = '#154b38', fg = '#ffe8a8') {
  const c = createCanvas(512, 112);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 112);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 96);
  ctx.fillStyle = fg;
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 58);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAwningTexture(colorHex = '#d94826') {
  const c = createCanvas(256, 128);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorHex : '#f5f0e6';
    ctx.fillRect(i * 32, 0, 32, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPriceTotemTexture() {
  const c = createCanvas(256, 384);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e2444';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#e85a2a';
  ctx.fillRect(0, 0, 256, 86);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('DESI FUEL', 128, 56);

  ctx.fillStyle = '#f5be19';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('PETROL', 128, 146);
  ctx.fillStyle = '#7effa8';
  ctx.font = 'bold 48px monospace';
  ctx.fillText('₹104.2', 128, 200);

  ctx.fillStyle = '#f5be19';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('DIESEL', 128, 272);
  ctx.fillStyle = '#ffe580';
  ctx.font = 'bold 48px monospace';
  ctx.fillText('₹92.5', 128, 328);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpeedBreakerTexture(maxAnisotropy = 4) {
  const c = createCanvas(512, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1b1d21';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#f5be19';
  const sw = 512 / 8;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * sw, 256);
    ctx.lineTo(i * sw + sw * 0.5, 256);
    ctx.lineTo(i * sw + sw * 0.9, 0);
    ctx.lineTo(i * sw + sw * 0.4, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

export function createTerrainNoiseTexture(maxAnisotropy = 4) {
  const size = 256;
  const rand = mulberry32(9912);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const h = createCanvas(size, size);
  const hctx = h.getContext('2d');
  ctx.fillStyle = '#eaeaea';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 4.2;
    const v = 192 + Math.floor(rand() * 58);
    ctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.34)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    const hv = 90 + Math.floor(rand() * 80);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.3)`;
    hctx.fillRect(x, y, r, r);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(96, 96);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(4, maxAnisotropy);

  const normalMap = heightToNormalTexture(h, 0.85, [96, 96], maxAnisotropy);
  return { map, normalMap };
}

export function createDirtRoadTexture(maxAnisotropy = 4) {
  const w = 256;
  const h = 256;
  const rand = mulberry32(3107);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(156, 121, 82, 0.0)');
  grad.addColorStop(0.14, 'rgba(156, 121, 82, 0.92)');
  grad.addColorStop(0.5, 'rgba(176, 138, 94, 0.98)');
  grad.addColorStop(0.86, 'rgba(156, 121, 82, 0.92)');
  grad.addColorStop(1.0, 'rgba(156, 121, 82, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  for (const bx of [0.32, 0.68]) {
    const cx = bx * w;
    const rg = ctx.createLinearGradient(cx - 24, 0, cx + 24, 0);
    rg.addColorStop(0, 'rgba(112, 82, 52, 0)');
    rg.addColorStop(0.5, 'rgba(112, 82, 52, 0.42)');
    rg.addColorStop(1, 'rgba(112, 82, 52, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(cx - 24, 0, 48, h);
  }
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

export function createPlazaConcreteTexture(maxAnisotropy = 4) {
  const size = 256;
  const rand = mulberry32(7211);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const h = createCanvas(size, size);
  const hctx = h.getContext('2d');
  ctx.fillStyle = '#8b8e91';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(60, 62, 66, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    hctx.fillStyle = 'rgb(45,45,45)';
    hctx.fillRect(i, 0, 2, size);
    hctx.fillRect(0, i, size, 2);
  }
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 120 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgba(${v},${v},${v - 2},0.32)`;
    ctx.fillRect(x, y, 2, 2);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 8);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(4, maxAnisotropy);
  const normalMap = heightToNormalTexture(h, 1.1, [6, 8], maxAnisotropy);
  return { map, normalMap };
}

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
  ctx.font = 'bold 60px sans-serif';
  ctx.fillText('DESI FUEL  •  24/7 REST PLAZA', 512, 112);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDustParticleTexture() {
  const c = createCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,0.88)');
  g.addColorStop(0.5, 'rgba(240,234,224,0.40)');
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
  ctx.fillText('LAKE BRIDGE  •  FUEL PLAZA  •  VILLAGE BAZAAR', 230, 180);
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
