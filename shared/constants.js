/**
 * Shared constants for SignalLock physics, signaling, and weather models.
 */

const DT = 1 / 60; // Fixed 60Hz physics timestep (seconds)
const GRAVITY = 9.80665; // m/s^2

const ASPECTS = Object.freeze({
  RED: 'RED',
  YELLOW: 'YELLOW',
  DOUBLE_YELLOW: 'DOUBLE_YELLOW',
  GREEN: 'GREEN',
});

// Advisory speed limits (m/s) associated with 4-aspect cab signaling
const ASPECT_SPEED_LIMITS = Object.freeze({
  [ASPECTS.RED]: 0,
  [ASPECTS.YELLOW]: 15, // 54 km/h
  [ASPECTS.DOUBLE_YELLOW]: 25, // 90 km/h
  [ASPECTS.GREEN]: 38.89, // 140 km/h
});

const WEATHER_CONDITIONS = Object.freeze({
  DRY: 'DRY',
  WET: 'WET',
  FOG: 'FOG',
});

// Wheel-rail adhesion coefficient (mu) by weather
const WEATHER_ADHESION = Object.freeze({
  [WEATHER_CONDITIONS.DRY]: 0.35,
  [WEATHER_CONDITIONS.WET]: 0.21,
  [WEATHER_CONDITIONS.FOG]: 0.27,
});

// Visibility distance (meters) for cab/trackside sightlines
const WEATHER_VISIBILITY_M = Object.freeze({
  [WEATHER_CONDITIONS.DRY]: 1200,
  [WEATHER_CONDITIONS.WET]: 750,
  [WEATHER_CONDITIONS.FOG]: 220,
});

const SAND_ADHESION_BONUS = 0.09;
const MAX_ADHESION = 0.38;

const DEFAULT_TRAIN_SPEC = Object.freeze({
  id: 'express-emu-6',
  name: 'Class 390 Express EMU',
  massKg: 420000, // 420 tonnes
  rotationalMassFactor: 1.06,
  poweredAxleRatio: 0.5, // 50% of axles are powered for traction
  lengthM: 160,
  maxTractiveEffortN: 320000, // 320 kN
  maxPowerW: 4800000, // 4.8 MW
  maxAirBrakeN: 390000, // 390 kN
  maxDynamicBrakeN: 175000, // 175 kN
  davisA: 6200, // N (rolling resistance)
  davisB: 135, // N/(m/s)
  davisC: 9.2, // N/(m/s)^2 (aero drag)
  throttleNotches: 8,
  maxSpeedMs: 41.67, // 150 km/h
});

module.exports = {
  DT,
  GRAVITY,
  ASPECTS,
  ASPECT_SPEED_LIMITS,
  WEATHER_CONDITIONS,
  WEATHER_ADHESION,
  WEATHER_VISIBILITY_M,
  SAND_ADHESION_BONUS,
  MAX_ADHESION,
  DEFAULT_TRAIN_SPEC,
};
