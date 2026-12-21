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
      id: 'AI-FREIGHT-204',
      lane: 1, // Right track (same direction, slower freight ahead)
      positionM: 1550,
      speedMs: 12,
      lengthM: 140,
      direction: 1,
    },
    {
      id: 'AI-ALASKA-EXP',
      lane: 0, // Left track (opposing departure coming from opposite end)
      positionM: 4300,
      speedMs: 22,
      lengthM: 150,
      direction: -1,
    },
  ];
}

/**
 * Unified simulation hook with 2-track AI traffic, 4-aspect signaling,
 * SPAD detection, and 60Hz deterministic physics.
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
    train: createInitialTrainState({ positionM: 180 }),
    playerLane: 1, // Start on Right Track (outbound)
    aiTrains: createInitialAITrains(),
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

          // Advance AI trains along their respective tracks
          sim.aiTrains = sim.aiTrains.map((ai) => {
            let nextPos = ai.positionM + ai.speedMs * ai.direction * DT;
            if (ai.direction === 1 && nextPos > VERTICAL_SLICE_CORRIDOR.totalLengthM + 200) {
              nextPos = 900;
            } else if (ai.direction === -1 && nextPos < -200) {
              nextPos = VERTICAL_SLICE_CORRIDOR.totalLengthM + 100;
            }
            return { ...ai, positionM: nextPos };
          });

          // Evaluate 4-aspect signals for the player's current lane (including AI trains on that lane)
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

          const spad = detectSPAD(prevPos, sim.train.positionM, signals, sim.train.speedMs);
          if (spad) {
            sim.spadEvents = [...sim.spadEvents, { ...spad, timestamp: Date.now() }];
          }

          sim.accumulator -= DT;
        }

        if (latestResult) {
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

          setTelemetry({
            train: sim.train,
            playerLane: sim.playerLane,
            aiTrains: sim.aiTrains,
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

  const setPlayerLane = useCallback((lane) => {
    if (hasElectronIPC()) {
      window.signallockIPC.setLane(lane);
    } else {
      localRef.current.playerLane = lane;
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
      localRef.current.playerLane = 1;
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
    setPlayerLane,
    setWeather,
    toggleIncident,
    togglePause,
    reset,
  };
}
