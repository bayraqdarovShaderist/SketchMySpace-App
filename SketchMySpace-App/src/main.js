import './fonts.css';
import './style.css';
import { LOGO, heroHTML, demosHTML, wordsHTML, startLanding } from './landing.js';
import { Viewer } from './viewer.js';
import { CATALOG, GROUPS, byId } from './catalog.js';
import { SURFACE_KINDS, PALETTES, FINISHES } from './materials.js';
import {
  SPACE_TYPES, templateProject, demoHome, demoBilliard, emptyProject, room, opening, item, uid,
  itemSize, itemDef, roomAt, bounds, sideLength, validateProject, fixMounts,
} from './state.js';
import { checkFit } from './fit.js';
import { clampOpening } from './building.js';
import { parseGLB, fitObject, bufferToBase64, base64ToBuffer } from './importer.js';
import { saveText, openText, pickFile, savePng, isDesktop } from './platform.js';
import { listProjects, getProject, putProject, deleteProject, makeRecord } from './library.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const AUTOSAVE = 'sketch-my-space.autosave';

class App {
  constructor() {
    this.viewer = new Viewer($('#viewport'), this);
    this.history = [];
    this.hIndex = -1;
    this.selection = null;
    this.group = 'home';
    this.thumbs = new Map();
    this.bindUI();
    // Only a backdrop for the menu: it must not overwrite the autosave offered by "Continue".
    this.loadProject(templateProject('home'), { silent: true, autosave: false });
    this.showMenu({ startup: true });
    window.__smsReady = true;
  }

  // ------------------------------------------------------------------ project
  loadProject(p, { silent = false, keepCamera = false, autosave = true } = {}) {
    this.project = p;
    this.selection = null;
    this.history = [];
    this.hIndex = -1;
    this.ensureModels().then(() => {
      this.viewer.setProject(p, { keepCamera });
      this.viewer.setSelection(null);
      this.recheckFit();
      this.renderAll();
    });
    this.pushHistory();
    this.savedSnap = this.snapshot();
    this.updateSaveState();
    if (autosave) this.autosave();
    this.group = p.spaceType && p.spaceType !== 'empty' ? p.spaceType : 'home';
    this.renderAll();
    if (!silent) this.toast(`Opened “${p.name}”`);
  }

  async ensureModels() {
    const jobs = [];
    for (const [id, m] of Object.entries(this.project.models || {})) {
      if (this.viewer.modelCache.has(id)) continue;
      jobs.push(parseGLB(base64ToBuffer(m.data)).then((parsed) => {
        this.viewer.modelCache.set(id, fitObject(parsed, m.size));
      }).catch((e) => console.warn('model failed', e)));
    }
    await Promise.all(jobs);
  }

  // Undoable content only: models are large, and libId says where the project is
  // saved, which undo must not change.
  snapshot() {
    const { models, libId, ...rest } = this.project;
    return JSON.stringify(rest);
  }

  pushHistory() {
    const snap = this.snapshot();
    if (this.history[this.hIndex] === snap) return;
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(snap);
    if (this.history.length > 120) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.updateUndo();
    this.updateSaveState();
  }

  restore(snap) {
    const { models, libId } = this.project;
    this.project = { ...JSON.parse(snap), models, libId };
    this.viewer.project = this.project;
    this.viewer.rebuildBuilding();
    this.viewer.syncItems();
    if (this.selection && !this.findSelection()) this.selection = null;
    this.viewer.setSelection(this.selection);
    this.recheckFit();
    this.renderAll();
  }

  undo() { if (this.hIndex > 0) { this.hIndex--; this.restore(this.history[this.hIndex]); this.updateUndo(); this.updateSaveState(); this.autosave(); } }
  redo() { if (this.hIndex < this.history.length - 1) { this.hIndex++; this.restore(this.history[this.hIndex]); this.updateUndo(); this.updateSaveState(); this.autosave(); } }

  isDirty() { return !!this.project && this.snapshot() !== this.savedSnap; }

  updateSaveState() {
    const b = $('[data-act=save]');
    if (!b) return;
    const dirty = this.isDirty() || !this.project.libId;
    b.textContent = dirty ? (this.project.libId ? 'Save •' : 'Save') : 'Saved ✓';
    b.title = dirty ? 'Save to My projects (Ctrl+S) – there are unsaved changes' : 'All changes are saved in My projects';
  }
  updateUndo() {
    $('[data-act=undo]').disabled = this.hIndex <= 0;
    $('[data-act=redo]').disabled = this.hIndex >= this.history.length - 1;
  }

  // Called after every finished edit.
  commit({ building = true } = {}) {
    if (building) this.viewer.rebuildBuilding();
    this.viewer.syncItems();
    this.recheckFit();
    this.pushHistory();
    this.renderProps();
    this.renderRooms();
    this.autosave();
  }

  // Called continuously while dragging.
  liveChange() {
    this.recheckFit();
    clearTimeout(this.liveT);
    this.liveT = setTimeout(() => { this.renderProps(); this.renderRooms(); }, 60);
  }

  recheckFit() {
    if (!this.viewer.building) return;
    this.fit = checkFit(this.project, this.viewer.building);
    this.viewer.setFit(this.fit);
    this.viewer.refreshHelpers();
  }

