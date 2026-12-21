import React from 'react';
import { useSimulation } from './hooks/useSimulation';
import TrackCanvas from './components/TrackCanvas';
import BrakingCurveCanvas from './components/BrakingCurveCanvas';
import CabHUD from './components/CabHUD';
import ControlDesk from './components/ControlDesk';

export default function App() {
  const {
    telemetry,
    input,
    weather,
    incidents,
    paused,
    isElectron,
    updateInput,
    setWeather,
    toggleIncident,
    togglePause,
    reset,
  } = useSimulation();

  const latestSpad = telemetry?.spadEvents?.[telemetry.spadEvents.length - 1];

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <h1>SignalLock</h1>
          <span className="badge">{isElectron ? 'ELECTRON 60Hz WORKER' : 'BROWSER 60Hz SIM'}</span>
          <span className="badge">4-ASPECT ATP</span>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <span className="badge">
            ELAPSED: {telemetry ? `${telemetry.train.elapsedS.toFixed(1)}s` : '0.0s'}
          </span>
          <span className="badge">
            SPADs: {telemetry?.spadEvents?.length || 0}
          </span>
        </div>
      </header>

      {latestSpad && (
        <div className="spad-banner">
          <span>
            SPAD DETECTED at {latestSpad.signalId} ({Math.round(latestSpad.speedMs * 3.6)} km/h) —
            Reason: {latestSpad.reason}
          </span>
          <button type="button" className="btn" onClick={reset}>
            Reset Consist
          </button>
        </div>
      )}

      <TrackCanvas telemetry={telemetry} />

      <div className="main-grid">
        <CabHUD telemetry={telemetry} />
        <BrakingCurveCanvas telemetry={telemetry} />
      </div>

      <ControlDesk
        input={input}
        weather={weather}
        incidents={incidents}
        paused={paused}
        onInputChange={updateInput}
        onWeatherChange={setWeather}
        onToggleIncident={toggleIncident}
        onTogglePause={togglePause}
        onReset={reset}
      />
    </div>
  );
}
