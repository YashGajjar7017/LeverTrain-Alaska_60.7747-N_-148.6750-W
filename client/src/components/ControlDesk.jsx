import React, { useEffect } from 'react';
import { WEATHER_CONDITIONS } from '@signallock/shared';

export default function ControlDesk({
  input,
  weather,
  incidents,
  paused,
  onInputChange,
  onWeatherChange,
  onToggleIncident,
  onTogglePause,
  onReset,
}) {
  // Keyboard cab controls: W/S throttle, A/D brake, Space emergency, X sand
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT') return;
      const key = e.key.toLowerCase();
      if (key === 'w') {
        onInputChange({ throttleNotch: Math.min(8, input.throttleNotch + 1), emergencyBrake: false });
      } else if (key === 's') {
        onInputChange({ throttleNotch: Math.max(0, input.throttleNotch - 1) });
      } else if (key === 'd') {
        onInputChange({ brakeCommand: Math.min(1, Number((input.brakeCommand + 0.15).toFixed(2))) });
      } else if (key === 'a') {
        onInputChange({ brakeCommand: Math.max(0, Number((input.brakeCommand - 0.15).toFixed(2))) });
      } else if (key === ' ') {
        e.preventDefault();
        onInputChange({ emergencyBrake: !input.emergencyBrake, throttleNotch: 0 });
      } else if (key === 'x') {
        onInputChange({ sandActive: !input.sandActive });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [input, onInputChange]);

  const hasPhantomRed = incidents.some((i) => i.type === 'PHANTOM_RED' && i.blockId === 'BLK-3');

  return (
    <div className="controls-grid">
      <div className="glass-panel">
        <div className="panel-title">
          <span>Throttle Master Controller (W / S)</span>
          <span>NOTCH {input.throttleNotch} / 8</span>
        </div>
        <div className="notch-row">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <button
              key={n}
              type="button"
              className={`notch-btn ${input.throttleNotch === n ? 'active' : ''}`}
              onClick={() => onInputChange({ throttleNotch: n, emergencyBrake: false })}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="glass-panel">
        <div className="panel-title">
          <span>Air / Dynamic Brake (A / D)</span>
          <span>{Math.round(input.brakeCommand * 100)}%</span>
        </div>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={input.brakeCommand}
          onChange={(e) => onInputChange({ brakeCommand: parseFloat(e.target.value) })}
          style={{ width: '100%', accentColor: '#38bdf8', margin: '8px 0' }}
        />
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className={`btn emergency ${input.emergencyBrake ? 'active' : ''}`}
            onClick={() => onInputChange({ emergencyBrake: !input.emergencyBrake, throttleNotch: 0 })}
          >
            EMERGENCY (SPACE)
          </button>
          <button
            type="button"
            className={`btn ${input.sandActive ? 'active' : ''}`}
            onClick={() => onInputChange({ sandActive: !input.sandActive })}
          >
            SANDER (X)
          </button>
        </div>
      </div>

      <div className="glass-panel">
        <div className="panel-title">
          <span>Environment & Dispatch Incidents</span>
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
            {hasPhantomRed ? 'Clear Phantom Red' : 'Inject Phantom Red (BLK-3)'}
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
