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

/**
 * Unified simulation hook:
 * - In Electron: streams 60Hz worker telemetry over IPC.
 * - In Browser: runs the exact same deterministic 60Hz @signallock/shared loop locally.
 */
export function useSimulation() {
  const [telemetry, setTelemetry] = useState(null);
  const [input, setInputState] = useState({
    throttleNotch: 0,
    brakeCommand: 0,
    emergencyBrake: false,
    sandActive: false,
  });
  const [weather, setWeatherState] = useState(WEATHER_CONDITIONS.DRY);
  const [incidents, setIncidentsState] = useState([]);
  const [paused, setPausedState] = useState(false);

  const localRef = useRef({
    train: createInitialTrainState({ positionM: 80 }),
    input: { throttleNotch: 0, brakeCommand: 0, emergencyBrake: false, sandActive: false },
    weather: WEATHER_CONDITIONS.DRY,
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

    // Browser fallback fixed-timestep 60Hz loop
    let rafId;
    const loop = (now) => {
      const sim = localRef.current;
      const elapsedS = Math.min((now - sim.lastTime) / 1000, 0.1);
      sim.lastTime = now;

      if (!sim.paused) {
        sim.accumulator += elapsedS;
        let latestResult = null;

        while (sim.accumulator >= DT) {
          const prevPos = sim.train.positionM;
          latestResult = stepPhysics(
            sim.train,
            sim.input,
            DEFAULT_TRAIN_SPEC,
            VERTICAL_SLICE_CORRIDOR.segments,
            sim.weather,
            DT
          );
          sim.train = latestResult.nextState;

          const signals = evaluateBlockSignals(
            VERTICAL_SLICE_CORRIDOR.blocks,
            [{ id: 'PLAYER', positionM: sim.train.positionM, lengthM: DEFAULT_TRAIN_SPEC.lengthM }],
            [],
            sim.incidents
          );

          const spad = detectSPAD(prevPos, sim.train.positionM, signals, sim.train.speedMs);
          if (spad) {
            sim.spadEvents = [...sim.spadEvents, { ...spad, timestamp: Date.now() }];
          }

          sim.accumulator -= DT;
        }

        if (latestResult) {
          const signals = evaluateBlockSignals(
            VERTICAL_SLICE_CORRIDOR.blocks,
            [{ id: 'PLAYER', positionM: sim.train.positionM, lengthM: DEFAULT_TRAIN_SPEC.lengthM }],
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

          setTelemetry({
            train: sim.train,
            forces: latestResult.forces,
            track: latestResult.track,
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

  const setWeather = useCallback((nextWeather) => {
    setWeatherState(nextWeather);
    if (hasElectronIPC()) {
      window.signallockIPC.setWeather(nextWeather);
    } else {
      localRef.current.weather = nextWeather;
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
      localRef.current.train = createInitialTrainState({ positionM: 80 });
      localRef.current.input = cleanInput;
      localRef.current.incidents = [];
      localRef.current.spadEvents = [];
    }
  }, []);

  return {
    telemetry,
    input,
    weather,
    incidents,
    paused,
    isElectron: hasElectronIPC(),
    updateInput,
    setWeather,
    toggleIncident,
    togglePause,
    reset,
  };
}
