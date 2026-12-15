// Furniture catalogue. Every model is built here from simple rounded shapes
// (original work, no external assets). Builders work in centimetres with the
// footprint centred on the origin, floor at y = 0 and the front facing +z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finish, glassMaterial } from './materials.js';

const geoCache = new Map();
function rgeo(w, h, d, r) {
  r = Math.max(0.01, Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01));
  const key = [w, h, d, r].map((v) => v.toFixed(2)).join('|');
  if (!geoCache.has(key)) geoCache.set(key, new RoundedBoxGeometry(w, h, d, 2, r));
  return geoCache.get(key);
}

// Rounded box given its min corner height: x,z = centre, y = bottom.
function box(g, mat, w, h, d, x = 0, y = 0, z = 0, r = 1.5) {
  const m = new THREE.Mesh(rgeo(w, h, d, r), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
function cyl(g, mat, rt, rb, h, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
function sphere(g, mat, r, x, y, z, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  g.add(m);
  return m;
}
const solid = (c, rough = 0.6, metal = 0) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
const glow = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9, roughness: 0.4 });

function legs4(g, mat, w, d, h, inset = 6, r = 2) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, mat, r, r * 0.8, h, sx * (w / 2 - inset), 0, sz * (d / 2 - inset), 10);
}

function plantLeaves(g, cx, cy, cz, spread, count, seed = 1) {
  const leaf = solid('#5f7f4a', 0.8);
  const leaf2 = solid('#7a9a5a', 0.8);
  let s = seed;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, rad = r() * spread;
    sphere(g, i % 2 ? leaf : leaf2, spread * (0.32 + r() * 0.2), cx + Math.cos(a) * rad, cy + r() * spread * 1.1, cz + Math.sin(a) * rad, 1, 0.75, 1);
  }
}

