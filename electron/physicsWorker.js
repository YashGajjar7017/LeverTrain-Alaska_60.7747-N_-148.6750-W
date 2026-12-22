const { parentPort } = require('worker_threads');
const {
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
} = require('@signallock/shared');
const { ReplayRingBuffer } = require('./replayBuffer');

const replayBuffer = new ReplayRingBuffer(3600);

function createInitialAITrains() {
  return [
    { id: 'AI-ALASKA-EXP', lane: 2, positionM: 4300, speedMs: 22, lengthM: 150, direction: -1 },
  ];
}

function checkCollision(trainPosM, trainLenM, playerLane, sidingLane, aiTrains) {
  if (sidingLane !== 0) return null;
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

function checkStationStop(trainPosM, speedMs, completedList, isDoorsOpen) {
  for (let i = 0; i < VERTICAL_SLICE_CORRIDOR.stations.length; i += 1) {
    const stn = VERTICAL_SLICE_CORRIDOR.stations[i];
    if (trainPosM >= stn.startM - 40 && trainPosM <= stn.endM + 40) {
      const insideBox = trainPosM >= stn.stopBoxStartM && trainPosM <= stn.stopBoxEndM;
      return {
        id: stn.id,
        stationName: stn.name,
        insideBox,
        stopped: insideBox && speedMs < 0.35,
        completed: completedList.includes(stn.id),
        doorsOpen: isDoorsOpen,
      };
    }
  }
  return null;
}

function getNextRequiredStation(trainPosM, completedList) {
  for (let i = 0; i < VERTICAL_SLICE_CORRIDOR.stations.length; i += 1) {
    const stn = VERTICAL_SLICE_CORRIDOR.stations[i];
    if (stn.requiredStop && !completedList.includes(stn.id)) {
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

let corridor = VERTICAL_SLICE_CORRIDOR;
let weather = WEATHER_CONDITIONS.DRY;
let difficulty = 'MEDIUM';
let trainSpec = DEFAULT_TRAIN_SPEC;
let trainState = createInitialTrainState({ positionM: 180 });
let playerLane = 0;
let platformChoice = 1;
let armedLane = null;
let transitions = [];
let aiTrains = createInitialAITrains();
let derailed = false;
let collisionInfo = null;
let missionFailed = false;
let missionFailReason = null;
let missionComplete = false;
let completedStations = [];
let doorsOpen = false;
let doorTimerS = 0;
let driverOnPlatform = false;
let stationTimeRemainingS = 90;
let lastSignalBlockIndex = 0;
let redSignalAlert = null;
let overspeedAlert = null;
let overspeedTimerS = 15;
let spadClearTimerS = 0;
let crossingIncident = null;
let crossingTriggered = Math.random() > 0.55;
let priorityOvertake = null;
let overtakeTriggered = Math.random() > 0.65;
let sidingLane = 0;
let sidingWindow = null;
let pendingLaneSwitch = null;
let clearanceFlag = null;
let departureHornsRequired = true;
let departureHornCount = 0;
let score = 0;
let trophies = 0;
let rewardedCrossings = [];
let lastReward = null;

let input = {
  throttleNotch: 0,
  brakeCommand: 0,
  emergencyBrake: false,
  sandActive: false,
  pantographUp: false,
  autoThrottle: false,
};
let incidents = [];
let interlockingRules = [];
let spadEvents = [];
let paused = false;

let accumulator = 0;
let lastHrTimeNs = process.hrtime.bigint();
let frameCount = 0;

function tick() {
  const nowNs = process.hrtime.bigint();
  const elapsedS = Number(nowNs - lastHrTimeNs) / 1e9;
  lastHrTimeNs = nowNs;

  if (!paused) {
    accumulator += Math.min(elapsedS, 0.1);

    while (accumulator >= DT) {
      let latestResult = null;
      if (!derailed && !missionFailed && !missionComplete) {
        const prevPos = trainState.positionM;
        const preLaneTrains = [
          { id: 'PLAYER', positionM: trainState.positionM, lengthM: trainSpec.lengthM },
          ...aiTrains.filter((ai) => ai.lane === playerLane),
        ];
        const preSignals = evaluateBlockSignals(
          corridor.blocks,
          preLaneTrains,
          interlockingRules,
          incidents
        );
        const preNextSig = getNextSignalAhead(preSignals, trainState.positionM);
        const heldAtRed =
          preNextSig &&
          preNextSig.aspect === ASPECTS.RED &&
          preNextSig.positionM - trainState.positionM <= 35 &&
          trainState.speedMs < 1.5;

        const mult = (input.pantographUp ? 1.25 : 1.0) * (playerLane === 1 ? 1.5 : 1.0);
        const effectiveSpec =
          mult !== 1.0
            ? {
                ...trainSpec,
                maxTractiveEffortN: trainSpec.maxTractiveEffortN * mult,
                maxPowerW: trainSpec.maxPowerW * mult,
                maxSpeedMs: trainSpec.maxSpeedMs * (playerLane === 1 ? 1.35 : 1.15),
              }
            : trainSpec;

        const curSeg = corridor.segments.find(
          (s) => trainState.positionM >= s.startM && trainState.positionM <= s.endM
        );
        const segLimitMs = curSeg?.speedLimitMs ?? 38.89;
        const toleranceMs = difficulty === 'EASY' ? 3.5 : difficulty === 'HARD' ? 0.5 : 1.5;
        const isOverLimit = trainState.speedMs > segLimitMs + toleranceMs;

        if (isOverLimit) {
          overspeedTimerS = Math.max(0, overspeedTimerS - DT);
          overspeedAlert = {
            speedKmh: Math.round(trainState.speedMs * 3.6),
            limitKmh: Math.round(segLimitMs * 3.6),
            countdownS: Math.ceil(overspeedTimerS),
            autoBraking: overspeedTimerS <= 0,
          };
        } else {
          overspeedTimerS = 15;
          overspeedAlert = null;
        }

        let loopInput = input;
        if (input.autoThrottle && !heldAtRed && !doorsOpen && !redSignalAlert) {
          const targetCruiseMs =
            preNextSig && preNextSig.aspect === ASPECTS.YELLOW
              ? 14
              : preNextSig && preNextSig.aspect === ASPECTS.RED
              ? 0
              : segLimitMs * 0.88;
          if (trainState.speedMs < targetCruiseMs - 1.5) {
            loopInput = { ...input, throttleNotch: 6, brakeCommand: 0 };
          } else if (trainState.speedMs > targetCruiseMs + 1.5) {
            loopInput = { ...input, throttleNotch: 0, brakeCommand: 0.35 };
          } else {
            loopInput = { ...input, throttleNotch: 2, brakeCommand: 0 };
          }
        }

        const effectiveInput =
          doorsOpen || heldAtRed || redSignalAlert || (overspeedAlert && overspeedAlert.autoBraking)
            ? { ...loopInput, throttleNotch: 0, brakeCommand: 1, emergencyBrake: Boolean(redSignalAlert) }
            : loopInput;

        latestResult = stepPhysics(
          trainState,
          effectiveInput,
          effectiveSpec,
          corridor.segments,
          weather,
          DT
        );
        trainState = latestResult.nextState;

        if (doorsOpen) {
          doorTimerS -= DT;
          if (doorTimerS <= 0) {
            doorsOpen = false;
            doorTimerS = 0;
          }
        }

        if (pendingLaneSwitch) {
          pendingLaneSwitch.timerS -= DT;
          if (pendingLaneSwitch.timerS <= 0) {
            const target = pendingLaneSwitch.targetLane;
            transitions = [
              ...transitions.slice(-6),
              { startM: trainState.positionM, endM: trainState.positionM + 70, fromLane: playerLane, toLane: target },
            ];
            playerLane = target;
            pendingLaneSwitch = null;
          }
        }

        if (clearanceFlag) {
          clearanceFlag.timerS -= DT;
          if (clearanceFlag.timerS <= 0) clearanceFlag = null;
        }

        if (departureHornsRequired && trainState.speedMs > 4.0) {
          departureHornsRequired = false;
          if (departureHornCount >= 3) {
            score += 200;
            lastReward = { text: '+200 3x DEPARTURE HORN BONUS!', id: Date.now() };
          } else {
            score = Math.max(0, score - 100);
            lastReward = { text: '-100 PENALTY: MISSED 3x DEPARTURE HORN!', id: Date.now(), penalty: true };
          }
        }

        if (!overtakeTriggered && trainState.positionM >= 1600 && trainState.positionM <= 1850) {
          overtakeTriggered = true;
          const sidStart = Math.round(trainState.positionM + 40);
          sidingWindow = { startM: sidStart, endM: sidStart + 340 };
          priorityOvertake = {
            active: true,
            stage: 'PROMPT',
            countdownS: 10,
            expressPosM: trainState.positionM - 150,
            hornPlayed: false,
          };
        }

        if (priorityOvertake && priorityOvertake.active) {
          if (priorityOvertake.stage === 'PROMPT' && sidingLane === -1 && trainState.speedMs < 0.4) {
            priorityOvertake.stage = 'COUNTDOWN';
          } else if (priorityOvertake.stage === 'COUNTDOWN') {
            priorityOvertake.countdownS = Math.max(0, priorityOvertake.countdownS - DT);
            priorityOvertake.expressPosM += 42 * DT;
            if (!priorityOvertake.hornPlayed && priorityOvertake.expressPosM >= trainState.positionM - 70) {
              priorityOvertake.hornPlayed = true;
            }
            if (priorityOvertake.countdownS <= 0 && priorityOvertake.expressPosM > trainState.positionM + 140) {
              priorityOvertake.active = false;
              priorityOvertake.stage = 'DONE';
              const mergeStart = trainState.positionM;
              transitions = [
                ...transitions.slice(-6),
                { startM: mergeStart, endM: mergeStart + 65, fromLane: -0.85, toLane: 0 },
              ];
              if (sidingWindow) {
                sidingWindow = { ...sidingWindow, endM: Math.max(sidingWindow.endM, mergeStart + 65) };
              }
              sidingLane = 0;
              clearanceFlag = { color: 'GREEN', text: 'GREEN FLAG — TRACK CLEAR AHEAD!', timerS: 5.0 };
            }
          }
        }

        if (!crossingTriggered && trainState.positionM >= 1520) {
          crossingTriggered = true;
          crossingIncident = { active: true, crossingId: 'XING-2', positionM: 1750, holdS: 3.0 };
        }
        if (
          crossingIncident?.active &&
          playerLane === 0 &&
          sidingLane === 0 &&
          trainState.positionM >= 1742 &&
          trainState.positionM <= 1768
        ) {
          derailed = true;
          collisionInfo = {
            withId: `STALLED VEHICLE AT ${crossingIncident.crossingId}`,
            impactKmh: Math.round(trainState.speedMs * 3.6),
          };
          trainState = { ...trainState, speedMs: 0, accelerationMs2: 0 };
        }
        if (crossingIncident && crossingIncident.active) {
          if (trainState.positionM >= 1700 && trainState.positionM <= 1742 && trainState.speedMs < 0.5) {
            crossingIncident.holdS -= DT;
            if (crossingIncident.holdS <= 0) crossingIncident.active = false;
          }
        }

        const currentBlockIdx = corridor.blocks.findIndex(
          (b) => trainState.positionM >= b.startM && trainState.positionM < b.endM
        );
        if (currentBlockIdx > lastSignalBlockIndex) {
          lastSignalBlockIndex = currentBlockIdx;
          stationTimeRemainingS = 90;
        }

        const nextReqStn = getNextRequiredStation(trainState.positionM, completedStations);
        const waitingAtRed = preNextSig && preNextSig.aspect === ASPECTS.RED;
        const eventPause = Boolean(priorityOvertake?.active || crossingIncident?.active || redSignalAlert);
        if (nextReqStn && !driverOnPlatform && !waitingAtRed && !eventPause) {
          stationTimeRemainingS = Math.max(0, stationTimeRemainingS - DT);
          if (stationTimeRemainingS <= 0) {
            missionFailed = true;
            missionFailReason = `TIME EXPIRED — LATE TO ${nextReqStn.name.toUpperCase()}`;
            trainState = { ...trainState, speedMs: 0, accelerationMs2: 0 };
          }
        }

        if (armedLane !== null && armedLane !== playerLane) {
          const xov = corridor.crossovers.find(
            (c) => trainState.positionM >= c.startM - 10 && trainState.positionM <= c.startM + 25
          );
          if (xov) {
            transitions = [
              ...transitions.slice(-6),
              { startM: xov.startM, endM: xov.endM, fromLane: playerLane, toLane: armedLane },
            ];
            playerLane = armedLane;
            armedLane = null;
          }
        }

        for (let i = 0; i < corridor.stations.length; i += 1) {
          const stn = corridor.stations[i];
          if (
            stn.requiredStop &&
            trainState.positionM >= stn.endM + 20 &&
            trainState.positionM <= stn.endM + 115 &&
            platformChoice !== stn.assignedPlatform
          ) {
            derailed = true;
            collisionInfo = {
              withId: `PARKED TRAIN ON P${platformChoice} (NEED P${stn.assignedPlatform})`,
              impactKmh: Math.round(trainState.speedMs * 3.6),
            };
            trainState = { ...trainState, speedMs: 0, accelerationMs2: 0 };
            break;
          }
          if (
            stn.requiredStop &&
            !completedStations.includes(stn.id) &&
            trainState.positionM > stn.stopBoxEndM + 35
          ) {
            missionFailed = true;
            missionFailReason = `MISSED STATION STOP AT ${stn.name.toUpperCase()}`;
            break;
          }
        }

        aiTrains = aiTrains.map((ai) => {
          let nextPos = ai.positionM + ai.speedMs * ai.direction * DT;
          if (ai.direction === 1 && nextPos > corridor.totalLengthM + 200) nextPos = 900;
          else if (ai.direction === -1 && nextPos < -200) nextPos = corridor.totalLengthM + 100;
          return { ...ai, positionM: nextPos };
        });

        const hit = checkCollision(trainState.positionM, trainSpec.lengthM, playerLane, sidingLane, aiTrains);
        if (hit) {
          derailed = true;
          collisionInfo = {
            withId: hit.id,
            impactKmh: Math.round((trainState.speedMs + hit.speedMs) * 3.6),
          };
          trainState = { ...trainState, speedMs: 0, accelerationMs2: 0 };
        }

        const laneTrains = [
          { id: 'PLAYER', positionM: trainState.positionM, lengthM: trainSpec.lengthM },
          ...aiTrains.filter((ai) => ai.lane === playerLane),
        ];

        const signals = evaluateBlockSignals(
          corridor.blocks,
          laneTrains,
          interlockingRules,
          incidents
        ).map((s) => (s.aspect === ASPECTS.RED ? { ...s, aspect: ASPECTS.YELLOW } : s));

        const spad = detectSPAD(prevPos, trainState.positionM, signals, trainState.speedMs);
        if (spad) {
          spadEvents.push({ ...spad, timestamp: Date.now() });
          redSignalAlert = spad;
          spadClearTimerS = 3.5;
          parentPort.postMessage({ type: 'spad', payload: spad });
        }
        if (redSignalAlert && trainState.speedMs < 0.2) {
          spadClearTimerS -= DT;
          if (spadClearTimerS <= 0) redSignalAlert = null;
        }

        replayBuffer.push({
          t: Number(trainState.elapsedS.toFixed(3)),
          posM: Number(trainState.positionM.toFixed(2)),
          speedMs: Number(trainState.speedMs.toFixed(2)),
          notch: trainState.throttleNotch,
          brake: trainState.brakeCommand,
          sand: trainState.sandActive,
        });
      }

      frameCount += 1;
      accumulator -= DT;

      if (frameCount % 2 === 0) {
        const laneTrains = [
          { id: 'PLAYER', positionM: trainState.positionM, lengthM: trainSpec.lengthM },
          ...aiTrains.filter((ai) => ai.lane === playerLane),
        ];
        const signals = evaluateBlockSignals(
          corridor.blocks,
          laneTrains,
          interlockingRules,
          incidents
        ).map((s) => (s.aspect === ASPECTS.RED ? { ...s, aspect: ASPECTS.YELLOW } : s));
        const nextSignal = getNextSignalAhead(signals, trainState.positionM);
        const targetStopSignal =
          signals.find((s) => s.positionM > trainState.positionM && s.aspect === ASPECTS.RED) ||
          nextSignal ||
          signals[signals.length - 1];

        const brakingCurve = generateBrakingCurve({
          currentPosM: trainState.positionM,
          currentSpeedMs: trainState.speedMs,
          targetStopM: targetStopSignal ? targetStopSignal.positionM : corridor.totalLengthM,
          targetSpeedMs:
            targetStopSignal && targetStopSignal.aspect !== ASPECTS.RED
              ? targetStopSignal.speedLimitMs
              : 0,
          trainSpec,
          trackSegments: corridor.segments,
          weather,
        });

        const aheadOnLane = aiTrains
          .filter((ai) => ai.lane === playerLane && ai.positionM > trainState.positionM)
          .sort((a, b) => a.positionM - b.positionM)[0];
        const opposing = aiTrains.find((ai) => ai.direction === -1 && ai.positionM > trainState.positionM);

        parentPort.postMessage({
          type: 'telemetry',
          payload: {
            train: trainState,
            playerLane,
            platformChoice,
            pantographUp: Boolean(input.pantographUp),
            armedLane,
            transitions,
            aiTrains,
            derailed,
            collisionInfo,
            missionFailed,
            missionFailReason,
            missionComplete,
            redSignalAlert,
            overspeedAlert,
            nearestTrainAheadM: aheadOnLane ? Math.round(aheadOnLane.positionM - trainState.positionM) : null,
            nearestOpposingM: opposing ? Math.round(opposing.positionM - trainState.positionM) : null,
            stationStop: checkStationStop(trainState.positionM, trainState.speedMs, completedStations, doorsOpen),
            nextStation: getNextRequiredStation(trainState.positionM, completedStations),
            doorsOpen,
            driverOnPlatform,
            stationTimeRemainingS: Math.ceil(stationTimeRemainingS),
            crossingIncident,
            priorityOvertake,
            sidingLane,
            sidingWindow,
            score,
            trophies,
            lastReward,
            autoThrottle: Boolean(input.autoThrottle),
            pendingLaneSwitch,
            clearanceFlag,
            departureHornsRequired,
            departureHornCount,
            currentSpeedLimitKmh: Math.round(
              (corridor.segments.find(
                (s) => trainState.positionM >= s.startM && trainState.positionM <= s.endM
              )?.speedLimitMs ?? 38.89) * 3.6
            ),
            forces: latestResult?.forces || { fThrottle: 0, mu: 0.35 },
            track: latestResult?.track || { gradePct: 0 },
            signals,
            nextSignal,
            brakingCurve,
            spadEvents,
            incidents,
            weather,
          },
        });
      }
    }
  }
}

setInterval(tick, 8);

parentPort.on('message', (msg) => {
  switch (msg.type) {
    case 'input':
      input = { ...input, ...msg.payload };
      break;
    case 'lane': {
      const target = Math.max(0, Math.min(2, Number(msg.payload) || 0));
      if (priorityOvertake?.active && priorityOvertake.stage === 'PROMPT' && target <= 0) {
        if (sidingLane !== -1) {
          transitions = [
            ...transitions.slice(-6),
            { startM: trainState.positionM, endM: trainState.positionM + 55, fromLane: playerLane, toLane: -0.85 },
          ];
          sidingLane = -1;
        }
        break;
      }
      if (target === 2) {
        const opposingNearby = aiTrains.some(
          (ai) => ai.lane === 2 && Math.abs(ai.positionM - trainState.positionM) < 1600
        );
        if (opposingNearby) break;
      }
      // Steering only: arm target track; actual turn happens at next predefined switch!
      armedLane = target !== playerLane ? target : null;
      break;
    }
    case 'awardHorn': {
      if (departureHornsRequired) {
        departureHornCount += 1;
      }
      const crossings = [650, 1750, 2950, 4100];
      const pos = trainState.positionM;
      const nearXing = crossings.find((cx) => cx - pos > 0 && cx - pos <= 350 && !rewardedCrossings.includes(cx));
      if (nearXing) {
        rewardedCrossings = [...rewardedCrossings, nearXing];
        score += 150;
        lastReward = { text: '+150 HORN BEFORE CROSSING!', id: Date.now() };
      }
      break;
    }
    case 'platform': {
      platformChoice = Math.max(1, Math.min(4, Number(msg.payload) || 1));
      break;
    }
    case 'openDoors': {
      const stn = checkStationStop(trainState.positionM, trainState.speedMs, completedStations, doorsOpen);
      if (stn && stn.stopped) {
        doorsOpen = true;
        doorTimerS = 3.5;
        driverOnPlatform = true;
        if (!completedStations.includes(stn.id)) {
          completedStations = [...completedStations, stn.id];
          const trophyBonus = stationTimeRemainingS > 25 ? 200 : 0;
          if (trophyBonus > 0) trophies += 1;
          score += 300 + trophyBonus;
          lastReward = {
            text: trophyBonus > 0 ? `+500 EARLY TROPHY 🏆!` : '+300 STATION STOP!',
            id: Date.now(),
          };
          stationTimeRemainingS = 90;
          departureHornsRequired = true;
          departureHornCount = 0;
          const fullStn = corridor.stations.find((s) => s.id === stn.id);
          if (fullStn?.isFinal) {
            missionComplete = true;
            driverOnPlatform = false;
          }
        }
      }
      break;
    }
    case 'exitPlatform': {
      driverOnPlatform = false;
      doorsOpen = false;
      break;
    }
    case 'ackRed': {
      redSignalAlert = null;
      break;
    }
    case 'weather':
      weather = msg.payload || WEATHER_CONDITIONS.DRY;
      break;
    case 'difficulty':
      difficulty = msg.payload || 'MEDIUM';
      stationTimeRemainingS = difficulty === 'EASY' ? 110 : difficulty === 'HARD' ? 70 : 90;
      break;
    case 'incident': {
      const { type, blockId, active } = msg.payload;
      incidents = incidents.filter((i) => !(i.type === type && i.blockId === blockId));
      if (active) incidents.push({ id: `${type}-${blockId}`, type, blockId, active: true });
      break;
    }
    case 'pause':
      paused = Boolean(msg.payload);
      break;
    case 'reset':
      trainState = createInitialTrainState({ positionM: 180 });
      playerLane = 0;
      platformChoice = 1;
      armedLane = null;
      transitions = [];
      aiTrains = createInitialAITrains();
      derailed = false;
      collisionInfo = null;
      missionFailed = false;
      missionFailReason = null;
      missionComplete = false;
      completedStations = [];
      doorsOpen = false;
      doorTimerS = 0;
      driverOnPlatform = false;
      stationTimeRemainingS = 90;
      lastSignalBlockIndex = 0;
      redSignalAlert = null;
      overspeedAlert = null;
      overspeedTimerS = 15;
      spadClearTimerS = 0;
      crossingIncident = null;
      crossingTriggered = Math.random() > 0.55;
      priorityOvertake = null;
      overtakeTriggered = Math.random() > 0.65;
      sidingLane = 0;
      sidingWindow = null;
      pendingLaneSwitch = null;
      clearanceFlag = null;
      departureHornsRequired = true;
      departureHornCount = 0;
      score = 0;
      trophies = 0;
      rewardedCrossings = [];
      lastReward = null;
      input = { throttleNotch: 0, brakeCommand: 0, emergencyBrake: false, sandActive: false };
      spadEvents = [];
      incidents = [];
      replayBuffer.clear();
      break;
    case 'getReplay':
      parentPort.postMessage({ type: 'replay', payload: replayBuffer.snapshot() });
      break;
    default:
      break;
  }
});
