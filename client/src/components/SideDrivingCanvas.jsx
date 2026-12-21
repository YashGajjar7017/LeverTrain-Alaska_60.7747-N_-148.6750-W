import React, { useEffect, useRef } from 'react';
import { ASPECTS, VERTICAL_SLICE_CORRIDOR } from '@signallock/shared';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

/**
 * Upgraded Side-Elevation Driving View (toggled via 'V' key):
 * Rotating spoked bogie wheels, cab windshield, pantograph, overhead 3-lamp signals,
 * parallax Alaska mountains & pine trees, and station platforms.
 */
export default function SideDrivingCanvas({ telemetry, headlightOn, hornActive }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({ telemetry, headlightOn, hornActive, lastUpdateMs: performance.now() });
  stateRef.current.telemetry = telemetry;
  stateRef.current.headlightOn = headlightOn;
  stateRef.current.hornActive = hornActive;

  useEffect(() => {
    stateRef.current.lastUpdateMs = performance.now();
  }, [telemetry]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let rafId;
    const render = (now) => {
      const { telemetry: tel, headlightOn: lightOn, hornActive: horn, lastUpdateMs } = stateRef.current;
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const basePosM = tel?.train?.positionM ?? 180;
      const speedMs = tel?.derailed || tel?.missionFailed ? 0 : tel?.train?.speedMs ?? 0;
      const trainPosM = basePosM + speedMs * Math.min((now - lastUpdateMs) / 1000, 0.05);
      const weather = tel?.weather ?? 'DRY';
      const signals = tel?.signals ?? [];

      const pxPerM = 4.2;
      const noseScreenX = width * 0.42;
      const worldToX = (m) => noseScreenX + (m - trainPosM) * pxPerM;
      const groundY = height * 0.72;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Sky
      const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
      skyGrad.addColorStop(0, weather === 'DRY' ? '#081833' : '#1e293b');
      skyGrad.addColorStop(1, weather === 'FOG' ? '#64748b' : '#2d4a6e');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, groundY);

      // Parallax Mountains + Snow Caps
      const mtnOffset = (trainPosM * 0.08 * pxPerM) % 420;
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      for (let x = -420; x <= width + 420; x += 210) {
        const px = x - mtnOffset;
        ctx.lineTo(px + 105, groundY - 210);
        ctx.lineTo(px + 210, groundY - 55);
      }
      ctx.lineTo(width, groundY);
      ctx.closePath();
      ctx.fill();

      // Pine Treeline (0.28x parallax)
      const treeOffset = (trainPosM * 0.28 * pxPerM) % 80;
      ctx.fillStyle = '#0f2922';
      for (let x = -80; x <= width + 80; x += 40) {
        const tx = x - treeOffset;
        ctx.beginPath();
        ctx.moveTo(tx, groundY - 8);
        ctx.lineTo(tx + 16, groundY - 62);
        ctx.lineTo(tx + 32, groundY - 8);
        ctx.closePath();
        ctx.fill();
      }

      // Ground, Ballast & Sleepers
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, groundY, width, height - groundY);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, groundY - 6, width, 12);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, groundY - 6, width, 3);

      const startSleeper = Math.floor((trainPosM - 150) / 1.8) * 1.8;
      ctx.fillStyle = '#3d312e';
      for (let m = startSleeper; m <= trainPosM + 350; m += 1.8) {
        ctx.fillRect(worldToX(m) - 2, groundY - 3, 4, 7);
      }

      // Trackside 3-Lamp Signals
      signals.forEach((sig) => {
        const sx = worldToX(sig.positionM);
        if (sx < -40 || sx > width + 40) return;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(sx - 3, groundY - 148, 6, 142);
        ctx.fillStyle = '#090d16';
        ctx.fillRect(sx - 10, groundY - 165, 20, 44);
        const color = ASPECT_COLORS[sig.aspect] || '#ef4444';
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, groundY - 143, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Stations
      VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
        const x1 = worldToX(stn.startM);
        const x2 = worldToX(stn.endM);
        if (x2 < -40 || x1 > width + 40) return;
        ctx.fillStyle = '#334155';
        ctx.fillRect(x1, groundY - 16, x2 - x1, 12);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(worldToX(stn.stopBoxStartM), groundY - 18, (stn.stopBoxEndM - stn.stopBoxStartM) * pxPerM, 4);
      });

      // Rotating Wheels Helper
      const wheelAngle = (trainPosM * 2.4) % (Math.PI * 2);
      const drawWheel = (wx, wy) => {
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
      };

      // Side-View 5 Wagons + Couplers + Rotating Wheels
      const locoW = 92;
      const carW = 78;
      const gap = 5;
      for (let i = 0; i < 5; i += 1) {
        const cx = noseScreenX - locoW - gap - i * (carW + gap) - carW;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(cx + carW, groundY - 18, gap, 4);
        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(cx, groundY - 46, carW, 34);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(cx, groundY - 22, carW, 5);
        ctx.fillStyle = '#bae6fd';
        for (let wx = cx + 8; wx < cx + carW - 12; wx += 14) {
          ctx.fillRect(wx, groundY - 39, 9, 9);
        }
        drawWheel(cx + 14, groundY - 8);
        drawWheel(cx + 28, groundY - 8);
        drawWheel(cx + carW - 28, groundY - 8);
        drawWheel(cx + carW - 14, groundY - 8);
      }

      // Lead Locomotive + Windshield + Pantograph + Rotating Wheels
      ctx.fillStyle = '#0f296b';
      ctx.beginPath();
      ctx.moveTo(noseScreenX - locoW, groundY - 12);
      ctx.lineTo(noseScreenX - locoW, groundY - 52);
      ctx.lineTo(noseScreenX - 22, groundY - 52);
      ctx.lineTo(noseScreenX, groundY - 28);
      ctx.lineTo(noseScreenX, groundY - 12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(noseScreenX - locoW, groundY - 22, locoW - 4, 5);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(noseScreenX - 24, groundY - 48);
      ctx.lineTo(noseScreenX - 10, groundY - 34);
      ctx.lineTo(noseScreenX - 24, groundY - 34);
      ctx.closePath();
      ctx.fill();

      if (tel?.pantographUp) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(noseScreenX - 58, groundY - 52);
        ctx.lineTo(noseScreenX - 46, groundY - 68);
        ctx.lineTo(noseScreenX - 36, groundY - 52);
        ctx.moveTo(noseScreenX - 56, groundY - 68);
        ctx.lineTo(noseScreenX - 36, groundY - 68);
        ctx.stroke();
      }

      drawWheel(noseScreenX - locoW + 16, groundY - 8);
      drawWheel(noseScreenX - locoW + 30, groundY - 8);
      drawWheel(noseScreenX - 30, groundY - 8);
      drawWheel(noseScreenX - 16, groundY - 8);

      if (lightOn) {
        const grad = ctx.createLinearGradient(noseScreenX, groundY - 22, noseScreenX + 340, groundY - 10);
        grad.addColorStop(0, 'rgba(254, 249, 195, 0.52)');
        grad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(noseScreenX, groundY - 24);
        ctx.lineTo(noseScreenX + 340, groundY - 64);
        ctx.lineTo(noseScreenX + 340, groundY + 6);
        ctx.lineTo(noseScreenX, groundY - 16);
        ctx.closePath();
        ctx.fill();
      }

      if (horn) {
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 12px monospace';
        ctx.fillText('HORN!', noseScreenX - 30, groundY - 66);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="game-canvas" />;
}