// ---------- builders: (g, main, accent, size) ----------
const B = {
  sofa(g, main, accent, s) {
    const { w, d, h } = s;
    legs4(g, accent, w, d, 10, 8, 2.2);
    box(g, main, w, 24, d, 0, 10, 0, 5);               // base
    box(g, main, w - 4, 52, 20, 0, 18, -d / 2 + 11, 7); // back
    box(g, main, 20, 36, d, -w / 2 + 10, 18, 0, 7);     // arms
    box(g, main, 20, 36, d, w / 2 - 10, 18, 0, 7);
    const seats = Math.max(1, Math.round((w - 40) / 60));
    const sw = (w - 40) / seats;
    for (let i = 0; i < seats; i++) box(g, main, sw - 1, 14, d - 26, -w / 2 + 20 + sw * (i + 0.5), 32, 9, 6);
    for (let i = 0; i < seats; i++) box(g, main, sw - 3, 34, 12, -w / 2 + 20 + sw * (i + 0.5), 44, -d / 2 + 26, 6);
  },
  armchair(g, main, accent, s) {
    B.sofa(g, main, accent, s);
  },
  lounge(g, main, accent, s) {
    // curved sofa: two bevelled arc-shaped slabs (seat + back), open towards +z
    const { w, d } = s;
    const tmax = THREE.MathUtils.degToRad(66);
    const Rb = (w / 2 - 5) / Math.sin(tmax);
    const zc = -d / 2 + Rb;
    const seatDepth = Math.min(60, d - 24);
    const arc = (r0, r1, h, y, bevel) => {
      const sh = new THREE.Shape();
      const n = 32;
      for (let i = 0; i <= n; i++) {
        const t = -tmax + (2 * tmax * i) / n;
        const pt = [r1 * Math.sin(t), r1 * Math.cos(t)];
        if (i === 0) sh.moveTo(...pt); else sh.lineTo(...pt);
      }
      for (let i = n; i >= 0; i--) {
        const t = -tmax + (2 * tmax * i) / n;
        sh.lineTo(r0 * Math.sin(t), r0 * Math.cos(t));
      }
      sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: h - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 32 });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, y + bevel, zc);
      const m = new THREE.Mesh(geo, main);
      g.add(m);
    };
    arc(Rb - 20, Rb - 6, 74, 0, 6);                          // back
    arc(Rb - 18 - seatDepth, Rb - 16, 40, 0, 7);              // seat
    for (const t of [-tmax * 0.8, 0, tmax * 0.8]) cyl(g, accent, 2, 2, 4, (Rb - 40) * Math.sin(t), -1, zc - (Rb - 40) * Math.cos(t), 8);
  },
  bed(g, main, accent, s) {
    const { w, d, h } = s;
    const linen = solid('#f6f3ee', 0.9);
    box(g, accent, w, 30, d - 8, 0, 6, 4, 3);       // frame
    legs4(g, accent, w, d - 8, 6, 8, 2);
    box(g, linen, w - 8, 22, d - 22, 0, 34, 6, 6);  // mattress
    box(g, main, w - 4, 6, d * 0.55, 0, 55, d * 0.2, 3); // blanket
    box(g, accent, w, h, 8, 0, 0, -d / 2 + 4, 3);   // headboard
    const pw = (w - 24) / 2;
    if (w > 130) {
      box(g, linen, pw, 12, 40, -pw / 2 - 4, 56, -d / 2 + 34, 5);
      box(g, linen, pw, 12, 40, pw / 2 + 4, 56, -d / 2 + 34, 5);
    } else box(g, linen, w - 24, 12, 40, 0, 56, -d / 2 + 34, 5);
  },
  nightstand(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h - 6, d, 0, 6, 0, 1.5);
    legs4(g, accent, w, d, 6, 4, 1.4);
    box(g, accent, w - 6, 1, 1, 0, h * 0.55, d / 2, 0.4);
    // small lamp
    cyl(g, solid('#d8c8b0'), 5, 7, 18, -w / 4, h, -d / 6, 16);
    cyl(g, glow('#fff1d6'), 8, 11, 13, -w / 4, h + 18, -d / 6, 16);
  },
  wardrobe(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h - 4, d, 0, 4, 0, 1.5);
    const doors = Math.max(2, Math.round(w / 50));
    for (let i = 1; i < doors; i++) box(g, accent, 0.6, h - 16, 0.6, -w / 2 + (w / doors) * i, 10, d / 2, 0.2);
    for (let i = 0; i < doors; i++) box(g, accent, 1.5, 30, 2, -w / 2 + (w / doors) * (i + 0.5) + (i % 2 ? -8 : 8), h * 0.45, d / 2 + 1, 0.6);
  },
  coffeeTable(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, 5, d, 0, h - 5, 0, 1.5);
    box(g, main, w - 10, 2, d - 10, 0, 10, 0, 0.8);
    legs4(g, accent, w, d, h - 5, 5, 2);
  },
  table(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, 4, d, 0, h - 4, 0, 1.2);
    legs4(g, accent, w, d, h - 4, 7, 2.5);
  },
  roundTable(g, main, accent, s) {
    const { w, h } = s;
    cyl(g, main, w / 2, w / 2, 3, 0, h - 3, 0, 36);
    cyl(g, accent, 3, 3, h - 3, 0, 0, 0, 12);
    cyl(g, accent, w * 0.28, w * 0.3, 2, 0, 0, 0, 24);
  },
  sideTable(g, main, accent, s) {
    const { w, h } = s;
    cyl(g, main, w / 2, w / 2, 3, 0, h - 3, 0, 32);
    cyl(g, accent, w * 0.3, w * 0.34, h - 3, 0, 0, 0, 24);
    // decoration
    cyl(g, solid('#efe7da', 0.4), 4, 6, 14, 0, h, 0, 16);
    plantLeaves(g, 0, h + 16, 0, 6, 5, 3);
  },
  chair(g, main, accent, s) {
    const { w, d, h } = s;
    legs4(g, accent, w, d, 44, 4, 1.6);
    box(g, main, w, 6, d, 0, 42, 0, 2.5);
    box(g, main, w, h - 48, 4, 0, 48, -d / 2 + 2, 2);
  },
  cafeChair(g, main, accent, s) {
    const { w, d, h } = s;
    legs4(g, accent, w - 4, d - 4, 45, 4, 1.2);
    box(g, main, w, 4, d, 0, 44, 0, 1.8);
    for (const x of [-w / 2 + 3, w / 2 - 3]) box(g, accent, 2.5, h - 48, 2.5, x, 48, -d / 2 + 3, 1);
    box(g, main, w, 12, 3, 0, h - 14, -d / 2 + 3, 1.4);
  },
  stool(g, main, accent, s) {
    const { w, h } = s;
    cyl(g, main, w / 2, w / 2 - 2, 7, 0, h - 7, 0, 24);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = cyl(g, accent, 1.2, 1.2, h - 6, Math.cos(a) * (w / 2 - 6), 0, Math.sin(a) * (w / 2 - 6), 8);
      leg.rotation.set(Math.sin(a) * 0.06, 0, -Math.cos(a) * 0.06);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(w / 2 - 5, 1, 6, 24), accent);
    ring.rotation.x = Math.PI / 2; ring.position.y = h * 0.35;
    g.add(ring);
  },
  officeChair(g, main, accent, s) {
    const { w, d, h } = s;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const arm = box(g, accent, 3, 3, w / 2 - 4, 0, 6, 0, 1);
      arm.position.set(Math.sin(a) * (w / 4), 7.5, Math.cos(a) * (w / 4)); arm.rotation.y = a;
      sphere(g, accent, 3, Math.sin(a) * (w / 2 - 4), 3, Math.cos(a) * (w / 2 - 4));
    }
    cyl(g, accent, 2.5, 2.5, 38, 0, 8, 0, 12);
    box(g, main, w - 8, 9, d - 10, 0, 44, 4, 4);
    box(g, main, w - 12, h - 62, 7, 0, 58, -d / 2 + 8, 4);
    for (const x of [-1, 1]) box(g, accent, 4, 3, d - 26, x * (w / 2 - 6), 64, 4, 1);
  },
  tvUnit(g, main, accent, s) {
    const { w, d } = s;
    box(g, main, w, 40, d, 0, 8, 0, 1.5);
    legs4(g, accent, w, d, 8, 8, 1.5);
    for (let i = 1; i < 3; i++) box(g, accent, 0.6, 32, 0.6, -w / 2 + (w / 3) * i, 12, d / 2, 0.2);
    const tvW = Math.min(w - 20, 145);
    box(g, solid('#1d1f22', 0.3), 30, 2, 20, 0, 48, 0, 0.8);
    box(g, solid('#1d1f22', 0.3), 6, 8, 4, 0, 50, 0, 0.8);
    box(g, solid('#151618', 0.25), tvW, tvW * 0.57, 4, 0, 56, 0, 1);
    box(g, solid('#2b3a4a', 0.15), tvW - 3, tvW * 0.57 - 3, 0.6, 0, 57.5, 2.1, 0.2);
  },
  bookshelf(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, 2.5, h, d, -w / 2 + 1.25, 0, 0, 0.6);
    box(g, main, 2.5, h, d, w / 2 - 1.25, 0, 0, 0.6);
    box(g, main, w, 1.5, d, 0, 0, -d / 2 + 0.75, 0.3).scale.z = 1;
    const shelves = Math.max(3, Math.round(h / 38));
    const bookCols = ['#b5483c', '#4f6d7a', '#c99a3c', '#7d8c74', '#efe7da', '#5b4636', '#3a3a3a'];
    let seed = 3;
    const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i <= shelves; i++) {
      const y = (h - 2.5) * (i / shelves);
      box(g, main, w - 4, 2.5, d, 0, y, 0, 0.6);
      if (i < shelves && r() > 0.15) {
        let x = -w / 2 + 5;
        while (x < w / 2 - 12 && r() > 0.08) {
          const bw = 2.5 + r() * 3, bh = 18 + r() * 12;
          box(g, solid(bookCols[Math.floor(r() * bookCols.length)], 0.8), bw, bh, d - 10, x + bw / 2, y + 2.5, 0, 0.4);
          x += bw + 0.4;
          if (r() > 0.9) x += 12;
        }
      }
    }
  },
  floorLamp(g, main, accent, s) {
    const { w, h } = s;
    cyl(g, accent, w * 0.35, w * 0.38, 3, 0, 0, 0, 24);
    cyl(g, accent, 1.2, 1.2, h - 35, 0, 3, 0, 8);
    cyl(g, main, w / 2 - 6, w / 2, 34, 0, h - 34, 0, 28);
    cyl(g, glow('#fff1d6'), w / 2 - 8, w / 2 - 3, 1, 0, h - 33, 0, 28);
  },
  plant(g, main, accent, s) {
    const { w, h } = s;
    cyl(g, main, w * 0.32, w * 0.24, h * 0.3, 0, 0, 0, 24);
    cyl(g, solid('#4a3a2c', 1), w * 0.3, w * 0.3, 1, 0, h * 0.3 - 1, 0, 20);
    cyl(g, solid('#6b5040', 0.9), 1.5, 2, h * 0.35, 0, h * 0.3, 0, 8);
    plantLeaves(g, 0, h * 0.55, 0, w * 0.35, 14, Math.round(w));
  },
  rug(g, main, accent, s) {
    const { w, d } = s;
    box(g, main, w, 1, d, 0, 0, 0, 0.4);
    box(g, accent, w - 16, 1.05, d - 16, 0, 0, 0, 0.4).scale.set(1, 1, 1);
    box(g, main, w - 22, 1.1, d - 22, 0, 0, 0, 0.4);
  },
  roundRug(g, main, accent, s) {
    const { w, d } = s;
    const m = cyl(g, main, w / 2, w / 2, 1, 0, 0, 0, 48); m.scale.z = d / w;
  },
  desk(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, 3.5, d, 0, h - 3.5, 0, 1);
    for (const x of [-1, 1]) {
      box(g, accent, 4, h - 3.5, 4, x * (w / 2 - 4), 0, -d / 2 + 6, 1);
      box(g, accent, 4, h - 3.5, 4, x * (w / 2 - 4), 0, d / 2 - 6, 1);
    }
    box(g, solid('#1d1f22', 0.3), 55, 32, 2, 0, h + 12, -d / 2 + 14, 1);
    box(g, solid('#1d1f22', 0.3), 4, 12, 4, 0, h, -d / 2 + 14, 1);
    box(g, solid('#e4e4e4', 0.5), 40, 1.5, 14, 0, h, 6, 0.5);
  },
  meetingTable(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, 4, d, 0, h - 4, 0, 8);
    for (const x of [-1, 1]) box(g, accent, 8, h - 4, d - 40, x * (w / 2 - 30), 0, 0, 2);
  },
  filing(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h, d, 0, 0, 0, 1);
    const n = 3;
    for (let i = 0; i < n; i++) {
      box(g, main, w - 3, h / n - 3, 1, 0, 1.5 + (h / n) * i, d / 2, 0.5);
      box(g, accent, 14, 2, 2, 0, (h / n) * (i + 0.7), d / 2 + 1, 0.8);
    }
  },
  whiteboard(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, accent, w, h, d, 0, 0, 0, 0.8);
    box(g, solid('#fbfbfb', 0.2), w - 4, h - 4, 0.6, 0, 2, d / 2, 0.2);
  },
  kitchen(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h - 14, d - 4, 0, 10, -2, 1);
    box(g, solid('#3a3a3a'), w - 2, 10, d - 10, 0, 0, -5, 0.5);
    box(g, accent, w + 1, 4, d, 0, h - 4, 0, 1);
    const n = Math.round(w / 60);
    for (let i = 1; i < n; i++) box(g, solid('#b8b8b8'), 0.6, h - 22, 0.6, -w / 2 + (w / n) * i, 14, d / 2 - 4, 0.2);
    for (let i = 0; i < n; i++) box(g, solid('#8a8a8a', 0.3, 0.7), 20, 1.5, 1.5, -w / 2 + (w / n) * (i + 0.5), h - 22, d / 2 - 3, 0.6);
    // sink + hob
    box(g, solid('#c9cdd1', 0.25, 0.8), 50, 1, 38, -w / 4, h - 0.5, 0, 3);
    cyl(g, solid('#c9cdd1', 0.25, 0.8), 1.2, 1.2, 28, -w / 4, h, -d / 2 + 8, 8);
    box(g, solid('#151515', 0.2), 58, 1, 50, w / 4, h - 0.3, 0, 1.5);
    // wall cabinets omitted: keep the cutaway view clear
  },
  fridge(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h, d, 0, 0, 0, 3);
    box(g, solid('#9a9a9a'), w - 2, 0.6, 0.6, 0, h * 0.62, d / 2, 0.2);
    box(g, accent, 2, 40, 3, w / 2 - 8, h * 0.66, d / 2 + 1, 0.8);
    box(g, accent, 2, 40, 3, w / 2 - 8, h * 0.62 - 46, d / 2 + 1, 0.8);
  },
  toilet(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w - 4, 40, d * 0.5, 0, 0, d * 0.08, 10);
    const seat = cyl(g, main, w / 2, w / 2 - 2, 6, 0, 38, d * 0.12, 28); seat.scale.z = 1.3;
    box(g, main, w, h - 40, 18, 0, 40, -d / 2 + 9, 4);
  },
  vanity(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h - 20, d, 0, 18, 0, 1.5);
    box(g, solid('#f7f7f5', 0.3), w, 3, d + 1, 0, h - 3, 0, 1);
    const basin = cyl(g, solid('#ffffff', 0.25), 18, 14, 10, 0, h, 0, 28); basin.scale.z = 0.8;
    cyl(g, solid('#c9cdd1', 0.25, 0.8), 1.2, 1.2, 22, 0, h, -d / 2 + 6, 8);
    box(g, solid('#cfdfe6', 0.05, 0.6), w - 10, 70, 1.5, 0, h + 30, -d / 2 + 1, 1);
  },
  bathtub(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h, d, 0, 0, 0, 8);
    box(g, solid('#d7e6ec', 0.1), w - 14, 1, d - 14, 0, h - 8, 0, 6);
  },
  wallArt(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, accent, w, h, d, 0, 0, 0, 0.6);
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#efe7da'; ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = main.color.getStyle(); ctx.beginPath(); ctx.arc(90, 90, 50, 0, 7); ctx.fill();
    ctx.fillStyle = '#c99a3c'; ctx.fillRect(140, 30, 70, 100);
    ctx.fillStyle = '#5b4636'; ctx.fillRect(30, 130, 200, 6);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const canvasMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w - 8, h - 8), canvasMat);
    p.position.set(0, h / 2, d / 2 + 0.05);
    g.add(p);
  },
  mirror(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h, d, 0, 0, 0, 2);
    box(g, solid('#dfe9ee', 0.02, 0.9), w - 6, h - 6, 0.5, 0, 3, d / 2, 1);
  },
  slatPanel(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, accent, w, h, 1, 0, 0, -d / 2 + 0.5, 0.2);
    const n = Math.floor(w / 6);
    for (let i = 0; i < n; i++) box(g, main, 3.5, h, d - 1, -w / 2 + 3 + i * (w / n), 0, 0.5, 0.8);
  },
  // ---- billiard ----
  poolTable(g, main, accent, s) {
    const { w, d, h } = s;
    // the "main" colour is the cloth
    const rail = accent;
    box(g, rail, w - 50, 46, d - 40, 0, 6, 0, 4);               // body
    for (const x of [-1, 1]) for (const z of [-1, 1]) box(g, rail, 16, 30, 16, x * (w / 2 - 36), 0, z * (d / 2 - 32), 3);
    box(g, rail, w, 12, d, 0, h - 14, 0, 5);                     // rail frame
    box(g, main, w - 24, 1, d - 24, 0, h - 2.5, 0, 0.5);         // cloth
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) {
      cyl(g, solid('#111111', 0.9), 5, 5, 1.2, x * (w / 2 - 14), h - 2.3, z * (d / 2 - 14), 16);
    }
    // balls in a triangle
    const cols = ['#d6332c', '#f2c12e', '#2a59b5', '#7a2f8f', '#e07a26', '#1f7a3e', '#7a1f1f', '#151515', '#f2c12e', '#2a59b5'];
    let i = 0;
    for (let row = 0; row < 4; row++) for (let k = 0; k <= row; k++) {
      sphere(g, solid(cols[i++ % cols.length], 0.25), 2.9, w / 4 + row * 5, h - 2 + 2.9, (k - row / 2) * 5.9);
    }
    sphere(g, solid('#fbfbf6', 0.2), 2.9, -w / 4, h - 2 + 2.9, 0);
  },
  poolLamp(g, main, accent, s) {
    const { w, h } = s;
    const shade = main;
    box(g, accent, w * 0.75, 3, 5, 0, h - 3, 0, 1);
    for (const x of [-w / 3, 0, w / 3]) {
      cyl(g, accent, 0.4, 0.4, h - 26, x, 26, 0, 6);
      cyl(g, shade, 6, 22, 18, x, 8, 0, 24);
      cyl(g, glow('#fff1cc'), 20, 20, 0.6, x, 8, 0, 24);
    }
  },
  pendant(g, main, accent, s) {
    const { w, h } = s;
    cyl(g, accent, 0.4, 0.4, h - 20, 0, 20, 0, 6);
    cyl(g, main, 5, w / 2, 20, 0, 0, 0, 28);
    cyl(g, glow('#fff1cc'), w / 2 - 2, w / 2 - 2, 0.6, 0, 0.5, 0, 24);
  },
  cueRack(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, 8, d, 0, 0, 0, 1);
    box(g, main, w, 6, d, 0, h - 20, 0, 1);
    box(g, main, w, h, 2, 0, 0, -d / 2 + 1, 0.5);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 6 + i * ((w - 12) / (n - 1));
      const cue = cyl(g, solid(i % 2 ? '#c8a27a' : '#8a6a4f', 0.5), 0.6, 1.4, h - 8, x, 4, 1, 8);
      cyl(g, solid('#1d1f22', 0.4), 1.45, 1.45, 18, x, 4, 1, 8);
      cue.rotation.z = 0.02;
    }
  },
  barCounter(g, main, accent, s) {
    const { w, d, h } = s;
    // front: wooden slats; top: stone (main colour drives the slats)
    box(g, solid('#3a3330', 0.8), w - 4, h - 6, d - 10, 0, 0, -3, 1);
    const n = Math.floor(w / 7);
    for (let i = 0; i < n; i++) box(g, main, 4, h - 10, 3, -w / 2 + 4 + i * ((w - 8) / (n - 1)), 2, d / 2 - 6, 1);
    box(g, accent, w + 4, 5, d + 4, 0, h - 5, 0, 1.2);
    box(g, glow('#ffd59a'), w - 8, 1, 1, 0, 3, d / 2 - 4, 0.3);
  },
  backBar(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, 90, d, 0, 0, 0, 1);
    const bottleCols = ['#3d5a3a', '#6b3a2a', '#c9a23c', '#e5e0d4', '#5a2f3a', '#2f4a5a'];
    for (let k = 0; k < 3; k++) {
      const y = 115 + k * 32;
      box(g, accent, w, 3, d - 6, 0, y, -3, 0.8);
      for (let i = 0; i < Math.floor(w / 12); i++) {
        const x = -w / 2 + 8 + i * 12;
        cyl(g, solid(bottleCols[(i + k) % bottleCols.length], 0.2), 3, 3, 18, x, y + 3, -4, 10);
        cyl(g, solid(bottleCols[(i + k) % bottleCols.length], 0.2), 1, 1.5, 7, x, y + 21, -4, 8);
      }
    }
    box(g, accent, w, 3, d, 0, h - 3, 0, 0.8);
  },
  // ---- café ----
  cafeCounter(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, main, w, h - 4, d, 0, 0, 0, 1.5);
    box(g, accent, w + 4, 4, d + 4, 0, h - 4, 0, 1);
    // glass display case
    const dw = w * 0.45;
    box(g, solid('#efe7da', 0.6), dw, 2, d - 20, w / 2 - dw / 2 - 8, h, 0, 0.5);
    const glass = new THREE.Mesh(rgeo(dw, 30, d - 20, 1), glassMaterial());
    glass.position.set(w / 2 - dw / 2 - 8, h + 16, 0); g.add(glass);
    for (let i = 0; i < 5; i++) sphere(g, solid(['#c99a3c', '#7a4a2c', '#e6b8a2'][i % 3], 0.7), 4, w / 2 - dw + i * (dw / 5.5), h + 6, 0, 1.2, 0.6, 1.2);
    // coffee machine
    box(g, solid('#c9cdd1', 0.25, 0.8), 50, 40, 40, -w / 2 + 40, h, -d / 2 + 22, 3);
    box(g, solid('#1d1f22', 0.3), 50, 4, 40, -w / 2 + 40, h + 40, -d / 2 + 22, 1);
  },
  menuBoard(g, main, accent, s) {
    const { w, d, h } = s;
    box(g, accent, w, h, d, 0, 0, 0, 1);
    const c = document.createElement('canvas');
    c.width = 256; c.height = 170;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(0, 0, 256, 170);
    ctx.fillStyle = '#f3efe8'; ctx.font = 'bold 22px sans-serif'; ctx.fillText('MENU', 96, 32);
    ctx.font = '14px sans-serif';
    ['Espresso', 'Latte', 'Tea', 'Cake'].forEach((t, i) => { ctx.fillText(t, 30, 64 + i * 24); ctx.fillText('· · · · · ·', 150, 64 + i * 24); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w - 6, h - 6), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
    p.position.set(0, h / 2, d / 2 + 0.05); g.add(p);
  },
};

