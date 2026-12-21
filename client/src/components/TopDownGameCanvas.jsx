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

// Track lane X-offsets in pixels relative to screen center (-1 = Left, 0 = Main, +1 = Right)
const LANE_OFFSET_PX = 95;

/**
 * Full-screen 60fps Top-Down 2D Train Driving Canvas.
 * Train moves upward (bottom -> top) with Left, Center, and Right tracks,
 * top-down locomotive + cars, trackside 4-aspect signals, and weather effects.
 */
export default function TopDownGameCanvas({ telemetry, activeLane, headlightOn, hornActive }) {
  const canvasRef = useRef(null);
  const rainRef = useRef(
    Array.from({ length: 110 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 12 + Math.random() * 14,
      speed: 0.7 + Math.random() * 0.6,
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

    const trainPosM = telemetry?.train?.positionM ?? 80;
    const trainSpeedMs = telemetry?.train?.speedMs ?? 0;
    const weather = telemetry?.weather ?? 'DRY';
    const signals = telemetry?.signals ?? [];

    // World scale: 5.5 pixels per meter vertically
    const pxPerM = 5.5;
    // Locomotive nose sits at 62% down the screen so ~62% of screen is ahead
    const noseScreenY = height * 0.62;
    const worldToY = (m) => noseScreenY - (m - trainPosM) * pxPerM;
    const centerX = width * 0.5;

    // 1. Terrain background (Alaska glacial valley & pine ground)
    ctx.fillStyle = weather === 'FOG' ? '#1e293b' : '#0f1f1c';
    ctx.fillRect(0, 0, width, height);

    // Ballast corridor under all 3 tracks
    ctx.fillStyle = '#1e2430';
    ctx.fillRect(centerX - LANE_OFFSET_PX - 38, 0, LANE_OFFSET_PX * 2 + 76, height);

    // 2. Draw Left, Center (Main), and Right Tracks
    const drawTrack = (laneX, isMain) => {
      // Gravel bed
      ctx.fillStyle = isMain ? '#27303f' : '#202736';
      ctx.fillRect(laneX - 24, 0, 48, height);

      // Sleepers every 1.4m
      const minM = trainPosM - (height - noseScreenY) / pxPerM - 5;
      const maxM = trainPosM + noseScreenY / pxPerM + 5;
      const startSleeper = Math.floor(minM / 1.4) * 1.4;

      ctx.fillStyle = '#3b2f2f';
      for (let m = startSleeper; m <= maxM; m += 1.4) {
        const sy = worldToY(m);
        ctx.fillRect(laneX - 18, sy - 2, 36, 4);
      }

      // Left & Right steel rails
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(laneX - 12, 0, 3, height);
      ctx.fillRect(laneX + 9, 0, 3, height);
    };

    drawTrack(centerX - LANE_OFFSET_PX, false); // Left side track
    drawTrack(centerX, true); // Center mainline
    drawTrack(centerX + LANE_OFFSET_PX, false); // Right side track

    // Draw crossover switches every 800m
    const minWorldM = Math.max(0, trainPosM - 150);
    const maxWorldM = trainPosM + 250;
    const firstSwitch = Math.floor(minWorldM / 800) * 800;
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    for (let m = firstSwitch; m <= maxWorldM; m += 800) {
      if (m <= 0) continue;
      const y1 = worldToY(m);
      const y2 = worldToY(m + 45);
      // Left turnout
      ctx.beginPath();
      ctx.moveTo(centerX - 10, y1);
      ctx.lineTo(centerX - LANE_OFFSET_PX - 10, y2);
      ctx.moveTo(centerX + 10, y1);
      ctx.lineTo(centerX - LANE_OFFSET_PX + 10, y2);
      // Right turnout
      ctx.moveTo(centerX - 10, y1);
      ctx.lineTo(centerX + LANE_OFFSET_PX - 10, y2);
      ctx.moveTo(centerX + 10, y1);
      ctx.lineTo(centerX + LANE_OFFSET_PX + 10, y2);
      ctx.stroke();
    }

    // 3. Scrolling Pine Trees & Rocks on left/right embankments
    const treeStepM = 18;
    const startTree = Math.floor((trainPosM - 120) / treeStepM) * treeStepM;
    for (let m = startTree; m <= maxWorldM; m += treeStepM) {
      const ty = worldToY(m);
      const seed = Math.abs(Math.sin(m * 12.9898) * 43758.5453) % 1;
      const leftTreeX = centerX - LANE_OFFSET_PX - 70 - seed * 180;
      const rightTreeX = centerX + LANE_OFFSET_PX + 70 + ((seed * 7) % 1) * 180;

      [leftTreeX, rightTreeX].forEach((tx) => {
        ctx.fillStyle = '#0b3b2e';
        ctx.beginPath();
        ctx.arc(tx, ty, 13 + seed * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#14532d';
        ctx.beginPath();
        ctx.arc(tx - 2, ty - 2, 8 + seed * 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 4. Station Platforms (Top-Down)
    VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
      const yBottom = worldToY(stn.startM);
      const yTop = worldToY(stn.endM);
      if (yBottom < -40 || yTop > height + 40) return;

      const platX = centerX + LANE_OFFSET_PX + 36;
      const platH = yBottom - yTop;
      ctx.fillStyle = '#334155';
      ctx.fillRect(platX, yTop, 56, platH);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(platX, yTop, 4, platH);

      ctx.save();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(stn.name.toUpperCase(), platX + 10, yTop + platH * 0.5);
      ctx.restore();
    });

    // 5. Trackside 4-Aspect Signals (Top-Down Gantry & Glowing Lamp)
    signals.forEach((sig) => {
      const sy = worldToY(sig.positionM);
      if (sy < -40 || sy > height + 40) return;

      // White limit-of-authority stop line across tracks
      ctx.strokeStyle = sig.aspect === ASPECTS.RED ? 'rgba(239,68,68,0.65)' : 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(centerX - LANE_OFFSET_PX - 24, sy);
      ctx.lineTo(centerX + LANE_OFFSET_PX + 24, sy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Signal post on right side of mainline
      const postX = centerX + 34;
      ctx.fillStyle = '#475569';
      ctx.fillRect(postX - 4, sy - 4, 8, 8);

      const color = ASPECT_COLORS[sig.aspect] || '#ef4444';
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 20;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(postX, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`${sig.signalId} [${sig.aspect}]`, postX + 14, sy + 4);
    });

    // 6. Top-Down Train Consist (Locomotive + 5 Cars)
    const trainX = centerX + activeLane * LANE_OFFSET_PX;
    const totalLenPx = DEFAULT_TRAIN_SPEC.lengthM * pxPerM;
    const locoLenPx = 110;
    const carCount = 5;
    const carGapPx = 6;
    const carLenPx = (totalLenPx - locoLenPx - carGapPx * carCount) / carCount;
    const bodyW = 24;

    // Headlight beams projecting upward from locomotive nose
    if (headlightOn) {
      const beamGrad = ctx.createLinearGradient(trainX, noseScreenY, trainX, noseScreenY - 360);
      beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.5)');
      beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(trainX - 8, noseScreenY);
      ctx.lineTo(trainX - 58, noseScreenY - 360);
      ctx.lineTo(trainX + 58, noseScreenY - 360);
      ctx.lineTo(trainX + 8, noseScreenY);
      ctx.closePath();
      ctx.fill();
    }

    // Lead Locomotive (Top-Down)
    ctx.fillStyle = '#0f296b';
    ctx.beginPath();
    ctx.roundRect(trainX - bodyW / 2, noseScreenY, bodyW, locoLenPx, [10, 10, 3, 3]);
    ctx.fill();

    // Gold top stripe & cab windshield
    ctx.fillStyle = '#facc15';
    ctx.fillRect(trainX - 3, noseScreenY + 18, 6, locoLenPx - 24);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(trainX - 9, noseScreenY + 8, 18, 8);

    // Exhaust fans on roof
    ctx.fillStyle = '#1e293b';
    [noseScreenY + 42, noseScreenY + 66, noseScreenY + 88].forEach((fy) => {
      ctx.beginPath();
      ctx.arc(trainX, fy, 6, 0, Math.PI * 2);
      ctx.fill();
    });

    // Trailing Cars (Top-Down)
    for (let i = 0; i < carCount; i += 1) {
      const carTopY = noseScreenY + locoLenPx + carGapPx + i * (carLenPx + carGapPx);
      if (carTopY > height + 20) break;

      // Coupler bar
      ctx.fillStyle = '#64748b';
      ctx.fillRect(trainX - 2, carTopY - carGapPx, 4, carGapPx);

      // Car roof
      ctx.fillStyle = '#1e3a8a';
      ctx.beginPath();
      ctx.roundRect(trainX - bodyW / 2, carTopY, bodyW, carLenPx, 3);
      ctx.fill();

      // Roof HVAC & center stripe
      ctx.fillStyle = '#facc15';
      ctx.fillRect(trainX - 2, carTopY + 4, 4, carLenPx - 8);
      ctx.fillStyle = '#334155';
      ctx.fillRect(trainX - 7, carTopY + carLenPx * 0.25, 14, 12);
      ctx.fillRect(trainX - 7, carTopY + carLenPx * 0.65, 14, 12);
    }

    // Wheel-slip / Lockup sparks & Sand spray
    if (telemetry?.train?.sandActive && trainSpeedMs > 0.2) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.8)';
      for (let s = 0; s < 8; s += 1) {
        ctx.fillRect(trainX - 14 + Math.random() * 28, noseScreenY + 30 + Math.random() * 50, 2, 3);
      }
    }
    if (telemetry?.train?.wheelSlip || telemetry?.train?.wheelLock) {
      ctx.fillStyle = '#fb923c';
      for (let s = 0; s < 10; s += 1) {
        ctx.fillRect(trainX - 16 + Math.random() * 32, noseScreenY + 20 + Math.random() * 60, 3, 3);
      }
    }

    if (hornActive) {
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('HORN!', trainX + 20, noseScreenY + 14);
    }

    // 7. Weather overlays
    if (weather === 'WET') {
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
      ctx.lineWidth = 1.2;
      rainRef.current.forEach((drop) => {
        drop.y = (drop.y + 0.025 * drop.speed + trainSpeedMs * 0.0005) % 1;
        const rx = drop.x * width;
        const ry = drop.y * height;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + drop.len);
        ctx.stroke();
      });
    } else if (weather === 'FOG') {
      const fogGrad = ctx.createLinearGradient(0, noseScreenY, 0, 0);
      fogGrad.addColorStop(0, 'rgba(148, 163, 184, 0.1)');
      fogGrad.addColorStop(0.55, 'rgba(148, 163, 184, 0.65)');
      fogGrad.addColorStop(1, 'rgba(148, 163, 184, 0.92)');
      ctx.fillStyle = fogGrad;
      ctx.fillRect(0, 0, width, noseScreenY);
    }

    ctx.restore();
  }, [telemetry, activeLane, headlightOn, hornActive]);

  return <canvas ref={canvasRef} className="game-canvas" />;
}
