import React, { useState, useEffect, useRef } from 'react';
import { ASPECTS, WEATHER_CONDITIONS, DEFAULT_TRAIN_SPEC } from '@signallock/shared';
import { useSimulation } from './hooks/useSimulation';
import TopDownGameCanvas from './components/TopDownGameCanvas';
import SideDrivingCanvas from './components/SideDrivingCanvas';
import StationPlatformView from './components/StationPlatformView';
import { soundEngine } from './utils/soundEngine';

export default function App() {
  const {
    telemetry,
    input,
    weather,
    updateInput,
    armLaneSwitch,
    setPlatformChoice,
    openStationDoors,
    exitPlatformAndDepart,
    setWeather,
    reset,
  } = useSimulation();

  const [viewMode, setViewMode] = useState('TOP'); // 'TOP' | 'SIDE'
  const [headlightOn, setHeadlightOn] = useState(true);
  const [hornActive, setHornActive] = useState(false);
  const [handbrakeOn, setHandbrakeOn] = useState(false);
  const [lookAngleRad, setLookAngleRad] = useState(0); // Full 360° look angle on platform
  const prevSpadCount = useRef(0);
  const prevAspect = useRef(null);
  const prevDerailed = useRef(false);

  const spadCount = telemetry?.spadEvents?.length || 0;
  const currentAspect = telemetry?.nextSignal?.aspect;
  const derailed = Boolean(telemetry?.derailed);
  const missionFailed = Boolean(telemetry?.missionFailed);
  const redSignalAlert = telemetry?.redSignalAlert;

  useEffect(() => {
    if (spadCount > prevSpadCount.current) soundEngine.playSpadAlarm();
    prevSpadCount.current = spadCount;
  }, [spadCount]);

  useEffect(() => {
    if (derailed && !prevDerailed.current) soundEngine.playCrash();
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

  // Hold ArrowUp to accelerate; release ArrowUp to coast/decelerate; B = Quick Handbrake
  useEffect(() => {
    const onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      if (k === 'r') {
        setHandbrakeOn(false);
        reset();
        return;
      }
      if (k === 'v' && !e.repeat) {
        setViewMode((m) => (m === 'TOP' ? 'SIDE' : 'TOP'));
        return;
      }
      if (k === 'e' && !e.repeat) {
        if (telemetry?.driverOnPlatform) {
          exitPlatformAndDepart();
        } else {
          setLookAngleRad(0);
          openStationDoors();
        }
        return;
      }
      if (telemetry?.driverOnPlatform) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setLookAngleRad((a) => a - 0.25);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setLookAngleRad((a) => a + 0.25);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          exitPlatformAndDepart();
          setHandbrakeOn(false);
          updateInput({ throttleNotch: 8, brakeCommand: 0, emergencyBrake: false });
          return;
        }
      }
      if (k === 'b' && !e.repeat) {
        const nextHb = !handbrakeOn;
        setHandbrakeOn(nextHb);
        soundEngine.playBrakeHiss();
        updateInput({
          throttleNotch: 0,
          brakeCommand: nextHb ? 1 : 0,
          emergencyBrake: nextHb,
        });
        return;
      }
      if (['1', '2', '3', '4'].includes(k)) {
        soundEngine.playNotchClick(520);
        setPlatformChoice(Number(k));
        return;
      }
      if (e.key === 'ArrowUp' || k === 'w') {
        e.preventDefault();
        if (!e.repeat) soundEngine.playNotchClick(480);
        setHandbrakeOn(false);
        updateInput({ throttleNotch: 8, brakeCommand: 0, emergencyBrake: false });
      } else if (e.key === 'ArrowDown' || k === 's') {
        e.preventDefault();
        if (!e.repeat) soundEngine.playBrakeHiss();
        updateInput({
          throttleNotch: 0,
          brakeCommand: Math.min(1, Number((input.brakeCommand + 0.25).toFixed(2))),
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
        const nextE = !input.emergencyBrake;
        setHandbrakeOn(nextE);
        updateInput({ emergencyBrake: nextE, brakeCommand: nextE ? 1 : 0, throttleNotch: 0 });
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
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowUp' || k === 'w') {
        // Release ArrowUp -> cut throttle so train naturally decreases speed
        updateInput({ throttleNotch: 0 });
      } else if (k === 'h') {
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
  }, [input, handbrakeOn, telemetry?.driverOnPlatform, updateInput, armLaneSwitch, setPlatformChoice, openStationDoors, exitPlatformAndDepart, reset]);

  const speedKmh = (telemetry?.train?.speedMs || 0) * 3.6;
  const fThrottle = telemetry?.forces?.fThrottle || 0;
  const engineLoadPct = Math.min(100, Math.round((fThrottle / DEFAULT_TRAIN_SPEC.maxTractiveEffortN) * 100));
  const brakePct = Math.round((telemetry?.train?.brakeCommand || 0) * 100);
  const nextSignal = telemetry?.nextSignal;
  const nextDistM = nextSignal ? Math.max(0, Math.round(nextSignal.positionM - telemetry.train.positionM)) : 0;
  const aspect = nextSignal?.aspect || 'RED';
  const playerLane = telemetry?.playerLane ?? 0;
  const platformChoice = telemetry?.platformChoice ?? 1;
  const armedLane = telemetry?.armedLane;
  const laneLabel = playerLane === 0 ? 'LEFT (UP)' : 'RIGHT (DOWN)';
  const aheadDistM = telemetry?.nearestTrainAheadM;
  const opposingDistM = telemetry?.nearestOpposingM;
  const stationStop = telemetry?.stationStop;
  const nextStation = telemetry?.nextStation;
  const driverOnPlatform = Boolean(telemetry?.driverOnPlatform);
  const timeLeftS = telemetry?.stationTimeRemainingS ?? 95;

  const isRed = aspect === ASPECTS.RED || Boolean(redSignalAlert);
  const isYellow = aspect === ASPECTS.YELLOW || aspect === ASPECTS.DOUBLE_YELLOW;
  const isGreen = aspect === ASPECTS.GREEN && !redSignalAlert;

  return (
    <div className="game-viewport">
      {driverOnPlatform ? (
        <StationPlatformView
          telemetry={telemetry}
          lookAngleRad={lookAngleRad}
          onAngleChange={setLookAngleRad}
        />
      ) : viewMode === 'TOP' ? (
        <TopDownGameCanvas
          telemetry={telemetry}
          headlightOn={headlightOn}
          hornActive={hornActive}
        />
      ) : (
        <SideDrivingCanvas
          telemetry={telemetry}
          headlightOn={headlightOn}
          hornActive={hornActive}
        />
      )}

      {/* Top-Left: Track, View Toggle, Weather & Restart */}
      <div className="hud-top-left">
        <span className="hud-title">SignalLock</span>
        <span className="hud-pill">{laneLabel}</span>
        <button
          type="button"
          className="hud-pill active"
          onClick={() => setViewMode((m) => (m === 'TOP' ? 'SIDE' : 'TOP'))}
        >
          VIEW: {viewMode} (V)
        </button>
        {armedLane !== null && armedLane !== undefined && (
          <span className="hud-pill active">
            SWITCH ARMED → {armedLane === 0 ? 'LEFT' : 'RIGHT'}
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
        <button
          type="button"
          className="hud-pill"
          onClick={() => {
            setHandbrakeOn(false);
            reset();
          }}
        >
          RESTART (R)
        </button>
      </div>

      {/* Top-Right: Platform Routing Code, Signal, Train Ahead */}
      <div className="hud-top-right">
        {nextStation && nextStation.approaching && (
          <div className="platform-code-box">
            PLATFORM CODE: P{nextStation.assignedPlatform} • SELECTED: P{platformChoice} (KEYS 1-4)
          </div>
        )}
        <span className={`aspect-badge aspect-${aspect}`}>
          {nextSignal ? `${nextSignal.signalId}: ${aspect}` : 'TERMINUS'}
        </span>
        <span style={{ fontSize: '0.78rem', color: '#cbd5e1' }}>
          SIGNAL: {nextDistM}m • POS {((telemetry?.train?.positionM || 0) / 1000).toFixed(2)}km
        </span>
        {nextStation && (
          <span style={{ fontSize: '0.78rem', color: isRed ? '#fde047' : timeLeftS <= 15 ? '#fca5a5' : '#7dd3fc' }}>
            NEXT STN: {nextStation.name} ({(nextStation.distanceM / 1000).toFixed(2)} km) •{' '}
            {isRed ? 'TIMER PAUSED (RED)' : `TIME: ${timeLeftS}s`}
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

      {/* Right-Side Signal Repeater Tower (Red / Yellow / Green + Skip Violation) */}
      <div className="signal-tower">
        <div className={`signal-lamp red ${isRed ? 'lit' : ''}`} />
        <div className={`signal-lamp yellow ${isYellow && !isRed ? 'lit' : ''}`} />
        <div className={`signal-lamp green ${isGreen ? 'lit' : ''}`} />
        <div className="signal-tower-label">
          {redSignalAlert ? 'SKIPPED RED!' : aspect}
        </div>
      </div>

      {/* Big Red Alerts */}
      {derailed && (
        <div className="spad-overlay">
          <span>
            COLLISION & DERAILED! {telemetry.collisionInfo?.withId}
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
        <div><strong>↑ (HOLD)</strong> Accelerate / Release to Slow • <strong>B</strong> Handbrake</div>
        <div><strong>1–4</strong> Platform Track • <strong>← / →</strong> Crossover • <strong>E</strong> Doors</div>
        <div><strong>V</strong> Switch View • <strong>H</strong> Horn • <strong>R</strong> Restart</div>
      </div>

      {/* Bottom-Right: Speedometer, Engine Load & Handbrake */}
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
              <span>{handbrakeOn ? 'HANDBRAKE LOCKED' : 'BRAKE'}</span>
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