// ---------- catalogue definitions ----------
// size in cm: w (x), d (z), h (y). price is a SAMPLE price in AZN.
// mount: 'floor' | 'wall' (default elevation `elev`) | 'ceiling' (hangs from ceiling)
// flags: under = has knee space (chairs may slide under), tuck = a seat that can slide under,
//        flat = floor covering (ignored by fit checks)
const D = (id, name, groups, build, w, d, h, price, main, accent, finishes, extra = {}) =>
  ({ id, name, groups, build, size: { w, d, h }, price, color: main, accent, finishes, mount: 'floor', ...extra });

const UPH = ['fabric', 'velvet', 'leather'];
const WOOD = ['wood', 'lacquer', 'stone', 'metal'];

export const CATALOG = [
  D('sofa3', '3-seat sofa', ['home', 'office', 'cafe'], 'sofa', 210, 92, 84, 899, '#d8c8b0', '#5b4636', UPH),
  D('sofa2', '2-seat sofa', ['home', 'office', 'billiard'], 'sofa', 160, 88, 82, 649, '#7d8c74', '#5b4636', UPH),
  D('armchair', 'Armchair', ['home', 'office', 'billiard'], 'armchair', 86, 84, 82, 349, '#b89474', '#5b4636', UPH),
  D('lounge', 'Curved lounge sofa', ['billiard', 'cafe', 'home'], 'lounge', 170, 90, 76, 799, '#efe7da', '#5b4636', UPH),
  D('bed_double', 'Double bed 160×200', ['home'], 'bed', 172, 212, 100, 649, '#4f6d7a', '#8a6a4f', UPH),
  D('bed_single', 'Single bed 90×200', ['home'], 'bed', 100, 206, 90, 299, '#e6b8a2', '#c8a27a', UPH),
  D('nightstand', 'Nightstand', ['home'], 'nightstand', 48, 40, 52, 89, '#c8a27a', '#5b4636', WOOD),
  D('wardrobe', 'Wardrobe', ['home'], 'wardrobe', 150, 60, 210, 529, '#efe7da', '#8a6a4f', WOOD),
  D('coffee_table', 'Coffee table', ['home', 'office', 'cafe'], 'coffeeTable', 110, 60, 42, 159, '#a97c55', '#3a3a3a', WOOD),
  D('dining_table', 'Dining table', ['home', 'cafe'], 'table', 160, 90, 75, 399, '#c8a27a', '#5b4636', WOOD, { under: true }),
  D('chair', 'Dining chair', ['home', 'cafe', 'office'], 'chair', 45, 52, 88, 69, '#8a6a4f', '#5b4636', ['wood', 'fabric', 'leather', 'lacquer'], { tuck: true }),
  D('tv_unit', 'TV unit with TV', ['home', 'billiard', 'office'], 'tvUnit', 180, 42, 140, 449, '#efe7da', '#5b4636', WOOD),
  D('bookshelf', 'Bookshelf', ['home', 'office'], 'bookshelf', 90, 32, 190, 179, '#c8a27a', '#5b4636', WOOD),
  D('desk', 'Desk', ['home', 'office'], 'desk', 120, 60, 75, 199, '#e2cfb4', '#3a3a3a', WOOD, { under: true }),
  D('office_chair', 'Office chair', ['office', 'home'], 'officeChair', 62, 62, 108, 179, '#3a3a3a', '#5a5a5a', ['fabric', 'leather', 'plastic'], { tuck: true }),
  D('kitchen', 'Kitchen counter (sink + hob)', ['home', 'cafe'], 'kitchen', 240, 62, 92, 1290, '#f7f7f5', '#d9d4cc', ['lacquer', 'wood', 'plastic']),
  D('fridge', 'Fridge', ['home', 'cafe'], 'fridge', 70, 68, 185, 799, '#e4e6e8', '#8a8a8a', ['metal', 'lacquer']),
  D('toilet', 'Toilet', ['home', 'cafe', 'office'], 'toilet', 38, 68, 78, 159, '#f7f7f5', '#f7f7f5', ['lacquer']),
  D('vanity', 'Bathroom sink with mirror', ['home', 'cafe', 'office'], 'vanity', 70, 46, 85, 239, '#8a6a4f', '#f7f7f5', WOOD),
  D('bathtub', 'Bathtub', ['home'], 'bathtub', 170, 75, 58, 459, '#f7f7f5', '#f7f7f5', ['lacquer']),
  D('pool_table', 'Pool table 8 ft', ['billiard'], 'poolTable', 254, 142, 80, 2490, '#2f5a3f', '#2a2522', ['fabric', 'velvet'], { colorLabel: 'Cloth colour' }),
  D('pool_lamp', 'Billiard lamp (3 shades)', ['billiard'], 'poolLamp', 180, 40, 150, 189, '#1d1f22', '#2a2522', ['metal', 'lacquer'], { mount: 'ceiling' }),
  D('cue_rack', 'Cue rack (wall)', ['billiard'], 'cueRack', 60, 10, 130, 119, '#5b4636', '#3a3a3a', WOOD, { mount: 'wall', elev: 55 }),
  D('bar_counter', 'Bar counter', ['billiard', 'cafe'], 'barCounter', 300, 65, 110, 1890, '#b8875a', '#ece6dc', ['wood', 'lacquer'], { under: true }),
  D('back_bar', 'Back-bar shelving', ['billiard', 'cafe'], 'backBar', 200, 35, 210, 449, '#5b4636', '#8a6a4f', WOOD),
  D('bar_stool', 'Bar stool', ['billiard', 'cafe'], 'stool', 40, 40, 76, 89, '#3a3330', '#2a2522', ['leather', 'fabric', 'wood'], { tuck: true }),
  D('side_table', 'Round side table', ['billiard', 'home', 'cafe'], 'sideTable', 60, 60, 45, 99, '#3a3330', '#2a2522', WOOD),
  D('slat_panel', 'Wood slat wall panel', ['billiard', 'office', 'cafe', 'decor'], 'slatPanel', 120, 4, 260, 219, '#a97c55', '#3a3330', ['wood', 'lacquer'], { mount: 'wall', elev: 0 }),
  D('meeting_table', 'Meeting table', ['office'], 'meetingTable', 240, 110, 75, 849, '#e2cfb4', '#3a3a3a', WOOD, { under: true }),
  D('filing', 'Filing cabinet', ['office'], 'filing', 45, 60, 105, 149, '#d9d4cc', '#5a5a5a', ['metal', 'lacquer', 'wood']),
  D('whiteboard', 'Whiteboard (wall)', ['office'], 'whiteboard', 150, 3, 100, 129, '#ffffff', '#c9cdd1', ['metal'], { mount: 'wall', elev: 90 }),
  D('cafe_counter', 'Café counter with display', ['cafe'], 'cafeCounter', 240, 75, 105, 2190, '#f3efe8', '#5b4636', ['wood', 'lacquer', 'stone']),
  D('cafe_table', 'Round café table', ['cafe', 'home'], 'roundTable', 70, 70, 75, 119, '#efe7da', '#2a2522', WOOD, { under: true }),
  D('cafe_chair', 'Café chair', ['cafe'], 'cafeChair', 44, 50, 82, 59, '#c8a27a', '#2a2522', ['wood', 'lacquer', 'metal'], { tuck: true }),
  D('menu_board', 'Menu board (wall)', ['cafe'], 'menuBoard', 120, 4, 80, 79, '#2a2a2a', '#5b4636', ['wood'], { mount: 'wall', elev: 160 }),
  D('pendant', 'Pendant lamp', ['cafe', 'home', 'office', 'decor'], 'pendant', 36, 36, 70, 69, '#c99a3c', '#2a2522', ['metal', 'lacquer'], { mount: 'ceiling' }),
  D('floor_lamp', 'Floor lamp', ['home', 'office', 'decor'], 'floorLamp', 40, 40, 160, 79, '#efe7da', '#3a3a3a', ['fabric', 'lacquer']),
  D('plant', 'Plant in pot (large)', ['home', 'office', 'cafe', 'billiard', 'decor'], 'plant', 55, 55, 140, 45, '#efe7da', '#5f7f4a', ['lacquer', 'stone']),
  D('plant_small', 'Plant in pot (small)', ['home', 'office', 'cafe', 'billiard', 'decor'], 'plant', 32, 32, 60, 19, '#b5483c', '#5f7f4a', ['lacquer', 'stone']),
  D('rug', 'Rug 200×140', ['home', 'office', 'cafe', 'billiard', 'decor'], 'rug', 200, 140, 1, 129, '#d9c7b0', '#b89474', ['fabric'], { flat: true }),
  D('rug_round', 'Round rug Ø240', ['home', 'billiard', 'cafe', 'decor'], 'roundRug', 240, 240, 1, 149, '#e2d8c8', '#b89474', ['fabric'], { flat: true }),
  D('wall_art', 'Wall art 90×60', ['home', 'office', 'cafe', 'decor'], 'wallArt', 90, 3, 60, 59, '#b5483c', '#3a3330', ['wood'], { mount: 'wall', elev: 135 }),
  D('mirror', 'Wall mirror', ['home', 'decor'], 'mirror', 60, 3, 120, 89, '#c99a3c', '#c99a3c', ['metal', 'wood'], { mount: 'wall', elev: 80 }),
];

