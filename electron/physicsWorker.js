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

const replayBuffer = new ReplayRingBuffer(3600); // 60s @ 60Hz

let corridor = VERTICAL_SLICE_CORRIDOR;
let weather = WEATHER_CONDITIONS.DRY;
let trainSpec = DEFAULT_TRAIN_SPEC;
let trainState = createInitialTrainState({ positionM: 80 });
let input = {
  throttleNotch: 0,
  brakeCommand: 0,
  emergencyBrake: false,
  sandActive: false,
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
    // Clamp max frame delta to 0.1s to avoid spiral of death on system sleep
    accumulator += Math.min(elapsedS, 0.1);

    while (accumulator >= DT) {
      const prevPos = trainState.positionM;
      const { nextState, forces, track } = stepPhysics(
        trainState,
        input,
        trainSpec,
        corridor.segments,
        weather,
        DT
      );

      const signals = evaluateBlockSignals(
        corridor.blocks,
        [{ id: 'PLAYER', positionM: nextState.positionM, lengthM: trainSpec.lengthM }],
        interlockingRules,
        incidents
      );

      const spad = detectSPAD(prevPos, nextState.positionM, signals, nextState.speedMs);
      if (spad) {
        spadEvents.push({ ...spad, timestamp: Date.now() });
        parentPort.postMessage({ type: 'spad', payload: spad });
      }

      trainState = nextState;
      replayBuffer.push({
        t: Number(nextState.elapsedS.toFixed(3)),
        posM: Number(nextState.positionM.toFixed(2)),
        speedMs: Number(nextState.speedMs.toFixed(2)),
        notch: nextState.throttleNotch,
        brake: nextState.brakeCommand,
        sand: nextState.sandActive,
      });

      frameCount += 1;
      accumulator -= DT;

      // Emit telemetry snapshot at 30Hz (every 2 physics steps) to keep IPC light
      if (frameCount % 2 === 0) {
        const nextSignal = getNextSignalAhead(signals, trainState.positionM);
        const targetStopSignal =
          signals.find((s) => s.positionM > trainState.positionM && s.aspect === ASPECTS.RED) ||
          nextSignal ||
          signals[signals.length - 1];

        const brakingCurve = generateBrakingCurve({
          currentPosM: trainState.positionM,
          currentSpeedMs: trainState.speedMs,
          targetStopM: targetStopSignal ? targetStopSignal.positionM : corridor.totalLengthM,
          targetSpeedMs: targetStopSignal && targetStopSignal.aspect !== ASPECTS.RED ? targetStopSignal.speedLimitMs : 0,
          trainSpec,
          trackSegments: corridor.segments,
          weather,
        });

        parentPort.postMessage({
          type: 'telemetry',
          payload: {
            train: trainState,
            forces,
            track,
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
    case 'weather':
      weather = msg.payload || WEATHER_CONDITIONS.DRY;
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
      trainState = createInitialTrainState({ positionM: 80 });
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
