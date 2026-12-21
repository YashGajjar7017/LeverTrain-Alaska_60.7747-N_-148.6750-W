const {
  DT,
  GRAVITY,
  WEATHER_CONDITIONS,
  WEATHER_ADHESION,
  SAND_ADHESION_BONUS,
  MAX_ADHESION,
  DEFAULT_TRAIN_SPEC,
} = require('./constants');

/**
 * Look up track gradient (% grade) and curve radius (m) at a given position.
 * @param {Array<{startM:number, endM:number, gradePct:number, curveRadiusM?:number}>} segments
 * @param {number} positionM
 * @returns {{ gradePct: number, curveRadiusM: number }}
 */
function getTrackProfileAt(segments, positionM) {
  if (!Array.isArray(segments) || segments.length === 0) {
    return { gradePct: 0, curveRadiusM: 0 };
  }
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (positionM >= seg.startM && positionM <= seg.endM) {
      return {
        gradePct: seg.gradePct || 0,
        curveRadiusM: seg.curveRadiusM || 0,
      };
    }
  }
  const last = segments[segments.length - 1];
  if (positionM > last.endM) {
    return { gradePct: last.gradePct || 0, curveRadiusM: last.curveRadiusM || 0 };
  }
  const first = segments[0];
  return { gradePct: first.gradePct || 0, curveRadiusM: first.curveRadiusM || 0 };
}

/**
 * Compute effective wheel-rail adhesion coefficient (mu).
 */
function computeEffectiveAdhesion(weather, sandActive, sandLevel, flatSpotSeverity = 0) {
  const base = WEATHER_ADHESION[weather] ?? WEATHER_ADHESION[WEATHER_CONDITIONS.DRY];
  const sandBonus = sandActive && sandLevel > 0 ? SAND_ADHESION_BONUS : 0;
  const flatPenalty = Math.min(0.08, flatSpotSeverity * 0.04);
  return Math.max(0.08, Math.min(MAX_ADHESION, base + sandBonus - flatPenalty));
}

/**
 * Compute instantaneous forces (Newtons) acting on the train.
 * Equation: acceleration = (F_throttle - F_brake - F_grade - F_drag) / m_effective
 */
