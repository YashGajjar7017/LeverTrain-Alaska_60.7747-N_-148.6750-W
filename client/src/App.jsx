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
    armLaneSwitch,
    openStationDoors,
    setWeather,
    reset,
  } = useSimulation();

  const [headlightOn, setHeadlightOn] = useState(true);
  const [hornActive, setHornActive] = useState(false);
  const prevSpadCount = useRef(0);
  const prevAspect = useRef(null);
  const prevDerailed = useRef(false);

  const spadCount = telemetry?.spadEvents?.length || 0;
  const currentAspect = telemetry?.nextSignal?.aspect;
  const derailed = Boolean(telemetry?.derailed);
  const missionFailed = Boolean(telemetry?.missionFailed);
  const redSignalAlert = telemetry?.redSignalAlert;

  useEffect(() => {
    if (spadCount > prevSpadCount.current) {
      soundEngine.playSpadAlarm();
    }
    prevSpadCount.current = spadCount;
  }, [spadCount]);

  useEffect(() => {
    if (derailed && !prevDerailed.current) {
      soundEngine.playCrash();
    }
    prevDerailed.current = derailed;
  }, [derailed]);

  useEffect(() => {
    if (telemetry?.train && !derailed && !missionFailed) {
      soundEngine.updateEngineSound(telemetry.train.speedMs, input.throttleNotch);
      soundEngine.updateRailClack(telemetry.train.positionM, telemetry.train.speedMs);
    }
  }, [telemetry?.train?.positionM, telemetry?.train?.speedMs, input.throttleNotch, derailed, missionFailed]);

  useEffect(() => {
    if (currentAspect && prevAspect.current && currentAspect !== prevAspect.current) {
      soundEngine.playSignalChime(currentAspect);
    }
    prevAspect.current = currentAspect;
  }, [currentAspect]);

  useEffect(() => {
    const onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      if (k === 'r') {
        reset();
        return;
      }
      if (k === 'e') {
        openStationDoors();
        return;
      }
      if (e.key === 'ArrowUp' || k === 'w') {
        e.preventDefault();
        if (input.brakeCommand > 0 || input.emergencyBrake) {
          updateInput({ brakeCommand: 0, emergencyBrake: false });
        } else {
          const next = Math.min(8, input.throttleNotch + 1);
          if (next !== input.throttleNotch) soundEngine.playNotchClick(380 + next * 25);
          updateInput({ throttleNotch: next, emergencyBrake: false });
        }
      } else if (e.key === 'ArrowDown' || k === 's') {
        e.preventDefault();
        soundEngine.playNotchClick(300);
        soundEngine.playBrakeHiss();
        updateInput({
          throttleNotch: 0,
          brakeCommand: Math.min(1, Number((input.brakeCommand + 0.2).toFixed(2))),
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        soundEngine.playNotchClick(480);
        armLaneSwitch(0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        soundEngine.playNotchClick(480);
        armLaneSwitch(1);
      } else if (e.key === ' ') {
        e.preventDefault();
        updateInput({ emergencyBrake: !input.emergencyBrake, throttleNotch: 0 });
      } else if (k === 'x') {
        updateInput({ sandActive: !input.sandActive });
      } else if (k === 'l' && !e.repeat) {
        setHeadlightOn((v) => !v);
      } else if (k === 'h' && !e.repeat) {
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
  }, [input, updateInput, armLaneSwitch, openStationDoors, reset]);

  const speedKmh = (telemetry?.train?.speedMs || 0) * 3.6;
  const fThrottle = telemetry?.forces?.fThrottle || 0;
  const engineLoadPct = Math.min(100, Math.round((fThrottle / DEFAULT_TRAIN_SPEC.maxTractiveEffortN) * 100));
  const brakePct = Math.round((telemetry?.train?.brakeCommand || 0) * 100);
  const nextSignal = telemetry?.nextSignal;
  const nextDistM = nextSignal ? Math.max(0, Math.round(nextSignal.positionM - telemetry.train.positionM)) : 0;
  const aspect = nextSignal?.aspect || 'RED';
  const playerLane = telemetry?.playerLane ?? 0;
  const armedLane = telemetry?.armedLane;
  const laneLabel = playerLane === 0 ? 'LEFT TRACK (UPBOUND)' : 'RIGHT TRACK (DOWNBOUND)';
  const aheadDistM = telemetry?.nearestTrainAheadM;
  const opposingDistM = telemetry?.nearestOpposingM;
  const stationStop = telemetry?.stationStop;
  const nextStation = telemetry?.nextStation;

  return (
    <div className="game-viewport">
      <TopDownGameCanvas
        telemetry={telemetry}
        headlightOn={headlightOn}
        hornActive={hornActive}
      />

      {/* Top-Left: Track, Armed Switch, Weather & Restart */}
      <div className="hud-top-left">
        <span className="hud-title">SignalLock</span>
        <span className="hud-pill">{laneLabel}</span>
        {armedLane !== null && armedLane !== undefined && (
          <span className="hud-pill active">
            SWITCH ARMED → {armedLane === 0 ? 'LEFT' : 'RIGHT'} (AT NEXT XOVER)
          </span>
        )}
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
          RESTART (R)
        </button>
      </div>

      {/* Top-Right: Next Signal, Train Ahead Distance (km), Next Station */}
      <div className="hud-top-right">
        <span className={`aspect-badge aspect-${aspect}`}>
          {nextSignal ? `${nextSignal.signalId}: ${aspect}` : 'TERMINUS'}
        </span>
        <span style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>
          SIGNAL: {nextDistM}m • POS {((telemetry?.train?.positionM || 0) / 1000).toFixed(2)}km
        </span>
        {nextStation && (
          <span style={{ fontSize: '0.78rem', color: '#7dd3fc' }}>
            NEXT STN: {nextStation.name} ({(nextStation.distanceM / 1000).toFixed(2)} km)
          </span>
        )}
        {aheadDistM !== null && aheadDistM !== undefined && (
          <span style={{ fontSize: '0.78rem', color: '#fde047' }}>
            TRAIN AHEAD: {(aheadDistM / 1000).toFixed(2)} km ({aheadDistM}m)
          </span>
        )}
        {opposingDistM !== null && opposingDistM !== undefined && (
          <span style={{ fontSize: '0.75rem', color: '#fca5a5' }}>
            OPPOSING (RIGHT): {(opposingDistM / 1000).toFixed(2)} km
          </span>
        )}
        {stationStop && (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            <span
              className="hud-pill active"
              style={{
                borderColor: stationStop.completed ? '#22c55e' : '#facc15',
                color: stationStop.completed ? '#86efac' : '#fde047',
              }}
            >
              {stationStop.doorsOpen
                ? 'DOORS OPEN — DROPPING PASSENGERS'
                : stationStop.completed
                ? `${stationStop.stationName}: COMPLETE`
                : stationStop.stopped
                ? 'PRESS (E) TO OPEN DOORS'
                : `${stationStop.stationName}: STOP IN YELLOW BOX`}
            </span>
            {stationStop.stopped && !stationStop.completed && (
              <button type="button" className="hud-pill active" onClick={openStationDoors}>
                OPEN DOORS (E)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Big Red Alerts: Collision, Mission Failed, or Red Signal Violation */}
      {derailed && (
        <div className="spad-overlay">
          <span>
            COLLISION & DERAILED! HIT {telemetry.collisionInfo?.withId} AT {telemetry.collisionInfo?.impactKmh} KM/H
          </span>
          <button type="button" className="hud-pill" onClick={reset}>
            RESTART
          </button>
        </div>
      )}

      {!derailed && missionFailed && (
        <div className="spad-overlay">
          <span>MISSION FAILED — {telemetry.missionFailReason}</span>
          <button type="button" className="hud-pill" onClick={reset}>
            RESTART
          </button>
        </div>
      )}

      {!derailed && !missionFailed && redSignalAlert && (
        <div className="spad-overlay">
          <span>
            ⚠ RED SIGNAL VIOLATION ({redSignalAlert.signalId}) — STOP THE TRAIN & WAIT FOR GREEN SIGNAL!
          </span>
        </div>
      )}

      {/* Bottom-Left: Key Controls */}
      <div className="hud-controls-hint">
        <div><strong>↑ / ↓</strong> Accelerate / Slow Down</div>
        <div><strong>← / →</strong> Arm Crossover • <strong>E</strong> Open Doors</div>
        <div><strong>H</strong> Horn • <strong>L</strong> Light • <strong>R</strong> Restart</div>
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
