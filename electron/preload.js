const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('signallockIPC', {
  sendInput: (input) => ipcRenderer.send('sim:input', input),
  setLane: (lane) => ipcRenderer.send('sim:lane', lane),
  setPlatform: (p) => ipcRenderer.send('sim:platform', p),
  openDoors: () => ipcRenderer.send('sim:openDoors'),
  exitPlatform: () => ipcRenderer.send('sim:exitPlatform'),
  ackRed: () => ipcRenderer.send('sim:ackRed'),
  awardHorn: () => ipcRenderer.send('sim:awardHorn'),
  setWeather: (weather) => ipcRenderer.send('sim:weather', weather),
  setDifficulty: (diff) => ipcRenderer.send('sim:difficulty', diff),
  triggerIncident: (incident) => ipcRenderer.send('sim:incident', incident),
  setPaused: (paused) => ipcRenderer.send('sim:pause', paused),
  resetSimulation: () => ipcRenderer.send('sim:reset'),
  requestReplayBuffer: () => ipcRenderer.invoke('sim:getReplay'),
  onTelemetry: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('sim:telemetry', listener);
    return () => ipcRenderer.removeListener('sim:telemetry', listener);
  },
  onSpad: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('sim:spad', listener);
    return () => ipcRenderer.removeListener('sim:spad', listener);
  },
});
