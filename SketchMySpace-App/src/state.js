// Project data model. All lengths are centimetres; rotation is degrees.
import { byId } from './catalog.js';

let counter = 0;
export const uid = (p) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

export const SPACE_TYPES = [
  ['home', 'Home', 'Flats and houses'],
  ['billiard', 'Billiard club', 'Pool tables, bar, lounge'],
  ['office', 'Office', 'Desks and meeting rooms'],
  ['cafe', 'Café', 'Counter, tables, seating'],
  ['empty', 'Empty', 'Start from one blank room'],
];

export function room(name, x, z, w, d, h = 280, floor = ['wood', '#c8a27a'], wall = ['plaster', '#f3efe8']) {
  return { id: uid('r'), name, x, z, w, d, h, floor: { kind: floor[0], color: floor[1] }, wall: { kind: wall[0], color: wall[1] }, openings: [] };
}

export function opening(type, side, offset, width, extra = {}) {
  const base = type === 'door' ? { height: 210, sill: 0 } : { height: 130, sill: 90 };
  return { id: uid('o'), type, side, offset, width, ...base, ...extra };
}

export function item(type, x, z, rot = 0, extra = {}) {
  const def = byId[type];
  return {
    id: uid('i'), type, x, z, rot,
    y: def && def.mount === 'wall' ? def.elev : 0,
    custom: false, size: null, color: def ? def.color : '#cccccc', finish: def ? def.finishes[0] : 'plastic',
    ...extra,
  };
}

export function emptyProject(spaceType = 'empty', name = 'Untitled space') {
  return {
    app: 'sketch-my-space', version: 1, name, spaceType,
    exterior: { kind: 'plaster', color: '#ece6dc', roof: false },
    rooms: [], items: [], models: {},
  };
}

const door = (side, offset, width = 90, extra) => opening('door', side, offset, width, extra);
const win = (side, offset, width = 140, extra) => opening('window', side, offset, width, extra);

export function templateProject(type) {
  const p = emptyProject(type, ({ home: 'My home', billiard: 'My billiard club', office: 'My office', cafe: 'My café', empty: 'Untitled space' })[type]);
  if (type === 'home') {
    const a = room('Living room', 0, 0, 520, 420);
    a.openings.push(door('s', 420, 95), win('n', 260, 180));
    const b = room('Bedroom', 520, 0, 380, 420, 280, ['wood', '#c8a27a'], ['plaster', '#e8dccb']);
    b.openings.push(door('w', 330, 85), win('n', 190, 150));
    p.rooms.push(a, b);
  } else if (type === 'billiard') {
    const a = room('Club hall', 0, 0, 1200, 800, 330, ['herringbone', '#c8a27a'], ['plaster', '#d9d1c6']);
    a.openings.push(door('s', 1060, 120), win('n', 600, 180, { sill: 120 }));
    p.rooms.push(a);
  } else if (type === 'office') {
    const a = room('Open office', 0, 0, 900, 600, 300, ['carpet', '#9d9a94'], ['plaster', '#f3efe8']);
    a.openings.push(door('s', 120, 100), win('n', 250, 200), win('n', 650, 200));
    const b = room('Meeting room', 900, 0, 420, 600, 300, ['wood', '#c8a27a'], ['plaster', '#cfd6cf']);
    b.openings.push(door('w', 480, 90), win('e', 300, 220));
    p.rooms.push(a, b);
  } else if (type === 'cafe') {
    const a = room('Café hall', 0, 0, 800, 600, 320, ['tile', '#e2cfb4'], ['plaster', '#efe5d6']);
    a.openings.push(door('s', 400, 120), win('s', 160, 200, { sill: 60, height: 170 }), win('s', 640, 200, { sill: 60, height: 170 }));
    const b = room('Kitchen', 800, 0, 320, 600, 320, ['tile', '#d9d4cc'], ['tile', '#f7f7f5']);
    b.openings.push(door('w', 480, 90));
    p.rooms.push(a, b);
  } else {
    p.rooms.push(room('Room', 0, 0, 400, 400));
  }
  return p;
}