function computeForces(state, input, trainSpec = DEFAULT_TRAIN_SPEC, trackProfile = {}) {
  const speed = Math.max(0, state.speedMs || 0);
  const notch = Math.max(0, Math.min(trainSpec.throttleNotches, Math.round(input.throttleNotch || 0)));
  const emergency = Boolean(input.emergencyBrake);
  const brakeCmd = emergency ? 1.0 : Math.max(0, Math.min(1, input.brakeCommand || 0));
  const weather = trackProfile.weather || WEATHER_CONDITIONS.DRY;
  const gradePct = trackProfile.gradePct || 0;
  const curveRadiusM = trackProfile.curveRadiusM || 0;

  const mu = computeEffectiveAdhesion(
    weather,
    Boolean(input.sandActive),
    state.sandLevel ?? 1,
    state.flatSpotSeverity || 0
  );

  const mEffective = trainSpec.massKg * (trainSpec.rotationalMassFactor || 1.06);
  const poweredRatio = trainSpec.poweredAxleRatio ?? 0.5;
  const maxTractionAdhesionN = mu * (trainSpec.massKg * poweredRatio) * GRAVITY;
  const maxBrakeAdhesionN = mu * trainSpec.massKg * GRAVITY;

  // Throttle force (power & tractive-effort limited)
  let fThrottle = 0;
  let wheelSlip = false;
  if (notch > 0 && brakeCmd < 0.05 && !emergency) {
    const frac = notch / trainSpec.throttleNotches;
    const requestedEffort = trainSpec.maxTractiveEffortN * frac;
    const powerLimitedEffort = (trainSpec.maxPowerW * frac) / Math.max(speed, 1.5);
    const rawThrottle = Math.min(requestedEffort, powerLimitedEffort);

    if (rawThrottle > maxTractionAdhesionN) {
      wheelSlip = true;
      // Kinetic slip reduces usable traction to 72% of adhesion limit
      fThrottle = maxTractionAdhesionN * 0.72;
    } else {
      fThrottle = rawThrottle;
    }
  }

  // Braking force (dynamic + air brake, blended)
  let fBrake = 0;
  let wheelLock = false;
  if (brakeCmd > 0) {
    const dynamicFade = speed > 2.5 ? 1.0 : speed / 2.5;
    const fDynamic = trainSpec.maxDynamicBrakeN * brakeCmd * dynamicFade;
    const airFactor = emergency ? 1.15 : 1.0;
    const fAir = trainSpec.maxAirBrakeN * brakeCmd * airFactor;
    const rawBrake = fDynamic + fAir;

    if (rawBrake > maxBrakeAdhesionN && speed > 0.5) {
      wheelLock = true;
      fBrake = maxBrakeAdhesionN * 0.68;
    } else {
      fBrake = rawBrake;
    }
  }

  // Grade resistance (positive = uphill)
  const gradeAngleRad = Math.atan(gradePct / 100);
  const fGrade = trainSpec.massKg * GRAVITY * Math.sin(gradeAngleRad);

  // Rolling + aerodynamic + curvature drag
  const davis = trainSpec.davisA + trainSpec.davisB * speed + trainSpec.davisC * speed * speed;
  const curveDrag =
    curveRadiusM > 0
      ? (600 / Math.max(curveRadiusM, 50)) * (trainSpec.massKg / 1000) * GRAVITY * 0.001
      : 0;
  const fDrag = speed > 0.01 ? davis + curveDrag : 0;

  const netForce = fThrottle - fBrake - fGrade - fDrag;
  const accelerationMs2 = netForce / mEffective;

  return {
    fThrottle,
    fBrake,
    fGrade,
    fDrag,
    netForce,
    mEffective,
    accelerationMs2,
    mu,
    wheelSlip,
    wheelLock,
  };
}

/**
 * Create an initial train physics state.
 */
function createInitialTrainState(overrides = {}) {
  return {
    positionM: 0,
    speedMs: 0,
    accelerationMs2: 0,
    throttleNotch: 0,
    brakeCommand: 0,
    emergencyBrake: false,
    sandActive: false,
    sandLevel: 1.0, // 0..1
    flatSpotSeverity: 0, // 0..1
    wheelSlip: false,
    wheelLock: false,
    slackExtensionM: 0,
    energyKwh: 0,
    odometerM: 0,
    elapsedS: 0,
    ...overrides,
  };
}

/**
 * Advance the train physics state by one fixed timestep dt (default 1/60s).
 * Pure, deterministic function suitable for worker threads and unit tests.
 */
