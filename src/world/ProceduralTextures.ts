import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function seededNoise(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

/**
 * GTA 6 Vice City inspired sun-baked & post-rain asphalt with organic specular puddles,
 * realistic aggregate grit, subtle tar cracks, and weathered Florida road striping.
 */
export function createAsphaltPBR(renderer: THREE.WebGLRenderer, repeatY = 24): PBRTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const rand = seededNoise(60606);

  const [cCol, gCol] = makeCanvas(1024, 1024);
  const [cRough, gRough] = makeCanvas(1024, 1024);
  const [cBump, gBump] = makeCanvas(1024, 1024);

  // Dark sun-weathered Florida asphalt
  gCol.fillStyle = '#252830';
  gCol.fillRect(0, 0, 1024, 1024);
  // Matte dry asphalt base roughness (~0.88 = rgb 225)
  gRough.fillStyle = '#e0e0e0';
  gRough.fillRect(0, 0, 1024, 1024);
  gBump.fillStyle = '#808080';
  gBump.fillRect(0, 0, 1024, 1024);

  // Dense mineral aggregate grain
  for (let i = 0; i < 95000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const v = rand();
    gCol.fillStyle = v < 0.55 ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.09)';
    gCol.fillRect(x, y, 2, 2);
    const b = Math.floor(96 + v * 72);
    gBump.fillStyle = `rgb(${b},${b},${b})`;
    gBump.fillRect(x, y, 2, 2);
  }

  // Subtle dark wheel tracks (natural wear, NOT shiny strips)
  for (const lx of [165, 350, 674, 859]) {
    const grad = gCol.createLinearGradient(lx - 42, 0, lx + 42, 0);
    grad.addColorStop(0, 'rgba(8,10,14,0)');
    grad.addColorStop(0.5, 'rgba(8,10,14,0.22)');
    grad.addColorStop(1, 'rgba(8,10,14,0)');
    gCol.fillStyle = grad;
    gCol.fillRect(lx - 42, 0, 84, 1024);
  }

  // Organic post-rain damp asphalt patches (fractal value noise — zero artificial oval dots!)
  const gridN = 16;
  const nGrid: number[] = [];
  for (let i = 0; i < gridN * gridN; i++) nGrid.push(rand());
  const sampleN = (u: number, v: number, freq: number) => {
    const x = (((u * freq) % gridN) + gridN) % gridN;
    const y = (((v * freq) % gridN) + gridN) % gridN;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = (x0 + 1) % gridN;
    const y1 = (y0 + 1) % gridN;
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = nGrid[y0 * gridN + x0];
    const b = nGrid[y0 * gridN + x1];
    const c = nGrid[y1 * gridN + x0];
    const d = nGrid[y1 * gridN + x1];
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };
  for (let py = 0; py < 1024; py += 8) {
    for (let px = 0; px < 1024; px += 8) {
      const u = px / 1024;
      const v = py / 1024;
      const fbm = sampleN(u, v, 3) * 0.6 + sampleN(u + 0.3, v + 0.2, 7) * 0.4;
      if (fbm > 0.66) {
        const wet = Math.min(1, (fbm - 0.66) * 4.5);
        gCol.fillStyle = `rgba(6,8,12,${(wet * 0.34).toFixed(3)})`;
        gCol.fillRect(px, py, 8, 8);
        const rVal = Math.round(224 - wet * 120); // 0.88 dry -> 0.41 subtle damp sheen (never white polka dots!)
        gRough.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
        gRough.fillRect(px, py, 8, 8);
      }
    }
  }

  // Tar cracks
  gCol.strokeStyle = 'rgba(8,9,13,0.65)';
  gCol.lineWidth = 2.2;
  for (let k = 0; k < 14; k++) {
    let cx = rand() * 1024;
    let cy = rand() * 1024;
    gCol.beginPath();
    gCol.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rand() - 0.5) * 44;
      cy += rand() * 38;
      gCol.lineTo(cx, cy);
    }
    gCol.stroke();
  }

  // Double amber-yellow median lines
  gCol.fillStyle = '#e5a928';
  gCol.fillRect(496, 0, 11, 1024);
  gCol.fillRect(517, 0, 11, 1024);

  // Outer white shoulders & worn dashed lane markings
  gCol.fillStyle = 'rgba(235,232,220,0.9)';
  gCol.fillRect(28, 0, 9, 1024);
  gCol.fillRect(987, 0, 9, 1024);
  for (const dx of [256, 768]) {
    gCol.fillRect(dx - 4, 70, 8, 280);
    gCol.fillRect(dx - 4, 582, 8, 280);
  }

  const setup = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, repeatY);
    tex.anisotropy = aniso;
    return tex;
  };

  return {
    map: setup(cCol, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
  };
}

