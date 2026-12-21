import React, { useEffect, useRef } from 'react';
import { ASPECTS } from '@signallock/shared';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

/**
 * 3D/4D First-Person Driver-on-Platform View.
 * Activated when pressing 'E' at a station stop.
 * ArrowLeft / ArrowRight pans the driver's head left/right across the platform,
 * passengers, train doors, and overhead departure signal.
 */
export default function StationPlatformView({ telemetry, lookYaw }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({ telemetry, lookYaw, currentYaw: 0 });
  stateRef.current.telemetry = telemetry;
  stateRef.current.lookYaw = lookYaw;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let rafId;
    const render = (now) => {
      const st = stateRef.current;
      st.currentYaw += (st.lookYaw - st.currentYaw) * 0.12;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const tel = st.telemetry;
      const aspect = tel?.nextSignal?.aspect || ASPECTS.GREEN;
      const stationName = tel?.stationStop?.stationName || 'STATION PLATFORM';
      const doorsOpen = Boolean(tel?.doorsOpen);
      const panPx = st.currentYaw * (width * 0.35);
      const horizonY = height * 0.44;
      const vanishX = width * 0.52 - panPx;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Sky & Alaska Mountain Horizon
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#09152b');
      skyGrad.addColorStop(1, '#26466d');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, horizonY);

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      for (let x = -300; x <= width + 300; x += 180) {
        ctx.lineTo(x - panPx * 0.25 + 90, horizonY - 110);
        ctx.lineTo(x - panPx * 0.25 + 180, horizonY - 25);
      }
      ctx.lineTo(width, horizonY);
      ctx.closePath();
      ctx.fill();

      // 2. Perspective Station Ground & Track Bed
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, horizonY, width, height - horizonY);

      // Left Side: 3D Perspective Station Platform Deck
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(vanishX - 40, horizonY);
      ctx.lineTo(vanishX - 10, horizonY);
      ctx.lineTo(width * 0.46 - panPx * 1.1, height);
      ctx.lineTo(-width * 0.3 - panPx * 1.1, height);
      ctx.closePath();
      ctx.fill();

      // Yellow Tactile Platform Edge Line
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(vanishX - 10, horizonY);
      ctx.lineTo(width * 0.44 - panPx * 1.1, height);
      ctx.stroke();

      // Station Canopy Roof & Pillars
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(vanishX - 55, horizonY - 35);
      ctx.lineTo(vanishX - 5, horizonY - 35);
      ctx.lineTo(width * 0.42 - panPx * 1.1, height * 0.08);
      ctx.lineTo(-width * 0.2 - panPx * 1.1, height * 0.08);
      ctx.closePath();
      ctx.fill();

      // 3. Right Side: Train Stopped at Platform with Open Doors (3D Perspective)
      const trainLeftEdgeBottom = width * 0.47 - panPx * 1.1;
      const trainRightEdgeBottom = width * 0.88 - panPx * 1.1;
      ctx.fillStyle = '#0f296b';
      ctx.beginPath();
      ctx.moveTo(vanishX + 2, horizonY - 24);
      ctx.lineTo(vanishX + 34, horizonY - 24);
      ctx.lineTo(trainRightEdgeBottom, height * 0.88);
      ctx.lineTo(trainLeftEdgeBottom, height * 0.88);
      ctx.closePath();
      ctx.fill();

      // Gold stripe along train side
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(vanishX + 2, horizonY - 8);
      ctx.lineTo(vanishX + 34, horizonY - 8);
      ctx.lineTo(trainRightEdgeBottom, height * 0.62);
      ctx.lineTo(trainLeftEdgeBottom, height * 0.62);
      ctx.closePath();
      ctx.fill();

      // Open Passenger Doors & Windows
      for (let d = 0; d < 4; d += 1) {
        const t = 0.2 + d * 0.2;
        const dx = vanishX + 6 + (trainLeftEdgeBottom - vanishX + 18) * t;
        const dy = horizonY - 18 + (height * 0.52 - horizonY) * t;
        const dw = 18 + t * 38;
        const dh = 24 + t * 88;
        ctx.fillStyle = doorsOpen ? '#38bdf8' : '#0284c7';
        ctx.fillRect(dx, dy, dw, dh);
      }

      // 4. Overhead Departure Signal Light Ahead
      const sigX = vanishX + 44;
      const sigY = horizonY - 75;
      ctx.fillStyle = '#475569';
      ctx.fillRect(sigX - 3, sigY, 6, 75);
      ctx.fillStyle = '#090d16';
      ctx.fillRect(sigX - 14, sigY - 46, 28, 52);

      const sigColor = ASPECT_COLORS[aspect] || '#22c55e';
      ctx.save();
      ctx.shadowColor = sigColor;
      ctx.shadowBlur = 24;
      ctx.fillStyle = sigColor;
      ctx.beginPath();
      ctx.arc(sigX, sigY - 20, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(`DEPARTURE: ${aspect}`, sigX - 48, sigY - 56);

      // 5. Animated Walking Passengers on the 3D Platform
      const colors = ['#38bdf8', '#f472b6', '#4ade80', '#fb923c', '#a78bfa'];
      for (let p = 0; p < 6; p += 1) {
        const stride = Math.sin(now * 0.008 + p * 1.4) * 6;
        const px = width * (0.14 + p * 0.05) - panPx * 1.05 + (doorsOpen ? Math.sin(now * 0.002 + p) * 24 : 0);
        const py = height * (0.62 + (p % 3) * 0.09);
        const scale = 0.8 + (p % 3) * 0.25;

        ctx.save();
        ctx.translate(px, py);
        ctx.scale(scale, scale);
        // Legs
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(-5, 16 + stride * 0.4, 4, 18);
        ctx.fillRect(2, 16 - stride * 0.4, 4, 18);
        // Torso
        ctx.fillStyle = colors[p % colors.length];
        ctx.beginPath();
        ctx.roundRect(-8, -4, 16, 22, 4);
        ctx.fill();
        // Head
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(0, -11, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Station Name Banner
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(width * 0.5 - 160, 74, 320, 34);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(width * 0.5 - 160, 74, 320, 34);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${stationName.toUpperCase()} — DRIVER ON PLATFORM`, width * 0.5, 95);

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="game-canvas" />;
}
