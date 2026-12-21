import React, { useEffect, useRef } from 'react';
import {
  ASPECTS,
  WEATHER_VISIBILITY_M,
  VERTICAL_SLICE_CORRIDOR,
  DEFAULT_TRAIN_SPEC,
} from '@signallock/shared';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

export default function TrackCanvas({ telemetry }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !telemetry) return;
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

    const padX = 36;
    const usableW = width - padX * 2;
    const totalM = VERTICAL_SLICE_CORRIDOR.totalLengthM;
    const toX = (m) => padX + (m / totalM) * usableW;

    const trackY = height * 0.56;

    // Background grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let m = 0; m <= totalM; m += 400) {
      const x = toX(m);
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, height - 18);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.font = '10px monospace';
      ctx.fillText(`${(m / 1000).toFixed(1)}km`, x - 14, height - 6);
    }

    // Station platforms
    VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
      const x1 = toX(stn.startM);
      const x2 = toX(stn.endM);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(x1, trackY + 8, Math.max(8, x2 - x1), 10);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '11px sans-serif';
      ctx.fillText(stn.name, x1, trackY + 32);
    });

    // Block occupation & track rails
    telemetry.signals.forEach((sig, idx) => {
      const blk = VERTICAL_SLICE_CORRIDOR.blocks[idx];
      const x1 = toX(blk.startM);
      const x2 = toX(blk.endM);

      // Block circuit highlight
      ctx.strokeStyle = sig.occupied ? '#ef4444' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = sig.occupied ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(x1, trackY);
      ctx.lineTo(x2, trackY);
      ctx.stroke();

      // Block label + gradient
      const seg = VERTICAL_SLICE_CORRIDOR.segments[idx];
      ctx.fillStyle = 'rgba(203, 213, 225, 0.7)';
      ctx.font = '10px monospace';
      const gradeStr = seg.gradePct === 0 ? 'LEVEL' : `${seg.gradePct > 0 ? '+' : ''}${seg.gradePct}%`;
      ctx.fillText(`${blk.id} (${gradeStr})`, x1 + 8, trackY - 12);

      // Signal mast & 4-aspect lamp
      const sx = toX(sig.positionM);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, trackY);
      ctx.lineTo(sx, trackY - 34);
      ctx.stroke();

      const color = ASPECT_COLORS[sig.aspect] || '#ef4444';
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, trackY - 38, 6, 0, Math.PI * 2);
      ctx.fill();
      if (sig.aspect === ASPECTS.DOUBLE_YELLOW) {
        ctx.beginPath();
        ctx.arc(sx, trackY - 51, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '10px monospace';
      ctx.fillText(sig.signalId, sx - 20, trackY - 60);
    });

    // Train consist rendering (6 articulated cars)
    const headM = telemetry.train.positionM;
    const lenM = DEFAULT_TRAIN_SPEC.lengthM;
    const tailM = Math.max(0, headM - lenM);
    const headX = toX(headM);
    const tailX = toX(tailM);
    const consistW = Math.max(18, headX - tailX);

    const numCars = 6;
    const carGap = 1.5;
    const carW = (consistW - carGap * (numCars - 1)) / numCars;
    for (let c = 0; c < numCars; c += 1) {
      const cx = tailX + c * (carW + carGap);
      const isLead = c === numCars - 1;
      ctx.fillStyle = isLead ? '#38bdf8' : '#0284c7';
      ctx.fillRect(cx, trackY - 9, Math.max(2, carW), 10);
    }

    // Wheel-slip or wheel-lock spark indicator
    if (telemetry.train.wheelSlip || telemetry.train.wheelLock) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(headX - 4, trackY + 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fog / visibility cone overlay
    const visM = WEATHER_VISIBILITY_M[telemetry.weather] || 1200;
    if (telemetry.weather === 'FOG') {
      const visEndX = toX(Math.min(totalM, headM + visM));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(visEndX, 0, width - visEndX, height);
    }

    ctx.restore();
  }, [telemetry]);

  return (
    <div className="glass-panel">
      <div className="panel-title">
        <span>Corridor Schematic — 4-Block Interlocking</span>
        <span>
          {telemetry
            ? `POS ${(telemetry.train.positionM / 1000).toFixed(2)} km / 4.80 km`
            : 'INITIALIZING'}
        </span>
      </div>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '190px', display: 'block', borderRadius: '8px' }}
      />
    </div>
  );
}
