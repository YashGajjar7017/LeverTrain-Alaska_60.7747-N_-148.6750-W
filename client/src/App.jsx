import React, { useState, useEffect, useRef } from 'react';
import { WEATHER_CONDITIONS, DEFAULT_TRAIN_SPEC } from '@signallock/shared';
import { useSimulation } from './hooks/useSimulation';
import TopDownGameCanvas from './components/TopDownGameCanvas';
import { soundEngine } from './utils/soundEngine';

export default function App() {
  const {
    telemetry,
    input,
    weather,
    updateInput,
    setWeather,
    reset,
  } = useSimulation();

  const [activeLane, setActiveLane] = useState(0); // -1 Left, 0 Center, +1 Right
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

  // Arrow key driving:
  // ArrowUp: Accelerate (release brakes + notch up)
  // ArrowDown: Slow down (cut throttle + apply brakes)
  // ArrowLeft / ArrowRight: Switch to Left / Center / Right track
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        e.preventDefault();
        if (input.brakeCommand > 0 || input.emergencyBrake) {
          updateInput({ brakeCommand: 0, emergencyBrake: false });
        } else {
          const next = Math.min(8, input.throttleNotch + 1);
          if (next !== input.throttleNotch) soundEngine.playNotchClick(380 + next * 25);
          updateInput({ throttleNotch: next, emergencyBrake: false });
        }
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        soundEngine.playNotchClick(300);
        updateInput({
          throttleNotch: 0,
          brakeCommand: Math.min(1, Number((input.brakeCommand + 0.2).toFixed(2))),
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        soundEngine.playNotchClick(480);
        setActiveLane((l) => Math.max(-1, l - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        soundEngine.playNotchClick(480);
        setActiveLane((l) => Math.min(1, l + 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        updateInput({ emergencyBrake: !input.emergencyBrake, throttleNotch: 0 });
      } else if (e.key.toLowerCase() === 'x') {
        updateInput({ sandActive: !input.sandActive });
      } else if (e.key.toLowerCase() === 'l' && !e.repeat) {
        setHeadlightOn((v) => !v);
      } else if (e.key.toLowerCase() === 'h' && !e.repeat) {
        setHornActive(true);
        soundEngine.startHorn();
      }
    };

    const onKeyUp = (e) => {
      if (e.key.toLowerCase() === 'h') {
        setHornActive(false);
        soundEngine.stopHorn();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [input, updateInput]);

  const speedKmh = (telemetry?.train?.speedMs || 0) * 3.6;
  const fThrottle = telemetry?.forces?.fThrottle || 0;
  const engineLoadPct = Math.min(100, Math.round((fThrottle / DEFAULT_TRAIN_SPEC.maxTractiveEffortN) * 100));
  const brakePct = Math.round((telemetry?.train?.brakeCommand || 0) * 100);
  const nextSignal = telemetry?.nextSignal;
  const nextDistM = nextSignal ? Math.max(0, Math.round(nextSignal.positionM - telemetry.train.positionM)) : 0;
  const aspect = nextSignal?.aspect || 'RED';
  const laneLabel = activeLane === -1 ? 'LEFT TRACK' : activeLane === 1 ? 'RIGHT TRACK' : 'MAIN TRACK';

  return (
    <div className="game-viewport">
      <TopDownGameCanvas
        telemetry={telemetry}
        activeLane={activeLane}
        headlightOn={headlightOn}
        hornActive={hornActive}
      />

      {/* Top-Left: Weather & Reset */}
      <div className="hud-top-left">
        <span className="hud-title">SignalLock</span>
        <span className="hud-pill">{laneLabel}</span>
        {Object.values(WEATHER_CONDITIONS).map((w) => (
          <button
            key={w}
            type="button"
            className={`hud-pill ${weather === w ? 'active' : ''}`}
            onClick={() => setWeather(w)}
          >
            {w}
          </button>
        ))}
        <button type="button" className="hud-pill" onClick={reset}>
          RESET
        </button>
      </div>

      {/* Top-Right: Next Signal & Distance */}
      <div className="hud-top-right">
        <span className={`aspect-badge aspect-${aspect}`}>
          {nextSignal ? `${nextSignal.signalId}: ${aspect}` : 'TERMINUS'}
        </span>
        <span style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>
          NEXT SIGNAL: {nextDistM}m • POS {((telemetry?.train?.positionM || 0) / 1000).toFixed(2)}km
        </span>
      </div>

      {latestSpad && (
        <div className="spad-overlay">
          <span>SPAD! PASSED {latestSpad.signalId} AT RED</span>
          <button type="button" className="hud-pill" onClick={reset}>
            RESET
          </button>
        </div>
      )}

      {/* Bottom-Left: Key Controls */}
      <div className="hud-controls-hint">
        <div><strong>↑ / ↓</strong> Accelerate / Slow Down</div>
        <div><strong>← / →</strong> Left / Right Track • <strong>SPACE</strong> E-Stop</div>
        <div><strong>H</strong> Horn • <strong>L</strong> Light • <strong>X</strong> Sand</div>
      </div>

      {/* Bottom-Right: Speedometer & Engine Load */}
      <div className="hud-gauges">
        <div className="speed-dial">
          <div className="speed-number">{Math.round(speedKmh)}</div>
          <div className="speed-unit">KM/H</div>
        </div>

        <div className="load-bars">
          <div className="bar-group">
            <div className="bar-label">
              <span>ENGINE LOAD (N{input.throttleNotch})</span>
              <span>{engineLoadPct}%</span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${engineLoadPct}%`,
                  background: engineLoadPct > 85 ? '#f59e0b' : '#38bdf8',
                }}
              />
            </div>
          </div>

          <div className="bar-group">
            <div className="bar-label">
              <span>BRAKE</span>
              <span>{brakePct}%</span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${brakePct}%`,
                  background: '#ef4444',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