function stepPhysics(
  state,
  input = {},
  trainSpec = DEFAULT_TRAIN_SPEC,
  trackSegments = [],
  weather = WEATHER_CONDITIONS.DRY,
  dt = DT
) {
  const { gradePct, curveRadiusM } = getTrackProfileAt(trackSegments, state.positionM);
  const forces = computeForces(state, input, trainSpec, {
    weather,
    gradePct,
    curveRadiusM,
  });

  const prevSpeed = Math.max(0, state.speedMs || 0);
  let nextSpeed = prevSpeed + forces.accelerationMs2 * dt;

  // Prevent rolling backward when brakes are holding or speed hits zero
  if (nextSpeed <= 0) {
    nextSpeed = 0;
  }
  if (nextSpeed > trainSpec.maxSpeedMs) {
    nextSpeed = trainSpec.maxSpeedMs;
  }

  // Trapezoidal integration for accurate stopping distance
  const avgSpeed = 0.5 * (prevSpeed + nextSpeed);
  const deltaPos = avgSpeed * dt;
  const nextPosition = state.positionM + deltaPos;

  // Sand consumption & flat-spot accumulation
  const sandUsed = input.sandActive && state.sandLevel > 0 ? 0.018 * dt : 0;
  const nextSandLevel = Math.max(0, (state.sandLevel ?? 1) - sandUsed);
  const flatSpotDelta = forces.wheelLock && !input.sandActive ? 0.04 * dt : 0;
  const nextFlatSpot = Math.min(1, (state.flatSpotSeverity || 0) + flatSpotDelta);

  // Coupler slack model (damped response to acceleration)
  const targetSlack = Math.max(-0.35, Math.min(0.35, forces.accelerationMs2 * 0.15));
  const nextSlack = state.slackExtensionM + (targetSlack - state.slackExtensionM) * Math.min(1, dt * 4);

  // Traction energy consumption (kWh)
  const mechPowerW = Math.max(0, forces.fThrottle * avgSpeed);
  const regenPowerW =
    input.brakeCommand > 0 && !input.emergencyBrake && prevSpeed > 2.5
      ? Math.min(trainSpec.maxDynamicBrakeN, forces.fBrake) * avgSpeed * 0.35
      : 0;
  const deltaKwh = ((mechPowerW - regenPowerW) * dt) / 3600000;

  const nextState = {
    ...state,
    positionM: nextPosition,
    speedMs: nextSpeed,
    accelerationMs2: nextSpeed === 0 && prevSpeed === 0 ? 0 : forces.accelerationMs2,
    throttleNotch: Math.max(0, Math.min(trainSpec.throttleNotches, Math.round(input.throttleNotch || 0))),
    brakeCommand: input.emergencyBrake ? 1 : Math.max(0, Math.min(1, input.brakeCommand || 0)),
    emergencyBrake: Boolean(input.emergencyBrake),
    sandActive: Boolean(input.sandActive && nextSandLevel > 0),
    sandLevel: nextSandLevel,
    flatSpotSeverity: nextFlatSpot,
    wheelSlip: forces.wheelSlip,
    wheelLock: forces.wheelLock,
    slackExtensionM: nextSlack,
    energyKwh: Math.max(0, (state.energyKwh || 0) + deltaKwh),
    odometerM: (state.odometerM || 0) + deltaPos,
    elapsedS: (state.elapsedS || 0) + dt,
  };

  return {
    nextState,
    forces,
    track: { gradePct, curveRadiusM, weather },
  };
}

/**
 * Deterministic stopping distance (meters) from a given speed under service or emergency braking.
 * Simulates using the exact 60Hz stepPhysics loop so the result matches runtime physics 1:1.
 */
function calculateStoppingDistance(
  speedMs,
  trainSpec = DEFAULT_TRAIN_SPEC,
  options = {}
) {
  const {
    brakeCommand = 0.85,
    emergencyBrake = false,
    weather = WEATHER_CONDITIONS.DRY,
    trackSegments = [],
    startPositionM = 0,
    sandActive = false,
    dt = DT,
  } = options;

  if (speedMs <= 0.01) return 0;

  let simState = createInitialTrainState({
    positionM: startPositionM,
    speedMs,
  });

  const maxSteps = 60 * 300; // 5 minutes safety cap
  for (let i = 0; i < maxSteps; i += 1) {
    if (simState.speedMs <= 0.001) break;
    const { nextState } = stepPhysics(
      simState,
      { throttleNotch: 0, brakeCommand, emergencyBrake, sandActive },
      trainSpec,
      trackSegments,
      weather,
      dt
    );
    simState = nextState;
  }

  return simState.positionM - startPositionM;
}

/**
 * Generate an ATP Advisory Braking Curve from currentPosM to targetStopM.
 * Uses reverse-time fixed-timestep integration from targetSpeedMs at targetStopM
 * so the HUD curve reflects exact grade, drag, and adhesion limits.
 */
