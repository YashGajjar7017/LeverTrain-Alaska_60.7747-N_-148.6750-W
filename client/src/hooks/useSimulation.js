import { useEffect, useRef, useState, useCallback } from 'react';
import {
  DT,
  ASPECTS,
  WEATHER_CONDITIONS,
  DEFAULT_TRAIN_SPEC,
  VERTICAL_SLICE_CORRIDOR,
  createInitialTrainState,
  stepPhysics,
  evaluateBlockSignals,
  getNextSignalAhead,
  detectSPAD,
  generateBrakingCurve,
} from '@signallock/shared';

const hasElectronIPC = () => typeof window !== 'undefined' && Boolean(window.signallockIPC);

function createInitialAITrains() {
  return [
    {
      id: 'AI-ALASKA-EXP',
      lane: 2, // Rightmost track (Track 3, coming DOWN from opposite end)
      positionM: 4300,
      speedMs: 22,
      lengthM: 150,
      direction: -1,
    },
  ];
}

function checkCollision(trainPosM, trainLenM, playerLane, sidingLane, aiTrains) {
  if (sidingLane !== 0) return null; // Protected inside passing siding
  const pTail = trainPosM - trainLenM + 3;
  const pHead = trainPosM - 2;
  for (let i = 0; i < aiTrains.length; i += 1) {
    const ai = aiTrains[i];
    if (ai.lane !== playerLane) continue;
    const aiHead = (ai.direction === 1 ? ai.positionM : ai.positionM + ai.lengthM) - 2;
    const aiTail = (ai.direction === 1 ? ai.positionM - ai.lengthM : ai.positionM) + 3;
    if (pHead > aiTail && pTail < aiHead) {
      return ai;
    }
  }
  return null;
}

function checkStationStop(trainPosM, speedMs, completedStations, doorsOpen) {
  for (let i = 0; i < VERTICAL_SLICE_CORRIDOR.stations.length; i += 1) {
    const stn = VERTICAL_SLICE_CORRIDOR.stations[i];
    if (trainPosM >= stn.startM - 40 && trainPosM <= stn.endM + 40) {
      const insideBox = trainPosM >= stn.stopBoxStartM && trainPosM <= stn.stopBoxEndM;
      const completed = completedStations.includes(stn.id);
      return {
        id: stn.id,
        stationName: stn.name,
        insideBox,
        stopped: insideBox && speedMs < 0.35,
        completed,
        doorsOpen,
      };
    }
  }
  return null;
}

function getNextRequiredStation(trainPosM, completedStations) {
  for (let i = 0; i < VERTICAL_SLICE_CORRIDOR.stations.length; i += 1) {
    const stn = VERTICAL_SLICE_CORRIDOR.stations[i];
    if (stn.requiredStop && !completedStations.includes(stn.id)) {
      return {
        id: stn.id,
        name: stn.name,
        distanceM: Math.max(0, Math.round(stn.stopBoxStartM - trainPosM)),
        stopBoxEndM: stn.stopBoxEndM,
        assignedPlatform: stn.assignedPlatform,
        approaching: stn.stopBoxStartM - trainPosM < 650,
      };
    }
  }
  return null;
}

