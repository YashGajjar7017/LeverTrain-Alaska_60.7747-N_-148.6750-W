import React, { useEffect, useRef } from 'react';
import {
  ASPECTS,
  VERTICAL_SLICE_CORRIDOR,
  DEFAULT_TRAIN_SPEC,
} from '@signallock/shared';
import { soundEngine } from '../utils/soundEngine';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

// 2-track double-line spacing: Lane 0 = Left (Downbound/Return), Lane 1 = Right (Upbound/Outbound)
const TRACK_HALF_GAP_PX = 68;

const LEVEL_CROSSINGS = [
  { id: 'XING-1', positionM: 650 },
  { id: 'XING-2', positionM: 1750 },
  { id: 'XING-3', positionM: 2950 },
  { id: 'XING-4', positionM: 4100 },
];

function createTransparentLocoSprite(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 14 && d[i + 1] < 14 && d[i + 2] < 14) {
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

/**
 * Compute smooth S-curve lane (0..1) at world position `m` from turnout transitions.
 * Every wagon evaluates this at its own world position so wagons snake through
 * crossovers one-by-one behind the locomotive.
 */
function getLaneAtPosition(transitions, m, fallbackLane) {
  let lane = fallbackLane;
  for (let i = 0; i < transitions.length; i += 1) {
    const tr = transitions[i];
    if (m < tr.startM) {
      return tr.fromLane;
    }
    if (m >= tr.startM && m <= tr.endM) {
      const t = (m - tr.startM) / (tr.endM - tr.startM);
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      return tr.fromLane + (tr.toLane - tr.fromLane) * smooth;
    }
    lane = tr.toLane;
  }
  return lane;
}

/**
 * Full-screen 60fps Top-Down 2-Track Train Driving Canvas.
 */
export default function TopDownGameCanvas({
  telemetry,
  targetLane,
  headlightOn,
  hornActive,
}) {
  const canvasRef = useRef(null);
  const stateRef = useRef({
    telemetry,
    targetLane,
    headlightOn,
    hornActive,
    lastUpdateMs: performance.now(),
    transitions: [],
    lastLaneCmd: targetLane,
  });

  stateRef.current.telemetry = telemetry;
  stateRef.current.headlightOn = headlightOn;
  stateRef.current.hornActive = hornActive;

  // Register smooth 75m crossover turnout whenever targetLane changes
  useEffect(() => {
    const st = stateRef.current;
    if (targetLane !== st.lastLaneCmd) {
      const curPosM = st.telemetry?.train?.positionM ?? 180;
      const fromLane = getLaneAtPosition(st.transitions, curPosM, st.lastLaneCmd);
      st.transitions.push({
        startM: curPosM,
        endM: curPosM + 75,
        fromLane,
        toLane: targetLane,
      });
      // Keep only recent transitions
      if (st.transitions.length > 8) st.transitions.shift();
      st.lastLaneCmd = targetLane;
    }
  }, [targetLane]);

  useEffect(() => {
    stateRef.current.lastUpdateMs = performance.now();
  }, [telemetry]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let terrainPattern = null;
    const terrainImg = new Image();
    terrainImg.src = './assets/alaska_terrain.jpg';
    terrainImg.onload = () => {
      terrainPattern = ctx.createPattern(terrainImg, 'repeat');
    };

    let locoSprite = null;
    const locoImg = new Image();
    locoImg.src = './assets/locomotive_top.jpg';
    locoImg.onload = () => {
      locoSprite = createTransparentLocoSprite(locoImg);
    };

    const rainDrops = Array.from({ length: 110 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 12 + Math.random() * 14,
      speed: 0.7 + Math.random() * 0.6,
    }));

    let rafId;
    const render = (now) => {
      const {
        telemetry: tel,
        headlightOn: lightOn,
        hornActive: horn,
        lastUpdateMs,
        transitions,
        lastLaneCmd,
      } = stateRef.current;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const basePosM = tel?.train?.positionM ?? 180;
      const speedMs = tel?.train?.speedMs ?? 0;
      const dtSince = Math.min((now - lastUpdateMs) / 1000, 0.05);
      const trainPosM = basePosM + speedMs * dtSince;

      const weather = tel?.weather ?? 'DRY';
      const signals = tel?.signals ?? [];
      const aiTrains = tel?.aiTrains ?? [];

      // 5.0 px/m, train sits lower (76% down) so ~76% of forward corridor is visible
      const pxPerM = 5.0;
      const noseScreenY = height * 0.76;
      const worldToY = (m) => noseScreenY - (m - trainPosM) * pxPerM;
      const centerX = width * 0.5;
      const laneToX = (laneVal) => centerX + (laneVal === 0 ? -1 : laneVal === 1 ? 1 : laneVal * 2 - 1) * TRACK_HALF_GAP_PX;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. World-locked Scrolling Alaska Terrain
      if (terrainPattern) {
        ctx.save();
        const scrollPx = (trainPosM * pxPerM) % terrainImg.height;
        ctx.translate(0, scrollPx);
        ctx.fillStyle = terrainPattern;
        ctx.fillRect(0, -terrainImg.height, width, height + terrainImg.height * 2);
        ctx.restore();
        ctx.fillStyle = 'rgba(7, 11, 20, 0.28)';
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.fillStyle = '#0f1f1c';
        ctx.fillRect(0, 0, width, height);
      }

      // 2. Double-Track Ballast Bed (2 Lanes Only: Left = Return/Departure, Right = Outbound)
      ctx.fillStyle = 'rgba(24, 30, 42, 0.92)';
      ctx.fillRect(centerX - TRACK_HALF_GAP_PX - 34, 0, TRACK_HALF_GAP_PX * 2 + 68, height);

      const minM = trainPosM - (height - noseScreenY) / pxPerM - 15;
      const maxM = trainPosM + noseScreenY / pxPerM + 15;
      const startSleeper = Math.floor(minM / 1.4) * 1.4;

      const drawTrack = (laneX) => {
        ctx.fillStyle = '#242d3c';
        ctx.fillRect(laneX - 24, 0, 48, height);

        ctx.fillStyle = '#3d312e';
        for (let m = startSleeper; m <= maxM; m += 1.4) {
          const sy = worldToY(m);
          ctx.fillRect(laneX - 18, sy - 2, 36, 4);
        }

        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(laneX - 12, 0, 3, height);
        ctx.fillRect(laneX + 9, 0, 3, height);
      };

      drawTrack(centerX - TRACK_HALF_GAP_PX); // Left Lane (0)
      drawTrack(centerX + TRACK_HALF_GAP_PX); // Right Lane (1)

      // Draw active crossover rails for any visible transitions
      transitions.forEach((tr) => {
        if (tr.endM < minM || tr.startM > maxM) return;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 3;
        [-11, 11].forEach((railOffset) => {
          ctx.beginPath();
          for (let step = 0; step <= 16; step += 1) {
            const m = tr.startM + ((tr.endM - tr.startM) * step) / 16;
            const lx = laneToX(getLaneAtPosition(transitions, m, lastLaneCmd)) + railOffset;
            const ly = worldToY(m);
            if (step === 0) ctx.moveTo(lx, ly);
            else ctx.lineTo(lx, ly);
          }
          ctx.stroke();
        });
      });

      // 3. Level Crossings & Stopped Vehicles
      const flashPhase = Math.floor(now / 350) % 2;
      LEVEL_CROSSINGS.forEach((xing) => {
        const xy = worldToY(xing.positionM);
        if (xy < -120 || xy > height + 120) return;

        const distAhead = xing.positionM - trainPosM;
        const gatesDown = distAhead < 280 && distAhead > -80;
        if (gatesDown) soundEngine.playCrossingBellIfNear(distAhead);

        ctx.fillStyle = '#1f2937';
        ctx.fillRect(0, xy - 30, width, 60);

        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.setLineDash([14, 10]);
        ctx.beginPath();
        ctx.moveTo(0, xy);
        ctx.lineTo(centerX - TRACK_HALF_GAP_PX - 34, xy);
        ctx.moveTo(centerX + TRACK_HALF_GAP_PX + 34, xy);
        ctx.lineTo(width, xy);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#475569';
        ctx.fillRect(centerX - TRACK_HALF_GAP_PX - 26, xy - 28, TRACK_HALF_GAP_PX * 2 + 52, 56);

        const leftStopX = centerX - TRACK_HALF_GAP_PX - 52;
        const rightStopX = centerX + TRACK_HALF_GAP_PX + 52;

        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(leftStopX - 4, xy + 2, 4, 24);
        ctx.fillRect(rightStopX, xy - 26, 4, 24);

        if (gatesDown) {
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(leftStopX + 8, xy - 28);
          ctx.lineTo(leftStopX + 8, xy + 28);
          ctx.moveTo(rightStopX - 8, xy - 28);
          ctx.lineTo(rightStopX - 8, xy + 28);
          ctx.stroke();

          [
            { x: leftStopX + 8, y: xy - 34 },
            { x: rightStopX - 8, y: xy + 34 },
          ].forEach((lamp, idx) => {
            const lit = (flashPhase + idx) % 2 === 0;
            ctx.save();
            ctx.fillStyle = lit ? '#ef4444' : '#450a0a';
            if (lit) {
              ctx.shadowColor = '#ef4444';
              ctx.shadowBlur = 16;
            }
            ctx.beginPath();
            ctx.arc(lamp.x, lamp.y, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          });
        }

        const drawVehicle = (vx, vy, color, facingRight) => {
          ctx.save();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(vx, vy, 38, 18, 4);
          ctx.fill();
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(facingRight ? vx + 23 : vx + 7, vy + 3, 8, 12);
          ctx.fillStyle = '#ef4444';
          const tailX = facingRight ? vx : vx + 36;
          ctx.fillRect(tailX, vy + 2, 2, 4);
          ctx.fillRect(tailX, vy + 12, 2, 4);
          ctx.fillStyle = '#fef08a';
          const frontX = facingRight ? vx + 36 : vx;
          ctx.fillRect(frontX, vy + 2, 2, 4);
          ctx.fillRect(frontX, vy + 12, 2, 4);
          ctx.restore();
        };

        drawVehicle(leftStopX - 48, xy + 6, '#dc2626', true);
        drawVehicle(leftStopX - 102, xy + 6, '#cbd5e1', true);
        drawVehicle(rightStopX + 12, xy - 24, '#0284c7', false);
        drawVehicle(rightStopX + 66, xy - 24, '#f59e0b', false);
      });

      // 4. Station Platforms
      VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
        const yBottom = worldToY(stn.startM);
        const yTop = worldToY(stn.endM);
        if (yBottom < -40 || yTop > height + 40) return;

        const platX = centerX + TRACK_HALF_GAP_PX + 36;
        const platH = yBottom - yTop;
        ctx.fillStyle = '#334155';
        ctx.fillRect(platX, yTop, 56, platH);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(platX, yTop, 4, platH);

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(stn.name.toUpperCase(), platX + 10, yTop + platH * 0.5);
      });

      // 5. Trackside 4-Aspect Signals
      signals.forEach((sig) => {
        const sy = worldToY(sig.positionM);
        if (sy < -40 || sy > height + 40) return;

        ctx.strokeStyle = sig.aspect === ASPECTS.RED ? 'rgba(239,68,68,0.75)' : 'rgba(148,163,184,0.35)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(centerX - TRACK_HALF_GAP_PX - 24, sy);
        ctx.lineTo(centerX + TRACK_HALF_GAP_PX + 24, sy);
        ctx.stroke();
        ctx.setLineDash([]);

        const postX = centerX + TRACK_HALF_GAP_PX + 32;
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

      // 6. AI Trains (Ahead on Right Track & Opposing on Left Track)
      aiTrains.forEach((ai) => {
        const aiX = laneToX(ai.lane);
        const aiNoseY = worldToY(ai.positionM);
        if (aiNoseY < -250 || aiNoseY > height + 250) return;

        const isOpposing = ai.direction === -1;
        // Opposing train faces DOWN (+Y), Ahead train faces UP (-Y)
        const bodyH = 105;
        const topY = isOpposing ? aiNoseY - bodyH : aiNoseY;

        // Opposing train headlight beam pointing DOWN
        if (isOpposing) {
          const beam = ctx.createLinearGradient(aiX, aiNoseY, aiX, aiNoseY + 260);
          beam.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
          beam.addColorStop(1, 'rgba(254, 249, 195, 0)');
          ctx.fillStyle = beam;
          ctx.beginPath();
          ctx.moveTo(aiX - 8, aiNoseY);
          ctx.lineTo(aiX - 48, aiNoseY + 260);
          ctx.lineTo(aiX + 48, aiNoseY + 260);
          ctx.lineTo(aiX + 8, aiNoseY);
          ctx.closePath();
          ctx.fill();
        }

        ctx.fillStyle = isOpposing ? '#7c2d12' : '#334155';
        ctx.beginPath();
        ctx.roundRect(aiX - 15, topY, 30, bodyH, 6);
        ctx.fill();

        // Red tail lights on rear of AI freight ahead
        if (!isOpposing) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(aiX - 10, topY + bodyH - 3, 5, 4);
          ctx.fillRect(aiX + 5, topY + bodyH - 3, 5, 4);
        }

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(ai.id, aiX - 36, topY - 6);
      });

      // 7. Player Articulated Train (Smoothly follows S-curve wagon by wagon!)
      const locoLenM = 21;
      const carLenM = 20;
      const carGapM = 1.2;
      const locoLenPx = locoLenM * pxPerM;
      const carLenPx = carLenM * pxPerM;

      const getUnitTransform = (centerWorldM) => {
        const halfSample = 6;
        const laneFront = getLaneAtPosition(transitions, centerWorldM + halfSample, lastLaneCmd);
        const laneBack = getLaneAtPosition(transitions, centerWorldM - halfSample, lastLaneCmd);
        const xFront = laneToX(laneFront);
        const xBack = laneToX(laneBack);
        const dy = -halfSample * 2 * pxPerM;
        const dx = xFront - xBack;
        const angle = Math.atan2(dx, -dy);
        const cx = laneToX(getLaneAtPosition(transitions, centerWorldM, lastLaneCmd));
        const cy = worldToY(centerWorldM);
        return { cx, cy, angle };
      };

      // Draw 5 trailing wagons first (connected by couplers, following the curve one-by-one)
      let prevTailPos = null;
      for (let i = 0; i < 5; i += 1) {
        const carCenterM = trainPosM - locoLenM - carGapM - i * (carLenM + carGapM) - carLenM * 0.5;
        const { cx, cy, angle } = getUnitTransform(carCenterM);

        if (prevTailPos) {
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(prevTailPos.x, prevTailPos.y);
          ctx.lineTo(cx, cy);
          ctx.stroke();
        }
        prevTailPos = { x: cx, y: cy };

        if (cy - carLenPx / 2 > height + 30) continue;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillStyle = '#1e3a8a';
        ctx.beginPath();
        ctx.roundRect(-14, -carLenPx / 2, 28, carLenPx, 3);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.fillRect(-2, -carLenPx / 2 + 4, 4, carLenPx - 8);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-8, -carLenPx * 0.25, 16, 12);
        ctx.fillRect(-8, carLenPx * 0.15, 16, 12);
        ctx.restore();
      }

      // Draw Lead Locomotive
      const locoCenterM = trainPosM - locoLenM * 0.5;
      const locoTf = getUnitTransform(locoCenterM);

      ctx.save();
      ctx.translate(locoTf.cx, locoTf.cy);
      ctx.rotate(locoTf.angle);

      if (lightOn) {
        const beamGrad = ctx.createLinearGradient(0, -locoLenPx / 2, 0, -locoLenPx / 2 - 420);
        beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
        beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(-8, -locoLenPx / 2);
        ctx.lineTo(-68, -locoLenPx / 2 - 420);
        ctx.lineTo(68, -locoLenPx / 2 - 420);
        ctx.lineTo(8, -locoLenPx / 2);
        ctx.closePath();
        ctx.fill();
      }

      if (locoSprite) {
        const sx = locoSprite.width * 0.34;
        const sw = locoSprite.width * 0.32;
        const sy = locoSprite.height * 0.02;
        const sh = locoSprite.height * 0.96;
        ctx.drawImage(locoSprite, sx, sy, sw, sh, -18, -locoLenPx / 2, 36, locoLenPx);
      } else {
        ctx.fillStyle = '#0f296b';
        ctx.beginPath();
        ctx.roundRect(-14, -locoLenPx / 2, 28, locoLenPx, [10, 10, 3, 3]);
        ctx.fill();
      }

      if (horn) {
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 12px monospace';
        ctx.fillText('HORN!', 24, -locoLenPx / 2 + 12);
      }
      ctx.restore();

      // 8. Weather Overlays
      if (weather === 'WET') {
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
        ctx.lineWidth = 1.2;
        rainDrops.forEach((drop) => {
          drop.y = (drop.y + 0.025 * drop.speed + speedMs * 0.0005) % 1;
          const rx = drop.x * width;
          const ry = drop.y * height;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx - 2, ry + drop.len);
          ctx.stroke();
        });
      } else if (weather === 'FOG') {
        const fogGrad = ctx.createLinearGradient(0, noseScreenY, 0, 0);
        fogGrad.addColorStop(0, 'rgba(148, 163, 184, 0.08)');
        fogGrad.addColorStop(0.55, 'rgba(148, 163, 184, 0.62)');
        fogGrad.addColorStop(1, 'rgba(148, 163, 184, 0.92)');
        ctx.fillStyle = fogGrad;
        ctx.fillRect(0, 0, width, noseScreenY);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="game-canvas" />;
}
