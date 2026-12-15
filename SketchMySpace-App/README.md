# Sketch my Space

**"See it before you buy it"**: build your space in 3D, place furniture at real size and
judge the result before buying.

## Deliverables

| File | What it is |
|---|---|
| `SketchMySpace-1.0.0-portable.exe` | Windows app, one portable file, no installer. Double-click to run. Built with `npm run dist:win` into `release/`. Not committed to git (102 MB). |
| `SketchMySpace.html` | The same app as one self-contained HTML file. Works offline in Chrome, Edge or Firefox. All code is inside; there are no CDN links. |

Both are built from the same code (`src/`). The `.exe` is a thin Electron shell (`electron/`) that loads the same
single-file page and adds native Save/Open dialogs.

## Features (version 1)

- **3D cutaway view**: roof removed, elevated angle, white background. Drag to rotate, right-drag to pan, scroll or pinch to zoom,
  plus a *Reset view* button. Exterior walls facing the camera drop to 80 cm. When you zoom into a room, interior walls
  between you and the room drop too. Wall modes: cutaway / low / full height.
- **Click a room to fly to it** (also from the room list). There is a top-down **Plan** view with room names and sizes and
  door swing arcs, and an **Exterior** view with outer wall material and colour, an optional roof, garden, trees and a street.
- **Space types**: home, billiard club, office, café, empty. Each one starts from a matching template.
- **Rooms**: type length, width and ceiling height in cm, or drag the orange edge handles. Drag the white disc to move a room;
  rooms snap to each other. Add rooms on any side, optionally joined by a door. Doors and windows can be dragged along walls
  or set by typing. Floor and wall materials and colours can be changed.
- **Catalogue**: 43 items grouped by space type (sofa, beds, tables, chairs, lamps, plants, desk, pool table,
  3-shade billiard lamp, bar counter, back bar, stools, cue rack, café counter, café chairs, menu board, kitchen and bathroom items, decor).
- **Transform**: drag to move, drag the orange ring to rotate (15° steps, Shift for 1°), or type X/Z/elevation/rotation.
  Keyboard shortcuts: arrows to nudge, R, Q/E.
- **Real size locked by default**. The *Custom size* switch unlocks resizing (drag handles or type values), shows
  "This is not the real size" and offers *Reset*.
- Duplicate, delete, colour, material, **undo/redo** (Ctrl+Z / Ctrl+Y).
- **Fit warning**: an item turns red if it overlaps a wall or another item, blocks a door's swing area, or is outside
  every room. Chairs and stools may slide under tables, desks and counters.
- Selecting an item shows its name, size and a **sample price** (marked as sample everywhere).
- **Import model (.glb)**, for example from a shop or from Polycam. A step to confirm width, depth and height, with proportions
  kept by default. The model is stored inside the saved project.
- **Scan furniture** screen: explains the planned flow and is clearly labelled *Coming soon*.
- **Main Menu with My projects** (opens at start, or with **☰ Menu**): every saved project is shown as a card with a
  picture of the space, its name, space type, rooms, items, floor area and when it was saved. Each card has Open,
  Rename, Duplicate, Export and Delete, and there is a search box and sorting. The menu also has the space types for a new project,
  the two demos, *Open file from computer*, and *Continue* for work from the last session.
- **Save** (Ctrl+S) stores the project in My projects. Projects are kept inside the app on this computer (IndexedDB), so they are
  still there next time. The button shows *Save •* when there are unsaved changes. Before you switch project you are
  asked whether to save. **Export** writes a `.smspace` file to share or back up. Opening a file adds it to My projects.
- **Picture**: saves a PNG of the current view (useful for slides).
- **Demo scenes**: *2-bedroom flat* (5 rooms, 33 items) and *Billiard club* (3 tables with a lamp directly above
  each one, bar, lounge, cue racks).

## Unfinished or simulated: please read

- **Scan furniture is not implemented.** It is an information screen labelled *Coming soon*. QR codes, camera scanning and
  AR are not in version 1, as the spec says.
- **Prices are sample prices**, not real shop prices.
- **Multiple floors, accounts and payments** are not in version 1, as the spec says.
- Rooms are rectangles. L-shaped spaces are made by joining rectangles.
- `.glb` import supports normal glTF binary files. Draco- or Meshopt-compressed `.glb` files are not supported yet.
- The interface is in English only. Azerbaijani is planned.
- **Windows launch check:** see the "Testing" section below.

## Testing that was done

- Web build: scripted browser tests (Playwright/Chromium) covered creating a space, adding furniture from the catalogue,
  mouse select and drag-move, rotate, undo/redo, Custom size with the warning and Reset, the fit warning, selecting a room by clicking
  its floor, resizing a room by dragging its edge handle and by typing, adding doors and windows, adding a connected room, plan
  and exterior views, save then open, `.glb` import with size confirmation and a save/reopen round trip, and the Main Menu (save, unsaved-changes marker, rename, duplicate,
  search, delete, open, projects still listed after a page reload). No page errors.
- Electron: the app (same `electron/main.cjs` and the same bundle that is inside the `.exe`, checked by hash) was launched with
  Electron 45 on Linux. The window opened, the page loaded and the 3D view rendered.
- The Windows `.exe` itself could not be launched in the build machine: the available Wine (9.0) cannot open *any* Electron
  window, even a minimal test app. **Please double-click it on a Windows PC once before the presentation.**

## Build it yourself

```bash
npm install
npm run dev          # development server
npm run build:web    # -> dist-web/index.html (the offline .html)
npm run dist:win     # -> release/SketchMySpace-1.0.0-portable.exe
```

## Credits and licences

- **All 3D furniture, building and site models and all textures were made for this project in code** (`src/catalog.js`,
  `src/building.js`, `src/materials.js`). No third-party models or images are used. The reference images from the brief
  were used for style only and are not in the app.
- The menu pictures in `src/assets/` are renders of the app's own demo scenes.
- Fonts: [Cormorant Garamond](https://fontsource.org/fonts/cormorant-garamond) and
  [Poppins](https://fontsource.org/fonts/poppins), SIL Open Font License 1.1, bundled for offline use.
- [three.js](https://threejs.org): MIT licence (3D engine, including the RoundedBoxGeometry, OrbitControls,
  GLTFLoader and RoomEnvironment add-ons).
- [Electron](https://www.electronjs.org): MIT licence (Windows app shell). [electron-builder](https://www.electron.build): MIT.
- [Vite](https://vitejs.dev) and [vite-plugin-singlefile](https://github.com/richardtallent/vite-plugin-singlefile): MIT (build tools).
