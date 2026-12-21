import React, { useState, useEffect, useRef } from 'react';
import { useSimulation } from './hooks/useSimulation';
import DrivingViewport from './components/DrivingViewport';
import BrakingCurveCanvas from './components/BrakingCurveCanvas';
import CabHUD from './components/CabHUD';
import CabControlDesk from './components/CabControlDesk';
import { soundEngine } from './utils/soundEngine';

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

  const [headlightOn, setHeadlightOn] = useState(true);
  const [hornActive, setHornActive] = useState(false);
  const prevSpadCount = useRef(0);

  const spadCount = telemetry?.spadEvents?.length || 0;
  const latestSpad = spadCount > 0 ? telemetry.spadEvents[spadCount - 1] : null;

  useEffect(() => {
    if (spadCount > prevSpadCount.current) {
      soundEngine.playSpadAlarm();
    }
    prevSpadCount.current = spadCount;
  }, [spadCount]);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <h1>SignalLock — Alaska Corridor</h1>
          <span className="badge">{isElectron ? 'ELECTRON 60Hz WORKER' : 'BROWSER 60Hz SIM'}</span>
          <span className="badge">
            POS: {telemetry ? `${(telemetry.train.positionM / 1000).toFixed(2)} / 4.80 km` : '0.08 km'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <span className="badge">
            ELAPSED: {telemetry ? `${telemetry.train.elapsedS.toFixed(1)}s` : '0.0s'}
          </span>
          <span className="badge">SPADs: {spadCount}</span>
        </div>
      </header>

      {latestSpad && (
        <div className="spad-banner">
          <span>
            SPAD DETECTED at {latestSpad.signalId} ({Math.round(latestSpad.speedMs * 3.6)} km/h) —{' '}
            {latestSpad.reason}
          </span>
          <button type="button" className="btn" onClick={reset}>
            Reset Consist
          </button>
        </div>
      )}

      <DrivingViewport
        telemetry={telemetry}
        headlightOn={headlightOn}
        hornActive={hornActive}
      />

      <CabControlDesk
        input={input}
        weather={weather}
        incidents={incidents}
        paused={paused}
        headlightOn={headlightOn}
        hornActive={hornActive}
        onToggleHeadlight={() => setHeadlightOn((v) => !v)}
        onHornChange={setHornActive}
        onInputChange={updateInput}
        onWeatherChange={setWeather}
        onToggleIncident={toggleIncident}
        onTogglePause={togglePause}
        onReset={reset}
      />

      <div className="main-grid">
        <CabHUD telemetry={telemetry} />
        <BrakingCurveCanvas telemetry={telemetry} />
      </div>
    </div>
  );
}
