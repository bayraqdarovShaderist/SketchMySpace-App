// Electron shell for Sketch my Space. Loads the same single-file build as the web version.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let win;
// Let WebGL fall back to software rendering on PCs without a usable GPU
// (only local, bundled content is ever loaded in this window).
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
// Optional step log for automated launch checks (SMS_SMOKE_LOG=<file>).
const smokeLog = (msg) => {
  if (!process.env.SMS_SMOKE_LOG) return;
  try { fs.appendFileSync(process.env.SMS_SMOKE_LOG, `${new Date().toISOString()} ${msg}\n`); } catch { /* ignore */ }
};
smokeLog('main: start ' + process.versions.electron);
process.on('uncaughtException', (e) => smokeLog('main: uncaught ' + (e && e.stack)));

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'Sketch my Space',
    backgroundColor: '#f7f3ee',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  smokeLog('main: window created');
  win.loadFile(path.join(__dirname, '..', 'dist-app', 'index.html'));
  win.webContents.on('did-finish-load', () => smokeLog('main: page loaded'));
  win.webContents.on('render-process-gone', (_e, d) => smokeLog('main: renderer gone ' + JSON.stringify(d)));
  app.on('child-process-gone', (_e, d) => smokeLog('main: child gone ' + JSON.stringify(d)));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env.SMS_SMOKE_TEST) {
    // used by the build check: report that the page rendered, then quit
    win.webContents.on('console-message', (e) => smokeLog('[renderer] ' + (e.message || '')));
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const ok = await win.webContents.executeJavaScript(`(async () => {
          const ready = window.__smsReady === true && document.querySelectorAll("canvas").length > 0;
          await window.app.save();
          const menu = await window.app.showMenu();
          const saved = document.querySelectorAll('.proj-card').length > 0;
          return ready && saved;
        })()`);
        const img = await win.webContents.capturePage();
        if (process.env.SMS_SMOKE_SHOT) fs.writeFileSync(process.env.SMS_SMOKE_SHOT, img.toPNG());
        console.log('SMOKE_RESULT ' + (ok ? 'OK' : 'FAIL'));
        smokeLog('SMOKE_RESULT ' + (ok ? 'OK' : 'FAIL'));
        app.quit();
      }, Number(process.env.SMS_SMOKE_DELAY || 6000));
    });
  }
}

ipcMain.handle('save-file', async (_e, defaultName, text) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save project',
    defaultPath: defaultName,
    filters: [{ name: 'Sketch my Space project', extensions: ['smspace', 'json'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, text, 'utf8');
  return { ok: true, path: r.filePath };
});

ipcMain.handle('save-png', async (_e, defaultName, dataUrl) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save picture', defaultPath: defaultName, filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return { ok: true, path: r.filePath };
});

ipcMain.handle('open-file', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open project',
    properties: ['openFile'],
    filters: [{ name: 'Sketch my Space project', extensions: ['smspace', 'json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: path.basename(r.filePaths[0]), text: fs.readFileSync(r.filePaths[0], 'utf8') };
});

app.whenReady().then(() => { smokeLog('main: ready'); createWindow(); });
app.on('window-all-closed', () => app.quit());
