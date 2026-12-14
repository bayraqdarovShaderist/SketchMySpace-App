// Turns the room list into walls, floors, openings and a base slab.
// Rooms are axis-aligned rectangles; edges on the same line are merged so a
// shared wall is built once, with each face painted for the room on that side.
import * as THREE from 'three';
import { surfaceMaterial, worldUV, glassMaterial } from './materials.js';
import { sideLength } from './state.js';

export const EXT_T = 20; // exterior wall thickness (cm)
export const INT_T = 12; // interior wall thickness (cm)
const M = 0.01;

export const capMaterial = new THREE.MeshStandardMaterial({ color: 0xd9d9d6, roughness: 0.9 });
const slabMaterial = new THREE.MeshStandardMaterial({ color: 0xf2f1ee, roughness: 0.95 });
const frameMaterial = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.5 });
const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x8a6a4f, roughness: 0.55 });
const handleMaterial = new THREE.MeshStandardMaterial({ color: 0xb9b9b9, roughness: 0.3, metalness: 0.8 });
const roofMaterial = new THREE.MeshStandardMaterial({ color: 0xd4d2cc, roughness: 0.9 });
const swingMaterial = new THREE.LineBasicMaterial({ color: 0x9a8a7a });

// Edges of a room: line axis ('h' = constant z, 'v' = constant x), coordinate,
// interval [a,b] along the line, and which side (+1 / -1) the room interior is on.
export function roomEdges(r) {
  return {
    n: { axis: 'h', c: r.z, a: r.x, b: r.x + r.w, sign: +1 },
    s: { axis: 'h', c: r.z + r.d, a: r.x, b: r.x + r.w, sign: -1 },
    w: { axis: 'v', c: r.x, a: r.z, b: r.z + r.d, sign: +1 },
    e: { axis: 'v', c: r.x + r.w, a: r.z, b: r.z + r.d, sign: -1 },
  };
}

// Opening centre in world coords + the line it sits on.
export function openingWorld(r, o) {
  const e = roomEdges(r)[o.side];
  const t = e.a + o.offset;
  return { axis: e.axis, c: e.c, t0: t - o.width / 2, t1: t + o.width / 2, t, sign: e.sign };
}

function boxMesh(len, h, t, axis, mats) {
  // returns geometry sized in metres; caller positions it.
  const g = axis === 'h' ? new THREE.BoxGeometry(len * M, h * M, t * M) : new THREE.BoxGeometry(t * M, h * M, len * M);
  return new THREE.Mesh(g, mats);
}

