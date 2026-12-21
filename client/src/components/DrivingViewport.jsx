import React, { useEffect, useRef } from 'react';
import {
  ASPECTS,
  VERTICAL_SLICE_CORRIDOR,
  DEFAULT_TRAIN_SPEC,
} from '@signallock/shared';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

/**
 * Real-time 2D Side-View Train Driving Viewport.
 * Renders scrolling Alaska mountain/fjord scenery, sleepers/rails, stations,
 * trackside 4-aspect signal masts, articulated locomotive + cars, headlights,
 * and weather particles at 60fps.
 */
export default function DrivingViewport({ telemetry, headlightOn, hornActive }) {
  const canvasRef = useRef(null);
  const rainRef = useRef(
    Array.from({ length: 90 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 10 + Math.random() * 14,
      speed: 0.6 + Math.random() * 0.6,
    }))
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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

    const trainPosM = telemetry?.train?.positionM ?? 80;
    const trainSpeedMs = telemetry?.train?.speedMs ?? 0;
    const weather = telemetry?.weather ?? 'DRY';
    const signals = telemetry?.signals ?? [];

    // World scale: 4.5 pixels per meter -> ~250m visible horizontally
    const pxPerM = 4.5;
    // Place locomotive nose at ~34% from left so player sees ~66% ahead
    const noseScreenX = width * 0.34;
    const worldToX = (m) => noseScreenX + (m - trainPosM) * pxPerM;
    const groundY = height * 0.78;

    // 1. Sky gradient by weather
    const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
    if (weather === 'DRY') {
      skyGrad.addColorStop(0, '#0b1d3a');
      skyGrad.addColorStop(0.55, '#1e3a5f');
      skyGrad.addColorStop(1, '#3b5978');
    } else if (weather === 'WET') {
      skyGrad.addColorStop(0, '#0f172a');
      skyGrad.addColorStop(0.6, '#1e293b');
      skyGrad.addColorStop(1, '#334155');
    } else {
      skyGrad.addColorStop(0, '#1e293b');
      skyGrad.addColorStop(0.5, '#475569');
      skyGrad.addColorStop(1, '#64748b');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, groundY);

    // 2. Distant Alaska Snow-Capped Mountains (0.08x parallax)
    const mtnOffset = (trainPosM * 0.08 * pxPerM) % 420;
    ctx.fillStyle = weather === 'FOG' ? 'rgba(100, 116, 139, 0.35)' : '#1e293b';
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    for (let x = -420; x <= width + 420; x += 210) {
      const px = x - mtnOffset;
      ctx.lineTo(px + 105, groundY - 175);
      ctx.lineTo(px + 210, groundY - 55);
    }
    ctx.lineTo(width, groundY);
    ctx.closePath();
    ctx.fill();

    // Snow caps
    if (weather !== 'FOG') {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
      for (let x = -420; x <= width + 420; x += 210) {
        const px = x - mtnOffset;
        ctx.beginPath();
        ctx.moveTo(px + 105, groundY - 175);
        ctx.lineTo(px + 75, groundY - 125);
        ctx.lineTo(px + 105, groundY - 135);
        ctx.lineTo(px + 135, groundY - 125);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3. Midground Pine Treeline (0.28x parallax)
    const treeOffset = (trainPosM * 0.28 * pxPerM) % 90;
    ctx.fillStyle = weather === 'FOG' ? 'rgba(30, 41, 59, 0.4)' : '#0f2922';
    for (let x = -90; x <= width + 90; x += 45) {
      const tx = x - treeOffset;
      ctx.beginPath();
      ctx.moveTo(tx, groundY - 10);
      ctx.lineTo(tx + 18, groundY - 68);
      ctx.lineTo(tx + 36, groundY - 10);
      ctx.closePath();
      ctx.fill();
    }

    // 4. Ballast & Ground Bed
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, groundY, width, height - groundY);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, groundY - 4, width, 14);

    // Scrolling Sleepers (every 1.5m)
    const startSleeperM = Math.floor((trainPosM - noseScreenX / pxPerM) / 1.5) * 1.5;
    const endSleeperM = trainPosM + (width - noseScreenX) / pxPerM;
    ctx.fillStyle = '#334155';
    for (let m = startSleeperM; m <= endSleeperM; m += 1.5) {
      const sx = worldToX(m);
      ctx.fillRect(sx - 2, groundY - 2, 4, 8);
    }

    // Steel Rail
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, groundY - 4, width, 3);

    // 5. Mileposts every 200m
    const firstPost = Math.max(0, Math.floor((trainPosM - 100) / 200) * 200);
    for (let m = firstPost; m <= endSleeperM; m += 200) {
      const mx = worldToX(m);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(mx - 1, groundY - 28, 2, 24);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(mx - 14, groundY - 42, 28, 14);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`${(m / 1000).toFixed(1)}k`, mx - 11, groundY - 32);
    }

    // 6. Station Platforms
    VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
      const x1 = worldToX(stn.startM);
      const x2 = worldToX(stn.endM);
      if (x2 < -50 || x1 > width + 50) return;

      // Platform deck
      ctx.fillStyle = '#334155';
      ctx.fillRect(x1, groundY - 16, x2 - x1, 12);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(x1, groundY - 16, x2 - x1, 2);

      // Canopy
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x1 + 20, groundY - 68, Math.max(60, (x2 - x1) * 0.6), 8);
      ctx.fillStyle = '#475569';
      ctx.fillRect(x1 + 30, groundY - 60, 4, 44);
      ctx.fillRect(x1 + Math.max(60, (x2 - x1) * 0.6), groundY - 60, 4, 44);

      // Station sign
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(x1 + 36, groundY - 86, 130, 18);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(stn.name.toUpperCase(), x1 + 42, groundY - 73);
    });

    // 7. Trackside 4-Aspect Signal Masts
    signals.forEach((sig) => {
      const sx = worldToX(sig.positionM);
      if (sx < -60 || sx > width + 60) return;

      // Mast
      ctx.fillStyle = '#64748b';
      ctx.fillRect(sx - 3, groundY - 125, 6, 121);
      // Signal head housing
      ctx.fillStyle = '#090d16';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.fillRect(sx - 12, groundY - 148, 24, 48);
      ctx.strokeRect(sx - 12, groundY - 148, 24, 48);

      const color = ASPECT_COLORS[sig.aspect] || '#ef4444';
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, groundY - 116, 6, 0, Math.PI * 2);
      ctx.fill();
      if (sig.aspect === ASPECTS.DOUBLE_YELLOW) {
        ctx.beginPath();
        ctx.arc(sx, groundY - 134, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Signal ID plaque
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(sx - 24, groundY - 78, 48, 15);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(sig.signalId, sx - 21, groundY - 67);
    });

    // 8. Train Consist (Lead Locomotive + 5 Passenger/Freight Cars)
    const wheelAngle = (trainPosM * 2.2) % (Math.PI * 2);
    const totalLenPx = DEFAULT_TRAIN_SPEC.lengthM * pxPerM;
    const locoLenPx = 115;
    const carCount = 5;
    const carGapPx = 6;
    const carLenPx = (totalLenPx - locoLenPx - carGapPx * carCount) / carCount;

    // Draw trailing cars first (behind locomotive)
    for (let i = 0; i < carCount; i += 1) {
      const carRightX = noseScreenX - locoLenPx - carGapPx - i * (carLenPx + carGapPx);
      const carLeftX = carRightX - carLenPx;
      if (carRightX < -20) continue;

      // Car body (Alaska Navy & Gold)
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(carLeftX, groundY - 46, carLenPx, 36);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(carLeftX, groundY - 22, carLenPx, 5);

      // Windows
      ctx.fillStyle = '#bae6fd';
      for (let wx = carLeftX + 10; wx < carRightX - 16; wx += 18) {
        ctx.fillRect(wx, groundY - 39, 11, 10);
      }

      // Bogies & Wheels
      [carLeftX + 18, carRightX - 18].forEach((bx) => {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(bx - 8, groundY - 7, 5, 0, Math.PI * 2);
        ctx.arc(bx + 8, groundY - 7, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Lead Locomotive
    const locoLeftX = noseScreenX - locoLenPx;
    ctx.fillStyle = '#0f296b';
    ctx.beginPath();
    ctx.moveTo(locoLeftX, groundY - 10);
    ctx.lineTo(locoLeftX, groundY - 50);
    ctx.lineTo(noseScreenX - 24, groundY - 50);
    ctx.lineTo(noseScreenX, groundY - 28);
    ctx.lineTo(noseScreenX, groundY - 10);
    ctx.closePath();
    ctx.fill();

    // Gold nose stripe
    ctx.fillStyle = '#facc15';
    ctx.fillRect(locoLeftX, groundY - 22, locoLenPx - 4, 6);

    // Cab windshield
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(noseScreenX - 25, groundY - 46);
    ctx.lineTo(noseScreenX - 9, groundY - 32);
    ctx.lineTo(noseScreenX - 25, groundY - 32);
    ctx.closePath();
    ctx.fill();

    // Locomotive bogies + spinning spoke indicator
    [locoLeftX + 22, noseScreenX - 24].forEach((bx) => {
      [-9, 9].forEach((dx) => {
        const wx = bx + dx;
        const wy = groundY - 7;
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(wx, wy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + Math.cos(wheelAngle) * 5, wy + Math.sin(wheelAngle) * 5);
        ctx.stroke();
      });
    });

    // Headlight beam
    if (headlightOn) {
      const beamGrad = ctx.createLinearGradient(noseScreenX, groundY - 24, noseScreenX + 340, groundY - 10);
      beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
      beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(noseScreenX, groundY - 26);
      ctx.lineTo(noseScreenX + 340, groundY - 62);
      ctx.lineTo(noseScreenX + 340, groundY + 6);
      ctx.lineTo(noseScreenX, groundY - 18);
      ctx.closePath();
      ctx.fill();
    }

    // Sander spray or wheel-slip sparks
    if (telemetry?.train?.sandActive && trainSpeedMs > 0.2) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.75)';
      for (let s = 0; s < 8; s += 1) {
        ctx.fillRect(noseScreenX - 20 - Math.random() * 24, groundY - 3 - Math.random() * 4, 2, 2);
      }
    }
    if (telemetry?.train?.wheelSlip || telemetry?.train?.wheelLock) {
      ctx.fillStyle = '#fb923c';
      for (let s = 0; s < 10; s += 1) {
        ctx.fillRect(noseScreenX - 28 + Math.random() * 14, groundY - 6 - Math.random() * 12, 3, 2);
      }
    }

    // Horn visual pulse badge
    if (hornActive) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('HORN BLAST', noseScreenX - 30, groundY - 64);
    }

    // 9. Weather overlays (Rain in WET, Mist in FOG)
    if (weather === 'WET') {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
      ctx.lineWidth = 1.2;
      rainRef.current.forEach((drop) => {
        drop.x = (drop.x - 0.008 * drop.speed - trainSpeedMs * 0.0005 + 1) % 1;
        drop.y = (drop.y + 0.025 * drop.speed) % 1;
        const rx = drop.x * width;
        const ry = drop.y * groundY;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + drop.len);
        ctx.stroke();
      });
    } else if (weather === 'FOG') {
      const fogGrad = ctx.createLinearGradient(noseScreenX, 0, width, 0);
      fogGrad.addColorStop(0, 'rgba(148, 163, 184, 0.1)');
      fogGrad.addColorStop(0.55, 'rgba(148, 163, 184, 0.65)');
      fogGrad.addColorStop(1, 'rgba(148, 163, 184, 0.88)');
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, 0, width, groundY);
    }

    ctx.restore();
  }, [telemetry, headlightOn, hornActive]);

  return (
    <div className="glass-panel" style={{ padding: '8px 10px' }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '310px', display: 'block', borderRadius: '8px' }}
      />
    </div>
  );
}
