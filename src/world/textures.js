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
  tex.anisotropy = Math.max(1, maxAniso);
  return tex;
}

/**
 * High-detail 1024x1024 grainy highway asphalt PBR texture set
 * (albedo + roughness + normal map) with mineral aggregate, worn tire tracks,
 * sealed tar cracks, asphalt patches, weathered white edges, and NH-44 dashed divider.
 */
export function createAsphaltTextures(maxAnisotropy = 8) {
  const w = 1024;
  const h = 1024;
  const rand = mulberry32(4401);

  const albedoCanvas = createCanvas(w, h);
  const actx = albedoCanvas.getContext('2d');
  const roughCanvas = createCanvas(w, h);
  const rctx = roughCanvas.getContext('2d');
  const heightCanvas = createCanvas(w, h);
  const hctx = heightCanvas.getContext('2d');

  // Base weathered dark slate asphalt (readable sunlit tarmac, never crushed black)
  actx.fillStyle = '#3e4248';
  actx.fillRect(0, 0, w, h);
  rctx.fillStyle = '#e6e6e6';
  rctx.fillRect(0, 0, w, h);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, w, h);

  // Subtle dusty gravel shoulders along outer edges
  const shoulderW = w * 0.155;
  actx.fillStyle = '#504c45';
  actx.fillRect(0, 0, shoulderW, h);
  actx.fillRect(w - shoulderW, 0, shoulderW, h);
  rctx.fillStyle = '#f4f4f4';
  rctx.fillRect(0, 0, shoulderW, h);
  rctx.fillRect(w - shoulderW, 0, shoulderW, h);

  // Soft dust creep inward from road shoulders
  for (const dir of [0, 1]) {
    const startX = dir === 0 ? shoulderW : w - shoulderW;
    const endX = dir === 0 ? shoulderW + 48 : w - shoulderW - 48;
    const dg = actx.createLinearGradient(startX, 0, endX, 0);
    dg.addColorStop(0, 'rgba(138, 122, 98, 0.30)');
    dg.addColorStop(1, 'rgba(138, 122, 98, 0.0)');
    actx.fillStyle = dg;
    actx.fillRect(Math.min(startX, endX), 0, 48, h);
  }

  // Subtle repair asphalt patches (tile-safe)
  for (let i = 0; i < 6; i++) {
    const pw = 68 + rand() * 110;
    const ph = 90 + rand() * 160;
    const px = shoulderW + 18 + rand() * (w - shoulderW * 2 - pw - 36);
    const py = rand() * (h - ph - 20) + 10;
    const darker = rand() < 0.55;
    actx.fillStyle = darker ? 'rgba(38, 41, 46, 0.28)' : 'rgba(78, 82, 88, 0.22)';
    actx.fillRect(px, py, pw, ph);
    actx.strokeStyle = 'rgba(24, 26, 30, 0.38)';
    actx.lineWidth = 3;
    actx.strokeRect(px, py, pw, ph);
    rctx.fillStyle = darker ? 'rgba(195,195,195,0.4)' : 'rgba(242,242,242,0.4)';
    rctx.fillRect(px, py, pw, ph);
  }

  // Twin worn wheel-track polish bands per lane
  for (const bx of [0.27, 0.39, 0.61, 0.73]) {
    const cx = bx * w;
    const grad = actx.createLinearGradient(cx - 48, 0, cx + 48, 0);
    grad.addColorStop(0, 'rgba(26,28,32,0)');
    grad.addColorStop(0.5, 'rgba(22,24,28,0.28)');
    grad.addColorStop(1, 'rgba(26,28,32,0)');
    actx.fillStyle = grad;
    actx.fillRect(cx - 48, 0, 96, h);

    const rg = rctx.createLinearGradient(cx - 42, 0, cx + 42, 0);
    rg.addColorStop(0, 'rgba(205,205,205,0)');
    rg.addColorStop(0.5, 'rgba(176,176,176,0.42)');
    rg.addColorStop(1, 'rgba(205,205,205,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(cx - 42, 0, 84, h);
  }

  // Fine + medium mineral aggregate grit (gives crisp realism close-up & sharp in distance!)
  for (let i = 0; i < 65000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const s = rand() < 0.78 ? 1.8 : 3.2;
    const v = 46 + Math.floor(rand() * 48);
    const warm = rand() < 0.25 ? 6 : 0;
    actx.fillStyle = `rgba(${v + warm},${v + 2},${v},0.40)`;
    actx.fillRect(x, y, s, s);
    const hv = 92 + Math.floor(rand() * 76);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, s, s);
  }

  // Crisp light quartz/granite flecks for true grainy asphalt sparkle
  for (let i = 0; i < 7500; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 96 + Math.floor(rand() * 56);
    actx.fillStyle = `rgba(${v},${v},${v - 4},0.30)`;
    actx.fillRect(x, y, 1.5, 1.5);
    hctx.fillStyle = 'rgb(205,205,205)';
    hctx.fillRect(x, y, 1.5, 1.5);
  }

  // Worn longitudinal sealed tar cracks + branching hairline splits
  for (let i = 0; i < 14; i++) {
    let cx = shoulderW + rand() * (w - shoulderW * 2);
    let cy = rand() * h;
    const segs = 7 + Math.floor(rand() * 10);
    actx.strokeStyle = 'rgba(14,15,18,0.52)';
    actx.lineWidth = 1.6 + rand() * 1.4;
    hctx.strokeStyle = 'rgba(28,28,28,0.75)';
    hctx.lineWidth = 2.6;
    actx.beginPath();
    hctx.beginPath();
    actx.moveTo(cx, cy);
    hctx.moveTo(cx, cy);
    for (let j = 0; j < segs; j++) {
      cx += (rand() - 0.5) * 32;
      cy += 24 + rand() * 54;
      actx.lineTo(cx, cy);
      hctx.lineTo(cx, cy);
      if (rand() < 0.25) {
        const bx = cx + (rand() - 0.5) * 38;
        const by = cy + (rand() - 0.2) * 34;
        actx.moveTo(cx, cy);
        actx.lineTo(bx, by);
        actx.moveTo(cx, cy);
      }
    }
    actx.stroke();
    hctx.stroke();
  }

  // Slightly weathered painted road markings (white edge lines + dashed yellow divider + rumble strips)
  const lineW = 20;
  actx.fillStyle = '#e8ebee';
  actx.fillRect(shoulderW - lineW * 0.5, 0, lineW, h);
  actx.fillRect(w - shoulderW - lineW * 0.5, 0, lineW, h);

  // Subtle scuff chips over white edge lines
  for (let i = 0; i < 1200; i++) {
    const onLeft = rand() < 0.5;
    const lx = onLeft ? shoulderW - lineW * 0.5 + rand() * lineW : w - shoulderW - lineW * 0.5 + rand() * lineW;
    const ly = rand() * h;
    actx.fillStyle = 'rgba(48,50,54,0.34)';
    actx.fillRect(lx, ly, 2.5, 4);
  }

  // Shoulder rumble tabs
  actx.fillStyle = 'rgba(228, 178, 54, 0.55)';
  for (let y = 0; y < h; y += 96) {
    actx.fillRect(20, y + 14, 28, 36);
    actx.fillRect(w - 48, y + 14, 28, 36);
    hctx.fillStyle = 'rgb(200,200,200)';
    hctx.fillRect(20, y + 14, 28, 36);
    hctx.fillRect(w - 48, y + 14, 28, 36);
  }

  // Bold NH-44 dashed yellow center divider
  actx.fillStyle = '#f2c94c';
  actx.fillRect(w * 0.5 - 10, 56, 20, 396);
  actx.fillRect(w * 0.5 - 10, 568, 20, 396);
  // Subtle paint grain over yellow divider
  for (let i = 0; i < 650; i++) {
    actx.fillStyle = 'rgba(46,48,52,0.24)';
    actx.fillRect(w * 0.5 - 10 + rand() * 20, rand() * h, 2, 3);
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.max(1, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.max(1, maxAnisotropy);

  const normalMap = heightToNormalTexture(heightCanvas, 1.65, [1, 1], maxAnisotropy);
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

/**
 * Rich 512x512 tiled meadow grass / soil PBR texture set (multiplied by vertex color!).
 */
export function createTerrainNoiseTexture(maxAnisotropy = 8) {
  const size = 512;
  const repeat = [128, 128];
  const rand = mulberry32(9912);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const rCanvas = createCanvas(size, size);
  const rctx = rCanvas.getContext('2d');
  const h = createCanvas(size, size);
  const hctx = h.getContext('2d');

  // Neutral bright grass-friendly micro-base so vertex colors keep natural lush meadow tone
  ctx.fillStyle = '#dcdcd6';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#f0f0f0';
  rctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);

  // Soft mottled turf & soil patches (wrap-safe)
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 12 + rand() * 36;
    const bright = rand() < 0.52;
    ctx.fillStyle = bright ? 'rgba(248,250,236,0.18)' : 'rgba(176,170,152,0.14)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + rad < 0 || x + ox - rad > size || y + oy + rad < 0 || y + oy - rad > size) continue;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const rv = bright ? 244 : 228;
    rctx.fillStyle = `rgba(${rv},${rv},${rv},0.22)`;
    rctx.fillRect(x - rad * 0.5, y - rad * 0.5, rad, rad);
  }

  // Soft fine mineral grit & organic soil texture
  for (let i = 0; i < 14000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1.2 + rand() * 2.2;
    const v = 182 + Math.floor(rand() * 64);
    ctx.fillStyle = `rgba(${v},${v + 2},${v - 4},0.24)`;
    ctx.fillRect(x, y, s, s);
    const hv = 96 + Math.floor(rand() * 68);
    hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hctx.fillRect(x, y, s, s);
  }

  // Subtle crisscrossing organic grass-blade micro-strokes
  ctx.lineWidth = 1.3;
  hctx.lineWidth = 1.2;
  for (let i = 0; i < 6000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 1.4;
    const len = 4 + rand() * 8;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    const v = rand() < 0.58 ? 240 : 186;
    ctx.strokeStyle = `rgba(${v - 4},${v + 4},${v - 8},0.24)`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    hctx.strokeStyle = rand() < 0.5 ? 'rgba(176,176,176,0.28)' : 'rgba(112,112,112,0.28)';
    hctx.beginPath();
    hctx.moveTo(x, y);
    hctx.lineTo(ex, ey);
    hctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat[0], repeat[1]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.max(1, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat[0], repeat[1]);
  roughnessMap.anisotropy = Math.max(1, maxAnisotropy);

  const normalMap = heightToNormalTexture(h, 1.45, repeat, maxAnisotropy);
  return { map, roughnessMap, normalMap };
}

/**
 * Stratified craggy rock/mountain PBR texture set (albedo + normal map).
 */
export function createRockTextures(maxAnisotropy = 8) {
  const size = 512;
  const rand = mulberry32(8831);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const h = createCanvas(size, size);
  const hctx = h.getContext('2d');

  ctx.fillStyle = '#7b7770';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, size, size);

  // Horizontal sedimentary rock strata bands with organic wave wobble
  for (let y = 0; y < size; y += 12) {
    const shade = 92 + Math.floor(rand() * 58);
    const warm = Math.floor(rand() * 14);
    ctx.fillStyle = `rgba(${shade + warm},${shade + 4},${shade - 2},0.48)`;
    const hh = 6 + Math.floor(rand() * 14);
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.025 + y * 0.1) * 5 + (rand() - 0.5) * 4);
    }
    ctx.lineTo(size, y + hh);
    ctx.lineTo(0, y + hh);
    ctx.closePath();
    ctx.fill();

    const hv = 60 + Math.floor(rand() * 140);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    hctx.fillRect(0, y, size, hh);
  }

  // Deep diagonal fracture fissures
  for (let i = 0; i < 48; i++) {
    let x = rand() * size;
    let y = rand() * size;
    ctx.strokeStyle = 'rgba(32,30,28,0.55)';
    ctx.lineWidth = 1.5 + rand() * 2.5;
    hctx.strokeStyle = 'rgba(18,18,18,0.8)';
    hctx.lineWidth = 3.0;
    ctx.beginPath();
    hctx.beginPath();
    ctx.moveTo(x, y);
    hctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (rand() - 0.5) * 44;
      y += 14 + rand() * 32;
      ctx.lineTo(x, y);
      hctx.lineTo(x, y);
    }
    ctx.stroke();
    hctx.stroke();
  }

  // Fine mineral grain
  for (let i = 0; i < 12000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 70 + Math.floor(rand() * 120);
    ctx.fillStyle = `rgba(${v},${v - 2},${v - 5},0.28)`;
    ctx.fillRect(x, y, 2, 2);
    hctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    hctx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.max(1, maxAnisotropy);
  const normalMap = heightToNormalTexture(h, 2.3, [1, 1], maxAnisotropy);
  return { map, normalMap };
}

