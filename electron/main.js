const path = require('path');
const { Worker } = require('worker_threads');
const { app, BrowserWindow, ipcMain } = require('electron');

let mainWindow = null;
let physicsWorker = null;
let pendingReplayResolve = null;

function createPhysicsWorker() {
  physicsWorker = new Worker(path.join(__dirname, 'physicsWorker.js'));
  physicsWorker.on('message', (msg) => {
    if (msg.type === 'telemetry' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sim:telemetry', msg.payload);
    } else if (msg.type === 'spad' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sim:spad', msg.payload);
    } else if (msg.type === 'replay' && pendingReplayResolve) {
      pendingReplayResolve(msg.payload);
      pendingReplayResolve = null;
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 800,
    minHeight: 540,
    backgroundColor: '#070b14',
    title: 'SignalLock — Top-Down Train Simulator',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.maximize();

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  if (process.env.NODE_ENV === 'development' || process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../client/dist/index.html'));
  }
}

app.whenReady().then(() => {
  createPhysicsWorker();
  createWindow();

  ipcMain.on('sim:input', (_e, payload) => physicsWorker?.postMessage({ type: 'input', payload }));
  ipcMain.on('sim:lane', (_e, payload) => physicsWorker?.postMessage({ type: 'lane', payload }));
  ipcMain.on('sim:platform', (_e, payload) => physicsWorker?.postMessage({ type: 'platform', payload }));
  ipcMain.on('sim:openDoors', () => physicsWorker?.postMessage({ type: 'openDoors' }));
  ipcMain.on('sim:exitPlatform', () => physicsWorker?.postMessage({ type: 'exitPlatform' }));
  ipcMain.on('sim:ackRed', () => physicsWorker?.postMessage({ type: 'ackRed' }));
  ipcMain.on('sim:awardHorn', () => physicsWorker?.postMessage({ type: 'awardHorn' }));
  ipcMain.on('sim:weather', (_e, payload) => physicsWorker?.postMessage({ type: 'weather', payload }));
  ipcMain.on('sim:difficulty', (_e, payload) => physicsWorker?.postMessage({ type: 'difficulty', payload }));
  ipcMain.on('sim:incident', (_e, payload) => physicsWorker?.postMessage({ type: 'incident', payload }));
  ipcMain.on('sim:pause', (_e, payload) => physicsWorker?.postMessage({ type: 'pause', payload }));
  ipcMain.on('sim:reset', () => physicsWorker?.postMessage({ type: 'reset' }));

  ipcMain.handle('sim:getReplay', () => new Promise((resolve) => {
    pendingReplayResolve = resolve;
    physicsWorker?.postMessage({ type: 'getReplay' });
  }));
});

app.on('window-all-closed', () => {
  physicsWorker?.terminate();
  if (process.platform !== 'darwin') app.quit();
});