export function createSidewalkPBR(renderer: THREE.WebGLRenderer): PBRTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const rand = seededNoise(9911);

  const [cCol, gCol] = makeCanvas(512, 512);
  const [cRough, gRough] = makeCanvas(512, 512);
  const [cBump, gBump] = makeCanvas(512, 512);

  // Warm Miami limestone / travertine concrete sidewalk
  gCol.fillStyle = '#ccc3b4';
  gCol.fillRect(0, 0, 512, 512);
  gRough.fillStyle = '#d4d4d4';
  gRough.fillRect(0, 0, 512, 512);
  gBump.fillStyle = '#8e8e8e';
  gBump.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 64) {
    for (let x = 0; x < 512; x += 64) {
      const shade = 194 + Math.floor((rand() - 0.5) * 16);
      gCol.fillStyle = `rgb(${shade},${shade - 6},${shade - 15})`;
      gCol.fillRect(x + 2, y + 2, 60, 60);
      gBump.strokeStyle = '#363636';
      gBump.lineWidth = 2.5;
      gBump.strokeRect(x, y, 64, 64);
    }
  }
  for (let i = 0; i < 18000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    gCol.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
    gCol.fillRect(x, y, 2, 2);
  }

  const setup = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7, 7);
    tex.anisotropy = aniso;
    return tex;
  };

  return {
    map: setup(cCol, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
  };
}

/**
 * High-detail Downtown Miami luxury glass curtain-wall skyscraper facade with
 * simulated room interior depth, venetian blinds, structural aluminum mullions,
 * glossy sky reflections, and varied nighttime office lighting.
 */
export function createSkyscraperFacadePBR(
  renderer: THREE.WebGLRenderer,
  style: { frameColor: string; glassTop: string; glassBottom: string; warmRatio: number; seed: number }
): PBRTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const rand = seededNoise(style.seed);

  const [cCol, gCol] = makeCanvas(1024, 1024);
  const [cRough, gRough] = makeCanvas(1024, 1024);
  const [cBump, gBump] = makeCanvas(1024, 1024);
  const [cEmis, gEmis] = makeCanvas(1024, 1024);

  gCol.fillStyle = style.frameColor;
  gCol.fillRect(0, 0, 1024, 1024);
  gRough.fillStyle = '#c8c8c8';
  gRough.fillRect(0, 0, 1024, 1024);
  gBump.fillStyle = '#d4d4d4';
  gBump.fillRect(0, 0, 1024, 1024);
  gEmis.fillStyle = '#000000';
  gEmis.fillRect(0, 0, 1024, 1024);

  const rows = 6;
  const cols = 6;
  const cw = 1024 / cols;
  const ch = 1024 / rows;

  for (let r = 0; r < rows; r++) {
    const y = r * ch;
    // Floor slab concrete spandrel with ambient occlusion shadow lip
    gCol.fillStyle = 'rgba(0,0,0,0.28)';
    gCol.fillRect(0, y, 1024, 14);
    gCol.fillStyle = 'rgba(255,255,255,0.14)';
    gCol.fillRect(0, y + ch - 12, 1024, 6);

    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const wx = x + 9;
      const wy = y + 18;
      const ww = cw - 18;
      const wh = ch - 32;

      const grad = gCol.createLinearGradient(0, wy, 0, wy + wh);
      grad.addColorStop(0, style.glassTop);
      grad.addColorStop(0.55, style.glassBottom);
      grad.addColorStop(1, '#121c29');
      gCol.fillStyle = grad;
      gCol.fillRect(wx, wy, ww, wh);

      // Simulated interior room depth (ceiling light strip + blinds + furniture silhouette)
      if (rand() < 0.52) {
        const blindH = wh * (0.12 + rand() * 0.36);
        gCol.fillStyle = 'rgba(230,238,245,0.12)';
        gCol.fillRect(wx + 2, wy + 2, ww - 4, blindH);
      }

      // Glossy glass roughness (~0.07)
      gRough.fillStyle = '#121212';
      gRough.fillRect(wx, wy, ww, wh);
      gBump.fillStyle = '#303030';
      gBump.fillRect(wx, wy, ww, wh);

      // Night interior illumination with realistic ceiling-to-floor falloff
      if (rand() < 0.44) {
        const isWarm = rand() < style.warmRatio;
        const lit = gEmis.createLinearGradient(0, wy, 0, wy + wh);
        lit.addColorStop(0, isWarm ? '#ffdf9e' : '#aee2ff');
        lit.addColorStop(0.35, isWarm ? '#e09b4a' : '#5aa2cc');
        lit.addColorStop(1, isWarm ? '#4d2b12' : '#18324a');
        gEmis.fillStyle = lit;
        gEmis.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }

      // Thin architectural mullions
      gCol.fillStyle = '#1a202c';
      gCol.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      gCol.fillRect(wx, wy + wh * 0.32, ww, 3);
      gEmis.fillStyle = '#000000';
      gEmis.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      gEmis.fillRect(wx, wy + wh * 0.32, ww, 3);
    }
  }

  const setup = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = aniso;
    return tex;
  };

  return {
    map: setup(cCol, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
    emissiveMap: setup(cEmis, true),
  };
}

