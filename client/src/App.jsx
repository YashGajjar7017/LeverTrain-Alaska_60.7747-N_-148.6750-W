import React, { useState, useEffect, useRef } from 'react';
import { ASPECTS, WEATHER_CONDITIONS, DEFAULT_TRAIN_SPEC, VERTICAL_SLICE_CORRIDOR } from '@signallock/shared';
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
    acknowledgeRedSignal,
    setWeather,
    reset,
  } = useSimulation();

  const [viewMode, setViewMode] = useState('TOP');
  const [headlightOn, setHeadlightOn] = useState(true);
  const [hornActive, setHornActive] = useState(false);
  const [lookAngleRad, setLookAngleRad] = useState(0);
  const prevSpadCount = useRef(0);
  const prevAspect = useRef(null);
  const prevDerailed = useRef(false);
  const prevCrossing = useRef(false);
  const prevOvertakeStage = useRef(null);
  const lastThrottleStepMs = useRef(0);

  const spadCount = telemetry?.spadEvents?.length || 0;
  const currentAspect = telemetry?.nextSignal?.aspect;
  const derailed = Boolean(telemetry?.derailed);
  const missionFailed = Boolean(telemetry?.missionFailed);
  const redSignalAlert = telemetry?.redSignalAlert;
  const overspeedAlert = telemetry?.overspeedAlert;
  const crossingIncident = telemetry?.crossingIncident;
  const priorityOvertake = telemetry?.priorityOvertake;

  useEffect(() => {
    if (spadCount > prevSpadCount.current) soundEngine.playSpadAlarm();
    prevSpadCount.current = spadCount;
  }, [spadCount]);

  useEffect(() => {
    if (derailed && !prevDerailed.current) soundEngine.playCrash();
    prevDerailed.current = derailed;
  }, [derailed]);

  useEffect(() => {
    const active = Boolean(crossingIncident?.active);
    if (active && !prevCrossing.current) soundEngine.playWalkieTalkie();
    prevCrossing.current = active;
  }, [crossingIncident?.active]);

  useEffect(() => {
    const stage = priorityOvertake?.stage;
    if (stage === 'COUNTDOWN' && prevOvertakeStage.current !== 'COUNTDOWN') {
      soundEngine.playPassingExpressBlast();
    }
    prevOvertakeStage.current = stage;
  }, [priorityOvertake?.stage]);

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

  // Progressive Hold-to-Power (ArrowUp), Normal Brake (ArrowDown), Emergency Brake (Space/B), Pantograph (P)
  useEffect(() => {
    const onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      if (k === 'r') {
        reset();
        return;
      }
      if (k === 'v' && !e.repeat) {
        setViewMode((m) => (m === 'TOP' ? 'SIDE' : 'TOP'));
        return;
      }
      if (k === 'p' && !e.repeat) {
        soundEngine.playNotchClick(560);
        updateInput({ pantographUp: !input.pantographUp });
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
      if (k === 'b' && !e.repeat) {
        const nextE = !input.emergencyBrake;
        soundEngine.playBrakeHiss();
        updateInput({ throttleNotch: 0, emergencyBrake: nextE });
        return;
      }
      if (['1', '2', '3', '4'].includes(k)) {
        soundEngine.playNotchClick(520);
        setPlatformChoice(Number(k));
        return;
      }
      if (telemetry?.driverOnPlatform) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setLookAngleRad((a) => Math.max(-Math.PI / 2, a - 0.22));
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setLookAngleRad((a) => Math.min(Math.PI / 2, a + 0.22));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          exitPlatformAndDepart();
          updateInput({ throttleNotch: 2, brakeCommand: 0, emergencyBrake: false });
          return;
        }
      }

      if (e.key === 'ArrowUp' || k === 'w') {
        e.preventDefault();
        const now = performance.now();
        // Ramp power notch progressively while key is held
        if (!e.repeat || now - lastThrottleStepMs.current > 120) {
          lastThrottleStepMs.current = now;
          const next = Math.min(8, input.throttleNotch + 1);
          if (next !== input.throttleNotch) soundEngine.playNotchClick(380 + next * 25);
          updateInput({ throttleNotch: next, brakeCommand: 0, emergencyBrake: false });
        }
      } else if (e.key === 'ArrowDown' || k === 's') {
        e.preventDefault();
        if (!e.repeat) soundEngine.playBrakeHiss();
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
        const nextE = !input.emergencyBrake;
        updateInput({ emergencyBrake: nextE, throttleNotch: 0 });
      } else if (k === 'x') {
        updateInput({ sandActive: !input.sandActive });
      } else if (k === 'l' && !e.repeat) {
        setHeadlightOn((v) => !v);
      } else if (k === 'h' && !e.repeat) {
        setHornActive(true);
        soundEngine.startHorn();
      } else if (k === 'g' && !e.repeat) {
        setHornActive(true);
        soundEngine.startSecondHorn();
      }
    };

    const onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      if (e.key === 'ArrowUp' || k === 'w') {
        updateInput({ throttleNotch: 0 });
      } else if (k === 'h') {
        setHornActive(false);
        soundEngine.stopHorn();
      } else if (k === 'g') {
        setHornActive(false);
        soundEngine.stopSecondHorn();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [input, telemetry?.driverOnPlatform, updateInput, armLaneSwitch, setPlatformChoice, openStationDoors, exitPlatformAndDepart, reset]);

  const speedKmh = (telemetry?.train?.speedMs || 0) * 3.6;
  const maxEffort = input.pantographUp
    ? DEFAULT_TRAIN_SPEC.maxTractiveEffortN * 1.25
    : DEFAULT_TRAIN_SPEC.maxTractiveEffortN;
  const fThrottle = telemetry?.forces?.fThrottle || 0;
  const engineLoadPct = Math.min(100, Math.round((fThrottle / maxEffort) * 100));
  const normalBrakePct = Math.round((input.brakeCommand || 0) * 100);
  const emergencyActive = Boolean(input.emergencyBrake || redSignalAlert);

  const nextSignal = telemetry?.nextSignal;
  const nextDistM = nextSignal ? Math.max(0, Math.round(nextSignal.positionM - telemetry.train.positionM)) : 0;
  const aspect = nextSignal?.aspect || 'RED';
  const playerLane = telemetry?.playerLane ?? 0;
  const platformChoice = telemetry?.platformChoice ?? 1;
  const armedLane = telemetry?.armedLane;
  const laneLabel = playerLane === 0 ? 'LEFT (UP)' : 'RIGHT (DOWN)';
  const opposingDistM = telemetry?.nearestOpposingM;
  const stationStop = telemetry?.stationStop;
  const nextStation = telemetry?.nextStation;
  const driverOnPlatform = Boolean(telemetry?.driverOnPlatform);
  const timeLeftS = telemetry?.stationTimeRemainingS ?? 65;

  const isRed = aspect === ASPECTS.RED || Boolean(redSignalAlert);
  const isYellow = aspect === ASPECTS.YELLOW || aspect === ASPECTS.DOUBLE_YELLOW;
  const isGreen = aspect === ASPECTS.GREEN && !redSignalAlert;

  const posM = telemetry?.train?.positionM || 0;
  const progressPct = Math.min(100, Math.max(0, (posM / VERTICAL_SLICE_CORRIDOR.totalLengthM) * 100));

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

      {/* Top-Left: Track, Electric/Diesel Mode, View Toggle, Weather & Restart */}
      <div className="hud-top-left">
        <span className="hud-title">SignalLock</span>
        <span className="hud-pill">{laneLabel}</span>
        <button
          type="button"
          className={`hud-pill ${input.pantographUp ? 'active' : ''}`}
          onClick={() => updateInput({ pantographUp: !input.pantographUp })}
        >
          {input.pantographUp ? 'ELECTRIC +25% (P)' : 'DIESEL (P)'}
        </button>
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
        <button type="button" className="hud-pill" onClick={reset}>
          RESTART (R)
        </button>
      </div>

      {/* Top-Right: Platform Code, Signal, Timer */}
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
          SIGNAL: {nextDistM}m • POS {(posM / 1000).toFixed(2)}km
        </span>
        {nextStation && (
          <span style={{ fontSize: '0.78rem', color: isRed ? '#fde047' : timeLeftS <= 15 ? '#fca5a5' : '#7dd3fc' }}>
            NEXT STN: {nextStation.name} ({(nextStation.distanceM / 1000).toFixed(2)} km) •{' '}
            {isRed ? 'TIMER PAUSED (RED)' : `TIME: ${timeLeftS}s`}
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
                ? 'PRESS (E) TO STEP DOWN'
                : `${stationStop.stationName}: STOP IN YELLOW BOX`}
            </span>
            {stationStop.stopped && !stationStop.completed && (
              <button type="button" className="hud-pill active" onClick={openStationDoors}>
                STEP DOWN (E)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right-Side Signal Repeater Tower */}
      <div className="signal-tower">
        <div className={`signal-lamp red ${isRed ? 'lit' : ''}`} />
        <div className={`signal-lamp yellow ${isYellow && !isRed ? 'lit' : ''}`} />
        <div className={`signal-lamp green ${isGreen ? 'lit' : ''}`} />
        <div className="signal-tower-label">
          {redSignalAlert ? 'SKIPPED RED!' : aspect}
        </div>
      </div>

      {/* Google-Maps-style 3-Sign Priority Express Overtake Prompt */}
      {!derailed && !missionFailed && priorityOvertake?.active && (
        <div className="overtake-banner">
          {priorityOvertake.stage === 'PROMPT' ? (
            <>
              <span style={{ color: '#fde047', fontWeight: 700 }}>
                EXPRESS APPROACHING BEHIND — SHIFT TO SIDING & STOP (0 KM/H):
              </span>
              <button
                type="button"
                className="hud-pill blink-left"
                onClick={() => armLaneSwitch(0)}
              >
                ◄ LEFT SIDING (←)
              </button>
              <span className="hud-pill">▲ MAIN (BLOCKED)</span>
              <span className="hud-pill">► RIGHT (OPPOSING)</span>
            </>
          ) : (
            <span style={{ color: '#38bdf8', fontWeight: 700 }}>
              EXPRESS PASSING ON MAINLINE — HOLD IN SIDING: {Math.ceil(priorityOvertake.countdownS)}s
            </span>
          )}
        </div>
      )}

      {/* Walkie-Talkie Crossing Gate Failure Alert */}
      {!derailed && !missionFailed && crossingIncident?.active && (
        <div className="spad-overlay" style={{ top: '120px', background: 'rgba(217, 119, 6, 0.94)' }}>
          <span>
            📻 WALKIE-TALKIE: {crossingIncident.crossingId} GATE MALFUNCTION! OBSTACLE ON TRACK — STOP BEFORE 1750m!
          </span>
        </div>
      )}

      {/* Backend ATP Overspeed Intervention Alert */}
      {!derailed && !missionFailed && !redSignalAlert && overspeedAlert && (
        <div className="spad-overlay" style={{ top: '120px', background: 'rgba(220, 38, 38, 0.9)' }}>
          <span>
            ⚠ ATP OVERSPEED ({overspeedAlert.speedKmh} &gt; {overspeedAlert.limitKmh} KM/H) — AUTO-BRAKING (STOP DIST: {overspeedAlert.stoppingDistM}m)
          </span>
        </div>
      )}

      {/* Rail Collision Avoidance System Popup (Stops train without restarting game!) */}
      {!derailed && !missionFailed && redSignalAlert && (
        <div className="spad-overlay">
          <span>
            ⚠ RAIL COLLISION SYSTEM STOPPED TRAIN AT {redSignalAlert.signalId} (RED SIGNAL) — WAIT OR CONTINUE
          </span>
          {(telemetry?.train?.speedMs || 0) < 0.3 && (
            <button type="button" className="hud-pill active" onClick={acknowledgeRedSignal}>
              CONTINUE
            </button>
          )}
        </div>
      )}

      {derailed && (
        <div className="spad-overlay">
          <span>COLLISION & DERAILED! {telemetry.collisionInfo?.withId}</span>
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

      {/* Bottom-Left: Key Controls */}
      <div className="hud-controls-hint">
        <div><strong>↑ (HOLD)</strong> Ramp Power • <strong>↓</strong> Normal Brake • <strong>SPACE/B</strong> E-Brake</div>
        <div><strong>P</strong> Pantograph (+25%) • <strong>1–4</strong> Platform • <strong>E</strong> Step Down</div>
        <div><strong>← / →</strong> Crossover • <strong>V</strong> View • <strong>H / G</strong> Horns • <strong>R</strong> Restart</div>
      </div>

      {/* Bottom-Center: Corridor Mini-Map */}
      <div className="hud-minimap">
        <div className="bar-label">
          <span>CORRIDOR MAP (0.0 – 5.0 KM)</span>
          <span>{(posM / 1000).toFixed(2)} km</span>
        </div>
        <div className="minimap-track">
          {VERTICAL_SLICE_CORRIDOR.stations.map((stn) => (
            <div
              key={stn.id}
              className="minimap-stn"
              title={stn.name}
              style={{ left: `${(stn.startM / VERTICAL_SLICE_CORRIDOR.totalLengthM) * 100}%` }}
            />
          ))}
          <div className="minimap-dot" style={{ left: `${progressPct}%` }} />
        </div>
      </div>

      {/* Bottom-Right: Speedometer, Progressive Power, Normal Brake & Emergency Brake */}
      <div className="hud-gauges">
        <div className="speed-dial">
          <div className="speed-number">{Math.round(speedKmh)}</div>
          <div className="speed-unit">KM/H</div>
        </div>

        <div className="load-bars">
          <div className="bar-group">
            <div className="bar-label">
              <span>POWER (N{input.throttleNotch}/8)</span>
              <span>{engineLoadPct}%</span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${engineLoadPct}%`,
                  background: input.pantographUp ? '#22c55e' : '#38bdf8',
                }}
              />
            </div>
          </div>

          <div className="bar-group">
            <div className="bar-label">
              <span>NORMAL BRAKE</span>
              <span>{normalBrakePct}%</span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: `${normalBrakePct}%`, background: '#f59e0b' }}
              />
            </div>
          </div>

          <div className="bar-group">
            <div className="bar-label">
              <span>EMERGENCY BRAKE</span>
              <span>{emergencyActive ? 'ENGAGED' : 'OFF'}</span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: emergencyActive ? '100%' : '0%', background: '#ef4444' }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