/**
 * Vertically fissured realistic tree bark PBR texture set (albedo + normal map).
 */
export function createBarkTextures(maxAnisotropy = 8) {
  const w = 256;
  const h = 512;
  const rand = mulberry32(4177);
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const hc = createCanvas(w, h);
  const hctx = hc.getContext('2d');

  ctx.fillStyle = '#5a4330';
  ctx.fillRect(0, 0, w, h);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, w, h);

  // Vertical bark ridges and dark fissures
  for (let i = 0; i < 160; i++) {
    let x = rand() * w;
    const isRidge = rand() < 0.52;
    const width = 3 + rand() * 8;
    ctx.strokeStyle = isRidge
      ? `rgba(${98 + Math.floor(rand() * 34)},${74 + Math.floor(rand() * 24)},${50 + Math.floor(rand() * 18)},0.58)`
      : `rgba(${34 + Math.floor(rand() * 18)},${24 + Math.floor(rand() * 12)},${16 + Math.floor(rand() * 10)},0.66)`;
    ctx.lineWidth = width;
    hctx.strokeStyle = isRidge ? 'rgba(188,188,188,0.58)' : 'rgba(30,30,30,0.68)';
    hctx.lineWidth = width * 0.9;
    ctx.beginPath();
    hctx.beginPath();
    ctx.moveTo(x, 0);
    hctx.moveTo(x, 0);
    for (let y = 0; y <= h; y += 32) {
      x += (rand() - 0.5) * 6;
      ctx.lineTo(x, y);
      hctx.lineTo(x, y);
    }
    ctx.stroke();
    hctx.stroke();
  }

  // Mossy/weathered lichen flecks
  for (let i = 0; i < 900; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = rand() < 0.25 ? 'rgba(92,102,62,0.22)' : 'rgba(42,30,20,0.25)';
    ctx.fillRect(x, y, 2 + rand() * 3, 4 + rand() * 8);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.max(1, maxAnisotropy);
  const normalMap = heightToNormalTexture(hc, 2.2, [1, 1], maxAnisotropy);
  return { map, normalMap };
}

