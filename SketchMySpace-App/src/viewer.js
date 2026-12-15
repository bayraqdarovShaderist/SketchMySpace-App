import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildBuilding, roomEdges, openingWorld, clampOpening, EXT_T, INT_T, capMaterial } from './building.js';
import { buildCatalogItem, byId } from './catalog.js';
import { contactShadowTexture, skyTexture, texture } from './materials.js';
import { itemSize, itemDef, bounds, roomAt, sideLength } from './state.js';

const M = 0.01;
const PAPER = 0xf4f4f2; // same off-white as the interface
const CUT = 80; // height (cm) that front walls are lowered to in cutaway
const ACCENT = 0xc0673a;

// Frees the graphics memory of a group that is about to be replaced. Materials are shared and stay.
const freeGeometry = (group) => group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });

// Red version of a material, for items that do not fit.
const redMaterials = new WeakMap();
function redMaterial(m) {
  if (!m.emissive) return m;
  if (!redMaterials.has(m)) {
    const r = m.clone();
    r.emissive.set(0xff1a1a);
    r.emissiveIntensity = 0.55;
    redMaterials.set(m, r);
  }
  return redMaterials.get(m);
}

const blobGeometry = new THREE.PlaneGeometry(1, 1);
let blobMat = null;
const blobMaterial = () => (blobMat ||= new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.75 }));

// Selection outlines and handles are rebuilt all the time while dragging, so their materials are kept.
const helperMat = {
  handle: new THREE.MeshBasicMaterial({ color: ACCENT, depthTest: false, transparent: true, opacity: 0.95 }),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }),
  box: new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false, transparent: true, opacity: 0.9 }),
  boxBad: new THREE.LineBasicMaterial({ color: 0xd92b2b, depthTest: false, transparent: true, opacity: 0.9 }),
  ring: new THREE.MeshBasicMaterial({ color: ACCENT, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.55 }),
  line: new THREE.LineBasicMaterial({ color: ACCENT, depthTest: false }),
  fill: new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.08, depthWrite: false }),
};

