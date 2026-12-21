import React from 'react';

export default function CabHUD({ telemetry }) {
  if (!telemetry) {
    return (
      <div className="glass-panel">
        <div className="panel-title">Cab Telemetry HUD</div>
        <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Waiting for 60Hz physics stream...</p>
      </div>
    );
  }

  const { train, forces, track, nextSignal, brakingCurve } = telemetry;
  const speedKmh = train.speedMs * 3.6;
  const aspect = nextSignal?.aspect || 'RED';

  return (
    <div className="glass-panel">
      <div className="panel-title">
        <span>Cab-Signal & Physics Telemetry</span>
        <span className={`aspect-pill aspect-${aspect}`}>
          NEXT: {nextSignal ? `${nextSignal.signalId} (${aspect})` : 'TERMINUS'}
        </span>
      </div>

      <div className="hud-metrics">
        <div className="metric-box">
          <div className="metric-label">Speed</div>
          <div className="metric-value">{speedKmh.toFixed(1)}</div>
          <div className="metric-sub">{train.speedMs.toFixed(1)} m/s • km/h</div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Next Signal</div>
          <div className="metric-value">
            {nextSignal ? `${Math.round(nextSignal.positionM - train.positionM)}m` : '0m'}
          </div>
          <div className="metric-sub">
            Stop Dist: {Math.round(brakingCurve?.stoppingDistServiceM || 0)}m
          </div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Adhesion μ / Grade</div>
          <div className="metric-value">{forces.mu.toFixed(2)}</div>
          <div className="metric-sub">
            Grade: {track.gradePct > 0 ? `+${track.gradePct}%` : `${track.gradePct}%`}
          </div>
        </div>

        <div className="metric-box">
          <div className="metric-label">Energy / Sand</div>
          <div className="metric-value">{train.energyKwh.toFixed(1)}</div>
          <div className="metric-sub">
            kWh • Sand {(train.sandLevel * 100).toFixed(0)}%
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
        <span className="badge">
          ACCEL: {train.accelerationMs2 >= 0 ? '+' : ''}
          {train.accelerationMs2.toFixed(2)} m/s²
        </span>
        <span className="badge">
          SLACK: {(train.slackExtensionM * 100).toFixed(1)} cm
        </span>
        {train.wheelSlip && (
          <span className="badge" style={{ borderColor: '#facc15', color: '#fde047' }}>
            WHEEL SLIP — APPLY SAND
          </span>
        )}
        {train.wheelLock && (
          <span className="badge" style={{ borderColor: '#ef4444', color: '#fca5a5' }}>
            WHEEL LOCKUP — FLAT SPOT RISK
          </span>
        )}
      </div>
    </div>
  );
}
