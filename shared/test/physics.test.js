const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DT,
  ASPECTS,
  WEATHER_CONDITIONS,
  DEFAULT_TRAIN_SPEC,
  createInitialTrainState,
  stepPhysics,
  calculateStoppingDistance,
  generateBrakingCurve,
  evaluateBlockSignals,
  detectSPAD,
  VERTICAL_SLICE_CORRIDOR,
} = require('../index');

test('stepPhysics is deterministic across identical 60Hz runs', () => {
  let stateA = createInitialTrainState();
  let stateB = createInitialTrainState();

  for (let i = 0; i < 600; i += 1) {
    const input = { throttleNotch: i < 300 ? 6 : 0, brakeCommand: i >= 300 ? 0.6 : 0 };
    stateA = stepPhysics(stateA, input, DEFAULT_TRAIN_SPEC, VERTICAL_SLICE_CORRIDOR.segments, WEATHER_CONDITIONS.DRY, DT).nextState;
    stateB = stepPhysics(stateB, input, DEFAULT_TRAIN_SPEC, VERTICAL_SLICE_CORRIDOR.segments, WEATHER_CONDITIONS.DRY, DT).nextState;
  }

  assert.equal(stateA.positionM, stateB.positionM);
  assert.equal(stateA.speedMs, stateB.speedMs);
  assert.equal(stateA.energyKwh, stateB.energyKwh);
});

test('calculateStoppingDistance increases in wet conditions and matches 60Hz simulation', () => {
  const initialSpeed = 30; // m/s (108 km/h)
  const dryDist = calculateStoppingDistance(initialSpeed, DEFAULT_TRAIN_SPEC, {
    brakeCommand: 0.85,
    weather: WEATHER_CONDITIONS.DRY,
  });
  const wetDist = calculateStoppingDistance(initialSpeed, DEFAULT_TRAIN_SPEC, {
    brakeCommand: 0.85,
    weather: WEATHER_CONDITIONS.WET,
  });

  assert.ok(dryDist > 200, `Expected dry stopping distance > 200m, got ${dryDist}`);
  assert.ok(wetDist >= dryDist, `Expected wet stopping distance (${wetDist}) >= dry (${dryDist})`);

  // Verify 1:1 match with manual stepPhysics loop
  let state = createInitialTrainState({ speedMs: initialSpeed });
  for (let i = 0; i < 60 * 300; i += 1) {
    if (state.speedMs <= 0.001) break;
    state = stepPhysics(
      state,
      { throttleNotch: 0, brakeCommand: 0.85 },
      DEFAULT_TRAIN_SPEC,
      [],
      WEATHER_CONDITIONS.DRY,
      DT
    ).nextState;
  }
  assert.ok(Math.abs(state.positionM - dryDist) < 1e-6);
});

test('generateBrakingCurve flags OVERSPEED_WARNING when too fast for target stop', () => {
  const curve = generateBrakingCurve({
    currentPosM: 900,
    currentSpeedMs: 35,
    targetStopM: 1200,
    targetSpeedMs: 0,
    trainSpec: DEFAULT_TRAIN_SPEC,
    weather: WEATHER_CONDITIONS.DRY,
  });

  assert.equal(curve.points.length, 33);
  assert.ok(curve.stoppingDistServiceM > 300);
  assert.notEqual(curve.advisoryStatus, 'NORMAL');
});

test('4-aspect signaling propagates RED -> YELLOW -> DOUBLE_YELLOW -> GREEN', () => {
  const blocks = VERTICAL_SLICE_CORRIDOR.blocks;
  // Train occupying BLK-5 (end block, 4000-5000m)
  const trains = [{ id: 'PLAYER', positionM: 4300, lengthM: 160 }];
  const signals = evaluateBlockSignals(blocks, trains);

  // SIG-105 is endOfLine -> RED
  assert.equal(signals[4].aspect, ASPECTS.RED);
  // SIG-104 protects occupied BLK-5 -> RED
  assert.equal(signals[3].aspect, ASPECTS.RED);
  // SIG-103 sees SIG-104 RED -> YELLOW
  assert.equal(signals[2].aspect, ASPECTS.YELLOW);
  // SIG-102 sees SIG-103 YELLOW -> DOUBLE_YELLOW
  assert.equal(signals[1].aspect, ASPECTS.DOUBLE_YELLOW);
});

test('detectSPAD catches crossing a RED signal', () => {
  const signals = [
    { signalId: 'SIG-102', blockId: 'BLK-2', positionM: 2400, aspect: ASPECTS.RED, reason: 'BLOCK_OCCUPIED' },
  ];
  const noSpad = detectSPAD(2390, 2399, signals, 12);
  assert.equal(noSpad, null);

  const spad = detectSPAD(2399, 2402, signals, 12);
  assert.ok(spad);
  assert.equal(spad.signalId, 'SIG-102');
});
