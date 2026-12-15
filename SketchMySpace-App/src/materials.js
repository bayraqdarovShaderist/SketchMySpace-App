// Procedural materials: every texture is drawn at runtime on a canvas,
// so the app ships no third-party image assets.
import * as THREE from 'three';

const texCache = new Map();

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function noise(ctx, size, amount, seed, alpha = 1) {
  const r = rng(seed);
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount * alpha;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// All maps are near-white luminance maps; material.color tints them.
const painters = {
  plaster(ctx, s) {
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 14, 11);
  },
  concrete(ctx, s) {
    ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, 0, s, s);
    const r = rng(5);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.03 + r() * 0.04})`;
      ctx.beginPath(); ctx.arc(r() * s, r() * s, 4 + r() * 30, 0, 7); ctx.fill();
    }
    noise(ctx, s, 22, 7);
  },
  wood(ctx, s) {
    // Planks 1/4 of the tile wide, staggered joints.
    const r = rng(3);
    const n = 4;
    const pw = s / n;
    for (let i = 0; i < n; i++) {
      const tone = 225 + r() * 30;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(i * pw, 0, pw, s);
      for (let g = 0; g < 26; g++) {
        const x = i * pw + r() * pw;
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + r() * 0.06})`;
        ctx.lineWidth = 0.6 + r() * 1.4;
        ctx.beginPath(); ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (r() - 0.5) * 8, s / 3, x + (r() - 0.5) * 8, (2 * s) / 3, x + (r() - 0.5) * 6, s);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(i * pw, 0, 1.5, s);
      const j = r() * s;
      ctx.fillRect(i * pw, j, pw, 1.5);
    }
    noise(ctx, s, 10, 9);
  },
  herringbone(ctx, s) {
    // Axis-aligned herringbone, planks L = 4W; the lattice repeats every s = 8W.
    ctx.fillStyle = '#f0f0f0'; ctx.fillRect(0, 0, s, s);
    const r = rng(21);
    const W = s / 8, L = 4 * W;
    const plank = (x, y, w, h, horiz) => {
      const tone = 222 + r() * 33;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(x, y, w, h);
      for (let g = 0; g < 3; g++) {
        ctx.strokeStyle = `rgba(0,0,0,${0.04 + r() * 0.05})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (horiz) { const yy = y + r() * h; ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); }
        else { const xx = x + r() * w; ctx.moveTo(xx, y); ctx.lineTo(xx, y + h); }
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.2;
      ctx.strokeRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2);
    };
    for (let m = -4; m <= 4; m++) {
      for (let k = -12; k <= 12; k++) {
        const bx = k * W + m * L, by = k * W - m * L;
        plank(bx, by, L, W, true);
        plank(bx, by + W, W, L, false);
      }
    }
    noise(ctx, s, 8, 4);
  },
  tile(ctx, s) {
    ctx.fillStyle = '#cfcfcf'; ctx.fillRect(0, 0, s, s);
    const n = 4, t = s / n, g = 3;
    const r = rng(8);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const tone = 240 + r() * 12;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(i * t + g / 2, j * t + g / 2, t - g, t - g);
    }
    noise(ctx, s, 6, 12);
  },
  marble(ctx, s) {
    ctx.fillStyle = '#f6f6f6'; ctx.fillRect(0, 0, s, s);
    const r = rng(17);
    for (let v = 0; v < 18; v++) {
      ctx.strokeStyle = `rgba(90,90,90,${0.05 + r() * 0.12})`;
      ctx.lineWidth = 0.5 + r() * 2;
      ctx.beginPath();
      let x = r() * s, y = 0; ctx.moveTo(x, y);
      while (y < s) { x += (r() - 0.5) * 40; y += 10 + r() * 30; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    noise(ctx, s, 6, 3);
  },
  carpet(ctx, s) {
    ctx.fillStyle = '#ececec'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 36, 23);
  },
  fabric(ctx, s) {
    ctx.fillStyle = '#efefef'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < s; i += 3) {
      ctx.fillStyle = 'rgba(0,0,0,0.05)'; ctx.fillRect(i, 0, 1, s);
      ctx.fillStyle = 'rgba(0,0,0,0.035)'; ctx.fillRect(0, i, s, 1);
    }
    noise(ctx, s, 18, 31);
  },
  brick(ctx, s) {
    ctx.fillStyle = '#d9d9d9'; ctx.fillRect(0, 0, s, s);
    const r = rng(44);
    const rows = 8, bh = s / rows, bw = s / 4;
    for (let y = 0; y < rows; y++) {
      for (let x = -1; x < 5; x++) {
        const tone = 205 + r() * 50;
        ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
        ctx.fillRect(x * bw + (y % 2 ? bw / 2 : 0) + 2, y * bh + 2, bw - 4, bh - 4);
      }
    }
    noise(ctx, s, 16, 45);
  },
  cladding(ctx, s) {
    ctx.fillStyle = '#ededed'; ctx.fillRect(0, 0, s, s);
    const r = rng(51);
    for (let i = 0; i < 8; i++) {
      const tone = 220 + r() * 35;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(i * (s / 8), 0, s / 8 - 3, s);
    }
    noise(ctx, s, 12, 52);
  },
  stone(ctx, s) {
    ctx.fillStyle = '#bdbdbd'; ctx.fillRect(0, 0, s, s);
    const r = rng(61);
    for (let i = 0; i < 60; i++) {
      const tone = 200 + r() * 55;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      const w = 40 + r() * 70, h = 25 + r() * 40;
      ctx.beginPath();
      ctx.roundRect(r() * s - 20, r() * s - 20, w, h, 8);
      ctx.fill();
    }
    noise(ctx, s, 18, 62);
  },
  grass(ctx, s) {
    ctx.fillStyle = '#8fae6a'; ctx.fillRect(0, 0, s, s);
    const r = rng(71);
    for (let i = 0; i < 4000; i++) {
      ctx.fillStyle = `rgba(${60 + r() * 60},${110 + r() * 60},${40 + r() * 30},0.5)`;
      ctx.fillRect(r() * s, r() * s, 1.5, 3);
    }
  },
  paving(ctx, s) {
    ctx.fillStyle = '#b9b4ab'; ctx.fillRect(0, 0, s, s);
    const n = 4, t = s / n;
    const r = rng(81);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const tone = 200 + r() * 25;
      ctx.fillStyle = `rgb(${tone},${tone - 3},${tone - 8})`;
      ctx.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
    }
    noise(ctx, s, 10, 82);
  },
};

// Size in metres that one texture tile covers.
const tileSize = {
  plaster: 2, concrete: 2.5, wood: 1.2, herringbone: 1.2, tile: 1.2, marble: 1.5,
  carpet: 1, fabric: 0.4, brick: 1.6, cladding: 1.6, stone: 1.8, grass: 3, paving: 2.4,
};

export function texture(kind) {
  if (texCache.has(kind)) return texCache.get(kind);
  const size = kind === 'fabric' ? 256 : 512;
  const [c, ctx] = canvas(size);
  painters[kind](ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(kind, t);
  return t;
}

export const SURFACE_KINDS = {
  floor: [
    ['wood', 'Wood planks'], ['herringbone', 'Herringbone parquet'], ['tile', 'Ceramic tile'],
    ['marble', 'Marble'], ['concrete', 'Polished concrete'], ['carpet', 'Carpet'],
  ],
  wall: [
    ['plaster', 'Painted plaster'], ['concrete', 'Concrete'], ['tile', 'Wall tile'],
    ['brick', 'Brick'], ['cladding', 'Wood cladding'],
  ],
  exterior: [
    ['plaster', 'Render / plaster'], ['brick', 'Brick'], ['cladding', 'Timber cladding'],
    ['stone', 'Natural stone'], ['concrete', 'Concrete'],
  ],
};

export const PALETTES = {
  floor: ['#c8a27a', '#a97c55', '#7a553a', '#e2cfb4', '#d9d4cc', '#9d9a94', '#efe9df', '#5b4636'],
  wall: ['#f3efe8', '#e8dccb', '#d9c7b0', '#cfd6cf', '#c9d3dc', '#b5483c', '#7d8c74', '#6b5b4e', '#ffffff', '#3f4a52'],
  item: ['#efe7da', '#d8c8b0', '#b89474', '#8a6a4f', '#5b4636', '#3a3a3a', '#7d8c74', '#4f6d7a', '#b5483c', '#c99a3c', '#e6b8a2', '#f7f7f5'],
};

const surfaceCache = new Map();

// Material for building surfaces (floors, walls). Uses world-space UVs.
export function surfaceMaterial(kind, color) {
  const key = kind + color;
  if (surfaceCache.has(key)) return surfaceCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    map: texture(kind),
    roughness: kind === 'marble' ? 0.35 : kind === 'tile' ? 0.5 : kind === 'concrete' ? 0.75 : 0.85,
    metalness: 0,
  });
  m.userData.tile = tileSize[kind] || 1;
  surfaceCache.set(key, m);
  return m;
}

// Furniture finishes. Materials and textures are shared between items: treat them as read-only.
export const FINISHES = {
  fabric: { label: 'Fabric', tex: 'fabric', roughness: 0.95 },
  velvet: { label: 'Velvet', tex: 'fabric', roughness: 0.75, sheen: true },
  leather: { label: 'Leather', roughness: 0.45 },
  wood: { label: 'Wood', tex: 'wood', roughness: 0.6 },
  lacquer: { label: 'Lacquer', roughness: 0.3 },
  metal: { label: 'Metal', roughness: 0.35, metalness: 0.8 },
  stone: { label: 'Stone', tex: 'marble', roughness: 0.4 },
  plastic: { label: 'Matte', roughness: 0.7 },
};

const finishCache = new Map();
const finishTextures = new Map();

function finishTexture(kind) {
  if (!finishTextures.has(kind)) {
    const t = texture(kind).clone();
    t.needsUpdate = true;
    const rep = kind === 'fabric' ? 3 : 1.5;
    t.repeat.set(rep, rep);
    finishTextures.set(kind, t);
  }
  return finishTextures.get(kind);
}

export function finish(kind, color, opts = {}) {
  const key = [kind, color, JSON.stringify(opts)].join('|');
  if (finishCache.has(key)) return finishCache.get(key);
  const f = FINISHES[kind] || FINISHES.plastic;
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: f.roughness,
    metalness: f.metalness || 0,
    ...opts,
  });
  if (f.tex) m.map = finishTexture(f.tex);
  finishCache.set(key, m);
  return m;
}

let glass = null;
export function glassMaterial() {
  return glass ||= new THREE.MeshStandardMaterial({
    color: 0xdbe9ef, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28,
    depthWrite: false,
  });
}

// World-space UVs on a geometry that is already placed in world (metre) units.
export function worldUV(geom, tile = 1) {
  const pos = geom.attributes.position;
  const nor = geom.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let u, v;
    if (ny > 0.5) { u = x; v = z; } else if (nx > 0.5) { u = z; v = y; } else { u = x; v = y; }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geom;
}

let blobTex = null;
export function contactShadowTexture() {
  if (blobTex) return blobTex;
  const [c, ctx] = canvas(128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

export function skyTexture() {
  const [c, ctx] = canvas(256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#a9c6e0');
  g.addColorStop(0.6, '#dde9f1');
  g.addColorStop(1, '#f4efe6');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
