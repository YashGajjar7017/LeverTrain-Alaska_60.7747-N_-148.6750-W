import React, { useEffect, useRef } from 'react';
import { ASPECTS } from '@signallock/shared';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

/**
 * Framed 360-Degree First-Person Station Platform View.
 * Clean bordered viewport with converging 3D/4D perspective tiles, ribbed canopy arches,
 * ticking station clock, digital departure board, animated steam/exhaust, stalls, benches,
 * and randomly walking passengers with luggage.
 */
export default function StationPlatformView({ telemetry, lookAngleRad, onAngleChange }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({
    telemetry,
    targetAngle: lookAngleRad,
    currentAngle: lookAngleRad,
    dragging: false,
    lastMouseX: 0,
  });

  stateRef.current.telemetry = telemetry;
  stateRef.current.targetAngle = lookAngleRad;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const npcs = Array.from({ length: 14 }, (_, idx) => ({
      id: idx,
      angle: (idx / 14) * Math.PI * 2,
      dist: 0.32 + Math.random() * 0.55,
      velAngle: (Math.random() - 0.5) * 0.08,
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
      onAngleChange((a) => a - dx * 0.005);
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
      const stationName = tel?.stationStop?.stationName || 'PORTAGE STATION';
      const doorsOpen = Boolean(tel?.doorsOpen);
      const trainPosM = tel?.train?.positionM ?? 2340;
      const horizonY = height * 0.44;
      const fovRad = Math.PI * 0.56;

      const angleDiff = (worldAngle) => {
        let d = (worldAngle - st.currentAngle) % (Math.PI * 2);
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        return d;
      };
      const worldToScreenX = (worldAngle) =>
        width * 0.5 + (angleDiff(worldAngle) / (fovRad * 0.5)) * (width * 0.5);

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Deep Atmospheric Sky & Swaying Alaska Pines / Mountains
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, '#050b18');
      skyGrad.addColorStop(0.65, '#112445');
      skyGrad.addColorStop(1, '#25446b');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, horizonY);

      for (let i = 0; i < 12; i += 1) {
        const peakAngle = (i / 12) * Math.PI * 2;
        const sx = worldToScreenX(peakAngle);
        if (sx < -260 || sx > width + 260) continue;
        ctx.fillStyle = i % 2 === 0 ? '#162238' : '#1e2c44';
        ctx.beginPath();
        ctx.moveTo(sx - 200, horizonY);
        ctx.lineTo(sx, horizonY - 125 - (i % 3) * 28);
        ctx.lineTo(sx + 200, horizonY);
        ctx.closePath();
        ctx.fill();
      }

      // 2. Converging 3D Perspective Platform Floor
      const floorGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      floorGrad.addColorStop(0, '#182234');
      floorGrad.addColorStop(1, '#2c394f');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, horizonY, width, height - horizonY);

      // Perspective tile grid converging to horizon
      const vanishX = worldToScreenX(0);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      for (let y = horizonY + 14; y < height; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      for (let r = -6; r <= 6; r += 1) {
        ctx.beginPath();
        ctx.moveTo(vanishX, horizonY);
        ctx.lineTo(vanishX + r * 240, height);
        ctx.stroke();
      }

      // Overhead Steel Canopy Arches & Warm Lamps
      for (let a = 0; a < 8; a += 1) {
        const archAngle = (a / 8) * Math.PI * 2;
        const ax = worldToScreenX(archAngle);
        if (ax < -180 || ax > width + 180) continue;
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(ax, horizonY - 10);
        ctx.lineTo(ax, horizonY - 185);
        ctx.stroke();

        // Warm overhead station lamp glow
        ctx.save();
        ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
        ctx.beginPath();
        ctx.arc(ax, horizonY - 160, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(ax, horizonY - 160, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 3. Train Engine & Wagons (Positioned by Player Coordinate)
      const engineScreenX = worldToScreenX(0.32);
      if (engineScreenX > -420 && engineScreenX < width + 420) {
        const trainRightX = worldToScreenX(Math.PI * 0.88);
        const bodyW = Math.max(280, Math.abs(trainRightX - engineScreenX));

        ctx.fillStyle = '#0f296b';
        ctx.beginPath();
        ctx.roundRect(engineScreenX - 60, horizonY - 56, 220, 150, 10);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.fillRect(engineScreenX - 60, horizonY + 34, 220, 12);

        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(engineScreenX - 42, horizonY - 36, 64, 34);
        ctx.save();
        ctx.shadowColor = '#fef08a';
        ctx.shadowBlur = 24;
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(engineScreenX - 36, horizonY + 60, 8, 0, Math.PI * 2);
        ctx.arc(engineScreenX + 10, horizonY + 60, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Animated diesel heat/exhaust rising from engine roof
        ctx.fillStyle = 'rgba(203, 213, 225, 0.25)';
        for (let s = 0; s < 5; s += 1) {
          const rise = ((now * 0.03 + s * 18) % 65);
          ctx.beginPath();
          ctx.arc(engineScreenX + 60 + Math.sin(now * 0.005 + s) * 8, horizonY - 62 - rise, 6 + rise * 0.12, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(engineScreenX + 165, horizonY - 48, bodyW, 140);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(engineScreenX + 165, horizonY + 34, bodyW, 10);

        for (let d = 0; d < 4; d += 1) {
          const dx = engineScreenX + 195 + d * 115;
          ctx.fillStyle = doorsOpen ? '#38bdf8' : '#0284c7';
          ctx.fillRect(dx, horizonY - 18, 34, 92);
        }

        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(`ALASKA 390 @ ${(trainPosM / 1000).toFixed(2)}km`, engineScreenX - 40, horizonY - 68);
      }

      // 4. Overhead 3-Lamp Signal Gantry Ahead (Angle ~ 0)
      const sigX = worldToScreenX(0.02);
      if (sigX > -120 && sigX < width + 120) {
        ctx.fillStyle = '#475569';
        ctx.fillRect(sigX - 4, horizonY - 115, 8, 115);
        ctx.fillStyle = '#090d16';
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(sigX - 18, horizonY - 196, 36, 86, 6);
        ctx.fill();
        ctx.stroke();

        const isRed = aspect === ASPECTS.RED;
        const isYel = aspect === ASPECTS.YELLOW || aspect === ASPECTS.DOUBLE_YELLOW;
        const isGrn = aspect === ASPECTS.GREEN;
        [
          { y: -176, lit: isRed, color: '#ef4444' },
          { y: -153, lit: isYel, color: '#facc15' },
          { y: -130, lit: isGrn, color: '#22c55e' },
        ].forEach((l) => {
          ctx.save();
          ctx.fillStyle = l.lit ? l.color : '#1e293b';
          if (l.lit) {
            ctx.shadowColor = l.color;
            ctx.shadowBlur = 22;
          }
          ctx.beginPath();
          ctx.arc(sigX, horizonY + l.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`SIGNAL: ${aspect}`, sigX, horizonY - 208);
        ctx.textAlign = 'left';
      }

      // 5. Stalls, Ticking Station Clock, Digital Departure Board & Benches
      const drawStall = (worldAngle, title, accentColor, hasSteam) => {
        const sx = worldToScreenX(worldAngle);
        if (sx < -220 || sx > width + 220) return;
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(sx - 85, horizonY - 40, 170, 115);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 3;
        ctx.strokeRect(sx - 85, horizonY - 40, 170, 115);
        ctx.fillStyle = accentColor;
        ctx.fillRect(sx - 92, horizonY - 54, 184, 18);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(sx - 60, horizonY - 18, 120, 48);
        ctx.fillStyle = '#090d16';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(title, sx, horizonY - 41);
        ctx.textAlign = 'left';

        if (hasSteam) {
          ctx.fillStyle = 'rgba(248, 250, 252, 0.32)';
          for (let k = 0; k < 3; k += 1) {
            const r = ((now * 0.025 + k * 15) % 40);
            ctx.beginPath();
            ctx.arc(sx + Math.sin(now * 0.004 + k) * 6, horizonY - 60 - r, 4 + r * 0.08, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      };

      drawStall(-Math.PI * 0.48, 'ALASKA COFFEE & SNACKS', '#f59e0b', true);
      drawStall(-Math.PI * 0.85, 'TICKETS & DISPATCH', '#38bdf8', false);

      // Ticking Station Clock & Digital Departure Board at -PI * 0.66
      const boardX = worldToScreenX(-Math.PI * 0.66);
      if (boardX > -200 && boardX < width + 200) {
        ctx.fillStyle = '#090d16';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.fillRect(boardX - 90, horizonY - 135, 180, 44);
        ctx.strokeRect(boardX - 90, horizonY - 135, 180, 44);
        ctx.fillStyle = '#4ade80';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${stationName.toUpperCase()}`, boardX, horizonY - 117);
        ctx.fillStyle = '#facc15';
        ctx.fillText(doorsOpen ? 'BOARDING NOW' : 'READY TO DEPART', boardX, horizonY - 100);
        ctx.textAlign = 'left';

        // Analog Clock with ticking second hand
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(boardX, horizonY - 165, 18, 0, Math.PI * 2);
        ctx.fill();
        const secAngle = ((now / 1000) * Math.PI * 2) / 60;
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(boardX, horizonY - 165);
        ctx.lineTo(boardX + Math.sin(secAngle) * 14, horizonY - 165 - Math.cos(secAngle) * 14);
        ctx.stroke();
      }

      // Wooden Platform Benches
      [-Math.PI * 0.3, -Math.PI * 0.66, Math.PI * 0.95].forEach((bAngle) => {
        const bx = worldToScreenX(bAngle);
        if (bx < -120 || bx > width + 120) return;
        ctx.fillStyle = '#78350f';
        ctx.fillRect(bx - 42, horizonY + 34, 84, 14);
        ctx.fillRect(bx - 42, horizonY + 20, 84, 10);
        ctx.fillStyle = '#334155';
        ctx.fillRect(bx - 36, horizonY + 48, 6, 14);
        ctx.fillRect(bx + 30, horizonY + 48, 6, 14);
      });

      // 6. Randomly Walking Animated Passengers with Suitcases
      npcs.forEach((npc) => {
        npc.angle = (npc.angle + npc.velAngle * dt + Math.PI * 2) % (Math.PI * 2);
        if (Math.random() < 0.008) npc.velAngle = (Math.random() - 0.5) * 0.12;

        const px = worldToScreenX(npc.angle);
        if (px < -60 || px > width + 60) return;

        const py = horizonY + 42 + npc.dist * (height - horizonY - 95);
        const scale = 0.65 + npc.dist * 0.75;
        const stride = Math.abs(npc.velAngle) > 0.01 ? Math.sin(now * 0.01 + npc.phase) * 7 : 0;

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

  const deg = Math.round((((lookAngleRad * 180) / Math.PI) % 360 + 360) % 360);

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
          360° PLATFORM VIEW ({deg}°) • DRAG OR ← / → TO LOOK • ↑ TO BOARD & DEPART
        </div>
      </div>
    </div>
  );
}
