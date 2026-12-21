import React, { useEffect, useRef } from 'react';
import { ASPECTS } from '@signallock/shared';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

const clamp180 = (rad) => Math.max(-Math.PI / 2, Math.min(Math.PI / 2, rad));

/**
 * 180-Degree Realistic Station Platform View (-90° Left to +90° Right).
 * Uses the generated Alaskan station artwork with blue-shaded canopy & pillars,
 * grey tiled floor with benches, yellow trackside safety line, animated passengers,
 * and overhead departure signal.
 */
export default function StationPlatformView({ telemetry, lookAngleRad, onAngleChange }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({
    telemetry,
    targetAngle: clamp180(lookAngleRad),
    currentAngle: clamp180(lookAngleRad),
    dragging: false,
    lastMouseX: 0,
  });

  stateRef.current.telemetry = telemetry;
  stateRef.current.targetAngle = clamp180(lookAngleRad);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const bgImg = new Image();
    let bgLoaded = false;
    bgImg.src = './assets/station_platform_180.jpg';
    bgImg.onload = () => {
      bgLoaded = true;
    };

    const npcs = Array.from({ length: 10 }, (_, idx) => ({
      id: idx,
      xFrac: 0.15 + Math.random() * 0.65,
      dist: 0.35 + Math.random() * 0.55,
      velX: (Math.random() - 0.5) * 0.04,
      color: ['#38bdf8', '#f472b6', '#4ade80', '#fb923c', '#a78bfa', '#facc15'][idx % 6],
      hasBag: idx % 3 === 0,
      phase: Math.random() * Math.PI * 2,
    }));

    const onMouseDown = (e) => {
      stateRef.current.dragging = true;
      stateRef.current.lastMouseX = e.clientX;
    };
    const onMouseMove = (e) => {
      if (!stateRef.current.dragging) return;
      const dx = e.clientX - stateRef.current.lastMouseX;
      stateRef.current.lastMouseX = e.clientX;
      onAngleChange((a) => clamp180(a - dx * 0.004));
    };
    const onMouseUp = () => {
      stateRef.current.dragging = false;
    };

    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    let rafId;
    let lastTime = performance.now();

    const render = (now) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const st = stateRef.current;
      st.currentAngle += (st.targetAngle - st.currentAngle) * 0.14;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const tel = st.telemetry;
      const aspect = tel?.nextSignal?.aspect || ASPECTS.GREEN;
      const doorsOpen = Boolean(tel?.doorsOpen);
      const trainPosM = tel?.train?.positionM ?? 2340;

      // 180° pan: -PI/2 .. +PI/2 -> panOffset -1 .. +1
      const panNorm = st.currentAngle / (Math.PI / 2);
      const panPx = panNorm * (width * 0.24);
      const horizonY = height * 0.48;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Realistic Generated Station Platform Backdrop (panned within 180° bounds)
      if (bgLoaded) {
        const overscan = width * 0.5;
        const drawW = width + overscan;
        const drawX = -overscan * 0.5 - panPx;
        ctx.drawImage(bgImg, drawX, 0, drawW, height);
        // Subtle blue-shaded canopy tint at upper edge
        const topTint = ctx.createLinearGradient(0, 0, 0, height * 0.28);
        topTint.addColorStop(0, 'rgba(14, 116, 144, 0.35)');
        topTint.addColorStop(1, 'rgba(14, 116, 144, 0)');
        ctx.fillStyle = topTint;
        ctx.fillRect(0, 0, width, height * 0.28);
      } else {
        // Fallback blue canopy + grey floor + yellow line
        ctx.fillStyle = '#0f294a';
        ctx.fillRect(0, 0, width, horizonY);
        ctx.fillStyle = '#475569';
        ctx.fillRect(0, horizonY, width, height - horizonY);
      }

      // 2. Yellow Trackside Safety Line & Stopped Train Engine on Right Side
      const trainEdgeX = width * 0.72 - panPx;
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(width * 0.58 - panPx * 0.6, horizonY + 12);
      ctx.lineTo(trainEdgeX - 24, height);
      ctx.stroke();

      // Stopped Train Nose & Coaches on Right
      ctx.fillStyle = '#0f296b';
      ctx.beginPath();
      ctx.roundRect(trainEdgeX, horizonY - 48, 340, 175, 10);
      ctx.fill();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(trainEdgeX, horizonY + 46, 340, 12);

      // Windshield & glowing headlights
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(trainEdgeX + 14, horizonY - 30, 54, 34);
      ctx.save();
      ctx.shadowColor = '#fef08a';
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(trainEdgeX + 20, horizonY + 74, 8, 0, Math.PI * 2);
      ctx.arc(trainEdgeX + 58, horizonY + 74, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Open sliding doors indicator
      ctx.fillStyle = doorsOpen ? '#38bdf8' : '#0284c7';
      ctx.fillRect(trainEdgeX + 100, horizonY - 12, 36, 98);
      ctx.fillRect(trainEdgeX + 185, horizonY - 12, 36, 98);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(`ALASKA 390 @ ${(trainPosM / 1000).toFixed(2)}km`, trainEdgeX + 12, horizonY - 58);

      // 3. Departure Signal Light on Platform Pillar
      const sigX = width * 0.56 - panPx * 0.7;
      ctx.fillStyle = '#090d16';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(sigX - 16, horizonY - 140, 32, 74, 6);
      ctx.fill();
      ctx.stroke();

      const isRed = aspect === ASPECTS.RED;
      const isYel = aspect === ASPECTS.YELLOW || aspect === ASPECTS.DOUBLE_YELLOW;
      const isGrn = aspect === ASPECTS.GREEN;
      [
        { y: -122, lit: isRed, color: '#ef4444' },
        { y: -102, lit: isYel, color: '#facc15' },
        { y: -82, lit: isGrn, color: '#22c55e' },
      ].forEach((l) => {
        ctx.save();
        ctx.fillStyle = l.lit ? l.color : '#1e293b';
        if (l.lit) {
          ctx.shadowColor = l.color;
          ctx.shadowBlur = 20;
        }
        ctx.beginPath();
        ctx.arc(sigX, horizonY + l.y, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // 4. Randomly Walking Animated Passengers on Grey Platform Floor
      npcs.forEach((npc) => {
        npc.xFrac += npc.velX * dt;
        if (npc.xFrac < 0.08 || npc.xFrac > 0.65) npc.velX *= -1;
        if (Math.random() < 0.01) npc.velX = (Math.random() - 0.5) * 0.05;

        const px = npc.xFrac * width - panPx * 0.9;
        const py = horizonY + 45 + npc.dist * (height - horizonY - 95);
        const scale = 0.65 + npc.dist * 0.7;
        const stride = Math.sin(now * 0.01 + npc.phase) * 7;

        ctx.save();
        ctx.translate(px, py);
        ctx.scale(scale, scale);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-5, 16 + stride * 0.4, 4, 18);
        ctx.fillRect(2, 16 - stride * 0.4, 4, 18);
        ctx.fillStyle = npc.color;
        ctx.beginPath();
        ctx.roundRect(-8, -4, 16, 22, 4);
        ctx.fill();
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(0, -11, 6, 0, Math.PI * 2);
        ctx.fill();
        if (npc.hasBag) {
          ctx.fillStyle = '#b45309';
          ctx.fillRect(9, 10, 10, 14);
        }
        ctx.restore();
      });

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [onAngleChange]);

  const deg = Math.round((clamp180(lookAngleRad) * 180) / Math.PI);

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        padding: '62px 18px 18px',
        background: '#050914',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          flex: 1,
          position: 'relative',
          borderRadius: '16px',
          border: '2px solid rgba(56, 189, 248, 0.5)',
          boxShadow: '0 0 32px rgba(15, 23, 42, 0.9), inset 0 0 28px rgba(0, 0, 0, 0.65)',
          overflow: 'hidden',
        }}
      >
        <canvas ref={canvasRef} className="game-canvas" style={{ cursor: 'grab' }} />
        <div
          style={{
            position: 'absolute',
            top: '12px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(9, 13, 22, 0.85)',
            border: '1px solid rgba(250, 204, 21, 0.6)',
            color: '#fde047',
            padding: '5px 14px',
            borderRadius: '999px',
            fontFamily: 'monospace',
            fontSize: '0.78rem',
            fontWeight: 700,
          }}
        >
          180° PLATFORM VIEW ({deg >= 0 ? `+${deg}°` : `${deg}°`}) • DRAG OR ← / → • ↑ TO BOARD & DEPART
        </div>
      </div>
    </div>
  );
}
