import React, { useEffect, useState } from 'react';
import { WEATHER_CONDITIONS } from '@signallock/shared';
import { soundEngine } from '../utils/soundEngine';

/**
 * Tactile Locomotive Cab Control Desk with vertical Throttle & Brake Levers,
 * Horn/Bell/Headlight/Sander controls, and keyboard bindings.
 */
export default function CabControlDesk({
  input,
  weather,
  incidents,
  paused,
  headlightOn,
  hornActive,
  onToggleHeadlight,
  onHornChange,
  onInputChange,
  onWeatherChange,
  onToggleIncident,
  onTogglePause,
  onReset,
}) {
  const [bellOn, setBellOn] = useState(false);

  const toggleBell = () => {
    const next = !bellOn;
    setBellOn(next);
    soundEngine.toggleBell(next);
  };

  // Keyboard cab controls: W/S throttle, A/D brake, Space emergency, X sand, H horn, B bell, L headlight
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT') return;
      const key = e.key.toLowerCase();
      if (key === 'w') {
        const nextNotch = Math.min(8, input.throttleNotch + 1);
        if (nextNotch !== input.throttleNotch) soundEngine.playNotchClick(380 + nextNotch * 25);
        onInputChange({ throttleNotch: nextNotch, emergencyBrake: false });
      } else if (key === 's') {
        const nextNotch = Math.max(0, input.throttleNotch - 1);
        if (nextNotch !== input.throttleNotch) soundEngine.playNotchClick(360 + nextNotch * 25);
        onInputChange({ throttleNotch: nextNotch });
      } else if (key === 'd') {
        soundEngine.playNotchClick(300);
        onInputChange({ brakeCommand: Math.min(1, Number((input.brakeCommand + 0.15).toFixed(2))) });
      } else if (key === 'a') {
        soundEngine.playNotchClick(320);
        onInputChange({ brakeCommand: Math.max(0, Number((input.brakeCommand - 0.15).toFixed(2))) });
      } else if (key === ' ') {
        e.preventDefault();
        onInputChange({ emergencyBrake: !input.emergencyBrake, throttleNotch: 0 });
      } else if (key === 'x') {
        onInputChange({ sandActive: !input.sandActive });
      } else if (key === 'h' && !e.repeat) {
        onHornChange(true);
        soundEngine.startHorn();
      } else if (key === 'b' && !e.repeat) {
        toggleBell();
      } else if (key === 'l' && !e.repeat) {
        onToggleHeadlight();
      }
    };

    const onKeyUp = (e) => {
      if (e.key.toLowerCase() === 'h') {
        onHornChange(false);
        soundEngine.stopHorn();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  const hasPhantomRed = incidents.some((i) => i.type === 'PHANTOM_RED' && i.blockId === 'BLK-3');

  return (
    <div className="controls-grid">
      {/* Throttle Lever */}
      <div className="glass-panel">
        <div className="panel-title">
          <span>Throttle Lever (W / S)</span>
          <span>NOTCH {input.throttleNotch} / 8</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <input
            type="range"
            min="0"
            max="8"
            step="1"
            value={input.throttleNotch}
            onChange={(e) => {
              const n = parseInt(e.target.value, 10);
              soundEngine.playNotchClick(380 + n * 25);
              onInputChange({ throttleNotch: n, emergencyBrake: false });
            }}
            style={{ flex: 1, accentColor: '#38bdf8', height: '24px', cursor: 'pointer' }}
          />
        </div>
        <div className="notch-row">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <button
              key={n}
              type="button"
              className={`notch-btn ${input.throttleNotch === n ? 'active' : ''}`}
              onClick={() => {
                soundEngine.playNotchClick(380 + n * 25);
                onInputChange({ throttleNotch: n, emergencyBrake: false });
              }}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {/* Brake Lever & Cab Auxiliaries */}
      <div className="glass-panel">
        <div className="panel-title">
          <span>Train Brake Lever (A / D)</span>
          <span>{Math.round(input.brakeCommand * 100)}%</span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={input.brakeCommand}
          onChange={(e) => onInputChange({ brakeCommand: parseFloat(e.target.value) })}
          style={{ width: '100%', accentColor: '#f59e0b', margin: '6px 0 10px' }}
        />
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${hornActive ? 'active' : ''}`}
            onMouseDown={() => {
              onHornChange(true);
              soundEngine.startHorn();
            }}
            onMouseUp={() => {
              onHornChange(false);
              soundEngine.stopHorn();
            }}
            onMouseLeave={() => {
              if (hornActive) {
                onHornChange(false);
                soundEngine.stopHorn();
              }
            }}
          >
            HORN (H)
          </button>
          <button type="button" className={`btn ${bellOn ? 'active' : ''}`} onClick={toggleBell}>
            BELL (B)
          </button>
          <button
            type="button"
            className={`btn ${headlightOn ? 'active' : ''}`}
            onClick={onToggleHeadlight}
          >
            LIGHT (L)
          </button>
          <button
            type="button"
            className={`btn ${input.sandActive ? 'active' : ''}`}
            onClick={() => onInputChange({ sandActive: !input.sandActive })}
          >
            SAND (X)
          </button>
          <button
            type="button"
            className={`btn emergency ${input.emergencyBrake ? 'active' : ''}`}
            onClick={() => onInputChange({ emergencyBrake: !input.emergencyBrake, throttleNotch: 0 })}
          >
            E-STOP (SPACE)
          </button>
        </div>
      </div>

      {/* Weather & Dispatch Controls */}
      <div className="glass-panel">
        <div className="panel-title">
          <span>Alaska Weather & Dispatch</span>
          <span>{weather}</span>
        </div>
        <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
          {Object.values(WEATHER_CONDITIONS).map((w) => (
            <button
              key={w}
              type="button"
              className={`btn ${weather === w ? 'active' : ''}`}
              onClick={() => onWeatherChange(w)}
            >
              {w}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${hasPhantomRed ? 'active' : ''}`}
            onClick={() => onToggleIncident('PHANTOM_RED', 'BLK-3')}
          >
            {hasPhantomRed ? 'Clear Fault (BLK-3)' : 'Inject Red Fault (BLK-3)'}
          </button>
          <button type="button" className="btn" onClick={onTogglePause}>
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="btn" onClick={onReset}>
            Reset Run
          </button>
        </div>
      </div>
    </div>
  );
}