export function buildBuilding(project, opts = {}) {
  const group = new THREE.Group();
  group.name = 'building';
  const runs = [];
  const floors = [];
  const wallRects = [];
  const doorZones = [];
  const openingMeshes = [];
  const swings = new THREE.Group();
  swings.visible = false;
  group.add(swings);
  const ext = project.exterior || { kind: 'plaster', color: '#ece6dc' };
  const extMat = surfaceMaterial(ext.kind, ext.color);
  const roomById = Object.fromEntries(project.rooms.map((r) => [r.id, r]));

  // ---------- floors & slab
  for (const r of project.rooms) {
    const fm = surfaceMaterial(r.floor.kind, r.floor.color);
    const g = new THREE.BoxGeometry(r.w * M, 0.02, r.d * M);
    g.translate((r.x + r.w / 2) * M, -0.01, (r.z + r.d / 2) * M);
    worldUV(g, fm.userData.tile);
    const mats = [capMaterial, capMaterial, fm, capMaterial, capMaterial, capMaterial];
    const floor = new THREE.Mesh(g, mats);
    floor.receiveShadow = true;
    floor.userData.roomId = r.id;
    floors.push(floor);
    group.add(floor);
    const sg = new THREE.BoxGeometry((r.w + EXT_T) * M, 0.18, (r.d + EXT_T) * M);
    sg.translate((r.x + r.w / 2) * M, -0.11, (r.z + r.d / 2) * M);
    const slab = new THREE.Mesh(sg, slabMaterial);
    slab.receiveShadow = true;
    group.add(slab);
    if (opts.roof) {
      const rg = new THREE.BoxGeometry((r.w + EXT_T + 16) * M, 0.22, (r.d + EXT_T + 16) * M);
      rg.translate((r.x + r.w / 2) * M, (r.h + 11) * M, (r.z + r.d / 2) * M);
      const roof = new THREE.Mesh(rg, roofMaterial);
      roof.castShadow = true; roof.receiveShadow = true;
      roof.userData.roof = true;
      group.add(roof);
    }
  }

  // ---------- collect edges per line
  const lines = new Map();
  for (const r of project.rooms) {
    const edges = roomEdges(r);
    for (const side of ['n', 's', 'w', 'e']) {
      const e = edges[side];
      const key = `${e.axis}:${Math.round(e.c)}`;
      if (!lines.has(key)) lines.set(key, { axis: e.axis, c: e.c, edges: [], openings: [] });
      lines.get(key).edges.push({ ...e, room: r });
      for (const o of r.openings) if (o.side === side) {
        const ow = openingWorld(r, o);
        lines.get(key).openings.push({ ...ow, o, room: r });
      }
    }
  }

  for (const line of lines.values()) {
    const pts = new Set();
    for (const e of line.edges) { pts.add(e.a); pts.add(e.b); }
    for (const op of line.openings) { pts.add(op.t0); pts.add(op.t1); }
    const sorted = [...pts].sort((a, b) => a - b);
    const segs = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const p = sorted[i], q = sorted[i + 1];
      if (q - p < 0.5) continue;
      const m = (p + q) / 2;
      const plus = line.edges.find((e) => e.sign > 0 && e.a <= m && m <= e.b);
      const minus = line.edges.find((e) => e.sign < 0 && e.a <= m && m <= e.b);
      if (!plus && !minus) continue;
      const op = line.openings.find((o) => o.t0 <= m && m <= o.t1) || null;
      const prev = segs[segs.length - 1];
      const plusR = plus ? plus.room : null, minusR = minus ? minus.room : null;
      if (prev && prev.q === p && prev.plusR === plusR && prev.minusR === minusR && prev.op === op) prev.q = q;
      else segs.push({ p, q, plusR, minusR, op });
    }
    // group contiguous segs into runs that share plus/minus (cutaway unit)
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const exterior = !s.plusR || !s.minusR;
      const T = exterior ? EXT_T : INT_T;
      const H = Math.max(s.plusR ? s.plusR.h : 0, s.minusR ? s.minusR.h : 0);
      const prevSeg = segs[i - 1], nextSeg = segs[i + 1];
      // extend into corners at the free ends of the wall
      const extA = !(prevSeg && prevSeg.q === s.p) ? T / 2 : 0;
      const extB = !(nextSeg && nextSeg.p === s.q) ? T / 2 : 0;
      // when an exterior wall meets an interior one on the same line, keep them flush
      const p = s.p - extA, q = s.q + extB;
      const len = q - p;
      const mid = (p + q) / 2;
      const plusMat = s.plusR ? surfaceMaterial(s.plusR.wall.kind, s.plusR.wall.color) : extMat;
      const minusMat = s.minusR ? surfaceMaterial(s.minusR.wall.kind, s.minusR.wall.color) : extMat;
      // BoxGeometry groups: px, nx, py, ny, pz, nz
      const mats = line.axis === 'h'
        ? [capMaterial, capMaterial, capMaterial, capMaterial, plusMat, minusMat]
        : [plusMat, minusMat, capMaterial, capMaterial, capMaterial, capMaterial];
      const outward = exterior ? (s.plusR ? -1 : +1) : 0;
      const normal = line.axis === 'h' ? new THREE.Vector3(0, 0, outward) : new THREE.Vector3(outward, 0, 0);
      const run = { pieces: [], normal, exterior, level: 1, axis: line.axis, c: line.c, p, q };
      const intervals = [];
      if (!s.op) intervals.push([0, H]);
      else if (s.op.o.type === 'door') { if (s.op.o.height < H) intervals.push([s.op.o.height, H]); }
      else {
        if (s.op.o.sill > 0) intervals.push([0, s.op.o.sill]);
        const top = s.op.o.sill + s.op.o.height;
        if (top < H) intervals.push([top, H]);
      }
      for (const [y0, y1] of intervals) {
        const mesh = boxMesh(len, y1 - y0, T, line.axis, mats);
        mesh.geometry.translate(0, (y1 - y0) * M / 2, 0);
        // world UVs: temporarily translate the geometry to world, then back
        const wx = line.axis === 'h' ? mid : line.c, wz = line.axis === 'h' ? line.c : mid;
        mesh.geometry.translate(wx * M, y0 * M, wz * M);
        worldUV(mesh.geometry, plusMat.userData.tile || 2);
        mesh.geometry.translate(-wx * M, -y0 * M, -wz * M);
        mesh.position.set(wx * M, y0 * M, wz * M);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData.wall = true;
        group.add(mesh);
        run.pieces.push({ obj: mesh, y0, y1, scalable: true });
        // collision rect (cm)
        const half = T / 2;
        if (line.axis === 'h') wallRects.push({ x0: p, x1: q, z0: line.c - half, z1: line.c + half, y0, y1 });
        else wallRects.push({ x0: line.c - half, x1: line.c + half, z0: p, z1: q, y0, y1 });
      }
      if (s.op) addOpeningVisual(s, line, T, run, group, swings, doorZones, openingMeshes);
      runs.push(run);
    }
  }

  return { group, runs, floors, wallRects, doorZones, openingMeshes, swings, roomById };
}