/**
 * Helper: draws one organic pointed broadleaf with midrib & subtle veins.
 */
function drawOrganicLeaf(ctx, cx, cy, len, wid, angle, fill, veinColor) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.28, -wid * 0.72, len * 0.72, -wid * 0.45, len, 0);
  ctx.bezierCurveTo(len * 0.72, wid * 0.45, len * 0.28, wid * 0.72, 0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = veinColor;
  ctx.lineWidth = Math.max(0.8, wid * 0.08);
  ctx.beginPath();
  ctx.moveTo(len * 0.06, 0);
  ctx.lineTo(len * 0.88, 0);
  ctx.stroke();
  ctx.restore();
}

/**
 * Botanical alpha-cutout broadleaf cluster texture for crossed tree crown cards!
 * Kept neutral-white/olive bright so InstancedMesh instanceColor tints each tree naturally.
 */
export function createLeafCardTexture(maxAnisotropy = 8) {
  const s = 256;
  const rand = mulberry32(7331);
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);

  // Subtle branching twig stem network near center
  ctx.strokeStyle = 'rgba(72, 56, 36, 0.95)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    ctx.beginPath();
    ctx.moveTo(128, 134);
    ctx.lineTo(128 + Math.cos(ang) * 72, 128 + Math.sin(ang) * 72);
    ctx.stroke();
  }

  // Dense shadowed inner leaves first, fuller bright sunlit outer leaves on top
  // (stays lush and dense even under distance mipmapping!)
  const count = 76;
  for (let i = 0; i < count; i++) {
    const ring = i / count; // 0 = inner shaded, 1 = outer sunlit tips
    const ang = i * 2.39996 + (rand() - 0.5) * 0.32; // golden angle phyllotaxis!
    const dist = 6 + Math.sqrt(ring) * 84 + (rand() - 0.5) * 12;
    const lx = 128 + Math.cos(ang) * dist * 0.72;
    const ly = 128 + Math.sin(ang) * dist * 0.72;
    const len = 42 + rand() * 26 - ring * 6;
    const wid = len * (0.50 + rand() * 0.14);
    const l = Math.round(110 + ring * 104 + (rand() - 0.5) * 24);
    const g = Math.min(255, l + 24);
    const r = Math.min(255, Math.round(l * 0.76));
    const b = Math.min(255, Math.round(l * 0.62));
    const fill = `rgba(${r},${g},${b},1.0)`;
    const vein = `rgba(${Math.min(255, r + 22)},${Math.min(255, g + 26)},${Math.min(255, b + 14)},0.58)`;
    drawOrganicLeaf(ctx, lx - Math.cos(ang) * 12, ly - Math.sin(ang) * 12, len, wid, ang + (rand() - 0.5) * 0.75, fill, vein);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  return tex;
}