export class Viewer {
  constructor(container, app) {
    this.app = app;
    this.container = container;
    this.mode = '3d';
    this.wallMode = 'cutaway';
    this.items = new Map(); // id -> { root, visual, key }
    this.modelCache = new Map();
    this.fit = new Map();
    this.selection = null;
    this.dirty = true; // the picture must be drawn again
    this.shadowsDirty = true; // something moved, so its shadow must be drawn again too
    this.helpersDirty = false;
    this.focusRoomId = null;

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false; // see render()
    r.domElement.addEventListener('webglcontextrestored', () => { this.dirty = this.shadowsDirty = true; });
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    r.domElement.classList.add('viewport-canvas');

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(PAPER);
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.35;

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 600);
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 600);
    this.activeCamera = this.camera;

    // lights
    this.hemi = new THREE.HemisphereLight(0xfff8ee, 0xcfc4b6, 1.25);
    scene.add(this.hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0xfff0dc, 1.9));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 4;
    scene.add(sun, sun.target);

    // ground: shadow catcher (interior views) and site (exterior view)
    this.shadowGround = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.13 }));
    this.shadowGround.rotation.x = -Math.PI / 2;
    this.shadowGround.position.y = -0.2;
    this.shadowGround.receiveShadow = true;
    scene.add(this.shadowGround);
    this.site = new THREE.Group();
    this.site.visible = false;
    scene.add(this.site);

    this.world = new THREE.Group();
    scene.add(this.world);
    this.itemsGroup = new THREE.Group();
    scene.add(this.itemsGroup);
    this.helpers = new THREE.Group();
    scene.add(this.helpers);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // pointer listeners are registered BEFORE OrbitControls so they can veto orbiting
    const el = r.domElement;
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
    el.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    this.controls = new OrbitControls(this.camera, el);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(86);
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 120;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('change', () => (this.dirty = true));
    this.controls.addEventListener('start', () => this.cancelFly());

    this.planControls = new OrbitControls(this.ortho, el);
    this.planControls.enableRotate = false;
    this.planControls.screenSpacePanning = true;
    this.planControls.zoomToCursor = true;
    this.planControls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.planControls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    this.planControls.enabled = false;
    this.planControls.addEventListener('change', () => (this.dirty = true));

    this.labels = document.createElement('div');
    this.labels.className = 'room-labels';
    container.appendChild(this.labels);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.updateOrthoFrustum();
    this.dirty = true;
  }

  updateOrthoFrustum() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const half = this.orthoHalf || 8;
    const aspect = w / h;
    this.ortho.left = -half * aspect; this.ortho.right = half * aspect;
    this.ortho.top = half; this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ building
  setProject(project, { keepCamera = false } = {}) {
    this.project = project;
    for (const v of this.items.values()) this.itemsGroup.remove(v.root);
    this.items.clear();
    this.rebuildBuilding();
    this.syncItems();
    if (!keepCamera) this.resetView(true);
    this.prewarm();
  }

  // The first use of each kind of surface makes the graphics card prepare a program, which
  // causes a hitch. Prepare them all at startup instead of when an item is placed.
  prewarm() {
    if (this.warmed) return;
    this.warmed = true;
    const g = new THREE.Group();
    for (const id of ['sofa3', 'cafe_counter', 'wall_art']) g.add(buildCatalogItem(byId[id]));
    g.add(new THREE.Mesh(blobGeometry, blobMaterial()));
    for (const m of Object.values(helperMat)) {
      g.add(m.isLineBasicMaterial ? new THREE.LineSegments(blobGeometry, m) : new THREE.Mesh(blobGeometry, m));
    }
    this.renderer.compile(g, this.camera, this.scene);
  }

  rebuildBuilding() {
    const p = this.project;
    if (this.building) { this.world.remove(this.building.group); freeGeometry(this.building.group); }
    this.building = buildBuilding(p, { roof: this.mode === 'exterior' && p.exterior.roof });
    this.world.add(this.building.group);
    for (const run of this.building.runs) run.H = Math.max(0, ...run.pieces.map((pc) => pc.y1));
    this.building.swings.visible = this.mode === 'plan';
    this.sun.castShadow = this.mode !== 'plan';
    this.shadowGround.visible = this.mode === '3d';
    capMaterial.color.set(this.mode === 'plan' ? 0x6b6560 : 0xd9d9d6);
    this.updateCutaway(true);
    this.updateLights();
    if (this.mode === 'exterior') this.buildSite();
    this.buildLabels();
    this.refreshHelpers();
    this.dirty = this.shadowsDirty = true;
  }

  updateLights() {
    const b = bounds(this.project);
    const cx = ((b.x0 + b.x1) / 2) * M, cz = ((b.z0 + b.z1) / 2) * M;
    const size = Math.max(b.x1 - b.x0, b.z1 - b.z0) * M + 8;
    this.sun.position.set(cx - size * 0.35, size * 1.1, cz + size * 0.55);
    this.sun.target.position.set(cx, 0, cz);
    const sc = this.sun.shadow.camera;
    sc.left = -size * 0.75; sc.right = size * 0.75; sc.top = size * 0.75; sc.bottom = -size * 0.75;
    sc.near = 0.5; sc.far = size * 3;
    sc.updateProjectionMatrix();
    this.shadowGround.position.x = cx; this.shadowGround.position.z = cz;
  }

  buildSite() {
    const b = bounds(this.project);
    const key = [b.x0, b.x1, b.z0, b.z1].join('|');
    if (key === this.siteKey) return;
    this.siteKey = key;
    freeGeometry(this.site);
    this.site.clear();
    const mats = (this.siteMats ||= {
      grass: new THREE.MeshStandardMaterial({ map: texture('grass').clone(), roughness: 1 }),
      pave: new THREE.MeshStandardMaterial({ map: texture('paving').clone(), roughness: 0.9 }),
      road: new THREE.MeshStandardMaterial({ color: 0x5b5d61, roughness: 0.95 }),
      line: new THREE.MeshStandardMaterial({ color: 0xf2f2ee }),
      trunk: new THREE.MeshStandardMaterial({ color: 0x6b5040, roughness: 0.9 }),
      leafA: new THREE.MeshStandardMaterial({ color: 0x6f8f52, roughness: 0.9 }),
      leafB: new THREE.MeshStandardMaterial({ color: 0x86a463, roughness: 0.9 }),
    });
    const cx = ((b.x0 + b.x1) / 2) * M, cz = ((b.z0 + b.z1) / 2) * M;
    const W = (b.x1 - b.x0) * M, D = (b.z1 - b.z0) * M;
    mats.grass.map.repeat.set(40, 40);
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), mats.grass);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(cx, -0.21, cz);
    grass.receiveShadow = true;
    this.site.add(grass);
    mats.pave.map.repeat.set((W + 4) / 1.2, (D + 4) / 1.2);
    const path = new THREE.Mesh(new THREE.BoxGeometry(W + 4, 0.04, D + 4), mats.pave);
    path.position.set(cx, -0.19, cz);
    path.receiveShadow = true;
    this.site.add(path);
    // street along the south side
    const road = new THREE.Mesh(new THREE.BoxGeometry(120, 0.02, 6), mats.road);
    road.position.set(cx, -0.2, cz + D / 2 + 7);
    road.receiveShadow = true;
    this.site.add(road);
    for (const x of [-1, 1]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(120, 0.025, 0.1), mats.line);
      line.position.set(cx, -0.19, cz + D / 2 + 7 + x * 2.6);
      this.site.add(line);
    }
    // trees and shrubs
    const { trunk, leafA, leafB } = mats;
    const tree = (x, z, s) => {
      const g = new THREE.Group();
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * s, 0.12 * s, 2 * s, 8), trunk);
      t.position.y = s; g.add(t);
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 * s * (0.7 + (i % 2) * 0.3), 1), i % 2 ? leafA : leafB);
        f.position.set(Math.sin(i * 2.1) * 0.5 * s, 2.3 * s + (i % 3) * 0.35 * s, Math.cos(i * 2.1) * 0.5 * s);
        g.add(f);
      }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.position.set(x, -0.2, z);
      this.site.add(g);
    };
    const shrub = (x, z) => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), leafA);
      m.scale.y = 0.7; m.position.set(x, 0.1, z); m.castShadow = true;
      this.site.add(m);
    };
    tree(cx - W / 2 - 3, cz - D / 2 + 1, 1.2);
    tree(cx + W / 2 + 3.5, cz - D / 2 - 1, 1.4);
    tree(cx - W / 2 - 2.5, cz + D / 2 + 2.2, 1.0);
    tree(cx + W / 2 + 3, cz + D / 2 + 2.5, 1.1);
    tree(cx, cz - D / 2 - 5, 1.3);
    for (let i = 0; i < 6; i++) shrub(cx - W / 2 + (i + 0.5) * (W / 6), cz + D / 2 + 2.6);
  }

  // ------------------------------------------------------------ items
  itemKey(it) {
    const s = itemSize(this.project, it);
    const loaded = it.type.startsWith('model:') ? this.modelCache.has(it.type.slice(6)) : true;
    return [it.type, it.color, it.finish, s.w, s.d, s.h, loaded].join('|');
  }

  syncItems() {
    const p = this.project;
    const seen = new Set();
    for (const it of p.items) {
      seen.add(it.id);
      let entry = this.items.get(it.id);
      const key = this.itemKey(it);
      if (!entry || entry.key !== key) {
        if (entry) this.itemsGroup.remove(entry.root);
        entry = this.makeItem(it);
        entry.key = key;
        this.items.set(it.id, entry);
        this.itemsGroup.add(entry.root);
      }
      this.placeItem(it, entry);
    }
    for (const [id, entry] of this.items) {
      if (!seen.has(id)) { this.itemsGroup.remove(entry.root); this.items.delete(id); }
    }
    this.applyFit();
    this.refreshHelpers();
    this.dirty = this.shadowsDirty = true;
  }

  makeItem(it) {
    const p = this.project;
    const def = itemDef(p, it);
    const size = itemSize(p, it);
    const root = new THREE.Group();
    root.userData.itemId = it.id;
    let visual;
    if (def && def.imported) {
      const cached = this.modelCache.get(it.type.slice(6));
      if (cached) {
        visual = cached.clone(true);
        visual.traverse((o) => {
          if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
        });
        const base = def.size;
        const holder = new THREE.Group();
        holder.add(visual);
        holder.scale.set(size.w / base.w, size.h / base.h, size.d / base.d);
        visual = holder;
      } else {
        visual = new THREE.Mesh(new THREE.BoxGeometry(size.w * M, size.h * M, size.d * M), new THREE.MeshStandardMaterial({ color: 0xcccccc, transparent: true, opacity: 0.5 }));
        visual.position.y = (size.h * M) / 2;
      }
    } else if (def) {
      visual = buildCatalogItem(def, it.color, it.finish);
      visual.scale.set(size.w / def.size.w, size.h / def.size.h, size.d / def.size.d);
    } else {
      visual = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xff00ff }));
    }
    root.add(visual);
    if (def && def.mount === 'floor' && !def.flat) {
      const sh = new THREE.Mesh(blobGeometry, blobMaterial());
      sh.rotation.x = -Math.PI / 2;
      sh.scale.set(size.w * M * 1.25 + 0.1, size.d * M * 1.25 + 0.1, 1);
      sh.position.y = 0.003;
      sh.renderOrder = 1;
      sh.userData.noPick = true;
      root.add(sh);
    }
    return { root, visual };
  }

  placeItem(it, entry) {
    entry.root.position.set(it.x * M, (it.y || 0) * M, it.z * M);
    entry.root.rotation.y = THREE.MathUtils.degToRad(it.rot);
  }

  updateItem(it) {
    const entry = this.items.get(it.id);
    if (!entry) return this.syncItems();
    if (entry.key !== this.itemKey(it)) return this.syncItems();
    this.placeItem(it, entry);
    this.refreshHelpers();
    this.dirty = this.shadowsDirty = true;
  }

  setFit(fit) {
    this.fit = fit;
    this.applyFit();
  }

  applyFit() {
    for (const [id, entry] of this.items) {
      const bad = this.fit.has(id);
      if (bad === !!entry.bad) continue;
      entry.bad = bad;
      entry.root.traverse((o) => {
        if (!o.isMesh || o.userData.noPick) return;
        entry.mats ||= new Map();
        if (!entry.mats.has(o)) entry.mats.set(o, o.material);
        const own = entry.mats.get(o);
        o.material = !bad ? own : Array.isArray(own) ? own.map(redMaterial) : redMaterial(own);
      });
      this.dirty = true;
    }
  }

  // ------------------------------------------------------------ views
  setView(mode) {
    const prev = this.mode;
    this.mode = mode;
    const plan = mode === 'plan';
    this.controls.enabled = !plan;
    this.planControls.enabled = plan;
    this.activeCamera = plan ? this.ortho : this.camera;
    this.site.visible = mode === 'exterior';
    this.scene.background = mode === 'exterior' ? (this.skyTex ||= skyTexture()) : new THREE.Color(PAPER);
    this.scene.fog = mode === 'exterior' ? new THREE.Fog(0xe6ecef, 40, 110) : null;
    this.rebuildBuilding();
    if (plan) this.framePlan();
    else if (mode === 'exterior') this.resetView(false, 1.55);
    else if (prev !== '3d') this.resetView();
    this.dirty = true;
  }

  setWallMode(m) {
    this.wallMode = m;
    this.updateCutaway(false);
  }

  framePlan() {
    const b = bounds(this.project);
    const cx = ((b.x0 + b.x1) / 2) * M, cz = ((b.z0 + b.z1) / 2) * M;
    const w = (b.x1 - b.x0) * M + 2, d = (b.z1 - b.z0) * M + 2;
    const aspect = (this.container.clientWidth || 1) / (this.container.clientHeight || 1);
    this.orthoHalf = Math.max(d / 2, w / 2 / aspect) * 1.08;
    this.ortho.zoom = 1;
    this.updateOrthoFrustum();
    this.ortho.position.set(cx, 60, cz + 0.0001);
    this.ortho.up.set(0, 0, -1);
    this.planControls.target.set(cx, 0, cz);
    this.ortho.lookAt(cx, 0, cz);
    this.planControls.update();
  }

  resetView(instant = false, distMul = 1.25) {
    if (this.mode === 'plan') return this.framePlan();
    const b = bounds(this.project);
    const cx = ((b.x0 + b.x1) / 2) * M, cz = ((b.z0 + b.z1) / 2) * M;
    const size = Math.max(b.x1 - b.x0, b.z1 - b.z0, 300) * M;
    const dist = (size / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * distMul;
    const az = THREE.MathUtils.degToRad(28), pol = THREE.MathUtils.degToRad(this.mode === 'exterior' ? 58 : 40);
    const target = new THREE.Vector3(cx, 0, cz);
    const pos = new THREE.Vector3(
      cx + dist * Math.sin(pol) * Math.sin(az),
      dist * Math.cos(pol),
      cz + dist * Math.sin(pol) * Math.cos(az),
    );
    this.focusRoomId = null;
    this.flyTo(pos, target, instant ? 0 : 700);
  }

  flyToRoom(room) {
    if (!room) return;
    this.focusRoomId = room.id;
    if (this.mode === 'plan') {
      const cx = (room.x + room.w / 2) * M, cz = (room.z + room.d / 2) * M;
      this.planControls.target.set(cx, 0, cz);
      this.ortho.position.set(cx, 60, cz + 0.0001);
      const aspect = (this.container.clientWidth || 1) / (this.container.clientHeight || 1);
      const want = Math.max(room.d * M / 2, room.w * M / 2 / aspect) * 1.4;
      this.ortho.zoom = this.orthoHalf / want;
      this.ortho.updateProjectionMatrix();
      this.planControls.update();
      this.dirty = true;
      return;
    }
    const cx = (room.x + room.w / 2) * M, cz = (room.z + room.d / 2) * M;
    const size = Math.max(room.w, room.d) * M;
    const dist = (size / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) * 1.3 + 1;
    // keep the current azimuth, use an elevated angle
    const cur = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const az = Math.atan2(cur.x, cur.z);
    const pol = THREE.MathUtils.degToRad(48);
    const target = new THREE.Vector3(cx, 0.3, cz);
    const pos = new THREE.Vector3(cx + dist * Math.sin(pol) * Math.sin(az), 0.3 + dist * Math.cos(pol), cz + dist * Math.sin(pol) * Math.cos(az));
    this.flyTo(pos, target, 750);
  }

  flyTo(pos, target, ms) {
    if (!ms) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      this.fly = null;
      this.dirty = true;
      return;
    }
    this.fly = {
      t0: performance.now(), ms,
      p0: this.camera.position.clone(), p1: pos,
      q0: this.controls.target.clone(), q1: target,
    };
  }

  cancelFly() { this.fly = null; }

  // ------------------------------------------------------------ cutaway
  updateCutaway(instant) {
    if (!this.building) return;
    const cam = this.camera.position, tgt = this.controls.target;
    const v = new THREE.Vector3(cam.x - tgt.x, 0, cam.z - tgt.z).normalize();
    let changed = false;
    // "zoomed in": the camera is close compared with the size of the whole building
    const b = bounds(this.project);
    const bsize = Math.max(b.x1 - b.x0, b.z1 - b.z0) * M;
    const zoomedIn = cam.distanceTo(tgt) < bsize * 1.35;
    for (const run of this.building.runs) {
      let want = run.H;
      if (this.mode === '3d') {
        if (this.wallMode === 'low') want = CUT;
        else if (this.wallMode === 'cutaway') {
          if (run.exterior && run.normal.dot(v) > 0.15) want = CUT;
          else if (!run.exterior && zoomedIn) {
            // interior walls between the camera and the point we look at
            const mid = (run.p + run.q) / 2;
            const mx = (run.axis === 'h' ? mid : run.c) * M, mz = (run.axis === 'h' ? run.c : mid) * M;
            const ahead = (mx - tgt.x) * v.x + (mz - tgt.z) * v.z;
            const facing = Math.abs(run.axis === 'h' ? v.z : v.x);
            if (ahead > 0.6 && facing > 0.35) want = CUT;
          }
        }
      }
      want = Math.min(want, run.H);
      const cur = run.top ?? run.H;
      const next = instant ? want : cur + (want - cur) * 0.25;
      const done = Math.abs(next - want) < 0.5;
      const top = done ? want : next;
      if (run.top !== top) {
        run.top = top;
        changed = true;
        for (const pc of run.pieces) {
          const visTop = Math.min(pc.y1, top);
          if (!pc.scalable) { pc.obj.visible = pc.y1 <= top + 0.5; continue; }
          if (visTop <= pc.y0 + 0.5) { pc.obj.visible = false; continue; }
          pc.obj.visible = true;
          pc.obj.scale.y = (visTop - pc.y0) / (pc.y1 - pc.y0);
        }
      }
    }
    if (changed) this.dirty = this.shadowsDirty = true;
  }

  // ------------------------------------------------------------ labels
  buildLabels() {
    this.labels.innerHTML = '';
    this.labelEls = [];
    for (const r of this.project.rooms) {
      const el = document.createElement('div');
      el.className = 'room-label';
      el.innerHTML = `<b></b><span></span>`;
      el.querySelector('b').textContent = r.name;
      el.querySelector('span').textContent = `${(r.w / 100).toFixed(2)} × ${(r.d / 100).toFixed(2)} m`;
      this.labels.appendChild(el);
      this.labelEls.push({ el, r });
    }
  }

  updateLabels() {
    const show = this.mode === 'plan';
    this.labels.style.display = show ? 'block' : 'none';
    if (!show) return;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const v = new THREE.Vector3();
    for (const { el, r } of this.labelEls) {
      v.set((r.x + r.w / 2) * M, 0, (r.z + r.d / 2) * M).project(this.activeCamera);
      el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px)`;
    }
  }

  // ------------------------------------------------------------ selection helpers
  setSelection(sel) {
    this.selection = sel;
    this.refreshHelpers();
  }

  // Several things can ask for this in one go; the work is done once, before the next use.
  refreshHelpers() { this.helpersDirty = this.dirty = true; }

  buildHelpers() {
    if (!this.helpersDirty) return;
    this.helpersDirty = false;
    freeGeometry(this.helpers);
    this.helpers.clear();
    this.handleMeshes = [];
    const sel = this.selection;
    if (!sel || !this.project) return;
    const handleMat = helperMat.handle;
    const handleMat2 = helperMat.white;
    const addHandle = (mesh, kind, data = {}) => {
      mesh.renderOrder = 10;
      mesh.userData.handle = kind;
      Object.assign(mesh.userData, data);
      this.helpers.add(mesh);
      this.handleMeshes.push(mesh);
      return mesh;
    };
    if (sel.kind === 'item') {
      const it = this.project.items.find((i) => i.id === sel.id);
      if (!it) return;
      const s = itemSize(this.project, it);
      const g = new THREE.Group();
      g.position.set(it.x * M, (it.y || 0) * M, it.z * M);
      g.rotation.y = THREE.MathUtils.degToRad(it.rot);
      const bad = this.fit.has(it.id);
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(s.w * M + 0.02, s.h * M + 0.02, s.d * M + 0.02)),
        bad ? helperMat.boxBad : helperMat.box,
      );
      box.position.y = (s.h * M) / 2;
      box.renderOrder = 9;
      g.add(box);
      this.helpers.add(g);
      // rotation ring
      const R = Math.max(s.w, s.d) * M * 0.5 + 0.25;
      const ring = new THREE.Mesh(new THREE.RingGeometry(R, R + 0.07, 64), helperMat.ring);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(it.x * M, (it.y || 0) * M + 0.01, it.z * M);
      addHandle(ring, 'rotate', { itemId: it.id });
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), handleMat);
      const a = THREE.MathUtils.degToRad(it.rot);
      knob.position.set(it.x * M + Math.sin(a) * (R + 0.035), (it.y || 0) * M + 0.02, it.z * M + Math.cos(a) * (R + 0.035));
      addHandle(knob, 'rotate', { itemId: it.id });
      if (it.custom) {
        const c = Math.cos(a), sn = Math.sin(a);
        const lx = (s.w / 2) * M, lz = (s.d / 2) * M;
        const corner = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), handleMat2);
        corner.position.set(it.x * M + lx * c + lz * sn, (it.y || 0) * M + 0.07, it.z * M - lx * sn + lz * c);
        const cornerOutline = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), handleMat);
        cornerOutline.position.copy(corner.position);
        addHandle(cornerOutline, 'resize-wd', { itemId: it.id });
        addHandle(corner, 'resize-wd', { itemId: it.id });
        const top = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 16), handleMat);
        top.position.set(it.x * M, ((it.y || 0) + s.h) * M + 0.2, it.z * M);
        addHandle(top, 'resize-h', { itemId: it.id });
      }
    } else if (sel.kind === 'room') {
      const r = this.project.rooms.find((x) => x.id === sel.id);
      if (!r) return;
      const y = 0.03;
      const pts = [[r.x, r.z], [r.x + r.w, r.z], [r.x + r.w, r.z + r.d], [r.x, r.z + r.d], [r.x, r.z]].map(([x, z]) => new THREE.Vector3(x * M, y, z * M));
      const outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), helperMat.line);
      outline.renderOrder = 9;
      this.helpers.add(outline);
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(r.w * M, r.d * M), helperMat.fill);
      fill.rotation.x = -Math.PI / 2;
      fill.position.set((r.x + r.w / 2) * M, 0.012, (r.z + r.d / 2) * M);
      this.helpers.add(fill);
      const mids = {
        n: [r.x + r.w / 2, r.z], s: [r.x + r.w / 2, r.z + r.d], w: [r.x, r.z + r.d / 2], e: [r.x + r.w, r.z + r.d / 2],
      };
      for (const [side, [x, z]] of Object.entries(mids)) {
        const hm = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 24), handleMat);
        hm.position.set(x * M, (r.h + 15) * M * (this.mode === 'plan' ? 1 : 0) + 0.15, z * M);
        addHandle(hm, 'room-side', { roomId: r.id, side });
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 12), handleMat2);
        arrow.position.copy(hm.position); arrow.position.y += 0.05;
        arrow.rotation.set(Math.PI / 2, 0, 0);
        arrow.rotation.z = side === 'n' ? 0 : side === 's' ? Math.PI : side === 'w' ? Math.PI / 2 : -Math.PI / 2;
        if (side === 'n') arrow.rotation.set(-Math.PI / 2, 0, 0);
        if (side === 's') arrow.rotation.set(Math.PI / 2, 0, 0);
        if (side === 'w') arrow.rotation.set(0, 0, Math.PI / 2);
        if (side === 'e') arrow.rotation.set(0, 0, -Math.PI / 2);
        addHandle(arrow, 'room-side', { roomId: r.id, side });
      }
      const mv = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 32), handleMat2);
      mv.position.set((r.x + r.w / 2) * M, 0.06, (r.z + r.d / 2) * M);
      addHandle(mv, 'room-move', { roomId: r.id });
      const mvRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 32), handleMat);
      mvRing.rotation.x = Math.PI / 2;
      mvRing.position.copy(mv.position);
      addHandle(mvRing, 'room-move', { roomId: r.id });
    } else if (sel.kind === 'opening') {
      const r = this.project.rooms.find((x) => x.id === sel.roomId);
      const o = r && r.openings.find((x) => x.id === sel.id);
      if (!o) return;
      const ow = openingWorld(r, o);
      const T = EXT_T + 8;
      const h = o.type === 'door' ? o.height : o.height;
      const y0 = o.type === 'door' ? 0 : o.sill;
      const geo = ow.axis === 'h' ? new THREE.BoxGeometry(o.width * M, h * M, T * M) : new THREE.BoxGeometry(T * M, h * M, o.width * M);
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(geo), helperMat.line);
      box.renderOrder = 9;
      box.position.set((ow.axis === 'h' ? ow.t : ow.c) * M, (y0 + h / 2) * M, (ow.axis === 'h' ? ow.c : ow.t) * M);
      this.helpers.add(box);
    }
  }

  // ------------------------------------------------------------ picking
  setPointer(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.activeCamera);
  }

  floorHit(y = 0) {
    this.floorPlane.constant = -y;
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.floorPlane, p) ? p : null;
  }

  pick() {
    this.buildHelpers();
    this.helpers.updateMatrixWorld(true);
    const r = this.raycaster;
    if (this.handleMeshes && this.handleMeshes.length) {
      const h = r.intersectObjects(this.handleMeshes, false)[0];
      if (h) return { kind: 'handle', obj: h.object, point: h.point };
    }
    const hits = r.intersectObjects([this.itemsGroup, this.building.group], true);
    for (const h of hits) {
      if (!h.object.visible || h.object.userData.noPick) continue;
      let o = h.object, visible = true;
      while (o) { if (!o.visible) visible = false; if (o.userData.itemId) break; o = o.parent; }
      if (!visible) continue;
      if (o && o.userData.itemId) {
        const it = this.project.items.find((i) => i.id === o.userData.itemId);
        const def = it && itemDef(this.project, it);
        // flat rugs only pick if nothing else is above them in this ray
        return { kind: 'item', id: o.userData.itemId, point: h.point, flat: def && def.flat };
      }
      if (h.object.userData.openingId) return { kind: 'opening', id: h.object.userData.openingId, roomId: h.object.userData.roomId, point: h.point };
      if (h.object.userData.roomId) return { kind: 'room', id: h.object.userData.roomId, point: h.point };
      if (h.object.userData.wall) {
        // a click on a wall selects the room behind it in the ray, if any
        continue;
      }
    }
    return null;
  }

  onPointerDown(e) {
    if (e.button !== 0 || !this.project) return;
    this.setPointer(e);
    this.down = { x: e.clientX, y: e.clientY, moved: false };
    const hit = this.pick();
    this.down.hit = hit;
    if (!hit) return;
    const p = this.project;
    if (hit.kind === 'handle') {
      const ud = hit.obj.userData;
      this.beginDrag();
      if (ud.handle === 'rotate') {
        const it = p.items.find((i) => i.id === ud.itemId);
        const fh = this.floorHit((it.y || 0) * M);
        this.drag = { kind: 'rotate', it, rot0: it.rot, a0: Math.atan2(-(fh.z - it.z * M), fh.x - it.x * M) };
      } else if (ud.handle === 'resize-wd' || ud.handle === 'resize-h') {
        const it = p.items.find((i) => i.id === ud.itemId);
        this.drag = { kind: ud.handle, it };
      } else if (ud.handle === 'room-side') {
        const r = p.rooms.find((x) => x.id === ud.roomId);
        this.drag = { kind: 'room-side', r, side: ud.side };
      } else if (ud.handle === 'room-move') {
        const r = p.rooms.find((x) => x.id === ud.roomId);
        const fh = this.floorHit(0);
        const inside = p.items.filter((it) => it.x >= r.x && it.x <= r.x + r.w && it.z >= r.z && it.z <= r.z + r.d)
          .map((it) => ({ it, x: it.x, z: it.z }));
        this.drag = { kind: 'room-move', r, x0: r.x, z0: r.z, fx: fh.x / M, fz: fh.z / M, inside };
      }
      return;
    }
    if (hit.kind === 'item') {
      const it = p.items.find((i) => i.id === hit.id);
      this.app.select({ kind: 'item', id: it.id });
      this.beginDrag();
      const fh = this.floorHit((it.y || 0) * M) || hit.point;
      this.drag = { kind: 'move', it, dx: it.x - fh.x / M, dz: it.z - fh.z / M, x0: it.x, z0: it.z };
      return;
    }
    if (hit.kind === 'opening') {
      const r = p.rooms.find((x) => x.id === hit.roomId);
      const o = r && r.openings.find((x) => x.id === hit.id);
      if (!o) return;
      this.app.select({ kind: 'opening', id: o.id, roomId: r.id });
      this.beginDrag();
      this.drag = { kind: 'opening', r, o, off0: o.offset };
    }
  }

  beginDrag() {
    this.controls.enabled = false;
    this.planControls.enabled = false;
    this.dragging = true;
  }

  onPointerMove(e) {
    if (this.down && (Math.abs(e.clientX - this.down.x) + Math.abs(e.clientY - this.down.y) > 4)) this.down.moved = true;
    if (!this.drag) {
      if (!this.down) this.hover(e);
      return;
    }
    this.setPointer(e);
    const d = this.drag;
    const p = this.project;
    const snap = (v, s = 1) => Math.round(v / s) * s;
    if (d.kind === 'move') {
      const it = d.it;
      const fh = this.floorHit((it.y || 0) * M);
      if (!fh) return;
      let x = snap(fh.x / M + d.dx), z = snap(fh.z / M + d.dz);
      const def = itemDef(p, it);
      if (def && def.mount === 'wall') ({ x, z } = this.snapToWall(it, x, z));
      it.x = x; it.z = z;
      if (def && def.mount === 'ceiling' && !it.yManual) {
        const r = roomAt(p, x, z);
        it.y = (r ? r.h : 280) - itemSize(p, it).h;
      }
      this.updateItem(it);
      this.app.liveChange();
    } else if (d.kind === 'rotate') {
      const it = d.it;
      const fh = this.floorHit((it.y || 0) * M);
      if (!fh) return;
      const a = Math.atan2(-(fh.z - it.z * M), fh.x - it.x * M);
      let deg = d.rot0 + THREE.MathUtils.radToDeg(a - d.a0);
      deg = e.shiftKey ? Math.round(deg) : snap(deg, 15);
      it.rot = ((deg % 360) + 540) % 360 - 180;
      this.updateItem(it);
      this.app.liveChange();
    } else if (d.kind === 'resize-wd') {
      const it = d.it;
      const fh = this.floorHit((it.y || 0) * M);
      if (!fh) return;
      const a = THREE.MathUtils.degToRad(it.rot);
      const wx = fh.x / M - it.x, wz = fh.z / M - it.z;
      const lx = wx * Math.cos(a) - wz * Math.sin(a), lz = wx * Math.sin(a) + wz * Math.cos(a);
      const s = it.size || { ...itemSize(p, it) };
      it.size = { ...s, w: Math.max(5, snap(Math.abs(lx) * 2)), d: Math.max(2, snap(Math.abs(lz) * 2)) };
      this.syncItems();
      this.app.liveChange();
    } else if (d.kind === 'resize-h') {
      const it = d.it;
      const camDir = new THREE.Vector3();
      this.activeCamera.getWorldDirection(camDir);
      camDir.y = 0; camDir.normalize();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir.negate(), new THREE.Vector3(it.x * M, 0, it.z * M));
      const hp = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(plane, hp)) return;
      const s = it.size || { ...itemSize(p, it) };
      it.size = { ...s, h: Math.max(1, snap(hp.y / M - 20 - (it.y || 0))) };
      this.syncItems();
      this.app.liveChange();
    } else if (d.kind === 'room-side') {
      const r = d.r;
      const fh = this.floorHit(0);
      if (!fh) return;
      const others = p.rooms.filter((o) => o !== r);
      const snapEdge = (v, axis) => {
        let best = snap(v, 5), bd = 15;
        for (const o of others) {
          const cands = axis === 'x' ? [o.x, o.x + o.w] : [o.z, o.z + o.d];
          for (const c of cands) if (Math.abs(c - v) < bd) { bd = Math.abs(c - v); best = c; }
        }
        return best;
      };
      const MIN = 100;
      if (d.side === 'n') {
        const nz = Math.min(snapEdge(fh.z / M, 'z'), r.z + r.d - MIN);
        const dz = r.z - nz;
        r.z = nz; r.d += dz;
        for (const o of r.openings) if (o.side === 'w' || o.side === 'e') o.offset += dz;
      } else if (d.side === 's') {
        r.d = Math.max(MIN, snapEdge(fh.z / M, 'z') - r.z);
      } else if (d.side === 'w') {
        const nx = Math.min(snapEdge(fh.x / M, 'x'), r.x + r.w - MIN);
        const dx = r.x - nx;
        r.x = nx; r.w += dx;
        for (const o of r.openings) if (o.side === 'n' || o.side === 's') o.offset += dx;
      } else {
        r.w = Math.max(MIN, snapEdge(fh.x / M, 'x') - r.x);
      }
      for (const o of r.openings) clampOpening(r, o);
      this.rebuildBuilding();
      this.app.liveChange(true);
    } else if (d.kind === 'room-move') {
      const r = d.r;
      const fh = this.floorHit(0);
      if (!fh) return;
      let nx = d.x0 + (fh.x / M - d.fx), nz = d.z0 + (fh.z / M - d.fz);
      nx = snap(nx, 5); nz = snap(nz, 5);
      // snap edges to neighbouring rooms
      let bx = 20, bz = 20, sx = nx, sz = nz;
      for (const o of p.rooms) {
        if (o === r) continue;
        for (const [mine, theirs] of [[nx, o.x], [nx, o.x + o.w], [nx + r.w, o.x], [nx + r.w, o.x + o.w]]) {
          if (Math.abs(mine - theirs) < bx) { bx = Math.abs(mine - theirs); sx = nx + (theirs - mine); }
        }
        for (const [mine, theirs] of [[nz, o.z], [nz, o.z + o.d], [nz + r.d, o.z], [nz + r.d, o.z + o.d]]) {
          if (Math.abs(mine - theirs) < bz) { bz = Math.abs(mine - theirs); sz = nz + (theirs - mine); }
        }
      }
      r.x = sx; r.z = sz;
      for (const m of d.inside) { m.it.x = m.x + (sx - d.x0); m.it.z = m.z + (sz - d.z0); }
      this.rebuildBuilding();
      this.syncItems();
      this.app.liveChange(true);
    } else if (d.kind === 'opening') {
      const { r, o } = d;
      const fh = this.floorHit(0);
      if (!fh) return;
      const e2 = roomEdges(r)[o.side];
      const t = e2.axis === 'h' ? fh.x / M : fh.z / M;
      o.offset = snap(t - e2.a, 5);
      clampOpening(r, o);
      this.rebuildBuilding();
      this.app.liveChange(true);
    }
  }

  snapToWall(it, x, z) {
    // Find the nearest inner wall face of the room under the pointer and stick to it.
    const p = this.project;
    const r = roomAt(p, x, z) || p.rooms[0];
    if (!r) return { x, z };
    const s = itemSize(p, it);
    const faceT = (side) => {
      // exterior if no other room is right across this side
      const e = roomEdges(r)[side];
      const mid = (e.a + e.b) / 2;
      const probe = side === 'n' ? [mid, r.z - 15] : side === 's' ? [mid, r.z + r.d + 15] : side === 'w' ? [r.x - 15, mid] : [r.x + r.w + 15, mid];
      return roomAt(p, probe[0], probe[1]) ? INT_T / 2 : EXT_T / 2;
    };
    const dists = { n: z - r.z, s: r.z + r.d - z, w: x - r.x, e: r.x + r.w - x };
    const side = Object.keys(dists).reduce((a, b) => (dists[a] < dists[b] ? a : b));
    const off = faceT(side) + s.d / 2 + 0.5;
    const clampX = (v) => Math.max(r.x + s.w / 2, Math.min(r.x + r.w - s.w / 2, v));
    const clampZ = (v) => Math.max(r.z + s.w / 2, Math.min(r.z + r.d - s.w / 2, v));
    if (side === 'n') { it.rot = 0; return { x: clampX(x), z: r.z + off }; }
    if (side === 's') { it.rot = 180; return { x: clampX(x), z: r.z + r.d - off }; }
    if (side === 'w') { it.rot = 90; return { x: r.x + off, z: clampZ(z) }; }
    it.rot = -90; return { x: r.x + r.w - off, z: clampZ(z) };
  }

  onPointerUp(e) {
    const wasDrag = this.drag;
    const down = this.down;
    this.down = null;
    if (wasDrag) {
      this.drag = null;
      this.dragging = false;
      this.controls.enabled = this.mode !== 'plan';
      this.planControls.enabled = this.mode === 'plan';
      const moved = down && down.moved;
      if (moved) this.app.commit();
      return;
    }
    if (!down || down.moved || e.button !== 0) return;
    const hit = down.hit;
    if (!hit) { this.app.select(null); return; }
    if (hit.kind === 'room') {
      const r = this.project.rooms.find((x) => x.id === hit.id);
      const already = this.focusRoomId === r.id;
      this.app.select({ kind: 'room', id: r.id });
      if (!already && this.mode === '3d') this.flyToRoom(r);
    }
  }

  onDoubleClick(e) {
    this.setPointer(e);
    const hit = this.pick();
    if (hit && (hit.kind === 'room' || hit.kind === 'item')) {
      const pt = hit.point;
      const r = roomAt(this.project, pt.x / M, pt.z / M);
      if (r) this.flyToRoom(r);
    }
  }

  hover(e) {
    this.setPointer(e);
    const hit = this.pick();
    const el = this.renderer.domElement;
    el.style.cursor = !hit ? 'grab' : hit.kind === 'handle' ? 'pointer' : hit.kind === 'item' || hit.kind === 'opening' ? 'move' : 'pointer';
  }

  // ------------------------------------------------------------ thumbnails
  thumbnail(def, size = 140) {
    if (!this.thumbR) {
      this.thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      this.thumbR.setSize(size, size);
      this.thumbR.toneMapping = THREE.NeutralToneMapping;
      this.thumbR.outputColorSpace = THREE.SRGBColorSpace;
      this.thumbScene = new THREE.Scene();
      this.thumbScene.environment = this.scene.environment;
      this.thumbScene.environmentIntensity = 0.5;
      this.thumbScene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfc4, 1.6));
      const d = new THREE.DirectionalLight(0xffffff, 1.6);
      d.position.set(-2, 4, 3);
      this.thumbScene.add(d);
      this.thumbCam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    }
    const obj = buildCatalogItem(def, def.color, def.finishes[0]);
    this.thumbScene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const dist = r / Math.sin(THREE.MathUtils.degToRad(15)) * 0.95;
    const dir = def.flat ? new THREE.Vector3(0.3, 1.6, 1).normalize() : new THREE.Vector3(0.75, 0.6, 1).normalize();
    this.thumbCam.position.copy(c).addScaledVector(dir, dist);
    this.thumbCam.lookAt(c);
    this.thumbR.render(this.thumbScene, this.thumbCam);
    const url = this.thumbR.domElement.toDataURL('image/png');
    this.thumbScene.remove(obj);
    return url;
  }

  // Shadows do not depend on the camera, so they are only redrawn after something moved.
  render() {
    this.buildHelpers();
    if (this.shadowsDirty) this.renderer.shadowMap.needsUpdate = true;
    this.dirty = this.shadowsDirty = false;
    this.renderer.render(this.scene, this.activeCamera);
  }

  screenshot() {
    this.render();
    return this.renderer.domElement.toDataURL('image/png');
  }

  // ------------------------------------------------------------ loop
  loop(t) {
    requestAnimationFrame(this.loop);
    if (this.fly) {
      const f = this.fly;
      const k = Math.min(1, (t - f.t0) / f.ms);
      const ease = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(f.p0, f.p1, ease);
      this.controls.target.lerpVectors(f.q0, f.q1, ease);
      if (k >= 1) this.fly = null;
      this.dirty = true;
    }
    if (this.mode === 'plan') this.planControls.update();
    else this.controls.update();
    this.updateCutaway(false);
    if (!this.dirty) return;
    this.updateLabels();
    this.render();
  }
}
