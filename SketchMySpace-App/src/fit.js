// Fit warnings: an item is flagged if it overlaps a wall, another item,
// a door's swing zone, or sits outside every room. All values in cm.
import { itemSize, itemDef, roomAt } from './state.js';

const TOL = 1.5; // cm of allowed touching

function footprint(p, it) {
  const s = itemSize(p, it);
  const a = (it.rot * Math.PI) / 180;
  const c = Math.cos(a), sn = Math.sin(a);
  // local +x -> world (cos, -sin) ; local +z -> world (sin, cos)  (three.js rotation.y)
  const ax = [c, -sn], az = [sn, c];
  const hw = Math.max(0, s.w / 2 - TOL), hd = Math.max(0, s.d / 2 - TOL);
  const corners = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    corners.push([it.x + ax[0] * hw * u + az[0] * hd * v, it.z + ax[1] * hw * u + az[1] * hd * v]);
  }
  return { corners, axes: [ax, az], y0: it.y || 0, y1: (it.y || 0) + s.h };
}

function rectPoly(r) {
  return {
    corners: [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]],
    axes: [[1, 0], [0, 1]],
  };
}

function project(poly, axis) {
  let mn = Infinity, mx = -Infinity;
  for (const [x, z] of poly.corners) {
    const d = x * axis[0] + z * axis[1];
    if (d < mn) mn = d; if (d > mx) mx = d;
  }
  return [mn, mx];
}

function overlap2D(A, B) {
  for (const axis of [...A.axes, ...B.axes]) {
    const [a0, a1] = project(A, axis), [b0, b1] = project(B, axis);
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

const yOverlap = (a0, a1, b0, b1) => a0 < b1 - TOL && b0 < a1 - TOL;

export function checkFit(project, building) {
  const result = new Map(); // itemId -> [reasons]
  const fps = new Map();
  for (const it of project.items) {
    const def = itemDef(project, it);
    if (!def || def.flat) continue;
    fps.set(it.id, { it, def, fp: footprint(project, it) });
  }
  const add = (id, msg) => {
    if (!result.has(id)) result.set(id, []);
    const list = result.get(id);
    if (!list.includes(msg)) list.push(msg);
  };
  const all = [...fps.values()];
  for (const { it, def, fp } of all) {
    // walls
    for (const w of building.wallRects) {
      if (!yOverlap(fp.y0, fp.y1, w.y0, w.y1)) continue;
      const rp = rectPoly({ x0: w.x0 + TOL, x1: w.x1 - TOL, z0: w.z0 + TOL, z1: w.z1 - TOL });
      if (overlap2D(fp, rp)) { add(it.id, 'Overlaps a wall'); break; }
    }
    // doors
    for (const dz of building.doorZones) {
      if (fp.y0 >= dz.h) continue;
      if (def.mount === 'ceiling') continue;
      if (overlap2D(fp, rectPoly(dz))) { add(it.id, 'Blocks a door'); break; }
    }
    // outside of all rooms
    if (!roomAt(project, it.x, it.z)) add(it.id, 'Outside the rooms');
  }
  // item vs item
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const A = all[i], B = all[j];
      if (!yOverlap(A.fp.y0, A.fp.y1, B.fp.y0, B.fp.y1)) continue;
      if ((A.def.under && B.def.tuck) || (B.def.under && A.def.tuck)) continue;
      if (overlap2D(A.fp, B.fp)) {
        add(A.it.id, `Overlaps ${B.def.name}`);
        add(B.it.id, `Overlaps ${A.def.name}`);
      }
    }
  }
  return result;
}