function addOpeningVisual(s, line, T, run, group, swings, doorZones, openingMeshes) {
  const o = s.op.o;
  const len = s.q - s.p;
  const mid = (s.p + s.q) / 2;
  const toWorld = (along, y, across) => line.axis === 'h'
    ? new THREE.Vector3(along * M, y * M, (line.c + across) * M)
    : new THREE.Vector3((line.c + across) * M, y * M, along * M);
  const addBox = (mat, lenA, h, thick, along, y, across, kind) => {
    const g = line.axis === 'h' ? new THREE.BoxGeometry(lenA * M, h * M, thick * M) : new THREE.BoxGeometry(thick * M, h * M, lenA * M);
    g.translate(0, (h * M) / 2, 0);
    const m = new THREE.Mesh(g, mat);
    m.position.copy(toWorld(along, y, across));
    m.castShadow = kind !== 'glass';
    m.receiveShadow = true;
    m.userData.openingId = o.id;
    m.userData.roomId = s.op.room.id;
    group.add(m);
    openingMeshes.push(m);
    run.pieces.push({ obj: m, y0: y, y1: y + h, scalable: kind !== 'glass' });
    return m;
  };
  const f = 5; // frame size
  if (o.type === 'window') {
    const y0 = o.sill, h = o.height;
    addBox(frameMaterial, len, f, T + 2, mid, y0, 0);
    addBox(frameMaterial, len, f, T + 2, mid, y0 + h - f, 0);
    addBox(frameMaterial, f, h, T + 2, s.p + f / 2, y0, 0);
    addBox(frameMaterial, f, h, T + 2, s.q - f / 2, y0, 0);
    if (len > 110) addBox(frameMaterial, 4, h, 6, mid, y0, 0);
    addBox(glassMaterial(), len - 2 * f, h - 2 * f, 1.2, mid, y0 + f, 0, 'glass');
  } else {
    const h = o.height;
    addBox(frameMaterial, f, h, T + 2, s.p + f / 2, 0, 0);
    addBox(frameMaterial, f, h, T + 2, s.q - f / 2, 0, 0);
    addBox(frameMaterial, len, f, T + 2, mid, h - f, 0);
    // door leaf, open ~80° into the owner room, hinged at the start side
    const into = s.op.sign; // +1: room on + side
    const leafW = len - 2 * f;
    const ang = THREE.MathUtils.degToRad(80);
    const hinge = toWorld(s.p + f, 0, into * (T / 2));
    const lg = new THREE.BoxGeometry(leafW * M, (h - f - 1) * M, 4 * M);
    lg.translate((leafW * M) / 2, ((h - f - 1) * M) / 2, 0);
    const leaf = new THREE.Mesh(lg, doorMaterial);
    const hg = new THREE.BoxGeometry(0.12, 0.02, 0.06);
    hg.translate(leafW * M - 0.1, 1.0, 0);
    leaf.add(new THREE.Mesh(hg, handleMaterial));
    leaf.position.copy(hinge);
    const base = line.axis === 'h' ? 0 : -Math.PI / 2;
    leaf.rotation.y = base + (line.axis === 'h' ? -into * ang : into * ang);
    leaf.castShadow = true;
    leaf.userData.openingId = o.id;
    leaf.userData.roomId = s.op.room.id;
    group.add(leaf);
    openingMeshes.push(leaf);
    run.pieces.push({ obj: leaf, y0: 0, y1: h, scalable: true });
    // swing arc for plan view
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * ang;
      const along = s.p + f + Math.cos(a) * leafW;
      const across = into * (T / 2 + Math.sin(a) * leafW);
      pts.push(toWorld(along, 1.5, across));
    }
    swings.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), swingMaterial));
    // clearance zone in the room the door opens into (cm)
    const depth = leafW;
    if (line.axis === 'h') {
      const z0 = into > 0 ? line.c + T / 2 : line.c - T / 2 - depth;
      doorZones.push({ x0: s.p, x1: s.q, z0, z1: z0 + depth, h, id: o.id });
    } else {
      const x0 = into > 0 ? line.c + T / 2 : line.c - T / 2 - depth;
      doorZones.push({ x0, x1: x0 + depth, z0: s.p, z1: s.q, h, id: o.id });
    }
  }
}

// Make an opening fit on its wall after edits.
export function clampOpening(r, o) {
  const L = sideLength(r, o.side);
  o.width = Math.max(40, Math.min(o.width, L - 20));
  o.offset = Math.max(o.width / 2 + 10, Math.min(o.offset, L - o.width / 2 - 10));
  o.height = Math.max(50, Math.min(o.height, r.h - 10 - (o.sill || 0)));
  if (o.type === 'window') o.sill = Math.max(0, Math.min(o.sill, r.h - o.height - 10));
}