/**
 * GTA 6 Ocean Drive Art Deco Miami Hotel stucco facade with coastal weathering,
 * warm interior rooms, and distinct window shutters.
 */
export function createArtDecoFacadePBR(
  renderer: THREE.WebGLRenderer,
  stuccoHex: string,
  trimHex: string,
  seed: number
): PBRTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const rand = seededNoise(seed);

  const [cCol, gCol] = makeCanvas(512, 512);
  const [cRough, gRough] = makeCanvas(512, 512);
  const [cBump, gBump] = makeCanvas(512, 512);
  const [cEmis, gEmis] = makeCanvas(512, 512);

  gCol.fillStyle = stuccoHex;
  gCol.fillRect(0, 0, 512, 512);
  gRough.fillStyle = '#dedede';
  gRough.fillRect(0, 0, 512, 512);
  gBump.fillStyle = '#929292';
  gBump.fillRect(0, 0, 512, 512);
  gEmis.fillStyle = '#000000';
  gEmis.fillRect(0, 0, 512, 512);

  // Subtle coastal plaster grain & salt weathering
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    gCol.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.05)';
    gCol.fillRect(x, y, 2, 2);
  }

  for (let r = 0; r < 4; r++) {
    const y = r * 128;
    // Art Deco horizontal streamline eyebrow molding
    gCol.fillStyle = trimHex;
    gCol.fillRect(0, y + 6, 512, 9);
    gCol.fillStyle = 'rgba(0,0,0,0.18)';
    gCol.fillRect(0, y + 15, 512, 7);

    for (let c = 0; c < 4; c++) {
      const x = c * 128;
      const wx = x + 20;
      const wy = y + 28;
      const ww = 88;
      const wh = 82;

      gCol.fillStyle = '#1b2638';
      gCol.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      const wg = gCol.createLinearGradient(0, wy, 0, wy + wh);
      wg.addColorStop(0, '#4f7a96');
      wg.addColorStop(1, '#1a2738');
      gCol.fillStyle = wg;
      gCol.fillRect(wx, wy, ww, wh);

      gRough.fillStyle = '#181818';
      gRough.fillRect(wx, wy, ww, wh);
      gBump.fillStyle = '#303030';
      gBump.fillRect(wx, wy, ww, wh);

      if (rand() < 0.58) {
        const lg = gEmis.createLinearGradient(0, wy, 0, wy + wh);
        lg.addColorStop(0, '#ffd494');
        lg.addColorStop(1, '#8c4e1f');
        gEmis.fillStyle = lg;
        gEmis.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }

      // Window cross muntins
      gCol.fillStyle = trimHex;
      gCol.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      gCol.fillRect(wx, wy + wh * 0.5, ww, 3);
      gEmis.fillStyle = '#000000';
      gEmis.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      gEmis.fillRect(wx, wy + wh * 0.5, ww, 3);
    }
  }

  const setup = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = aniso;
    return tex;
  };

  return {
    map: setup(cCol, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
    emissiveMap: setup(cEmis, true),
  };
}