export const GROUPS = [
  ['home', 'Home'], ['billiard', 'Billiard club'], ['office', 'Office'], ['cafe', 'Café'], ['decor', 'Decor'], ['imported', 'Imported'],
];

export const byId = Object.fromEntries(CATALOG.map((c) => [c.id, c]));

// The builders make an item from up to a hundred small parts. Drawing each part on its
// own is slow, so parts are joined into a few meshes, once per catalogue entry:
// one in the main colour, one in the accent colour, and one per kind of fixed-colour
// surface (there the colours are stored in the vertices).
const shapeCache = new Map();
function itemShape(def, color) {
  // wall art paints the chosen colour into its picture
  const key = def.build === 'wallArt' ? def.id + color : def.id;
  if (shapeCache.has(key)) return shapeCache.get(key);
  const g = new THREE.Group();
  const main = new THREE.MeshStandardMaterial({ color });
  const accent = new THREE.MeshStandardMaterial();
  B[def.build](g, main, accent, def.size);
  g.scale.setScalar(0.01); // cm to metres
  g.updateMatrixWorld(true);
  const buckets = new Map();
  g.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    const role = m === main ? 'main' : m === accent ? 'accent' : 'fixed';
    const id = role !== 'fixed' ? role
      : [m.map ? m.map.uuid : '', m.roughness, m.metalness, m.emissive.getHex() && m.color.getHex(), m.transparent].join('|');
    if (!buckets.has(id)) buckets.set(id, { role, material: m, geos: [] });
    const src = o.geometry;
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) geo.setAttribute(name, src.attributes[name].clone());
    const count = src.attributes.position.count;
    geo.setIndex(src.index ? src.index.clone() : [...Array(count).keys()]);
    geo.applyMatrix4(o.matrixWorld);
    if (role === 'fixed') {
      const c = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) m.color.toArray(c, i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    buckets.get(id).geos.push(geo);
  });
  const parts = [...buckets.values()].map(({ role, material, geos }) => {
    if (role === 'fixed') {
      material = material.clone();
      material.color.set(0xffffff);
      material.vertexColors = true;
    }
    return { role, material, geometry: mergeGeometries(geos) };
  });
  shapeCache.set(key, parts);
  return parts;
}

// Build the visual group for a catalogue item at its real size (in metres).
// Geometry and materials are shared between items: do not change or dispose them.
export function buildCatalogItem(def, color, finishKind, accentColor) {
  const main = finish(finishKind || def.finishes[0], color || def.color);
  const accentKind = def.finishes.includes('wood') && finishKind !== 'wood' ? 'lacquer' : (finishKind === 'metal' ? 'metal' : 'lacquer');
  const accent = finish(def.build === 'poolTable' || def.build === 'barCounter' ? 'lacquer' : accentKind, accentColor || def.accent,
    def.build === 'barCounter' ? { roughness: 0.4 } : {});
  const root = new THREE.Group();
  for (const part of itemShape(def, color || def.color)) {
    const m = new THREE.Mesh(part.geometry, part.role === 'main' ? main : part.role === 'accent' ? accent : part.material);
    m.castShadow = !def.flat;
    m.receiveShadow = true;
    root.add(m);
  }
  return root;
}
