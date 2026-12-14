// "My projects": saved projects kept inside the app (IndexedDB), so they are
// still there next time the app or the page is opened on this computer.
const DB = 'sketch-my-space';
const STORE = 'projects';

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Project storage is not available'));
    });
  }
  return dbp;
}

function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    const req = fn(store);
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Saving was cancelled (the disk may be full)'));
  }));
}

// Light-weight list (no project data) sorted by last change.
export async function listProjects() {
  const all = (await run('readonly', (s) => s.getAll())) || [];
  return all
    .map(({ project, ...meta }) => meta)
    .sort((a, b) => b.updated - a.updated);
}

export function getProject(id) {
  return run('readonly', (s) => s.get(id));
}

export function putProject(record) {
  return run('readwrite', (s) => s.put(record));
}

export function deleteProject(id) {
  return run('readwrite', (s) => s.delete(id));
}

export function makeRecord(id, project, thumb) {
  return {
    id,
    name: project.name || 'Untitled space',
    spaceType: project.spaceType || 'empty',
    updated: Date.now(),
    rooms: project.rooms.length,
    items: project.items.length,
    area: project.rooms.reduce((a, r) => a + (r.w * r.d) / 10000, 0),
    thumb,
    project,
  };
}
