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
    difficulty,
    paused,
    updateInput,
    armLaneSwitch,
    awardHornBeforeCrossing,
    setPlatformChoice,
    openStationDoors,
    exitPlatformAndDepart,
    acknowledgeRedSignal,
    setWeather,
    setDifficulty,
    togglePause,
    reset,
  } = useSimulation();

  const [viewMode, setViewMode] = useState('TOP');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [headlightOn, setHeadlightOn] = useState(true);
  const [hornActive, setHornActive] = useState(false);
  const [lookAngleRad, setLookAngleRad] = useState(0);
  const prevSpadCount = useRef(0);
  const prevAspect = useRef(null);
  const prevDerailed = useRef(false);
  const prevCrossing = useRef(false);
  const prevOvertakeStage = useRef(null);
  const lastThrottleStepMs = useRef(0);
  const inputRef = useRef(input);
  const telRef = useRef(telemetry);
  inputRef.current = input;
  telRef.current = telemetry;

  const spadCount = telemetry?.spadEvents?.length || 0;
  const currentAspect = telemetry?.nextSignal?.aspect;
  const derailed = Boolean(telemetry?.derailed);
  const missionFailed = Boolean(telemetry?.missionFailed);
  const missionComplete = Boolean(telemetry?.missionComplete);
  const redSignalAlert = telemetry?.redSignalAlert;
  const overspeedAlert = telemetry?.overspeedAlert;
  const crossingIncident = telemetry?.crossingIncident;
  const priorityOvertake = telemetry?.priorityOvertake;
  const pendingLaneSwitch = telemetry?.pendingLaneSwitch;
  const clearanceFlag = telemetry?.clearanceFlag;
  const departureHornsRequired = telemetry?.departureHornsRequired;
  const departureHornCount = telemetry?.departureHornCount ?? 0;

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
    if (priorityOvertake?.hornPlayed && prevOvertakeStage.current !== 'HORN_PLAYED') {
      soundEngine.playPassingExpressBlast();
      prevOvertakeStage.current = 'HORN_PLAYED';
    } else if (!priorityOvertake?.active) {
      prevOvertakeStage.current = null;
    }
  }, [priorityOvertake?.hornPlayed, priorityOvertake?.active]);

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

  // Progressive Hold-to-Power (ArrowUp) using refs so keydown never re-binds & causes zero lag
  useEffect(() => {
    const onKeyDown = (e) => {
      const curInput = inputRef.current;
      const curTel = telRef.current;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape' && !e.repeat) {
        e.preventDefault();
        togglePause();
        return;
      }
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
        updateInput({ pantographUp: !curInput.pantographUp });
        return;
      }
      if (k === 't' && !e.repeat) {
        soundEngine.playNotchClick(500);
        updateInput({ autoThrottle: !curInput.autoThrottle });
        return;
      }
      if (k === 'e' && !e.repeat) {
        if (curTel?.driverOnPlatform) {
          exitPlatformAndDepart();
        } else {
          setLookAngleRad(0);
          openStationDoors();
        }
        return;
      }
      if (k === 'b' && !e.repeat) {
        const nextE = !curInput.emergencyBrake;
        soundEngine.playBrakeHiss();
        updateInput({ throttleNotch: 0, emergencyBrake: nextE });
        return;
      }
      if (['1', '2', '3', '4'].includes(k)) {
        soundEngine.playNotchClick(520);
        setPlatformChoice(Number(k));
        return;
      }
      if (curTel?.driverOnPlatform) {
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
        if (!e.repeat || now - lastThrottleStepMs.current > 140) {
          lastThrottleStepMs.current = now;
          const next = Math.min(8, curInput.throttleNotch + 1);
          if (next !== curInput.throttleNotch) {
            soundEngine.playNotchClick(380 + next * 25);
            updateInput({ throttleNotch: next, brakeCommand: 0, emergencyBrake: false, autoThrottle: false });
          }
        }
      } else if (e.key === 'ArrowDown' || k === 's') {
        e.preventDefault();
        if (!e.repeat) soundEngine.playBrakeHiss();
        updateInput({
          throttleNotch: 0,
          autoThrottle: false,
          brakeCommand: Math.min(1, Number((curInput.brakeCommand + 0.2).toFixed(2))),
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        soundEngine.playNotchClick(480);
        const curLane = curTel?.playerLane ?? 0;
        armLaneSwitch(Math.max(0, curLane - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        soundEngine.playNotchClick(480);
        const curLane = curTel?.playerLane ?? 0;
        armLaneSwitch(Math.min(2, curLane + 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        const nextE = !curInput.emergencyBrake;
        updateInput({ emergencyBrake: nextE, throttleNotch: 0 });
      } else if (k === 'x') {
        updateInput({ sandActive: !curInput.sandActive });
      } else if (k === 'l' && !e.repeat) {
        setHeadlightOn((v) => !v);
      } else if (k === 'h' && !e.repeat) {
        setHornActive(true);
        soundEngine.startHorn();
        awardHornBeforeCrossing();
      } else if (k === 'g' && !e.repeat) {
        setHornActive(true);
        soundEngine.startSecondHorn();
        awardHornBeforeCrossing();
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
  }, [updateInput, armLaneSwitch, awardHornBeforeCrossing, setPlatformChoice, openStationDoors, exitPlatformAndDepart, togglePause, reset]);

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
  const laneLabel = playerLane === 0 ? 'TRACK 1 (LEFT)' : playerLane === 1 ? 'TRACK 2 (CENTER)' : 'TRACK 3 (RIGHT)';
  const score = telemetry?.score ?? 0;
  const trophies = telemetry?.trophies ?? 0;
  const lastReward = telemetry?.lastReward;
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

      {/* Ultra-Clean Top-Left HUD (extra controls moved to Settings modal) */}
      <div className="hud-top-left">
        <span className="hud-title">SignalLock</span>
        <span className="hud-pill enabled" style={{ background: '#4ade80', borderColor: '#86efac' }}>
          SCORE: {score} • 🏆 {trophies}
        </span>
        <span className="hud-pill">{laneLabel}</span>
        {input.pantographUp && <span className="hud-pill enabled">PANTOGRAPH UP (+25%)</span>}
        {input.autoThrottle && <span className="hud-pill enabled">AUTO CRUISE</span>}
        {emergencyActive && <span className="hud-pill enabled-warn">E-BRAKE ON</span>}
        <button
          type="button"
          className={`hud-pill ${settingsOpen ? 'enabled' : ''}`}
          onClick={() => setSettingsOpen((o) => !o)}
        >
          ⚙ SETTINGS
        </button>
        <button type="button" className="hud-pill" onClick={reset}>
          RESTART (R)
        </button>
      </div>

      {/* Top-Center: Track Changing Bar ONLY */}
      {!paused && !derailed && !missionFailed && !missionComplete && !driverOnPlatform && (
        <div className="hud-track-bar">
          <button
            type="button"
            className={`hud-pill ${
              armedLane === 0 || (nextStation && nextStation.distanceM < 900)
                ? 'blink-left'
                : playerLane === 0
                ? 'active'
                : ''
            }`}
            onClick={() => armLaneSwitch(0)}
          >
            ◄ LEFT {nextStation && nextStation.distanceM < 900 ? '(STN)' : ''}
          </button>
          <button
            type="button"
            className={`hud-pill ${
              armedLane === 1 ? 'blink-left' : playerLane === 1 ? 'active' : ''
            }`}
            onClick={() => armLaneSwitch(1)}
          >
            ▲ CENTER (+50%)
          </button>
          <button
            type="button"
            className={`hud-pill ${armedLane === 2 ? 'blink-left' : ''}`}
            onClick={() => armLaneSwitch(2)}
          >
            ► RIGHT
          </button>
          {armedLane !== null && armedLane !== undefined && (
            <span style={{ color: '#fde047', fontSize: '0.72rem', fontWeight: 700 }}>
              → T{armedLane + 1}
            </span>
          )}
        </div>
      )}

      {/* Top-Right: Platform Code, Signal, Timer */}
      <div className="hud-top-right">
        {nextStation && nextStation.approaching && (
          <div className="platform-code-box" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>ASSIGNED: P{nextStation.assignedPlatform}</span>
            {[1, 2, 3, 4].map((p) => (
              <button
                key={p}
                type="button"
                className={`hud-pill ${platformChoice === p ? 'active' : ''}`}
                onClick={() => {
                  soundEngine.playNotchClick(520);
                  setPlatformChoice(p);
                }}
              >
                P{p}
              </button>
            ))}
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
      {/* Right-Side Alert Stack */}
      <div className="hud-alert-stack">
        {!derailed && !missionFailed && priorityOvertake?.active && (
          <div className="overtake-banner">
            {priorityOvertake.stage === 'PROMPT' ? (
              <>
                <span style={{ color: '#fde047', fontWeight: 700 }}>
                  EXPRESS APPROACHING BEHIND — SHIFT TO SIDING &amp; STOP (0 KM/H):
                </span>
                <button
                  type="button"
                  className="hud-pill blink-left"
                  onClick={() => armLaneSwitch(0)}
                >
                  ◄ LEFT SIDING (←)
                </button>
              </>
            ) : (
              <span style={{ color: '#38bdf8', fontWeight: 700 }}>
                EXPRESS PASSING ON MAINLINE — HOLD IN SIDING: {Math.ceil(priorityOvertake.countdownS)}s
              </span>
            )}
          </div>
        )}

        {!derailed && !missionFailed && crossingIncident?.active && (
          <div className="spad-overlay" style={{ background: 'rgba(217, 119, 6, 0.94)' }}>
            <span>
              📻 WALKIE-TALKIE: {crossingIncident.crossingId} GATE MALFUNCTION! OBSTACLE ON TRACK — STOP BEFORE 1750m!
            </span>
          </div>
        )}
        {departureHornsRequired && !paused && !derailed && !missionFailed && (
          <div className="overtake-banner" style={{ borderColor: '#38bdf8' }}>
            <span style={{ color: '#7dd3fc', fontWeight: 700 }}>
              HORN 3x TO DEPART ({Math.min(3, departureHornCount)}/3)
            </span>
          </div>
        )}

        {/* 1 km Advance Station Stop Warning */}
        {!paused && !derailed && !missionFailed && nextStation && nextStation.distanceM <= 1000 && nextStation.distanceM > 80 && (
          <div
            className="overtake-banner"
            style={{ borderColor: '#facc15', background: 'rgba(15, 23, 42, 0.92)' }}
          >
            <span style={{ color: '#fde047', fontWeight: 700 }}>
              APPROACHING {nextStation.name.toUpperCase()} ({nextStation.distanceM}m) — STOP IN YELLOW BOX (PRESS {nextStation.assignedPlatform})
            </span>
          </div>
        )}

        {/* Track Clearance Flag (Green/Red) after Passing Train */}
        {clearanceFlag && (
          <div
            className="overtake-banner"
            style={{
              borderColor: clearanceFlag.color === 'GREEN' ? '#22c55e' : '#ef4444',
              background: clearanceFlag.color === 'GREEN' ? 'rgba(6, 78, 59, 0.94)' : 'rgba(127, 29, 29, 0.94)',
            }}
          >
            <span style={{ color: '#fff', fontWeight: 800 }}>
              {clearanceFlag.color === 'GREEN' ? '🏁 ' : '🚩 '}
              {clearanceFlag.text}
            </span>
          </div>
        )}

        {/* Reward / Penalty Toast */}
        {lastReward && Date.now() - lastReward.id < 3200 && (
          <div
            className="overtake-banner"
            style={{
              borderColor: lastReward.penalty ? '#ef4444' : '#22c55e',
              background: lastReward.penalty ? 'rgba(127, 29, 29, 0.92)' : 'rgba(6, 78, 59, 0.92)',
            }}
          >
            <span style={{ color: lastReward.penalty ? '#fecaca' : '#86efac', fontWeight: 800 }}>
              {lastReward.penalty ? '⚠ ' : '★ '}
              {lastReward.text}
            </span>
          </div>
        )}

        {/* Backend 15s Slow-Down Overspeed Alert */}
        {!paused && !derailed && !missionFailed && !redSignalAlert && overspeedAlert && (
          <div className="spad-overlay" style={{ background: 'rgba(220, 38, 38, 0.92)' }}>
            <span>
              {overspeedAlert.autoBraking
                ? `⚠ ATP AUTO-BRAKING (${overspeedAlert.speedKmh} > ${overspeedAlert.limitKmh} KM/H)`
                : `⚠ OVERSPEED (${overspeedAlert.speedKmh} > ${overspeedAlert.limitKmh} KM/H) — SLOW DOWN IN ${overspeedAlert.countdownS}s!`}
            </span>
          </div>
        )}

        {/* Rail Collision Avoidance System Popup */}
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

        {missionComplete && (
          <div className="spad-overlay" style={{ background: 'rgba(6, 95, 70, 0.95)' }}>
            <span>
              🎉 MISSION COMPLETE — ALL PASSENGERS DELIVERED! FINAL SCORE: {score} PTS • 🏆 {trophies}
            </span>
            <button type="button" className="hud-pill active" onClick={reset}>
              PLAY AGAIN (R)
            </button>
          </div>
        )}
      </div>

      {/* Settings Modal */}
      {settingsOpen && (
        <div
          style={{
            position: 'absolute',
            top: '62px',
            left: '14px',
            background: 'rgba(9, 13, 22, 0.94)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            borderRadius: '12px',
            padding: '14px',
            zIndex: 45,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            fontFamily: 'monospace',
            minWidth: '280px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: '#f8fafc' }}>CAB &amp; GAME SETTINGS</strong>
            <button type="button" className="hud-pill" onClick={() => setSettingsOpen(false)}>
              CLOSE
            </button>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`hud-pill ${input.autoThrottle ? 'enabled' : ''}`}
              onClick={() => updateInput({ autoThrottle: !input.autoThrottle })}
            >
              {input.autoThrottle ? 'AUTO CRUISE: ON (T)' : 'AUTO CRUISE: OFF (T)'}
            </button>
            <button
              type="button"
              className={`hud-pill ${input.pantographUp ? 'enabled' : ''}`}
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
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginBottom: '4px' }}>WEATHER</div>
            <div style={{ display: 'flex', gap: '6px' }}>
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
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginBottom: '4px' }}>DIFFICULTY</div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {['EASY', 'MEDIUM', 'HARD'].map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`hud-pill ${difficulty === d ? 'active' : ''}`}
                  onClick={() => setDifficulty(d)}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ESC Pause Modal */}
      {paused && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'rgba(5, 9, 20, 0.78)',
            backdropFilter: 'blur(8px)',
            zIndex: 50,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '14px',
            fontFamily: 'monospace',
          }}
        >
          <h2 style={{ fontSize: '2rem', letterSpacing: '0.15em', color: '#f8fafc' }}>GAME PAUSED</h2>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button type="button" className="hud-pill active" onClick={togglePause}>
              RESUME (ESC)
            </button>
            <button
              type="button"
              className="hud-pill"
              onClick={() => {
                togglePause();
                reset();
              }}
            >
              RESTART (R)
            </button>
          </div>
        </div>
      )}

      {/* Bottom-Left: Key Controls */}
      <div className="hud-controls-hint">
        <div><strong>↑ (HOLD)</strong> Power • <strong>T</strong> Auto-Cruise • <strong>↓</strong> Brake • <strong>SPACE/B</strong> E-Brake</div>
        <div><strong>P</strong> Pantograph (+25%) • <strong>1–4</strong> Platform • <strong>E</strong> Step Down</div>
        <div><strong>← / →</strong> Crossover • <strong>V</strong> View • <strong>H / G</strong> Horns • <strong>R</strong> Restart</div>
      </div>

      {/* Bottom-Center: Corridor Mini-Map */}
      <div className="hud-minimap">
        <div className="bar-label">
          <span>CORRIDOR MAP (0.0 – 7.5 KM • 6 STATIONS)</span>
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
          <div className="speed-number" style={{ color: overspeedAlert ? '#f87171' : '#f8fafc' }}>
            {Math.round(speedKmh)}
          </div>
          <div className="speed-unit">
            KM/H • LIMIT {telemetry?.currentSpeedLimitKmh ?? 140}
          </div>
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