export function useSimulation() {
  const [telemetry, setTelemetry] = useState(null);
  const [input, setInputState] = useState({
    throttleNotch: 0,
    brakeCommand: 0,
    emergencyBrake: false,
    sandActive: false,
    pantographUp: false,
    autoThrottle: false,
  });
  const [weather, setWeatherState] = useState(WEATHER_CONDITIONS.DRY);
  const [difficulty, setDifficultyState] = useState('MEDIUM'); // EASY | MEDIUM | HARD
  const [incidents, setIncidentsState] = useState([]);
  const [paused, setPausedState] = useState(false);

  const localRef = useRef({
    train: createInitialTrainState({ positionM: 180 }),
    playerLane: 0,
    platformChoice: 1, // 1..4 for station split lanes
    armedLane: null,
    transitions: [],
    aiTrains: createInitialAITrains(),
    derailed: false,
    collisionInfo: null,
    missionFailed: false,
    missionFailReason: null,
    missionComplete: false,
    completedStations: [],
    doorsOpen: false,
    doorTimerS: 0,
    driverOnPlatform: false,
    stationTimeRemainingS: 90,
    lastSignalBlockIndex: 0,
    redSignalAlert: null,
    overspeedAlert: null,
    overspeedTimerS: 15,
    spadClearTimerS: 0,
    crossingIncident: null,
    crossingTriggered: Math.random() > 0.55,
    priorityOvertake: null,
    overtakeTriggered: Math.random() > 0.65,
    sidingLane: 0,
    sidingWindow: null,
    pendingLaneSwitch: null, // { targetLane, timerS: 4.5 }
    clearanceFlag: null, // { color: 'GREEN'|'RED', text, timerS }
    departureHornsRequired: true,
    departureHornCount: 0,
    score: 0,
    trophies: 0,
    rewardedCrossings: [],
    lastReward: null,
    input: { throttleNotch: 0, brakeCommand: 0, emergencyBrake: false, sandActive: false, pantographUp: false, autoThrottle: false },
    weather: WEATHER_CONDITIONS.DRY,
    difficulty: 'MEDIUM',
    incidents: [],
    spadEvents: [],
    paused: false,
    accumulator: 0,
    lastTime: performance.now(),
  });

  useEffect(() => {
    if (hasElectronIPC()) {
      const unsubTelemetry = window.signallockIPC.onTelemetry((data) => {
        setTelemetry(data);
      });
      return () => unsubTelemetry();
    }

    let rafId;
    const loop = (now) => {
      const sim = localRef.current;
      const elapsedS = Math.min((now - sim.lastTime) / 1000, 0.1);
      sim.lastTime = now;

      if (!sim.paused) {
        sim.accumulator += elapsedS;
        let latestResult = null;

        while (sim.accumulator >= DT) {
          if (!sim.derailed && !sim.missionFailed && !sim.missionComplete) {
            const prevPos = sim.train.positionM;

            // Evaluate signals first so RED signal interlocks forward departure
            const preLaneTrains = [
              { id: 'PLAYER', positionM: sim.train.positionM, lengthM: DEFAULT_TRAIN_SPEC.lengthM },
              ...sim.aiTrains.filter((ai) => ai.lane === sim.playerLane),
            ];
            const preSignals = evaluateBlockSignals(
              VERTICAL_SLICE_CORRIDOR.blocks,
              preLaneTrains,
              [],
              sim.incidents
            );
            const preNextSig = getNextSignalAhead(preSignals, sim.train.positionM);
            const heldAtRed =
              preNextSig &&
              preNextSig.aspect === ASPECTS.RED &&
              preNextSig.positionM - sim.train.positionM <= 35 &&
              sim.train.speedMs < 1.5;

            const mult =
              (sim.input.pantographUp ? 1.25 : 1.0) * (sim.playerLane === 1 ? 1.5 : 1.0);
            const effectiveSpec =
              mult !== 1.0
                ? {
                    ...DEFAULT_TRAIN_SPEC,
                    maxTractiveEffortN: DEFAULT_TRAIN_SPEC.maxTractiveEffortN * mult,
                    maxPowerW: DEFAULT_TRAIN_SPEC.maxPowerW * mult,
                    maxSpeedMs: DEFAULT_TRAIN_SPEC.maxSpeedMs * (sim.playerLane === 1 ? 1.35 : 1.15),
                  }
                : DEFAULT_TRAIN_SPEC;

            const curSeg = VERTICAL_SLICE_CORRIDOR.segments.find(
              (s) => sim.train.positionM >= s.startM && sim.train.positionM <= s.endM
            );
            const segLimitMs = curSeg?.speedLimitMs ?? 38.89;
            const toleranceMs = sim.difficulty === 'EASY' ? 3.5 : sim.difficulty === 'HARD' ? 0.5 : 1.5;
            const isOverLimit = sim.train.speedMs > segLimitMs + toleranceMs;

            if (isOverLimit) {
              sim.overspeedTimerS = Math.max(0, sim.overspeedTimerS - DT);
              sim.overspeedAlert = {
                speedKmh: Math.round(sim.train.speedMs * 3.6),
                limitKmh: Math.round(segLimitMs * 3.6),
                countdownS: Math.ceil(sim.overspeedTimerS),
                autoBraking: sim.overspeedTimerS <= 0,
              };
            } else {
              sim.overspeedTimerS = 15;
              sim.overspeedAlert = null;
            }

            let loopInput = sim.input;
            if (sim.input.autoThrottle && !heldAtRed && !sim.doorsOpen && !sim.redSignalAlert) {
              const targetCruiseMs =
                preNextSig && preNextSig.aspect === ASPECTS.YELLOW
                  ? 14
                  : preNextSig && preNextSig.aspect === ASPECTS.RED
                  ? 0
                  : segLimitMs * 0.88;
              if (sim.train.speedMs < targetCruiseMs - 1.5) {
                loopInput = { ...sim.input, throttleNotch: 6, brakeCommand: 0 };
              } else if (sim.train.speedMs > targetCruiseMs + 1.5) {
                loopInput = { ...sim.input, throttleNotch: 0, brakeCommand: 0.35 };
              } else {
                loopInput = { ...sim.input, throttleNotch: 2, brakeCommand: 0 };
              }
            }

            const effectiveInput =
              sim.doorsOpen || heldAtRed || sim.redSignalAlert || (sim.overspeedAlert && sim.overspeedAlert.autoBraking)
                ? {
                    ...loopInput,
                    throttleNotch: 0,
                    brakeCommand: 1,
                    emergencyBrake: Boolean(sim.redSignalAlert),
                  }
                : loopInput;

            latestResult = stepPhysics(
              sim.train,
              effectiveInput,
              effectiveSpec,
              VERTICAL_SLICE_CORRIDOR.segments,
              sim.weather,
              DT
            );
            sim.train = latestResult.nextState;

            if (sim.doorsOpen) {
              sim.doorTimerS -= DT;
              if (sim.doorTimerS <= 0) {
                sim.doorsOpen = false;
                sim.doorTimerS = 0;
              }
            }

            // 4.5s delayed blinking lane switch countdown
            if (sim.pendingLaneSwitch) {
              sim.pendingLaneSwitch.timerS -= DT;
              if (sim.pendingLaneSwitch.timerS <= 0) {
                const target = sim.pendingLaneSwitch.targetLane;
                sim.transitions = [
                  ...sim.transitions.slice(-6),
                  {
                    startM: sim.train.positionM,
                    endM: sim.train.positionM + 70,
                    fromLane: sim.playerLane,
                    toLane: target,
                  },
                ];
                sim.playerLane = target;
                sim.pendingLaneSwitch = null;
              }
            }

            // Clearance flag timer
            if (sim.clearanceFlag) {
              sim.clearanceFlag.timerS -= DT;
              if (sim.clearanceFlag.timerS <= 0) sim.clearanceFlag = null;
            }

            // 3x compulsory departure horn check
            if (sim.departureHornsRequired && sim.train.speedMs > 4.0) {
              sim.departureHornsRequired = false;
              if (sim.departureHornCount >= 3) {
                sim.score += 200;
                sim.lastReward = { text: '+200 3x DEPARTURE HORN BONUS!', id: Date.now() };
              } else {
                sim.score = Math.max(0, sim.score - 100);
                sim.lastReward = { text: '-100 PENALTY: MISSED 3x DEPARTURE HORN!', id: Date.now(), penalty: true };
              }
            }

            // Dynamic High-Priority Express Overtake in open track (1600m..1880m, well clear of stations)
            if (!sim.overtakeTriggered && sim.train.positionM >= 1600 && sim.train.positionM <= 1850) {
              sim.overtakeTriggered = true;
              const sidStart = Math.round(sim.train.positionM + 40);
              const sidEnd = sidStart + 340;
              sim.sidingWindow = { startM: sidStart, endM: sidEnd };
              sim.priorityOvertake = {
                active: true,
                stage: 'PROMPT',
                countdownS: 10,
                expressPosM: sim.train.positionM - 150,
                hornPlayed: false,
              };
            }

            if (sim.priorityOvertake && sim.priorityOvertake.active) {
              const ov = sim.priorityOvertake;
              if (ov.stage === 'PROMPT' && sim.sidingLane === -1 && sim.train.speedMs < 0.4) {
                ov.stage = 'COUNTDOWN';
              } else if (ov.stage === 'COUNTDOWN') {
                ov.countdownS = Math.max(0, ov.countdownS - DT);
                ov.expressPosM += 42 * DT;
                if (!ov.hornPlayed && ov.expressPosM >= sim.train.positionM - 70) {
                  ov.hornPlayed = true;
                }
                if (ov.countdownS <= 0 && ov.expressPosM > sim.train.positionM + 140) {
                  ov.active = false;
                  ov.stage = 'DONE';
                  const mergeStart = sim.train.positionM;
                  sim.transitions = [
                    ...sim.transitions.slice(-6),
                    {
                      startM: mergeStart,
                      endM: mergeStart + 65,
                      fromLane: -0.85,
                      toLane: 0,
                    },
                  ];
                  if (sim.sidingWindow) {
                    sim.sidingWindow = { ...sim.sidingWindow, endM: Math.max(sim.sidingWindow.endM, mergeStart + 65) };
                  }
                  sim.sidingLane = 0;
                  sim.clearanceFlag = { color: 'GREEN', text: 'GREEN FLAG — TRACK CLEAR AHEAD!', timerS: 5.0 };
                }
              }
            }

            // Trigger Walkie-Talkie Crossing Gate Failure approaching XING-2 (1520m)
            if (!sim.crossingTriggered && sim.train.positionM >= 1520) {
              sim.crossingTriggered = true;
              sim.crossingIncident = {
                active: true,
                crossingId: 'XING-2',
                positionM: 1750,
                holdS: 3.0,
              };
            }

            // Railway crossing stalled vehicle collision check
            if (
              sim.crossingIncident?.active &&
              sim.playerLane === 0 &&
              sim.sidingLane === 0 &&
              sim.train.positionM >= 1742 &&
              sim.train.positionM <= 1768
            ) {
              sim.derailed = true;
              sim.collisionInfo = {
                withId: `STALLED VEHICLE AT ${sim.crossingIncident.crossingId}`,
                impactKmh: Math.round(sim.train.speedMs * 3.6),
              };
              sim.train = { ...sim.train, speedMs: 0, accelerationMs2: 0 };
            }

            if (sim.crossingIncident && sim.crossingIncident.active) {
              if (sim.train.positionM >= 1700 && sim.train.positionM <= 1742 && sim.train.speedMs < 0.5) {
                sim.crossingIncident.holdS -= DT;
                if (sim.crossingIncident.holdS <= 0) {
                  sim.crossingIncident.active = false;
                }
              }
            }

            // Signal-to-signal timer: refresh 90s budget each 1km block,
            // pause during RED signals, crossing incidents, or priority overtakes
            const currentBlockIdx = VERTICAL_SLICE_CORRIDOR.blocks.findIndex(
              (b) => sim.train.positionM >= b.startM && sim.train.positionM < b.endM
            );
            if (currentBlockIdx > sim.lastSignalBlockIndex) {
              sim.lastSignalBlockIndex = currentBlockIdx;
              sim.stationTimeRemainingS = 90;
            }

            const nextReqStn = getNextRequiredStation(sim.train.positionM, sim.completedStations);
            const waitingAtRed = preNextSig && preNextSig.aspect === ASPECTS.RED;
            const eventPause = Boolean(sim.priorityOvertake?.active || sim.crossingIncident?.active || sim.redSignalAlert);
            if (nextReqStn && !sim.driverOnPlatform && !waitingAtRed && !eventPause) {
              sim.stationTimeRemainingS = Math.max(0, sim.stationTimeRemainingS - DT);
              if (sim.stationTimeRemainingS <= 0) {
                sim.missionFailed = true;
                sim.missionFailReason = `TIME EXPIRED — LATE TO ${nextReqStn.name.toUpperCase()}`;
                sim.train = { ...sim.train, speedMs: 0, accelerationMs2: 0 };
              }
            }

            if (sim.armedLane !== null && sim.armedLane !== sim.playerLane) {
              const xov = VERTICAL_SLICE_CORRIDOR.crossovers.find(
                (c) => sim.train.positionM >= c.startM - 10 && sim.train.positionM <= c.startM + 25
              );
              if (xov) {
                sim.transitions = [
                  ...sim.transitions.slice(-6),
                  {
                    startM: xov.startM,
                    endM: xov.endM,
                    fromLane: sim.playerLane,
                    toLane: sim.armedLane,
                  },
                ];
                sim.playerLane = sim.armedLane;
                sim.armedLane = null;
              }
            }

            // Check missed required station stop or physical collision with parked train at end of wrong platform
            for (let i = 0; i < VERTICAL_SLICE_CORRIDOR.stations.length; i += 1) {
              const stn = VERTICAL_SLICE_CORRIDOR.stations[i];
              if (
                stn.requiredStop &&
                sim.train.positionM >= stn.endM + 20 &&
                sim.train.positionM <= stn.endM + 115 &&
                sim.platformChoice !== stn.assignedPlatform
              ) {
                sim.derailed = true;
                sim.collisionInfo = {
                  withId: `PARKED TRAIN ON P${sim.platformChoice} (NEED P${stn.assignedPlatform})`,
                  impactKmh: Math.round(sim.train.speedMs * 3.6),
                };
                sim.train = { ...sim.train, speedMs: 0, accelerationMs2: 0 };
                break;
              }
              if (
                stn.requiredStop &&
                !sim.completedStations.includes(stn.id) &&
                sim.train.positionM > stn.stopBoxEndM + 35
              ) {
                sim.missionFailed = true;
                sim.missionFailReason = `MISSED STATION STOP AT ${stn.name.toUpperCase()}`;
                break;
              }
            }

            sim.aiTrains = sim.aiTrains.map((ai) => {
              let nextPos = ai.positionM + ai.speedMs * ai.direction * DT;
              if (ai.direction === 1 && nextPos > VERTICAL_SLICE_CORRIDOR.totalLengthM + 200) {
                nextPos = 900;
              } else if (ai.direction === -1 && nextPos < -200) {
                nextPos = VERTICAL_SLICE_CORRIDOR.totalLengthM + 100;
              }
              return { ...ai, positionM: nextPos };
            });

            const hit = checkCollision(
              sim.train.positionM,
              DEFAULT_TRAIN_SPEC.lengthM,
              sim.playerLane,
              sim.sidingLane,
              sim.aiTrains
            );
            if (hit) {
              sim.derailed = true;
              sim.collisionInfo = {
                withId: hit.id,
                impactKmh: Math.round((sim.train.speedMs + hit.speedMs) * 3.6),
              };
              sim.train = { ...sim.train, speedMs: 0, accelerationMs2: 0 };
            }

            const laneTrains = [
              { id: 'PLAYER', positionM: sim.train.positionM, lengthM: DEFAULT_TRAIN_SPEC.lengthM },
              ...sim.aiTrains.filter((ai) => ai.lane === sim.playerLane),
            ];
            // Keep signals advisory (GREEN / YELLOW / DOUBLE_YELLOW) without blocking RED stops
            const signals = evaluateBlockSignals(
              VERTICAL_SLICE_CORRIDOR.blocks,
              laneTrains,
              [],
              sim.incidents
            ).map((s) => (s.aspect === ASPECTS.RED ? { ...s, aspect: ASPECTS.YELLOW } : s));

            const spad = detectSPAD(prevPos, sim.train.positionM, signals, sim.train.speedMs);
            if (spad) {
              sim.spadEvents = [...sim.spadEvents, { ...spad, timestamp: Date.now() }];
              sim.redSignalAlert = spad;
              sim.spadClearTimerS = 3.5;
            }
            if (sim.redSignalAlert && sim.train.speedMs < 0.2) {
              sim.spadClearTimerS -= DT;
              if (sim.spadClearTimerS <= 0) {
                sim.redSignalAlert = null;
              }
            }
          }

          sim.accumulator -= DT;
        }

        if (latestResult || sim.derailed || sim.missionFailed) {
          const laneTrains = [
            { id: 'PLAYER', positionM: sim.train.positionM, lengthM: DEFAULT_TRAIN_SPEC.lengthM },
            ...sim.aiTrains.filter((ai) => ai.lane === sim.playerLane),
          ];
          const signals = evaluateBlockSignals(
            VERTICAL_SLICE_CORRIDOR.blocks,
            laneTrains,
            [],
            sim.incidents
          );
          const nextSignal = getNextSignalAhead(signals, sim.train.positionM);
          const targetStopSignal =
            signals.find((s) => s.positionM > sim.train.positionM && s.aspect === ASPECTS.RED) ||
            nextSignal ||
            signals[signals.length - 1];

          const brakingCurve = generateBrakingCurve({
            currentPosM: sim.train.positionM,
            currentSpeedMs: sim.train.speedMs,
            targetStopM: targetStopSignal ? targetStopSignal.positionM : VERTICAL_SLICE_CORRIDOR.totalLengthM,
            targetSpeedMs:
              targetStopSignal && targetStopSignal.aspect !== ASPECTS.RED
                ? targetStopSignal.speedLimitMs
                : 0,
            trainSpec: DEFAULT_TRAIN_SPEC,
            trackSegments: VERTICAL_SLICE_CORRIDOR.segments,
            weather: sim.weather,
          });

          const aheadOnLane = sim.aiTrains
            .filter((ai) => ai.lane === sim.playerLane && ai.positionM > sim.train.positionM)
            .sort((a, b) => a.positionM - b.positionM)[0];
          const opposing = sim.aiTrains.find((ai) => ai.direction === -1 && ai.positionM > sim.train.positionM);

          setTelemetry({
            train: sim.train,
            playerLane: sim.playerLane,
            platformChoice: sim.platformChoice,
            pantographUp: Boolean(sim.input.pantographUp),
            armedLane: sim.armedLane,
            transitions: sim.transitions,
            aiTrains: sim.aiTrains,
            derailed: sim.derailed,
            collisionInfo: sim.collisionInfo,
            missionFailed: sim.missionFailed,
            missionFailReason: sim.missionFailReason,
            missionComplete: sim.missionComplete,
            redSignalAlert: sim.redSignalAlert,
            overspeedAlert: sim.overspeedAlert,
            nearestTrainAheadM: aheadOnLane ? Math.round(aheadOnLane.positionM - sim.train.positionM) : null,
            nearestOpposingM: opposing ? Math.round(opposing.positionM - sim.train.positionM) : null,
            stationStop: checkStationStop(
              sim.train.positionM,
              sim.train.speedMs,
              sim.completedStations,
              sim.doorsOpen
            ),
            nextStation: getNextRequiredStation(sim.train.positionM, sim.completedStations),
            doorsOpen: sim.doorsOpen,
            driverOnPlatform: sim.driverOnPlatform,
            stationTimeRemainingS: Math.ceil(sim.stationTimeRemainingS),
            crossingIncident: sim.crossingIncident,
            priorityOvertake: sim.priorityOvertake,
            sidingLane: sim.sidingLane,
            sidingWindow: sim.sidingWindow,
            currentSpeedLimitKmh: Math.round(
              (VERTICAL_SLICE_CORRIDOR.segments.find(
                (s) => sim.train.positionM >= s.startM && sim.train.positionM <= s.endM
              )?.speedLimitMs ?? 38.89) * 3.6
            ),
            score: sim.score,
            trophies: sim.trophies,
            lastReward: sim.lastReward,
            autoThrottle: Boolean(sim.input.autoThrottle),
            pendingLaneSwitch: sim.pendingLaneSwitch,
            clearanceFlag: sim.clearanceFlag,
            departureHornsRequired: sim.departureHornsRequired,
            departureHornCount: sim.departureHornCount,
            forces: latestResult?.forces || { fThrottle: 0, mu: 0.35 },
            track: latestResult?.track || { gradePct: 0 },
            signals,
            nextSignal,
            brakingCurve,
            spadEvents: sim.spadEvents,
            incidents: sim.incidents,
            weather: sim.weather,
          });
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const updateInput = useCallback((patch) => {
    setInputState((prev) => {
      const next = { ...prev, ...patch };
      if (hasElectronIPC()) {
        window.signallockIPC.sendInput(next);
      } else {
        localRef.current.input = next;
      }
      return next;
    });
  }, []);

  const armLaneSwitch = useCallback((deltaOrLane) => {
    if (hasElectronIPC()) {
      window.signallockIPC.setLane(deltaOrLane);
    } else {
      const sim = localRef.current;
      if (sim.priorityOvertake?.active && sim.priorityOvertake.stage === 'PROMPT' && deltaOrLane <= 0) {
        if (sim.sidingLane !== -1) {
          sim.transitions = [
            ...sim.transitions.slice(-6),
            {
              startM: sim.train.positionM,
              endM: sim.train.positionM + 55,
              fromLane: sim.playerLane,
              toLane: -0.85,
            },
          ];
          sim.sidingLane = -1;
        }
        return;
      }
      // Steering only: arm target track; actual turn happens at next predefined switch!
      const target = Math.max(0, Math.min(2, deltaOrLane));
      if (target === 2) {
        const opposingNearby = sim.aiTrains.some(
          (ai) => ai.lane === 2 && Math.abs(ai.positionM - sim.train.positionM) < 1600
        );
        if (opposingNearby) return;
      }
      sim.armedLane = target !== sim.playerLane ? target : null;
    }
  }, []);

  const awardHornBeforeCrossing = useCallback(() => {
    if (hasElectronIPC()) {
      window.signallockIPC.awardHorn();
      return;
    }
    const sim = localRef.current;
    if (sim.departureHornsRequired) {
      sim.departureHornCount += 1;
    }
    const crossings = [650, 1750, 2950, 4100];
    const pos = sim.train.positionM;
    const nearXing = crossings.find((cx) => cx - pos > 0 && cx - pos <= 350 && !sim.rewardedCrossings.includes(cx));
    if (nearXing) {
      sim.rewardedCrossings = [...sim.rewardedCrossings, nearXing];
      sim.score += 150;
      sim.lastReward = { text: '+150 HORN BEFORE CROSSING!', id: Date.now() };
    }
  }, []);

  const setPlatformChoice = useCallback((platformNum) => {
    const clamped = Math.max(1, Math.min(4, platformNum));
    if (hasElectronIPC()) {
      window.signallockIPC.setPlatform(clamped);
    } else {
      localRef.current.platformChoice = clamped;
    }
  }, []);

  const openStationDoors = useCallback(() => {
    if (hasElectronIPC()) {
      window.signallockIPC.openDoors();
    } else {
      const sim = localRef.current;
      const stn = checkStationStop(sim.train.positionM, sim.train.speedMs, sim.completedStations, sim.doorsOpen);
      if (stn && stn.stopped) {
        sim.doorsOpen = true;
        sim.doorTimerS = 3.5;
        sim.driverOnPlatform = true;
        if (!sim.completedStations.includes(stn.id)) {
          sim.completedStations = [...sim.completedStations, stn.id];
          const trophyBonus = sim.stationTimeRemainingS > 25 ? 200 : 0;
          if (trophyBonus > 0) sim.trophies += 1;
          sim.score += 300 + trophyBonus;
          sim.lastReward = {
            text: trophyBonus > 0 ? '+500 EARLY TROPHY 🏆!' : '+300 STATION STOP!',
            id: Date.now(),
          };
          sim.stationTimeRemainingS = 90;
          sim.departureHornsRequired = true;
          sim.departureHornCount = 0;
          const fullStn = VERTICAL_SLICE_CORRIDOR.stations.find((s) => s.id === stn.id);
          if (fullStn?.isFinal) {
            sim.missionComplete = true;
            sim.driverOnPlatform = false;
          }
        }
      }
    }
  }, []);

  const exitPlatformAndDepart = useCallback(() => {
    if (hasElectronIPC()) {
      window.signallockIPC.exitPlatform();
    } else {
      const sim = localRef.current;
      sim.driverOnPlatform = false;
      sim.doorsOpen = false;
    }
  }, []);

  const acknowledgeRedSignal = useCallback(() => {
    if (hasElectronIPC()) {
      window.signallockIPC.ackRed();
    } else {
      localRef.current.redSignalAlert = null;
    }
  }, []);

  const setWeather = useCallback((nextWeather) => {
    setWeatherState(nextWeather);
    if (hasElectronIPC()) {
      window.signallockIPC.setWeather(nextWeather);
    } else {
      localRef.current.weather = nextWeather;
    }
  }, []);

  const setDifficulty = useCallback((nextDiff) => {
    setDifficultyState(nextDiff);
    if (hasElectronIPC()) {
      window.signallockIPC.setDifficulty(nextDiff);
    } else {
      localRef.current.difficulty = nextDiff;
      localRef.current.stationTimeRemainingS = nextDiff === 'EASY' ? 110 : nextDiff === 'HARD' ? 70 : 90;
    }
  }, []);

  const toggleIncident = useCallback((type, blockId) => {
    setIncidentsState((prev) => {
      const exists = prev.some((i) => i.type === type && i.blockId === blockId);
      const next = exists
        ? prev.filter((i) => !(i.type === type && i.blockId === blockId))
        : [...prev, { id: `${type}-${blockId}`, type, blockId, active: true }];

      if (hasElectronIPC()) {
        window.signallockIPC.triggerIncident({ type, blockId, active: !exists });
      } else {
        localRef.current.incidents = next;
      }
      return next;
    });
  }, []);

  const togglePause = useCallback(() => {
    setPausedState((prev) => {
      const next = !prev;
      if (hasElectronIPC()) {
        window.signallockIPC.setPaused(next);
      } else {
        localRef.current.paused = next;
      }
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    const cleanInput = { throttleNotch: 0, brakeCommand: 0, emergencyBrake: false, sandActive: false };
    setInputState(cleanInput);
    setIncidentsState([]);
    if (hasElectronIPC()) {
      window.signallockIPC.resetSimulation();
    } else {
      localRef.current.train = createInitialTrainState({ positionM: 180 });
      localRef.current.aiTrains = createInitialAITrains();
      localRef.current.playerLane = 0;
      localRef.current.platformChoice = 1;
      localRef.current.armedLane = null;
      localRef.current.transitions = [];
      localRef.current.derailed = false;
      localRef.current.collisionInfo = null;
      localRef.current.missionFailed = false;
      localRef.current.missionFailReason = null;
      localRef.current.missionComplete = false;
      localRef.current.completedStations = [];
      localRef.current.doorsOpen = false;
      localRef.current.doorTimerS = 0;
      localRef.current.driverOnPlatform = false;
      localRef.current.stationTimeRemainingS = 90;
      localRef.current.lastSignalBlockIndex = 0;
      localRef.current.redSignalAlert = null;
      localRef.current.overspeedAlert = null;
      localRef.current.overspeedTimerS = 15;
      localRef.current.spadClearTimerS = 0;
      localRef.current.crossingIncident = null;
      localRef.current.crossingTriggered = Math.random() > 0.55;
      localRef.current.priorityOvertake = null;
      localRef.current.overtakeTriggered = Math.random() > 0.65;
      localRef.current.sidingLane = 0;
      localRef.current.sidingWindow = null;
      localRef.current.pendingLaneSwitch = null;
      localRef.current.clearanceFlag = null;
      localRef.current.departureHornsRequired = true;
      localRef.current.departureHornCount = 0;
      localRef.current.score = 0;
      localRef.current.trophies = 0;
      localRef.current.rewardedCrossings = [];
      localRef.current.lastReward = null;
      localRef.current.input = cleanInput;
      localRef.current.incidents = [];
      localRef.current.spadEvents = [];
    }
  }, []);

  return {
    telemetry,
    input,
    weather,
    difficulty,
    incidents,
    paused,
    isElectron: hasElectronIPC(),
    updateInput,
    armLaneSwitch,
    awardHornBeforeCrossing,
    setPlatformChoice,
    openStationDoors,
    exitPlatformAndDepart,
    acknowledgeRedSignal,
    setWeather,
    setDifficulty,
    toggleIncident,
    togglePause,
    reset,
  };
}
