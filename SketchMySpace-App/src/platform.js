// Save / open that works in Electron (native dialogs) and in a browser (download / file picker).
const native = typeof window !== 'undefined' ? window.smsNative : null;

export const isDesktop = !!native;

export async function saveText(defaultName, text) {
  if (native) return native.saveFile(defaultName, text);
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return { ok: true, path: defaultName };
}

export async function savePng(defaultName, dataUrl) {
  if (native) return native.savePng(defaultName, dataUrl);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { ok: true };
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    input.onchange = () => { resolve(input.files[0] || null); input.remove(); };
    document.body.appendChild(input);
    input.click();
  });
}

export async function openText() {
  if (native) return native.openFile();
  const f = await pickFile('.json,.smspace,application/json');
  if (!f) return null;
  return { name: f.name, text: await f.text() };
}