function generateBrakingCurve({
  currentPosM,
  currentSpeedMs,
  targetStopM,
  targetSpeedMs = 0,
  trainSpec = DEFAULT_TRAIN_SPEC,
  trackSegments = [],
  weather = WEATHER_CONDITIONS.DRY,
  serviceBrakeLevel = 0.78,
  samples = 32,
}) {
  const distanceToTarget = Math.max(0, targetStopM - currentPosM);
  const stoppingDistService = calculateStoppingDistance(currentSpeedMs, trainSpec, {
    brakeCommand: serviceBrakeLevel,
    weather,
    trackSegments,
    startPositionM: currentPosM,
  });
  const stoppingDistEmergency = calculateStoppingDistance(currentSpeedMs, trainSpec, {
    brakeCommand: 1.0,
    emergencyBrake: true,
    weather,
    trackSegments,
    startPositionM: currentPosM,
  });

  const mu = computeEffectiveAdhesion(weather, false, 1, 0);
  const maxBrakeDecel = mu * GRAVITY * 0.78;
  const serviceDecel = Math.min(
    maxBrakeDecel,
    ((trainSpec.maxAirBrakeN + trainSpec.maxDynamicBrakeN) * serviceBrakeLevel) /
      (trainSpec.massKg * trainSpec.rotationalMassFactor)
  );
  const emergencyDecel = Math.min(
    mu * GRAVITY * 0.92,
    ((trainSpec.maxAirBrakeN * 1.15 + trainSpec.maxDynamicBrakeN)) /
      (trainSpec.massKg * trainSpec.rotationalMassFactor)
  );

  const points = [];
  const span = Math.max(distanceToTarget, 200);
  for (let i = 0; i <= samples; i += 1) {
    const dFromCurrent = (span * i) / samples;
    const dRemaining = Math.max(0, targetStopM - (currentPosM + dFromCurrent));
    const { gradePct } = getTrackProfileAt(trackSegments, currentPosM + dFromCurrent);
    const gradeDecel = GRAVITY * (gradePct / 100);

    const effServiceDecel = Math.max(0.25, serviceDecel + gradeDecel);
    const effEmergDecel = Math.max(0.35, emergencyDecel + gradeDecel);

    const vService = Math.min(
      trainSpec.maxSpeedMs,
      Math.sqrt(targetSpeedMs * targetSpeedMs + 2 * effServiceDecel * dRemaining)
    );
    const vEmergency = Math.min(
      trainSpec.maxSpeedMs,
      Math.sqrt(targetSpeedMs * targetSpeedMs + 2 * effEmergDecel * dRemaining)
    );

    points.push({
      positionM: currentPosM + dFromCurrent,
      distanceFromTrainM: dFromCurrent,
      serviceCurveMs: vService,
      emergencyCurveMs: vEmergency,
    });
  }

  const ceilingAtTrain = points[0]?.serviceCurveMs ?? trainSpec.maxSpeedMs;
  const emergAtTrain = points[0]?.emergencyCurveMs ?? trainSpec.maxSpeedMs;

  let advisoryStatus = 'NORMAL';
  if (currentSpeedMs > emergAtTrain && distanceToTarget < stoppingDistEmergency * 1.05) {
    advisoryStatus = 'ATP_INTERVENTION';
  } else if (currentSpeedMs > ceilingAtTrain || stoppingDistService > distanceToTarget * 0.95) {
    advisoryStatus = 'OVERSPEED_WARNING';
  }

  return {
    points,
    distanceToTargetM: distanceToTarget,
    stoppingDistServiceM: stoppingDistService,
    stoppingDistEmergencyM: stoppingDistEmergency,
    ceilingSpeedMs: ceilingAtTrain,
    advisoryStatus,
  };
}

module.exports = {
  getTrackProfileAt,
  computeEffectiveAdhesion,
  computeForces,
  createInitialTrainState,
  stepPhysics,
  calculateStoppingDistance,
  generateBrakingCurve,
};