/**
 * Realistic feathered tropical palm frond alpha-cutout texture (replaces cartoon green balls!)
 */
export function createPalmFrondTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 512);
  g.clearRect(0, 0, 256, 512);

  // Central rachis stem
  const stemGrad = g.createLinearGradient(0, 512, 0, 0);
  stemGrad.addColorStop(0, '#5a6e32');
  stemGrad.addColorStop(1, '#4c8036');
  g.strokeStyle = stemGrad;
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(128, 508);
  g.lineTo(128, 18);
  g.stroke();

  // Individual feathered leaflets radiating along both sides
  for (let y = 480; y >= 32; y -= 15) {
    const t = 1 - y / 512;
    const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * 116;
    if (span < 12) continue;

    for (const side of [-1, 1]) {
      const leafGrad = g.createLinearGradient(128, y, 128 + side * span, y - 34);
      leafGrad.addColorStop(0, '#2d5c2a');
      leafGrad.addColorStop(0.55, '#468238');
      leafGrad.addColorStop(1, '#689e42');
      g.fillStyle = leafGrad;
      g.beginPath();
      g.moveTo(128, y);
      g.quadraticCurveTo(128 + side * span * 0.55, y - 24, 128 + side * span, y - 36);
      g.quadraticCurveTo(128 + side * span * 0.5, y - 8, 128, y + 7);
      g.closePath();
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNeonSignTexture(
  title: string,
  subtitle: string,
  borderHex: string,
  textHex: string,
  bgHex = '#0d1020'
): THREE.CanvasTexture {
  const [c, g] = makeCanvas(512, 160);
  g.fillStyle = bgHex;
  g.fillRect(0, 0, 512, 160);

  g.strokeStyle = borderHex;
  g.lineWidth = 7;
  g.strokeRect(10, 10, 492, 140);

  g.shadowColor = textHex;
  g.shadowBlur = 18;
  g.font = '900 54px Impact, "Arial Black", sans-serif';
  g.textAlign = 'center';
  g.fillStyle = textHex;
  g.fillText(title, 256, 86);

  g.shadowBlur = 8;
  g.shadowColor = borderHex;
  g.font = '700 22px system-ui, sans-serif';
  g.fillStyle = '#f8fafc';
  g.fillText(subtitle, 256, 126);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBillboardTexture(
  headline: string,
  tagline: string,
  gradA: string,
  gradB: string,
  accent: string
): THREE.CanvasTexture {
  const [c, g] = makeCanvas(1024, 384);
  const grad = g.createLinearGradient(0, 0, 1024, 384);
  grad.addColorStop(0, gradA);
  grad.addColorStop(1, gradB);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 384);

  // Decorative Miami sunset sun stripes
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.beginPath();
  g.arc(820, 220, 140, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = accent;
  g.fillRect(0, 344, 1024, 40);

  g.font = 'italic 900 104px Impact, "Arial Black", sans-serif';
  g.fillStyle = '#ffffff';
  g.shadowColor = 'rgba(0,0,0,0.55)';
  g.shadowBlur = 16;
  g.fillText(headline, 64, 185);

  g.shadowBlur = 0;
  g.font = '800 38px system-ui, sans-serif';
  g.fillStyle = accent;
  g.fillText(tagline, 68, 258);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRampStripeTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const [c, g] = makeCanvas(512, 512);
  g.fillStyle = '#303640';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#ff5498';
  for (let y = 40; y < 512; y += 128) {
    g.beginPath();
    g.moveTo(256, y);
    g.lineTo(396, y + 72);
    g.lineTo(356, y + 92);
    g.lineTo(256, y + 36);
    g.lineTo(156, y + 92);
    g.lineTo(116, y + 72);
    g.closePath();
    g.fill();
  }
  for (let y = 0; y < 512; y += 32) {
    g.fillStyle = (y / 32) % 2 === 0 ? '#f5b82e' : '#181b22';
    g.fillRect(0, y, 22, 32);
    g.fillRect(490, y, 22, 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createSoftGlowTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-detail GTA 6 street-level commercial storefront & luxury hotel lobby PBR texture
 * (replaces blank white podium walls at eye level!).
 */
export function createStorefrontPBR(
  renderer: THREE.WebGLRenderer,
  stoneHex: string,
  accentHex: string
): PBRTextureSet {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const [cCol, gCol] = makeCanvas(1024, 256);
  const [cRough, gRough] = makeCanvas(1024, 256);
  const [cBump, gBump] = makeCanvas(1024, 256);
  const [cEmis, gEmis] = makeCanvas(1024, 256);

  // Polished architectural stone/granite base
  gCol.fillStyle = stoneHex;
  gCol.fillRect(0, 0, 1024, 256);
  gRough.fillStyle = '#c0c0c0';
  gRough.fillRect(0, 0, 1024, 256);
  gBump.fillStyle = '#c8c8c8';
  gBump.fillRect(0, 0, 1024, 256);
  gEmis.fillStyle = '#000000';
  gEmis.fillRect(0, 0, 1024, 256);

  // Upper signage frieze band
  gCol.fillStyle = '#181e2b';
  gCol.fillRect(0, 0, 1024, 48);
  gCol.fillStyle = accentHex;
  gCol.fillRect(0, 44, 1024, 5);
  gEmis.fillStyle = accentHex;
  gEmis.fillRect(0, 44, 1024, 5);

  // 6 tall luxury glass boutique bays & central double lobby doors
  for (let i = 0; i < 6; i++) {
    const x = 18 + i * 168;
    const w = 136;
    const isDoor = i === 2 || i === 3;
    const y = isDoor ? 58 : 62;
    const h = isDoor ? 198 : 162;

    // Dark bronze/aluminum window frame
    gCol.fillStyle = '#191f2a';
    gCol.fillRect(x - 5, y - 5, w + 10, h + 10);

    // Interior warm-lit glass display
    const wg = gCol.createLinearGradient(0, y, 0, y + h);
    wg.addColorStop(0, isDoor ? '#2b3e54' : '#3d5870');
    wg.addColorStop(0.55, isDoor ? '#1a2736' : '#25394d');
    wg.addColorStop(1, '#101824');
    gCol.fillStyle = wg;
    gCol.fillRect(x, y, w, h);

    // Glossy storefront glass
    gRough.fillStyle = '#141414';
    gRough.fillRect(x, y, w, h);
    gBump.fillStyle = '#383838';
    gBump.fillRect(x, y, w, h);

    // Warm interior café/boutique glow at twilight & night
    const eg = gEmis.createLinearGradient(0, y, 0, y + h);
    eg.addColorStop(0, isDoor ? '#ffdf9e' : '#ffd28e');
    eg.addColorStop(0.45, '#b87638');
    eg.addColorStop(1, '#26180c');
    gEmis.fillStyle = eg;
    gEmis.fillRect(x + 4, y + 4, w - 8, h - 8);

    // Window vertical mullions / chrome door handles
    gCol.fillStyle = '#202632';
    gCol.fillRect(x + w / 2 - 2, y, 4, h);
    gEmis.fillStyle = '#000000';
    gEmis.fillRect(x + w / 2 - 2, y, 4, h);
    if (isDoor) {
      gCol.fillStyle = '#e2e8f0';
      gCol.fillRect(x + w / 2 - 12, y + 95, 4, 34);
      gCol.fillRect(x + w / 2 + 8, y + 95, 4, 34);
    }
  }

  const setup = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = aniso;
    return tex;
  };

  return {
    map: setup(cCol, true),
    roughnessMap: setup(cRough, false),
    bumpMap: setup(cBump, false),
    emissiveMap: setup(cEmis, true),
  };
}
