import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor = true,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

export interface CityTextureSet {
  asphalt: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  plazaTile: THREE.CanvasTexture;
  woodDeck: THREE.CanvasTexture;
  officeDay: THREE.CanvasTexture;
  officeGlow: THREE.CanvasTexture;
  aptDay: THREE.CanvasTexture;
  aptGlow: THREE.CanvasTexture;
  shopDay: THREE.CanvasTexture;
  shopGlow: THREE.CanvasTexture;
  water: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function createFacadeTextures(
  anisotropy: number,
  baseColor: string,
  trimColor: string,
  cols: number,
  rows: number,
  windowDay: string,
  seed: number,
  style: 'glass' | 'apt' | 'shop'
): { day: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const [cd, ctxD] = createCanvas(512, 512);
  const [cg, ctxG] = createCanvas(512, 512);

  ctxD.fillStyle = baseColor;
  ctxD.fillRect(0, 0, 512, 512);
  ctxG.fillStyle = '#000000';
  ctxG.fillRect(0, 0, 512, 512);

  // Subtle horizontal floor bands
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    ctxD.fillStyle = trimColor;
    ctxD.fillRect(0, r * cellH, 512, style === 'glass' ? 5 : 9);

    for (let c = 0; c < cols; c++) {
      const hash = Math.sin((r * 19.3 + c * 37.7 + seed) * 12.9898) * 43758.5453;
      const frac = hash - Math.floor(hash);

      const padX = style === 'glass' ? 7 : 14;
      const padY = style === 'glass' ? 10 : 16;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      // Window frame shadow
      ctxD.fillStyle = 'rgba(15, 23, 42, 0.35)';
      ctxD.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Day glass color with subtle reflection variation
      ctxD.fillStyle = frac > 0.7 ? '#3b5875' : windowDay;
      ctxD.fillRect(wx, wy, ww, wh);

      // Diagonal glass specular streak
      const grad = ctxD.createLinearGradient(wx, wy, wx + ww, wy + wh);
      grad.addColorStop(0, 'rgba(255,255,255,0.22)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.03)');
      grad.addColorStop(1, 'rgba(15,23,42,0.18)');
      ctxD.fillStyle = grad;
      ctxD.fillRect(wx, wy, ww, wh);

      // Window mullion
      if (style !== 'glass') {
        ctxD.fillStyle = trimColor;
        ctxD.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
      } else {
        ctxD.fillStyle = 'rgba(148,163,184,0.25)';
        ctxD.fillRect(wx, wy + wh * 0.65, ww, 2);
      }

      // Balcony sill for apartments
      if (style === 'apt') {
        ctxD.fillStyle = '#cbd5e1';
        ctxD.fillRect(wx - 4, wy + wh, ww + 8, 5);
      }

      // Night emissive glow for ~45% of windows
      if (frac > 0.42) {
        const warm = frac > 0.72 ? '#ffdf9a' : frac > 0.56 ? '#fbbf24' : '#93c5fd';
        ctxG.fillStyle = warm;
        ctxG.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  return {
    day: finalizeTexture(cd, anisotropy, true, 1, 1),
    glow: finalizeTexture(cg, anisotropy, true, 1, 1),
  };
}

export function createCityTextures(anisotropy: number): CityTextureSet {
  // Asphalt road grain
  const [cAsph, ctxA] = createCanvas(256, 256);
  ctxA.fillStyle = '#2d333d';
  ctxA.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = (i * 73) % 256;
    const y = (i * 151 + Math.floor(i / 256) * 29) % 256;
    const v = 36 + ((i * 17) % 28);
    ctxA.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctxA.fillRect(x, y, 2, 2);
  }
  const asphalt = finalizeTexture(cAsph, anisotropy, true, 4, 4);

  // Sidewalk concrete pavers
  const [cSide, ctxS] = createCanvas(256, 256);
  ctxS.fillStyle = '#cbd5e1';
  ctxS.fillRect(0, 0, 256, 256);
  ctxS.strokeStyle = 'rgba(71,85,105,0.35)';
  ctxS.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    ctxS.beginPath();
    ctxS.moveTo(i, 0);
    ctxS.lineTo(i, 256);
    ctxS.stroke();
    ctxS.beginPath();
    ctxS.moveTo(0, i);
    ctxS.lineTo(256, i);
    ctxS.stroke();
  }
  for (let i = 0; i < 1200; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53) % 256;
    ctxS.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.06)';
    ctxS.fillRect(x, y, 3, 3);
  }
  const sidewalk = finalizeTexture(cSide, anisotropy, true, 16, 16);

  // Lush park grass
  const [cGrass, ctxGr] = createCanvas(256, 256);
  ctxGr.fillStyle = '#4f8f45';
  ctxGr.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = (i * 61 + (i % 7) * 13) % 256;
    const y = (i * 113 + (i % 11) * 7) % 256;
    const shade = i % 3 === 0 ? '#5ea14f' : i % 3 === 1 ? '#417a38' : '#65ad53';
    ctxGr.fillStyle = shade;
    ctxGr.fillRect(x, y, 2, 4);
  }
  const grass = finalizeTexture(cGrass, anisotropy, true, 14, 14);

  // Warm plaza paving stones
  const [cPlaza, ctxP] = createCanvas(256, 256);
  ctxP.fillStyle = '#e7dfd3';
  ctxP.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const shade = (r + c) % 2 === 0 ? '#e5dccf' : '#d9cfc0';
      ctxP.fillStyle = shade;
      ctxP.fillRect(c * 32 + 1, r * 32 + 1, 30, 30);
    }
  }
  const plazaTile = finalizeTexture(cPlaza, anisotropy, true, 5, 5);

  // Wooden pier deck planks
  const [cWood, ctxW] = createCanvas(256, 256);
  ctxW.fillStyle = '#8b6240';
  ctxW.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    ctxW.fillStyle = r % 2 === 0 ? '#936843' : '#7f5838';
    ctxW.fillRect(0, r * 32, 256, 30);
    ctxW.fillStyle = '#4e331f';
    ctxW.fillRect(0, r * 32 + 30, 256, 2);
  }
  const woodDeck = finalizeTexture(cWood, anisotropy, true, 4, 4);

  // Building facades
  const office = createFacadeTextures(anisotropy, '#334155', '#64748b', 6, 8, '#1e3a5f', 1.1, 'glass');
  const apt = createFacadeTextures(anisotropy, '#e8dfd1', '#c7baa6', 4, 5, '#475569', 2.7, 'apt');
  const shop = createFacadeTextures(anisotropy, '#d8d2c7', '#94a3b8', 4, 3, '#334155', 4.3, 'shop');

  // Animated water caustics texture
  const [cWater, ctxWat] = createCanvas(256, 256);
  ctxWat.fillStyle = '#1b6fa8';
  ctxWat.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    const x = (i * 47) % 256;
    const y = (i * 89) % 256;
    ctxWat.fillStyle = i % 2 === 0 ? 'rgba(125,211,252,0.16)' : 'rgba(14,116,144,0.22)';
    ctxWat.beginPath();
    ctxWat.ellipse(x, y, 28, 6, 0.2, 0, Math.PI * 2);
    ctxWat.fill();
  }
  const water = finalizeTexture(cWater, anisotropy, true, 12, 8);

  // Radial contact shadow
  const [cShad, ctxSh] = createCanvas(128, 128);
  const sGrad = ctxSh.createRadialGradient(64, 64, 6, 64, 64, 58);
  sGrad.addColorStop(0, 'rgba(10, 15, 28, 0.55)');
  sGrad.addColorStop(0.55, 'rgba(10, 15, 28, 0.25)');
  sGrad.addColorStop(1, 'rgba(10, 15, 28, 0)');
  ctxSh.fillStyle = sGrad;
  ctxSh.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(cShad);
  contactShadow.needsUpdate = true;

  return {
    asphalt,
    sidewalk,
    grass,
    plazaTile,
    woodDeck,
    officeDay: office.day,
    officeGlow: office.glow,
    aptDay: apt.day,
    aptGlow: apt.glow,
    shopDay: shop.day,
    shopGlow: shop.glow,
    water,
    contactShadow,
    dispose: () => {
      [
        asphalt,
        sidewalk,
        grass,
        plazaTile,
        woodDeck,
        office.day,
        office.glow,
        apt.day,
        apt.glow,
        shop.day,
        shop.glow,
        water,
        contactShadow,
      ].forEach((t) => t.dispose());
    },
  };
}

export function createSignTexture(
  title: string,
  subtitle: string,
  bgHex: string,
  accentHex: string,
  anisotropy = 4
): THREE.CanvasTexture {
  const [c, ctx] = createCanvas(512, 160);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 160);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 146, 512, 14);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 50px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title, 256, 78);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(subtitle, 256, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}