  autosave() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => {
      try { localStorage.setItem(AUTOSAVE, JSON.stringify({ ...this.project, unsaved: this.isDirty() })); }
      catch { try { localStorage.setItem(AUTOSAVE, JSON.stringify({ ...this.project, models: {} })); } catch { /* storage full */ } }
    }, 400);
  }

  // ------------------------------------------------------------------ selection
  select(sel) {
    this.selection = sel;
    this.viewer.setSelection(sel);
    this.renderProps();
    this.renderRooms();
  }

  findSelection() {
    const s = this.selection;
    if (!s) return null;
    const p = this.project;
    if (s.kind === 'item') return p.items.find((i) => i.id === s.id) || null;
    if (s.kind === 'room') return p.rooms.find((r) => r.id === s.id) || null;
    if (s.kind === 'opening') {
      const r = p.rooms.find((x) => x.id === s.roomId);
      return (r && r.openings.find((o) => o.id === s.id)) || null;
    }
    return null;
  }

  // ------------------------------------------------------------------ UI binding
  bindUI() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) this.action(b.dataset.act, b);
    });
    $$('#viewSeg button').forEach((b) => b.addEventListener('click', () => this.setView(b.dataset.view)));
    $$('#leftTabs button').forEach((b) => b.addEventListener('click', () => this.setTab(b.dataset.tab)));
    $('#wallMode').addEventListener('change', (e) => this.viewer.setWallMode(e.target.value));
    $('#search').addEventListener('input', () => this.renderCatalog());
    $('#projectName').addEventListener('change', (e) => { this.project.name = e.target.value || 'Untitled space'; this.pushHistory(); this.autosave(); this.updateSaveState(); });
    const st = $('#spaceType');
    st.innerHTML = SPACE_TYPES.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
    st.addEventListener('change', () => {
      this.project.spaceType = st.value;
      if (st.value !== 'empty') this.group = st.value;
      this.pushHistory();
      this.renderCatalog();
      this.toast('Catalogue switched to ' + SPACE_TYPES.find((t) => t[0] === st.value)[1]);
    });
    // drag from catalogue to the viewport
    const vp = $('#viewport');
    vp.addEventListener('dragover', (e) => { e.preventDefault(); vp.classList.add('drop'); });
    vp.addEventListener('dragleave', () => vp.classList.remove('drop'));
    vp.addEventListener('drop', (e) => {
      e.preventDefault();
      vp.classList.remove('drop');
      const type = e.dataTransfer.getData('text/sms-item');
      if (!type) return;
      this.viewer.setPointer(e);
      const hit = this.viewer.floorHit(0);
      this.addItem(type, hit ? { x: Math.round(hit.x * 100), z: Math.round(hit.z * 100) } : null);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  onKey(e) {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); return this.save(); }
    if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); return this.open(); }
    if (typing) return;
    if (!$('#modal').classList.contains('hidden')) { if (e.key === 'Escape') this.closeModal(); return; }
    if (this.menuOpen) { if (e.key === 'Escape' && this.menuCanClose) this.hideMenu(); return; }
    if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); return this.undo(); }
    if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); return this.redo(); }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); return this.duplicate(); }
    if (e.key === 'Delete' || e.key === 'Backspace') return this.deleteSelection();
    if (e.key === 'Escape') return this.select(null);
    if (e.key === 'Home') return this.viewer.resetView();
    const it = this.selection && this.selection.kind === 'item' ? this.findSelection() : null;
    if (!it) return;
    const step = e.shiftKey ? 10 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) { e.preventDefault(); it.x += mv[0]; it.z += mv[1]; this.commit({ building: false }); return; }
    if (e.key === 'r' || e.key === 'R') { it.rot = norm(it.rot + (e.shiftKey ? -90 : 90)); this.commit({ building: false }); }
    if (e.key === 'q' || e.key === 'Q') { it.rot = norm(it.rot + 15); this.commit({ building: false }); }
    if (e.key === 'e' || e.key === 'E') { it.rot = norm(it.rot - 15); this.commit({ building: false }); }
  }

  action(act, el) {
    switch (act) {
      case 'new': return this.showMenu();
      case 'open': return this.open();
      case 'save': return this.save();
      case 'export': return this.exportFile();
      case 'menu': return this.showMenu();
      case 'undo': return this.undo();
      case 'redo': return this.redo();
      case 'reset': return this.viewer.resetView();
      case 'help': return this.showHelp();
      case 'photo': return this.photo();
      case 'import': return this.importModel();
      case 'scan': return this.showScan();
      case 'addRoom': return this.addRoom();
      case 'close': return this.closeModal();
      default:
    }
  }

  setTab(tab) {
    $$('#leftTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $$('.tab-body').forEach((b) => b.classList.toggle('hidden', b.dataset.body !== tab));
  }

  setView(v) {
    $$('#viewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $('#wallMode').classList.toggle('hidden', v !== '3d');
    this.viewer.setView(v);
    $('#hint').textContent = v === 'plan'
      ? 'Plan view · Drag empty space to pan · Scroll to zoom · Drag furniture and handles to edit'
      : v === 'exterior'
        ? 'Exterior view · Change outer walls and roof in the right panel'
        : 'Drag to rotate · Right-drag to pan · Scroll / pinch to zoom · Click a room to fly to it';
    this.renderProps();
  }

  // ------------------------------------------------------------------ rendering panels
  renderAll() {
    $('#projectName').value = this.project.name;
    $('#spaceType').value = this.project.spaceType || 'empty';
    this.renderCatalog();
    this.renderRooms();
    this.renderProps();
    this.updateUndo();
  }

  renderCatalog() {
    const chips = $('#groupChips');
    chips.innerHTML = GROUPS.map(([id, n]) => `<button data-g="${id}" class="${id === this.group ? 'on' : ''}">${n}</button>`).join('');
    $$('button', chips).forEach((b) => b.addEventListener('click', () => { this.group = b.dataset.g; this.renderCatalog(); this.animateCatalog(); }));
    const q = $('#search').value.trim().toLowerCase();
    let list;
    if (this.group === 'imported') {
      list = Object.entries(this.project.models || {}).map(([id, m]) => ({ id: 'model:' + id, name: m.name, size: m.size, imported: true }));
    } else {
      list = CATALOG.filter((c) => (q ? true : c.groups.includes(this.group)));
    }
    if (q) list = list.filter((c) => c.name.toLowerCase().includes(q));
    const grid = $('#catalog');
    if (!list.length) {
      grid.innerHTML = `<p class="note" style="grid-column:1/-1">${this.group === 'imported' ? 'No imported models yet. Use “Import model (.glb)” below to add one from a shop or a scanning app such as Polycam.' : 'Nothing found.'}</p>`;
      return;
    }
    grid.innerHTML = list.map((c) => `
      <button class="card" draggable="true" data-type="${esc(c.id)}" title="Click to add, or drag into the room">
        ${c.imported ? '<div class="ph">⬚</div>' : `<img data-thumb="${c.id}" alt="" ${this.thumbs.has(c.id) ? `src="${this.thumbs.get(c.id)}"` : ''}/>`}
        <b>${esc(c.name)}</b>
        <small>${c.size.w}×${c.size.d}×${c.size.h} cm${c.price ? ` · ${c.price} ₼*` : ''}</small>
      </button>`).join('');
    $$('.card', grid).forEach((b) => {
      b.addEventListener('click', () => this.addItem(b.dataset.type));
      b.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/sms-item', b.dataset.type));
    });
    this.fillThumbs();
  }

  // Cards rise in one after another when another group is chosen.
  animateCatalog() {
    const grid = $('#catalog');
    grid.classList.remove('enter');
    void grid.offsetWidth; // restart the animation
    grid.classList.add('enter');
  }

  fillThumbs() {
    const imgs = $$('img[data-thumb]:not([src])');
    let i = 0;
    const step = () => {
      const t0 = performance.now();
      while (i < imgs.length && performance.now() - t0 < 8) {
        const img = imgs[i++];
        const id = img.dataset.thumb;
        if (!this.thumbs.has(id)) {
          try { this.thumbs.set(id, this.viewer.thumbnail(byId[id])); } catch (e) { console.warn(e); continue; }
        }
        img.src = this.thumbs.get(id);
      }
      if (i < imgs.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  renderRooms() {
    const ul = $('#roomList');
    const sel = this.selection;
    ul.innerHTML = this.project.rooms.map((r) => `
      <li data-id="${r.id}" class="${sel && sel.kind === 'room' && sel.id === r.id ? 'on' : ''}">
        <span>${esc(r.name)}</span><small>${(r.w / 100).toFixed(1)} × ${(r.d / 100).toFixed(1)} m</small>
      </li>`).join('') || '<li class="note">No rooms yet</li>';
    $$('li[data-id]', ul).forEach((li) => li.addEventListener('click', () => {
      const r = this.project.rooms.find((x) => x.id === li.dataset.id);
      this.select({ kind: 'room', id: r.id });
      this.viewer.flyToRoom(r);
    }));
  }

  renderProps() {
    const el = $('#props');
    const s = this.selection;
    const obj = this.findSelection();
    if (!s || !obj) return this.renderOverview(el);
    if (s.kind === 'item') return this.renderItemProps(el, obj);
    if (s.kind === 'room') return this.renderRoomProps(el, obj);
    if (s.kind === 'opening') return this.renderOpeningProps(el, obj);
  }

  renderOverview(el) {
    const p = this.project;
    let total = 0, priced = 0;
    for (const it of p.items) { const d = byId[it.type]; if (d && d.price) { total += d.price; priced++; } }
    const bad = this.fit ? this.fit.size : 0;
    const area = p.rooms.reduce((a, r) => a + (r.w * r.d) / 10000, 0);
    const ext = p.exterior;
    const extUI = this.viewer.mode === 'exterior' ? `
      <div class="section">
        <h4>Outer walls</h4>
        <label class="field"><span>Material</span><select data-ext="kind">${SURFACE_KINDS.exterior.map(([k, n]) => `<option value="${k}" ${k === ext.kind ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        ${this.swatchesHTML(['#ece6dc', '#f7f4ee', '#d9cbb8', '#c9b6a4', '#a9876b', '#8c8f93', '#5e6268', '#3f4a52'], ext.color, 'ext-color')}
        <label class="switch"><span>Show roof</span><input type="checkbox" data-ext="roof" ${ext.roof ? 'checked' : ''}/></label>
        <p class="note">Resize the building by selecting a room (Build space tab) and dragging its edges, or by typing sizes.</p>
      </div>` : '';
    el.innerHTML = `
      <div class="props-title"><h3>${esc(p.name)}</h3></div>
      <div class="kind">${esc((SPACE_TYPES.find((t) => t[0] === p.spaceType) || ['', 'Space'])[1])}</div>
      <div class="section">
        <div class="stat"><span>Rooms</span><b>${p.rooms.length}</b></div>
        <div class="stat"><span>Floor area</span><b>${area.toFixed(1)} m²</b></div>
        <div class="stat"><span>Items</span><b>${p.items.length}</b></div>
        <div class="stat"><span>Items total</span><b>${total.toLocaleString()} ₼*</b></div>
        <div class="stat"><span>Fit problems</span><b style="color:${bad ? 'var(--bad)' : 'var(--ok)'}">${bad ? bad + ' item(s) in red' : 'None'}</b></div>
        <p class="note">* Sample prices for demonstration only, not real shop prices.</p>
      </div>
      ${extUI}
      <div class="section empty-state">
        <h4>How to</h4>
        <p><b>Add furniture:</b> click an item on the left, or drag it into the room.</p>
        <p><b>Edit:</b> click an item to select it. Drag it to move, drag the orange ring to rotate, or type exact values here.</p>
        <p><b>Rooms:</b> click a floor to select a room and fly to it. Use <i>Build space</i> to add rooms, doors and windows.</p>
        <p>Shortcuts: <kbd>R</kbd> rotate 90°, <kbd>Q</kbd>/<kbd>E</kbd> 15°, <kbd>Ctrl</kbd>+<kbd>D</kbd> duplicate, <kbd>Del</kbd> delete, <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo.</p>
      </div>`;
    $$('[data-ext]', el).forEach((inp) => inp.addEventListener('change', () => {
      if (inp.dataset.ext === 'roof') ext.roof = inp.checked; else ext.kind = inp.value;
      this.commit();
    }));
    this.bindSwatches(el, 'ext-color', (c) => { ext.color = c; this.commit(); });
  }

  swatchesHTML(colors, current, key) {
    return `<div class="swatches">${colors.map((c) => `<button class="swatch ${c.toLowerCase() === String(current).toLowerCase() ? 'on' : ''}" data-sw="${key}" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}
      <input type="color" data-swc="${key}" value="${current}" title="Custom colour"/></div>`;
  }

  bindSwatches(el, key, fn) {
    $$(`[data-sw="${key}"]`, el).forEach((b) => b.addEventListener('click', () => fn(b.dataset.c)));
    const ci = $(`[data-swc="${key}"]`, el);
    if (ci) ci.addEventListener('change', () => fn(ci.value));
  }

  renderItemProps(el, it) {
    const p = this.project;
    const def = itemDef(p, it);
    const size = itemSize(p, it);
    const real = def.size;
    const fit = this.fit && this.fit.get(it.id);
    const ceiling = def.mount === 'ceiling';
    el.innerHTML = `
      <div class="kind">${def.imported ? 'Imported model' : 'Furniture'}</div>
      <div class="props-title"><h3>${esc(def.name)}</h3></div>
      <div class="price">${def.price ? `<b>${def.price.toLocaleString()} ₼</b> <small>sample price</small>` : '<small>No price (imported model)</small>'}</div>
      <div>${it.custom ? '<span class="badge bad">✎ Custom size</span>' : '<span class="badge lock">Real size</span>'}
        <span class="badge" style="color:var(--muted)">${size.w} × ${size.d} × ${size.h} cm</span></div>
      ${fit ? `<div class="fitbox bad">⚠ Doesn't fit<ul>${fit.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>` : '<div class="fitbox ok">✓ Fits – no overlaps</div>'}

      <div class="section">
        <h4>Position</h4>
        <div class="field-row">
          <label class="field"><span>X cm</span><input type="number" data-f="x" value="${Math.round(it.x)}" step="1"/></label>
          <label class="field"><span>Z cm</span><input type="number" data-f="z" value="${Math.round(it.z)}" step="1"/></label>
          <label class="field"><span>${ceiling ? 'Hang height' : 'Elevation'} cm</span><input type="number" data-f="y" value="${Math.round(it.y || 0)}" step="1"/></label>
        </div>
        <div class="field-row" style="align-items:flex-end">
          <label class="field"><span>Rotation °</span><input type="number" data-f="rot" value="${Math.round(it.rot)}" step="15"/></label>
          <button data-rot="-90" title="Rotate left">⟲ 90°</button>
          <button data-rot="90" title="Rotate right">⟳ 90°</button>
        </div>
      </div>

      <div class="section">
        <h4>Size</h4>
        <label class="switch"><span>Custom size</span><input type="checkbox" id="customSize" ${it.custom ? 'checked' : ''}/></label>
        <div class="dims">
          <label class="field"><span>Width</span><input type="number" data-s="w" value="${size.w}" ${it.custom ? '' : 'disabled'} min="1"/></label>
          <label class="field"><span>Depth</span><input type="number" data-s="d" value="${size.d}" ${it.custom ? '' : 'disabled'} min="1"/></label>
          <label class="field"><span>Height</span><input type="number" data-s="h" value="${size.h}" ${it.custom ? '' : 'disabled'} min="1"/></label>
        </div>
        ${it.custom
          ? `<div class="warn"><span>⚠ This is not the real size. Real: ${real.w}×${real.d}×${real.h} cm</span><button id="resetSize">Reset</button></div>`
          : '<p class="note">Locked to the real product size. Turn on “Custom size” to resize.</p>'}
      </div>

      ${def.imported ? '' : `
      <div class="section">
        <h4>${esc(def.colorLabel || 'Colour')}</h4>
        ${this.swatchesHTML(PALETTES.item.includes(def.color) ? PALETTES.item : [def.color, ...PALETTES.item.slice(0, 11)], it.color, 'item')}
        <label class="field"><span>Material</span><select id="finish">${def.finishes.map((f) => `<option value="${f}" ${f === it.finish ? 'selected' : ''}>${FINISHES[f].label}</option>`).join('')}</select></label>
      </div>`}

      <div class="btn-row">
        <button id="dupBtn">⧉ Duplicate</button>
        <button id="delBtn" class="danger">Delete</button>
      </div>`;
    $$('[data-f]', el).forEach((inp) => inp.addEventListener('change', () => {
      const v = Number(inp.value);
      if (!Number.isFinite(v)) return;
      const f = inp.dataset.f;
      if (f === 'rot') it.rot = norm(v);
      else it[f] = v;
      if (f === 'y') it.yManual = true;
      this.commit({ building: false });
    }));
    $$('[data-rot]', el).forEach((b) => b.addEventListener('click', () => { it.rot = norm(it.rot + Number(b.dataset.rot)); this.commit({ building: false }); }));
    $('#customSize', el).addEventListener('change', (e) => {
      it.custom = e.target.checked;
      if (it.custom && !it.size) it.size = { ...def.size };
      if (!it.custom) it.size = null;
      this.fixCeiling(it);
      this.commit({ building: false });
    });
    $$('[data-s]', el).forEach((inp) => inp.addEventListener('change', () => {
      const v = Math.max(1, Number(inp.value) || 1);
      it.size = { ...itemSize(p, it), [inp.dataset.s]: v };
      this.fixCeiling(it);
      this.commit({ building: false });
    }));
    const rs = $('#resetSize', el);
    if (rs) rs.addEventListener('click', () => { it.custom = false; it.size = null; this.fixCeiling(it); this.commit({ building: false }); this.toast('Back to the real size'); });
    this.bindSwatches(el, 'item', (c) => { it.color = c; this.commit({ building: false }); });
    const fs = $('#finish', el);
    if (fs) fs.addEventListener('change', () => { it.finish = fs.value; this.commit({ building: false }); });
    $('#dupBtn', el).addEventListener('click', () => this.duplicate());
    $('#delBtn', el).addEventListener('click', () => this.deleteSelection());
  }

  fixCeiling(it) {
    const def = itemDef(this.project, it);
    if (def.mount === 'ceiling' && !it.yManual) {
      const r = roomAt(this.project, it.x, it.z);
      it.y = (r ? r.h : 280) - itemSize(this.project, it).h;
    }
  }

  renderRoomProps(el, r) {
    const fk = SURFACE_KINDS.floor, wk = SURFACE_KINDS.wall;
    const overlaps = this.project.rooms.filter((o) => o !== r && o.x < r.x + r.w && r.x < o.x + o.w && o.z < r.z + r.d && r.z < o.z + o.d);
    el.innerHTML = `
      <div class="kind">Room</div>
      <label class="field"><span>Name</span><input type="text" id="roomName" value="${esc(r.name)}"/></label>
      ${overlaps.length ? `<div class="fitbox bad">⚠ Overlaps ${overlaps.map((o) => esc(o.name)).join(', ')}. Move it so the rooms only touch.</div>` : ''}
      <div class="section">
        <h4>Size (cm)</h4>
        <div class="dims">
          <label class="field"><span>Length (x)</span><input type="number" data-r="w" value="${r.w}" min="100" step="10"/></label>
          <label class="field"><span>Width (z)</span><input type="number" data-r="d" value="${r.d}" min="100" step="10"/></label>
          <label class="field"><span>Ceiling</span><input type="number" data-r="h" value="${r.h}" min="200" max="600" step="10"/></label>
        </div>
        <div class="field-row" style="margin-top:8px">
          <label class="field"><span>Position X</span><input type="number" data-r="x" value="${r.x}" step="10"/></label>
          <label class="field"><span>Position Z</span><input type="number" data-r="z" value="${r.z}" step="10"/></label>
        </div>
        <p class="note">Or drag the orange handles on the room edges.</p>
      </div>
      <div class="section">
        <h4>Floor</h4>
        <select id="floorKind" style="width:100%">${fk.map(([k, n]) => `<option value="${k}" ${k === r.floor.kind ? 'selected' : ''}>${n}</option>`).join('')}</select>
        ${this.swatchesHTML(PALETTES.floor, r.floor.color, 'floor')}
      </div>
      <div class="section">
        <h4>Walls</h4>
        <select id="wallKind" style="width:100%">${wk.map(([k, n]) => `<option value="${k}" ${k === r.wall.kind ? 'selected' : ''}>${n}</option>`).join('')}</select>
        ${this.swatchesHTML(PALETTES.wall, r.wall.color, 'wall')}
      </div>
      <div class="section">
        <h4>Doors & windows</h4>
        <div class="field-row" style="align-items:flex-end">
          <label class="field"><span>On wall</span><select id="opSide">
            <option value="n">Back (north)</option><option value="s">Front (south)</option>
            <option value="w">Left (west)</option><option value="e">Right (east)</option></select></label>
        </div>
        <div class="btn-row"><button id="addDoor">+ Door</button><button id="addWin">+ Window</button></div>
        <ul class="op-list">${r.openings.map((o) => `<li data-op="${o.id}"><span>${o.type === 'door' ? 'Door' : 'Window'} · ${({ n: 'back', s: 'front', w: 'left', e: 'right' })[o.side]}</span><small>${o.width} cm</small></li>`).join('')}</ul>
      </div>
      <div class="btn-row">
        <button id="flyBtn">◎ Fly to room</button>
        <button id="delRoom" class="danger">Delete room</button>
      </div>`;
    $('#roomName', el).addEventListener('change', (e) => { r.name = e.target.value || 'Room'; this.commit(); });
    $$('[data-r]', el).forEach((inp) => inp.addEventListener('change', () => {
      const k = inp.dataset.r;
      let v = Number(inp.value);
      if (!Number.isFinite(v)) return;
      if (k === 'w' || k === 'd') v = Math.max(100, Math.min(5000, v));
      if (k === 'h') v = Math.max(200, Math.min(600, v));
      if (k === 'x' || k === 'z') {
        const dx = k === 'x' ? v - r.x : 0, dz = k === 'z' ? v - r.z : 0;
        for (const it of this.project.items) if (it.x >= r.x && it.x <= r.x + r.w && it.z >= r.z && it.z <= r.z + r.d) { it.x += dx; it.z += dz; }
      }
      r[k] = v;
      for (const o of r.openings) clampOpening(r, o);
      if (k === 'h') for (const it of this.project.items) if (roomAt(this.project, it.x, it.z) === r) this.fixCeiling(it);
      this.commit();
    }));
    $('#floorKind', el).addEventListener('change', (e) => { r.floor.kind = e.target.value; this.commit(); });
    $('#wallKind', el).addEventListener('change', (e) => { r.wall.kind = e.target.value; this.commit(); });
    this.bindSwatches(el, 'floor', (c) => { r.floor.color = c; this.commit(); });
    this.bindSwatches(el, 'wall', (c) => { r.wall.color = c; this.commit(); });
    const add = (type) => {
      const side = $('#opSide', el).value;
      const L = sideLength(r, side);
      const o = opening(type, side, L / 2, type === 'door' ? 90 : 140);
      // avoid stacking on an existing opening
      const taken = r.openings.filter((x) => x.side === side);
      for (const pos of [L / 2, L / 4, (3 * L) / 4, L / 6, (5 * L) / 6]) {
        if (!taken.some((x) => Math.abs(x.offset - pos) < (x.width + o.width) / 2 + 10)) { o.offset = pos; break; }
      }
      clampOpening(r, o);
      r.openings.push(o);
      this.commit();
      this.select({ kind: 'opening', id: o.id, roomId: r.id });
      this.toast(type === 'door' ? 'Door added – drag it along the wall' : 'Window added – drag it along the wall');
    };
    $('#addDoor', el).addEventListener('click', () => add('door'));
    $('#addWin', el).addEventListener('click', () => add('window'));
    $$('[data-op]', el).forEach((li) => li.addEventListener('click', () => this.select({ kind: 'opening', id: li.dataset.op, roomId: r.id })));
    $('#flyBtn', el).addEventListener('click', () => this.viewer.flyToRoom(r));
    $('#delRoom', el).addEventListener('click', () => this.deleteSelection());
  }

  renderOpeningProps(el, o) {
    const r = this.project.rooms.find((x) => x.id === this.selection.roomId);
    const L = sideLength(r, o.side);
    el.innerHTML = `
      <div class="kind">${o.type === 'door' ? 'Door' : 'Window'} · ${esc(r.name)}</div>
      <div class="props-title"><h3>${o.type === 'door' ? 'Door' : 'Window'}</h3></div>
      <div class="section">
        <label class="field"><span>Wall</span><select data-o="side">
          ${[['n', 'Back (north)'], ['s', 'Front (south)'], ['w', 'Left (west)'], ['e', 'Right (east)']].map(([k, n]) => `<option value="${k}" ${k === o.side ? 'selected' : ''}>${n}</option>`).join('')}
        </select></label>
        <div class="field-row" style="margin-top:8px">
          <label class="field"><span>Position along wall (cm)</span><input type="number" data-o="offset" value="${Math.round(o.offset)}" min="0" max="${L}" step="5"/></label>
        </div>
        <div class="dims">
          <label class="field"><span>Width</span><input type="number" data-o="width" value="${o.width}" step="5"/></label>
          <label class="field"><span>Height</span><input type="number" data-o="height" value="${o.height}" step="5"/></label>
          ${o.type === 'window' ? `<label class="field"><span>Sill</span><input type="number" data-o="sill" value="${o.sill}" step="5"/></label>` : '<span></span>'}
        </div>
        <p class="note">Tip: drag the ${o.type} along its wall in the 3D view. ${o.type === 'door' ? 'Furniture in its swing area turns red.' : ''}</p>
      </div>
      <div class="btn-row">
        <button id="backRoom">← ${esc(r.name)}</button>
        <button id="delOp" class="danger">Delete</button>
      </div>`;
    $$('[data-o]', el).forEach((inp) => inp.addEventListener('change', () => {
      const k = inp.dataset.o;
      if (k === 'side') { o.side = inp.value; o.offset = sideLength(r, o.side) / 2; }
      else o[k] = Number(inp.value) || 0;
      clampOpening(r, o);
      this.commit();
    }));
    $('#backRoom', el).addEventListener('click', () => this.select({ kind: 'room', id: r.id }));
    $('#delOp', el).addEventListener('click', () => this.deleteSelection());
  }

  // ------------------------------------------------------------------ edits
  addItem(type, at = null) {
    const p = this.project;
    let x, z;
    const def = itemDef(p, { type });
    if (!def) return;
    const sel = this.findSelection();
    let r = null;
    if (at) { x = at.x; z = at.z; r = roomAt(p, x, z); }
    else {
      r = (this.selection && this.selection.kind === 'room' && sel)
        || (this.viewer.focusRoomId && p.rooms.find((q) => q.id === this.viewer.focusRoomId))
        || (sel && this.selection.kind === 'item' && roomAt(p, sel.x, sel.z))
        || roomAt(p, this.viewer.controls.target.x * 100, this.viewer.controls.target.z * 100)
        || p.rooms[0];
      if (!r) { this.toast('Add a room first'); return; }
      x = Math.round(r.x + r.w / 2); z = Math.round(r.z + r.d / 2);
      // nudge away from items already at the centre
      for (let k = 0; k < 8 && p.items.some((i) => Math.abs(i.x - x) < 30 && Math.abs(i.z - z) < 30); k++) { x += 40; z += 25; }
    }
    const it = item(type, x, z, 0);
    if (def.imported) { it.color = null; it.finish = null; }
    p.items.push(it);
    if (def.mount === 'wall') {
      const pos = this.viewer.snapToWall(it, x, z);
      it.x = pos.x; it.z = pos.z;
    }
    this.fixCeiling(it);
    this.selection = { kind: 'item', id: it.id };
    this.viewer.setSelection(this.selection);
    this.commit({ building: false });
    this.toast(`${def.name} added${def.price ? ` · ${def.price} ₼ (sample)` : ''}`);
  }

  duplicate() {
    const it = this.selection && this.selection.kind === 'item' ? this.findSelection() : null;
    if (!it) return;
    const copy = { ...JSON.parse(JSON.stringify(it)), id: uid('i'), x: it.x + 30, z: it.z + 30 };
    this.project.items.push(copy);
    this.selection = { kind: 'item', id: copy.id };
    this.viewer.setSelection(this.selection);
    this.commit({ building: false });
    this.toast('Duplicated');
  }

  deleteSelection() {
    const s = this.selection;
    const p = this.project;
    if (!s) return;
    if (s.kind === 'item') p.items = p.items.filter((i) => i.id !== s.id);
    else if (s.kind === 'room') {
      if (!confirm('Delete this room and the furniture inside it?')) return;
      const r = p.rooms.find((x) => x.id === s.id);
      p.items = p.items.filter((it) => roomAt({ rooms: [r] }, it.x, it.z) === null || p.rooms.filter((q) => q !== r).some((q) => roomAt({ rooms: [q] }, it.x, it.z)));
      p.rooms = p.rooms.filter((x) => x.id !== s.id);
    } else if (s.kind === 'opening') {
      const r = p.rooms.find((x) => x.id === s.roomId);
      r.openings = r.openings.filter((o) => o.id !== s.id);
    }
    this.selection = null;
    this.viewer.setSelection(null);
    this.commit();
    this.toast('Deleted');
  }

  addRoom() {
    const p = this.project;
    const side = $('#addRoomSide').value;
    const w = Math.max(100, Number($('#newRoomW').value) || 400);
    const d = Math.max(100, Number($('#newRoomD').value) || 400);
    const sel = this.selection && this.selection.kind === 'room' ? this.findSelection() : null;
    const base = sel || p.rooms[p.rooms.length - 1];
    let r;
    if (!base) r = room('Room 1', 0, 0, w, d);
    else {
      const pos = { e: [base.x + base.w, base.z], w: [base.x - w, base.z], s: [base.x, base.z + base.d], n: [base.x, base.z - d] }[side];
      r = room(`Room ${p.rooms.length + 1}`, pos[0], pos[1], w, d, base.h, [base.floor.kind, base.floor.color], [base.wall.kind, base.wall.color]);
      if ($('#newRoomDoor').checked) {
        const opp = { e: 'w', w: 'e', s: 'n', n: 's' }[side];
        // door in the middle of the shared part of the wall
        const shared = side === 'e' || side === 'w'
          ? [Math.max(r.z, base.z), Math.min(r.z + r.d, base.z + base.d)]
          : [Math.max(r.x, base.x), Math.min(r.x + r.w, base.x + base.w)];
        const mid = (shared[0] + shared[1]) / 2;
        const o = opening('door', opp, mid - (side === 'e' || side === 'w' ? r.z : r.x), 90);
        clampOpening(r, o);
        r.openings.push(o);
      }
    }
    p.rooms.push(r);
    this.commit();
    this.select({ kind: 'room', id: r.id });
    this.viewer.flyToRoom(r);
    this.toast(`${r.name} added`);
  }

  // ------------------------------------------------------------------ files
  // Save into "My projects" (kept inside the app).
  async save() {
    const p = this.project;
    try {
      if (!p.libId) p.libId = uid('p');
      const thumb = await this.makeThumb();
      await putProject(makeRecord(p.libId, JSON.parse(JSON.stringify(p)), thumb));
      this.savedSnap = this.snapshot();
      this.updateSaveState();
      this.autosave();
      this.toast(`Saved “${p.name}” to My projects`);
      return true;
    } catch (e) {
      alert('Could not save the project: ' + e.message + '\nUse “Export” to save it as a file instead.');
      return false;
    }
  }

  makeThumb() {
    const v = this.viewer;
    const helpers = v.helpers.visible;
    v.helpers.visible = false;
    const src = v.screenshot();
    v.helpers.visible = helpers;
    v.dirty = true;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const W = 480, H = 300;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
        const k = Math.max(W / img.width, H / img.height);
        ctx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  fileName(name) { return (name || 'space').replace(/[^\w\- ]+/g, '').trim() || 'space'; }

  // Save as a .smspace file on the computer (to share or back up).
  async exportFile(project = this.project) {
    try {
      const res = await saveText(`${this.fileName(project.name)}.smspace`, JSON.stringify(project, null, 1));
      if (res && res.ok) this.toast(isDesktop ? `Exported to ${res.path}` : 'Project file downloaded');
    } catch (e) { alert('Could not export: ' + e.message); }
  }

  // Open a .smspace file from the computer; it is added to My projects.
  async open() {
    try {
      const f = await openText();
      if (!f) return;
      const p = validateProject(JSON.parse(f.text));
      if (!(await this.leaveCurrent())) return;
      p.libId = uid('p');
      this.closeModal();
      this.hideMenu(true);
      this.loadProject(p);
      setTimeout(() => this.save(), 900); // after the view has been drawn, for the thumbnail
    } catch (e) { alert('Could not open this file.\n' + e.message); }
  }

  // Ask to save unsaved changes before switching project. Returns false to cancel.
  async leaveCurrent() {
    if (!this.isDirty()) return true;
    const has = this.project.items.length || this.project.libId;
    if (!has) return true;
    if (confirm(`Save changes to “${this.project.name}” first?\n\nOK = save, Cancel = discard the changes`)) return this.save();
    return true;
  }

  async photo() {
    const url = this.viewer.screenshot();
    await savePng(`${(this.project.name || 'space').replace(/[^\w\- ]+/g, '')}.png`, url);
    this.toast('Picture saved');
  }

  async importModel() {
    const f = await pickFile('.glb,model/gltf-binary');
    if (!f) return;
    let buf, parsed;
    try {
      buf = await f.arrayBuffer();
      parsed = await parseGLB(buf.slice(0));
    } catch (e) { alert(e.message); return; }
    const n = parsed.native;
    const r1 = (v) => Math.max(1, Math.round(v));
    this.modal(`
      <h2>Confirm the real size</h2>
      <p class="sub">“${esc(f.name)}” – check the measurements against the shop's product page or your tape measure. Scanned models often have the wrong scale.</p>
      <div class="dims">
        <label class="field"><span>Width cm</span><input type="number" id="iw" value="${r1(n.w)}" min="1"/></label>
        <label class="field"><span>Depth cm</span><input type="number" id="id" value="${r1(n.d)}" min="1"/></label>
        <label class="field"><span>Height cm</span><input type="number" id="ih" value="${r1(n.h)}" min="1"/></label>
      </div>
      <label class="check"><input type="checkbox" id="iprop" checked/> Keep proportions</label>
      <label class="field"><span>Name</span><input type="text" id="iname" value="${esc(f.name.replace(/\.glb$/i, ''))}"/></label>
      <p class="note">Read from the file (assuming metres): ${r1(n.w)} × ${r1(n.d)} × ${r1(n.h)} cm.</p>
      <div class="modal-actions"><button data-act="close">Cancel</button><button class="primary" id="iok">Add to my space</button></div>`);
    const ids = ['iw', 'id', 'ih'];
    const nat = [n.w, n.d, n.h];
    ids.forEach((id, k) => $('#' + id).addEventListener('input', (e) => {
      if (!$('#iprop').checked) return;
      const ratio = Number(e.target.value) / nat[k];
      ids.forEach((o, j) => { if (j !== k) $('#' + o).value = r1(nat[j] * ratio); });
    }));
    $('#iok').addEventListener('click', () => {
      const size = { w: r1(Number($('#iw').value)), d: r1(Number($('#id').value)), h: r1(Number($('#ih').value)) };
      const id = uid('m');
      this.project.models[id] = { name: $('#iname').value || 'Imported model', size, data: bufferToBase64(buf), source: f.name };
      this.viewer.modelCache.set(id, fitObject(parsed, size));
      this.closeModal();
      this.group = 'imported';
      this.renderCatalog();
      this.addItem('model:' + id);
    });
  }

  // ------------------------------------------------------------------ modals
  modal(html) {
    $('#modalBox').innerHTML = html;
    $('#modal').classList.remove('hidden');
  }
  closeModal() { $('#modal').classList.add('hidden'); }

  // ------------------------------------------------------------------ main menu
  async showMenu({ startup = false } = {}) {
    this.closeModal();
    this.menuOpen = true;
    this.menuCanClose = !startup;
    let el = $('#menu');
    if (!el) {
      el = document.createElement('div');
      el.id = 'menu';
      el.className = 'menu';
      document.body.appendChild(el);
    }
    clearTimeout(this.menuT);
    el.classList.remove('hidden', 'leaving');
    el.innerHTML = `
      <header class="menu-top">
        <div class="brand">${LOGO}<div class="brand-name">Sketch my Space</div></div>
        <nav>
          <button data-goto="mNew">New space</button>
          <button data-goto="mDemos">Demos</button>
          <button data-goto="mProjects">My projects</button>
          <button id="mOpenFile" title="Open a .smspace file from this computer">Open file</button>
          ${this.menuCanClose ? `<button id="mBack" class="pill light">← Back to “${esc(this.project.name)}”</button>` : ''}
        </nav>
      </header>
      ${heroHTML()}
      <section class="paper" id="mNew">
        <p class="label">Start a new space</p>
        <h2 class="display split reveal"><span class="mask"><span>From the first wall</span></span><span class="mask"><span><i>to the last chair.</i></span></span></h2>
        <p class="lead">${wordsHTML('Choose what you are planning. You get a matching room plan to start from, furniture at its real size, and a clear warning whenever something does not fit.')}</p>
        ${this.typeGridHTML()}
      </section>
      <section class="dark" id="mDemos">
        <div class="dark-head reveal">
          <div><p class="label">Ready-made demos</p>
          <h2 class="display"><span class="mask"><span>Step inside</span></span><span class="mask"><span><i>a finished</i> space</span></span></h2></div>
          <p>Open a furnished example, walk around it and change anything you like.</p>
        </div>
        ${demosHTML()}
      </section>
      <section class="paper" id="mProjects">
        <div class="menu-row">
          <h2 class="display reveal"><span class="mask"><span>My projects <sup id="mCount"></sup></span></span></h2>
          <div class="spacer"></div>
          <input class="search" id="mSearch" placeholder="Search projects"/>
          <select id="mSort"><option value="recent">Last saved</option><option value="name">Name A–Z</option></select>
        </div>
        <div class="proj-grid reveal fade" id="mGrid"><p class="note">Loading…</p></div>
      </section>`;
    el.scrollTop = 0;
    if (this.stopLanding) this.stopLanding();
    this.stopLanding = startLanding(el, { intro: startup });
    $('#mOpenFile', el).addEventListener('click', () => this.open());
    const back = $('#mBack', el);
    if (back) back.addEventListener('click', () => this.hideMenu());
    $$('[data-demo]', el).forEach((b) => b.addEventListener('click', async () => {
      if (!(await this.leaveCurrent())) return;
      this.hideMenu(true);
      this.loadProject(b.dataset.demo === 'home' ? demoHome() : demoBilliard());
    }));
    this.bindTypeGrid(el);
    $('#mSearch', el).addEventListener('input', () => this.renderProjectGrid());
    $('#mSort', el).addEventListener('change', () => this.renderProjectGrid());
    try { this.libList = await listProjects(); } catch (e) { this.libList = []; this.libError = e.message; }
    if (startup) this.renderContinue();
    this.renderProjectGrid();
  }

  hideMenu(force = false) {
    if (!force && !this.menuCanClose) return;
    const el = $('#menu');
    if (el) {
      // slide the menu away, then take it out of the layout
      el.classList.add('leaving');
      clearTimeout(this.menuT);
      this.menuT = setTimeout(() => {
        el.classList.add('hidden');
        if (this.stopLanding) { this.stopLanding(); this.stopLanding = null; }
      }, 900);
    }
    this.menuOpen = false;
    this.viewer.resize();
  }

  // Offer the unsaved work from last time (autosave), if it is not already saved.
  renderContinue() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(AUTOSAVE) || 'null'); } catch { saved = null; }
    const box = $('#mContinue');
    if (!saved || !box || !Array.isArray(saved.rooms)) return;
    const rec = saved.libId && this.libList.find((r) => r.id === saved.libId);
    box.innerHTML = `<div class="continue">
      <span>↺ ${rec && !saved.unsaved ? 'Your last session:' : 'Unsaved work from last time:'} <b>${esc(saved.name || 'Untitled space')}</b> · ${saved.rooms.length} rooms · ${saved.items.length} items</span>
      <button class="primary" id="mCont">Continue</button></div>`;
    $('#mCont').addEventListener('click', () => {
      try {
        this.hideMenu(true);
        const { unsaved, ...proj } = saved;
        this.loadProject(validateProject(proj));
        if (!rec || unsaved) { this.savedSnap = null; this.updateSaveState(); }
      } catch (e) { alert(e.message); }
    });
  }

  renderProjectGrid() {
    const grid = $('#mGrid');
    if (!grid) return;
    const q = ($('#mSearch').value || '').trim().toLowerCase();
    let list = (this.libList || []).filter((r) => !q || r.name.toLowerCase().includes(q));
    if ($('#mSort').value === 'name') list = list.slice().sort((a, b) => a.name.localeCompare(b.name));
    $('#mCount').textContent = this.libList && this.libList.length ? `(${this.libList.length})` : '';
    if (this.libError) { grid.innerHTML = `<p class="note">Saved projects are not available here: ${esc(this.libError)}. Use “Export” to save files instead.</p>`; return; }
    if (!list.length) {
      grid.innerHTML = `<div class="proj-empty">${q ? 'No project matches your search.' : '<b>No saved projects yet.</b><br/>Start a new space or open a demo, then press <b>Save</b> – it will appear here.'}</div>`;
      return;
    }
    const typeName = (t) => (SPACE_TYPES.find((x) => x[0] === t) || ['', 'Space'])[1];
    const when = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const current = this.menuCanClose && this.project && this.project.libId;
    grid.innerHTML = list.map((r) => `
      <div class="proj-card" data-id="${r.id}">
        <button class="proj-thumb" data-open="${r.id}" title="Open">
          ${r.thumb ? `<img src="${r.thumb}" alt=""/>` : `<span>${esc(r.name.slice(0, 1))}</span>`}
          ${current === r.id ? '<em class="now">Open now</em>' : ''}
        </button>
        <div class="proj-info">
          <div class="proj-name" data-name="${r.id}">${esc(r.name)}</div>
          <div class="proj-meta">${typeName(r.spaceType)} · ${r.rooms} room${r.rooms === 1 ? '' : 's'} · ${r.items} item${r.items === 1 ? '' : 's'} · ${(r.area || 0).toFixed(0)} m²</div>
          <div class="proj-meta">Saved ${when(r.updated)}</div>
        </div>
        <div class="proj-actions">
          <button class="primary" data-open="${r.id}">Open</button>
          <button data-rename="${r.id}" title="Rename">✎</button>
          <button data-dup="${r.id}" title="Duplicate">⧉</button>
          <button data-exp="${r.id}" title="Export as a file">⬇</button>
          <button data-del="${r.id}" title="Delete" class="danger">✕</button>
        </div>
      </div>`).join('');
    $$('[data-open]', grid).forEach((b) => b.addEventListener('click', () => this.openFromLibrary(b.dataset.open)));
    $$('[data-rename]', grid).forEach((b) => b.addEventListener('click', () => this.renameInMenu(b.dataset.rename)));
    $$('[data-dup]', grid).forEach((b) => b.addEventListener('click', async () => {
      const rec = await getProject(b.dataset.dup);
      const id = uid('p');
      const project = { ...rec.project, libId: id, name: `${rec.name} (copy)` };
      await putProject({ ...makeRecord(id, project, rec.thumb) });
      await this.refreshLibrary();
      this.toast('Project duplicated');
    }));
    $$('[data-exp]', grid).forEach((b) => b.addEventListener('click', async () => {
      const rec = await getProject(b.dataset.exp);
      this.exportFile(rec.project);
    }));
    $$('[data-del]', grid).forEach((b) => b.addEventListener('click', async () => {
      const rec = (this.libList || []).find((r) => r.id === b.dataset.del);
      if (!confirm(`Delete “${rec ? rec.name : 'this project'}” from My projects?\nThis cannot be undone.`)) return;
      await deleteProject(b.dataset.del);
      if (this.project && this.project.libId === b.dataset.del) { delete this.project.libId; this.savedSnap = null; this.updateSaveState(); }
      await this.refreshLibrary();
      this.toast('Project deleted');
    }));
  }

  async refreshLibrary() {
    this.libList = await listProjects();
    this.renderProjectGrid();
  }

  renameInMenu(id) {
    const el = $(`[data-name="${id}"]`);
    if (!el || el.querySelector('input')) return;
    const old = el.textContent;
    el.innerHTML = `<input type="text" value="${esc(old)}" />`;
    const inp = el.querySelector('input');
    inp.focus(); inp.select();
    let done = false;
    const finish = async (ok) => {
      if (done) return;
      done = true;
      const name = inp.value.trim();
      if (!ok || !name || name === old) { el.textContent = old; return; }
      const rec = await getProject(id);
      rec.name = name;
      rec.project.name = name;
      await putProject(rec);
      if (this.project && this.project.libId === id) {
        this.project.name = name;
        $('#projectName').value = name;
        this.savedSnap = this.snapshot();
        const back = $('#mBack');
        if (back) back.textContent = `← Back to “${name}”`;
      }
      await this.refreshLibrary();
      this.toast('Renamed');
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } });
    inp.addEventListener('blur', () => finish(true));
  }

  async openFromLibrary(id) {
    if (this.project && this.project.libId === id && this.menuCanClose) { this.hideMenu(); return; }
    if (!(await this.leaveCurrent())) return;
    const rec = await getProject(id);
    if (!rec) { this.toast('This project no longer exists'); return this.refreshLibrary(); }
    const p = validateProject(rec.project);
    p.libId = id;
    this.hideMenu(true);
    this.loadProject(p);
  }

  typeGridHTML() {
    return `<div class="type-list">${SPACE_TYPES.map(([id, n, d], i) => `
      <button class="type-row reveal" data-type-new="${id}"><small>0${i + 1}</small><b>${n}</b><span>${d}</span><em>→</em></button>`).join('')}</div>`;
  }

  bindTypeGrid(root = document) {
    $$('[data-type-new]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!(await this.leaveCurrent())) return;
      this.closeModal();
      this.hideMenu(true);
      this.loadProject(templateProject(b.dataset.typeNew), { silent: true });
      this.setTab('build');
      this.toast('New space created – resize the rooms, add furniture, then press Save');
    }));
  }

  showScan() {
    this.modal(`
      <h2>Scan furniture <span class="soon-big">Coming soon</span></h2>
      <p class="sub">This feature is not available yet – nothing on this screen scans anything. This is how it is planned to work in the phone app:</p>
      <div class="steps">
        <div class="step"><div class="n">1</div><b>Record</b><br/>Walk around the item in the shop and film a short video, or take 20–40 photos.</div>
        <div class="step"><div class="n">2</div><b>Build</b><br/>AI turns the video or photos into a 3D model.</div>
        <div class="step"><div class="n">3</div><b>Measure</b><br/>You confirm width, depth and height so the model has its real size.</div>
        <div class="step"><div class="n">4</div><b>Place</b><br/>The item appears in your space – or in your real room with AR.</div>
      </div>
      <h4>Shop models by QR code (planned)</h4>
      <p class="note">Partner shops will provide accurate 3D models of their products. Scan the QR code on the price tag with your phone and the item opens at real size in your space.</p>
      <h4>What works today</h4>
      <p class="note">Scan the item with a free scanning app (for example Polycam), export it as <b>.glb</b> and use <b>Import model</b>. You will be asked to confirm its real size.</p>
      <div class="modal-actions"><button data-act="close">Close</button><button class="primary" id="goImport">Import a .glb model</button></div>`);
    $('#goImport').addEventListener('click', () => { this.closeModal(); this.importModel(); });
  }

  showHelp() {
    this.modal(`
      <div class="help">
      <h2>How to use Sketch my Space</h2>
      <p class="sub">Build the space, place furniture at real size, then judge the result before you buy.</p>
      <table>
        <tr><td>Rotate the view</td><td>Drag with the left mouse button (one finger on touch)</td></tr>
        <tr><td>Pan</td><td>Right-drag (two fingers on touch)</td></tr>
        <tr><td>Zoom</td><td>Mouse wheel or pinch</td></tr>
        <tr><td>Fly to a room</td><td>Click its floor, or click it in <i>Build space</i></td></tr>
        <tr><td>Reset the view</td><td><b>⟲ Reset view</b> or <kbd>Home</kbd></td></tr>
        <tr><td>Add furniture</td><td>Click an item in the catalogue or drag it into the room</td></tr>
        <tr><td>Move / rotate</td><td>Drag the item / drag the orange ring (hold <kbd>Shift</kbd> for 1° steps). Or type values.</td></tr>
        <tr><td>Keyboard</td><td><kbd>←↑→↓</kbd> nudge 1 cm (<kbd>Shift</kbd> 10 cm), <kbd>R</kbd> 90°, <kbd>Q</kbd>/<kbd>E</kbd> 15°</td></tr>
        <tr><td>Resize furniture</td><td>Turn on <i>Custom size</i>, then drag the white box / cone or type values. <i>Reset</i> returns to the real size.</td></tr>
        <tr><td>Rooms</td><td>Select a room, drag the orange edge handles to resize or the white disc to move. Rooms snap to each other.</td></tr>
        <tr><td>Doors & windows</td><td>Room panel → choose a wall → <b>+ Door</b> / <b>+ Window</b>. Drag them along the wall.</td></tr>
        <tr><td>Red items</td><td>Overlap a wall, another item, a door's swing area, or are outside the rooms.</td></tr>
        <tr><td>Undo / redo</td><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></td></tr>
        <tr><td>Save / open</td><td><kbd>Ctrl</kbd>+<kbd>S</kbd> / <kbd>Ctrl</kbd>+<kbd>O</kbd> (.smspace files). Work is also kept automatically on this computer.</td></tr>
      </table>
      <p class="note">Prices marked ₼* are sample prices for demonstration only. All 3D furniture models are original and built into the app.</p>
      </div>
      <div class="modal-actions"><button class="primary" data-act="close">Got it</button></div>`);
  }

  toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }
}

function norm(d) { return ((Math.round(d) % 360) + 540) % 360 - 180; }

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

if (webglAvailable()) {
  window.app = new App();
} else {
  document.getElementById('viewport').innerHTML = `<div style="padding:40px;max-width:520px;margin:auto;font-size:15px;line-height:1.5">
    <h2>3D graphics are not available</h2>
    <p>Sketch my Space needs WebGL to draw your space. Please update your graphics driver, or try another browser (Chrome, Edge or Firefox).</p></div>`;
  window.__smsReady = false;
}
