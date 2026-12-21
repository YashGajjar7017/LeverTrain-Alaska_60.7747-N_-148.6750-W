import React, { useEffect, useRef } from 'react';

export default function BrakingCurveCanvas({ telemetry }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !telemetry?.brakingCurve) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const pad = { top: 18, right: 16, bottom: 26, left: 40 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const { points, advisoryStatus } = telemetry.brakingCurve;
    const maxDist = Math.max(200, points[points.length - 1]?.distanceFromTrainM || 1000);
    const maxSpeedKmh = 160;

    const toX = (d) => pad.left + (d / maxDist) * plotW;
    const toY = (vMs) => {
      const kmh = Math.min(maxSpeedKmh, vMs * 3.6);
      return pad.top + plotH - (kmh / maxSpeedKmh) * plotH;
    };

    // Grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    [0, 40, 80, 120, 160].forEach((kmh) => {
      const y = pad.top + plotH - (kmh / maxSpeedKmh) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.font = '10px monospace';
      ctx.fillText(`${kmh}`, 6, y + 3);
    });

    // Emergency braking ceiling curve
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    points.forEach((pt, idx) => {
      const x = toX(pt.distanceFromTrainM);
      const y = toY(pt.emergencyCurveMs);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Service advisory braking curve
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    points.forEach((pt, idx) => {
      const x = toX(pt.distanceFromTrainM);
      const y = toY(pt.serviceCurveMs);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Current train speed marker at d = 0
    const curY = toY(telemetry.train.speedMs);
    ctx.fillStyle =
      advisoryStatus === 'ATP_INTERVENTION'
        ? '#ef4444'
        : advisoryStatus === 'OVERSPEED_WARNING'
        ? '#facc15'
        : '#22c55e';
    ctx.beginPath();
    ctx.arc(pad.left, curY, 6, 0, Math.PI * 2);
    ctx.fill();

    // X-axis label
    ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
    ctx.font = '10px monospace';
    ctx.fillText('0m (Train)', pad.left, height - 6);
    ctx.fillText(`${Math.round(maxDist)}m (Target)`, width - 92, height - 6);

    ctx.restore();
  }, [telemetry]);

  const status = telemetry?.brakingCurve?.advisoryStatus || 'NORMAL';

  return (
    <div className="glass-panel">
      <div className="panel-title">
        <span>ATP Advisory Braking Curve (km/h vs Dist)</span>
        <span
          style={{
            color:
              status === 'ATP_INTERVENTION'
                ? '#f87171'
                : status === 'OVERSPEED_WARNING'
                ? '#fde047'
                : '#4ade80',
          }}
        >
          {status}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '185px', display: 'block', borderRadius: '8px' }}
      />
    </div>
  );
}
