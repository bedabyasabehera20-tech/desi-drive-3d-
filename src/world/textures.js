import * as THREE from 'three';

function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Fast deterministic PRNG so textures always render identically
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates crisp procedural PBR textures for the highway asphalt:
 *  - map (albedo with tire wear tracks, dashed center divider, solid edge lines, shoulder grit)
 *  - roughnessMap (smoother polished tire paths, rougher shoulders)
 *  - bumpMap (fine bitumen aggregate grain)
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

  // Base dark warm-charcoal asphalt (matte dry daylight sheen)
  actx.fillStyle = '#2e3136';
  actx.fillRect(0, 0, w, h);

  rctx.fillStyle = '#e6e6e6'; // ~0.90 dry aggregate roughness
  rctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  // Subtle paved shoulders (outer 16% on each side)
  const shoulderW = w * 0.155;
  actx.fillStyle = '#3b3e42';
  actx.fillRect(0, 0, shoulderW, h);
  actx.fillRect(w - shoulderW, 0, shoulderW, h);
  rctx.fillStyle = '#f2f2f2';
  rctx.fillRect(0, 0, shoulderW, h);
  rctx.fillRect(w - shoulderW, 0, shoulderW, h);

  // Subtle longitudinal tire wear bands inside both lanes (gentle darkening, matte!)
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
    rgrad.addColorStop(0.5, 'rgba(198,198,198,0.35)'); // subtle ~0.78 worn rubber sheen, never wet
    rgrad.addColorStop(1, 'rgba(205,205,205,0)');
    rctx.fillStyle = rgrad;
    rctx.fillRect(cx - 24, 0, 48, h);
  }

  // Fine mineral aggregate speckle (albedo + bump)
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

  // Subtle weathered tar seam streaks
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

  // Crisp solid outer lane lines (warm off-white reflective highway paint)
  const lineW = 11;
  actx.fillStyle = '#ebedf0';
  actx.fillRect(shoulderW - lineW * 0.5, 0, lineW, h);
  actx.fillRect(w - shoulderW - lineW * 0.5, 0, lineW, h);

  // Subtle shoulder rumble strip blocks outside edge lines
  actx.fillStyle = 'rgba(226, 178, 56, 0.38)';
  for (let y = 0; y < h; y += 64) {
    actx.fillRect(10, y + 10, 14, 24);
    actx.fillRect(w - 24, y + 10, 14, 24);
  }

  // Dashed center highway divider line (2 dashes per tile = ~3m dash, ~3m gap)
  actx.fillStyle = '#f2c94c'; // Classic warm yellow-amber Indian highway center marking
  const dashW = 11;
  actx.fillRect(w * 0.5 - dashW * 0.5, 36, dashW, 184);
  actx.fillRect(w * 0.5 - dashW * 0.5, 292, dashW, 184);

  // Painted lines are smoother than raw aggregate
  rctx.fillStyle = '#999999';
  rctx.fillRect(shoulderW - lineW * 0.5, 0, lineW, h);
  rctx.fillRect(w - shoulderW - lineW * 0.5, 0, lineW, h);
  rctx.fillRect(w * 0.5 - dashW * 0.5, 36, dashW, 184);
  rctx.fillRect(w * 0.5 - dashW * 0.5, 292, dashW, 184);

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
 * Yellow / black hazard stripes for the 2 highway speed breakers.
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

  // Slight tire scuff realism across center lanes
  ctx.fillStyle = 'rgba(20,20,20,0.22)';
  ctx.fillRect(0, 0, 512, 26);
  ctx.fillRect(0, 230, 512, 26);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

/**
 * Seamless warm-olive Indian plateau grass & soil texture.
 */
export function createGrassTexture() {
  const size = 256;
  const rand = mulberry32(8821);
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#73854c';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 5.5;
    const pick = rand();
    if (pick < 0.38) {
      ctx.fillStyle = 'rgba(98, 120, 62, 0.32)';
    } else if (pick < 0.72) {
      ctx.fillStyle = 'rgba(136, 144, 78, 0.28)';
    } else {
      ctx.fillStyle = 'rgba(154, 132, 86, 0.24)'; // dry sunlit grass patch
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Corrugated galvanized steel W-beam guardrail texture.
 */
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

  // Bolt marks
  ctx.fillStyle = '#5c646d';
  for (let x = 32; x < 256; x += 64) {
    ctx.fillRect(x - 2, 28, 4, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Highway overhead gantry sign (authentic NH-44 emerald green signboard).
 */
export function createGantrySignTexture() {
  const c = createCanvas(1024, 256);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0d6338';
  ctx.fillRect(0, 0, 1024, 256);

  ctx.strokeStyle = '#f4f7f5';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 988, 220);

  // Highway shield badge
  ctx.fillStyle = '#f5be19';
  ctx.fillRect(54, 62, 136, 132);
  ctx.fillStyle = '#11161b';
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NH', 122, 118);
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText('44', 122, 174);

  // Main title
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = 'bold 74px sans-serif';
  ctx.fillText('DESI DRIVE 3D', 230, 118);

  ctx.fillStyle = '#d7eee2';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('TEST HIGHWAY LOOP  •  SPEED BREAKER  •  1.7 KM', 230, 180);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Roadside Indian highway triangular speed breaker warning sign.
 */
export function createBreakerWarningTexture() {
  const c = createCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8f9fa';
  ctx.fillRect(0, 0, 256, 256);

  // Red warning triangle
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

  // Hump icon inside triangle
  ctx.fillStyle = '#1a1d21';
  ctx.fillRect(58, 180, 140, 12);
  ctx.beginPath();
  ctx.arc(128, 180, 38, Math.PI, 0, false);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