// ------------------------------------------------------------------ demos
export function demoHome() {
  const p = emptyProject('home', 'Demo – 2-bedroom flat');
  p.exterior = { kind: 'plaster', color: '#ece6dc', roof: false };
  const bed1 = room('Bedroom', 0, 0, 380, 460, 280, ['wood', '#a97c55'], ['plaster', '#e6d2c0']);
  const living = room('Living & dining', 380, 0, 560, 460, 280, ['wood', '#c8a27a'], ['plaster', '#efe7da']);
  const bath = room('Bathroom', 0, 460, 240, 340, 280, ['tile', '#d9d4cc'], ['tile', '#f3efe8']);
  const bed2 = room('Kids room', 240, 460, 380, 340, 280, ['wood', '#c8a27a'], ['plaster', '#cfd6cf']);
  const kitchen = room('Kitchen', 620, 460, 320, 340, 280, ['tile', '#e2cfb4'], ['plaster', '#f3efe8']);
  bed1.openings.push(door('e', 330, 90), door('s', 120, 75), win('n', 190, 150));
  living.openings.push(door('n', 470, 95), win('n', 200, 180));
  bed2.openings.push(door('n', 260, 85), win('s', 190, 150));
  kitchen.openings.push(door('n', 160, 90), win('s', 160, 120, { sill: 105, height: 100 }), win('e', 230, 90, { sill: 105, height: 100 }));
  bath.openings.push(win('w', 170, 60, { sill: 140, height: 60 }));
  p.rooms.push(bed1, living, bath, bed2, kitchen);
  const I = (t, x, z, r = 0, e = {}) => p.items.push(item(t, x, z, r, e));
  // living & dining
  I('rug', 760, 230, 90, { color: '#d9c7b0' });
  I('sofa3', 640, 230, 90, { color: '#d8c8b0' });
  I('coffee_table', 770, 230, 90);
  I('tv_unit', 909, 230, -90);
  I('armchair', 800, 400, 180, { color: '#b89474' });
  I('floor_lamp', 612, 90);
  I('plant', 905, 420);
  I('dining_table', 500, 130, 0);
  I('chair', 460, 58, 0); I('chair', 540, 58, 0);
  I('chair', 460, 202, 180); I('chair', 540, 202, 180);
  I('pendant', 500, 130, 0, { y: 210 });
  I('wall_art', 388, 160, 90, { color: '#4f6d7a' });
  // bedroom
  I('bed_double', 116, 230, 90, { color: '#4f6d7a' });
  I('nightstand', 30, 116, 90); I('nightstand', 30, 344, 90);
  I('wardrobe', 343, 130, -90);
  I('wall_art', 13, 230, 90, { y: 140, color: '#c99a3c' });
  // bathroom
  I('bathtub', 196, 702, 90);
  I('toilet', 60, 755, 180);
  I('vanity', 34, 560, 90, { color: '#8a6a4f' });
  // kids room
  I('bed_single', 349, 740, 90, { color: '#e6b8a2' });
  I('desk', 583, 650, -90);
  I('office_chair', 528, 650, 90, { color: '#7d8c74' });
  I('bookshelf', 300, 483, 0);
  I('plant_small', 594, 500);
  I('rug_round', 420, 610, 0, { size: null, color: '#e2d8c8' });
  // kitchen
  I('kitchen', 780, 759, 180);
  I('fridge', 896, 560, -90);
  I('cafe_table', 690, 590, 0);
  I('cafe_chair', 690, 538, 0); I('cafe_chair', 690, 642, 180);
  return fixMounts(p);
}

export function demoBilliard() {
  const p = emptyProject('billiard', 'Demo – Billiard club');
  p.exterior = { kind: 'brick', color: '#c9b6a4', roof: false };
  const hall = room('Club hall', 0, 0, 1300, 800, 330, ['herringbone', '#c8a27a'], ['plaster', '#d9d1c6']);
  hall.openings.push(door('s', 1150, 120), win('n', 330, 160, { sill: 120 }), win('n', 1080, 160, { sill: 120 }));
  p.rooms.push(hall);
  const I = (t, x, z, r = 0, e = {}) => p.items.push(item(t, x, z, r, e));
  // three tables, each with its lamp exactly above it
  for (const x of [520, 810, 1100]) {
    I('pool_table', x, 400, 90, { color: '#2f5a3f' });
    I('pool_lamp', x, 400, 90);
  }
  // bar along the west wall
  I('back_bar', 28, 330, 90);
  I('bar_counter', 165, 330, 90);
  for (const z of [215, 285, 355, 425]) I('bar_stool', 232, z, 90);
  I('slat_panel', 600, 13, 0);
  I('slat_panel', 720, 13, 0);
  I('slat_panel', 840, 13, 0);
  // lounge
  I('rug_round', 200, 650, 0);
  I('lounge', 200, 578, 0);
  I('lounge', 200, 727, 180);
  I('side_table', 200, 653);
  I('plant', 45, 745);
  I('plant', 45, 40);
  I('plant_small', 1255, 40);
  // cue racks on the east wall
  I('cue_rack', 1285, 250, -90);
  I('cue_rack', 1285, 550, -90);
  return fixMounts(p);
}

// Ceiling-mounted items hang from the ceiling of the room they are in.
export function fixMounts(p) {
  for (const it of p.items) {
    const def = byId[it.type];
    if (def && def.mount === 'ceiling' && !it.yManual) {
      const r = roomAt(p, it.x, it.z);
      const h = it.size ? it.size.h : def.size.h;
      it.y = (r ? r.h : 280) - h;
    }
  }
  return p;
}

export function roomAt(p, x, z) {
  return p.rooms.find((r) => x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d) || null;
}

export function itemSize(p, it) {
  if (it.custom && it.size) return it.size;
  if (it.type.startsWith('model:')) {
    const m = p.models[it.type.slice(6)];
    return m ? m.size : { w: 50, d: 50, h: 50 };
  }
  return byId[it.type] ? byId[it.type].size : { w: 50, d: 50, h: 50 };
}

export function itemDef(p, it) {
  if (it.type.startsWith('model:')) {
    const m = p.models[it.type.slice(6)];
    return {
      id: it.type, name: m ? m.name : 'Imported model', size: m ? m.size : { w: 50, d: 50, h: 50 },
      price: null, finishes: [], mount: 'floor', imported: true,
    };
  }
  return byId[it.type];
}

export function bounds(p) {
  if (!p.rooms.length) return { x0: -200, z0: -200, x1: 200, z1: 200 };
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const r of p.rooms) {
    x0 = Math.min(x0, r.x); z0 = Math.min(z0, r.z);
    x1 = Math.max(x1, r.x + r.w); z1 = Math.max(z1, r.z + r.d);
  }
  return { x0, z0, x1, z1 };
}

export function sideLength(r, side) {
  return side === 'n' || side === 's' ? r.w : r.d;
}

export function validateProject(p) {
  if (!p || p.app !== 'sketch-my-space' || !Array.isArray(p.rooms) || !Array.isArray(p.items)) {
    throw new Error('This file is not a Sketch my Space project.');
  }
  p.models = p.models || {};
  p.exterior = p.exterior || { kind: 'plaster', color: '#ece6dc', roof: false };
  return p;
}