/**
 * Alpha-cutout dense leafy shrub cluster texture for roadside bushes.
 */
export function createBushCardTexture(maxAnisotropy = 8) {
  const s = 256;
  const rand = mulberry32(9413);
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);

  for (let i = 0; i < 46; i++) {
    const t = i / 46;
    const bx = 128 + (rand() - 0.5) * 150;
    const by = 224 - rand() * 140 * (1.0 - Math.abs(bx - 128) / 145);
    const ang = -Math.PI * 0.5 + (bx - 128) / 140 + (rand() - 0.5) * 0.9;
    const len = 30 + rand() * 24;
    const wid = len * 0.48;
    const shade = Math.round(105 + t * 125 + (rand() - 0.5) * 26);
    const r = Math.min(255, Math.round(shade * 0.85));
    const g = Math.min(255, shade + 18);
    const b = Math.min(255, Math.round(shade * 0.65));
    drawOrganicLeaf(ctx, bx, by, len, wid, ang, `rgba(${r},${g},${b},1.0)`, 'rgba(215,230,175,0.4)');
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  return tex;
}

/**
 * Alpha-cutout tapering curved grass blade clump texture for lush meadow tufts.
 */
export function createGrassTuftTexture(maxAnisotropy = 8) {
  const s = 256;
  const rand = mulberry32(2887);
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);

  for (let i = 0; i < 20; i++) {
    const baseX = 76 + (i / 19) * 104 + (rand() - 0.5) * 10;
    const sway = (baseX - 128) * 1.15 + (rand() - 0.5) * 44;
    const tipX = baseX + sway;
    const tipY = 18 + rand() * 78;
    const midX = baseX + sway * 0.35;
    const midY = 148 + (rand() - 0.5) * 22;
    const w = 8 + rand() * 9;

    const grad = ctx.createLinearGradient(baseX, 250, tipX, tipY);
    grad.addColorStop(0.0, 'rgba(66, 84, 38, 1.0)');
    grad.addColorStop(0.5, 'rgba(155, 185, 86, 1.0)');
    grad.addColorStop(1.0, 'rgba(222, 232, 134, 1.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - w * 0.5, 254);
    ctx.quadraticCurveTo(midX - w * 0.25, midY, tipX, tipY);
    ctx.quadraticCurveTo(midX + w * 0.25, midY, baseX + w * 0.5, 254);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  return tex;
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
