import React, { useEffect, useRef } from 'react';
import {
  ASPECTS,
  VERTICAL_SLICE_CORRIDOR,
} from '@signallock/shared';
import { soundEngine } from '../utils/soundEngine';

const ASPECT_COLORS = {
  [ASPECTS.GREEN]: '#22c55e',
  [ASPECTS.DOUBLE_YELLOW]: '#facc15',
  [ASPECTS.YELLOW]: '#f59e0b',
  [ASPECTS.RED]: '#ef4444',
};

const TRACK_HALF_GAP_PX = 54;
const PLATFORM_SPACING_PX = 40;

const LEVEL_CROSSINGS = [
  { id: 'XING-1', positionM: 650 },
  { id: 'XING-2', positionM: 1750 },
  { id: 'XING-3', positionM: 2950 },
  { id: 'XING-4', positionM: 4100 },
];

const BW_BOARDS = [
  ...LEVEL_CROSSINGS.map((x) => ({ positionM: x.positionM - 150, code: 'W', label: 'XING' })),
  ...VERTICAL_SLICE_CORRIDOR.stations
    .filter((s) => s.requiredStop)
    .map((s) => ({ positionM: s.startM - 220, code: 'S', label: 'STN' })),
  ...VERTICAL_SLICE_CORRIDOR.crossovers.map((c) => ({ positionM: c.startM - 120, code: 'X', label: 'XOVR' })),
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

function getLaneAtPosition(transitions, m, fallbackLane) {
  let lane = fallbackLane;
  for (let i = 0; i < transitions.length; i += 1) {
    const tr = transitions[i];
    if (m < tr.startM) return tr.fromLane;
    if (m >= tr.startM && m <= tr.endM) {
      const t = (m - tr.startM) / (tr.endM - tr.startM);
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      return tr.fromLane + (tr.toLane - tr.fromLane) * smooth;
    }
    lane = tr.toLane;
  }
  return lane;
}

function getPlatformOffsetPx(m, platformChoice) {
  for (let i = 0; i < VERTICAL_SLICE_CORRIDOR.stations.length; i += 1) {
    const stn = VERTICAL_SLICE_CORRIDOR.stations[i];
    if (!stn.requiredStop || !stn.splitStartM) continue;
    // P1 is mainline (0px), P2..P4 fan out to the left (-40, -80, -120px)
    const targetOffset = -(platformChoice - 1) * PLATFORM_SPACING_PX;
    if (m >= stn.splitStartM && m < stn.startM) {
      const t = (m - stn.splitStartM) / (stn.startM - stn.splitStartM);
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      return targetOffset * smooth;
    }
    if (m >= stn.startM && m <= stn.endM) {
      return targetOffset;
    }
    if (m > stn.endM && m <= stn.splitEndM) {
      const t = (m - stn.endM) / (stn.splitEndM - stn.endM);
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      return targetOffset * (1 - smooth);
    }
  }
  return 0;
}

export default function TopDownGameCanvas({ telemetry, headlightOn, hornActive }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({
    telemetry,
    headlightOn,
    hornActive,
    lastUpdateMs: performance.now(),
    camOffsetX: 0,
  });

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

    let terrainPattern = null;
    let terrainTileSize = 512;
    const terrainImg = new Image();
    terrainImg.src = './assets/alaska_terrain.jpg';
    terrainImg.onload = () => {
      // Pre-bake into a fast 512x512 offscreen canvas so 60fps scrolling has zero lag
      const tile = document.createElement('canvas');
      tile.width = terrainTileSize;
      tile.height = terrainTileSize;
      tile.getContext('2d').drawImage(terrainImg, 0, 0, terrainTileSize, terrainTileSize);
      terrainPattern = ctx.createPattern(tile, 'repeat');
    };

    const snowFlakes = Array.from({ length: 85 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.5 + Math.random() * 2.2,
      speed: 0.4 + Math.random() * 0.6,
    }));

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
      const st = stateRef.current;
      const { telemetry: tel, headlightOn: lightOn, hornActive: horn, lastUpdateMs } = st;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const basePosM = tel?.train?.positionM ?? 180;
      const speedMs = tel?.derailed || tel?.missionFailed ? 0 : tel?.train?.speedMs ?? 0;
      const dtSince = Math.min((now - lastUpdateMs) / 1000, 0.05);
      const trainPosM = basePosM + speedMs * dtSince;

      const weather = tel?.weather ?? 'DRY';
      const signals = tel?.signals ?? [];
      const aiTrains = tel?.aiTrains ?? [];
      const transitions = tel?.transitions ?? [];
      const playerLane = tel?.playerLane ?? 0;
      const platformChoice = tel?.platformChoice ?? 1;
      const sidingLane = tel?.sidingLane ?? 0;
      const sidingWindow = tel?.sidingWindow;
      const priorityOvertake = tel?.priorityOvertake;
      const crossingIncident = tel?.crossingIncident;
      const derailed = Boolean(tel?.derailed);
      const doorsOpen = Boolean(tel?.doorsOpen);

      // Keep world centered & rock-solid (driver steps onto StationPlatformView when 'E' is pressed)
      const pxPerM = 2.9;
      const noseScreenY = height * 0.58;
      const worldToY = (m) => noseScreenY - (m - trainPosM) * pxPerM;
      const centerX = width * 0.5;
      // Gentle natural S-curve along corridor so track feels organic & real
      const curveOffsetAt = (m) => Math.sin(m / 680) * 36;
      // 3-track mainline: lane 0 = Left (-64), lane 1 = Center (0), lane 2 = Right (+64)
      const laneToX = (laneVal, m) =>
        centerX +
        curveOffsetAt(m) +
        (laneVal - 1) * 64 +
        (laneVal < 0.5 ? getPlatformOffsetPx(m, platformChoice) : 0);

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. World-locked Scrolling Terrain + Dynamic Biomes (Mountains/Waterfall -> Desert -> Winter)
      if (terrainPattern) {
        ctx.save();
        const scrollPx = (trainPosM * pxPerM) % terrainTileSize;
        ctx.translate(0, scrollPx);
        ctx.fillStyle = terrainPattern;
        ctx.fillRect(0, -terrainTileSize, width, height + terrainTileSize * 2);
        ctx.restore();
        ctx.fillStyle = 'rgba(7, 11, 20, 0.25)';
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.fillStyle = '#0f1f1c';
        ctx.fillRect(0, 0, width, height);
      }

      // Smooth Season Transitions (Alpine -> Desert 1550..1850m -> Winter 3250..3550m)
      const smoothStep = (edge0, edge1, x) => {
        const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
        return t * t * (3 - 2 * t);
      };
      const desertAlpha =
        smoothStep(1550, 1850, trainPosM) * (1 - smoothStep(3250, 3550, trainPosM));
      const winterAlpha = smoothStep(3250, 3550, trainPosM);

      if (desertAlpha > 0.01) {
        ctx.fillStyle = `rgba(180, 83, 9, ${(0.34 * desertAlpha).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
      if (winterAlpha > 0.01) {
        ctx.fillStyle = `rgba(226, 232, 240, ${(0.38 * winterAlpha).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }

      // 4D Layered Alpine Waterfall with rocky cliffs, cascading streams & splash mist (540m..720m)
      if (trainPosM > 280 && trainPosM < 980) {
        const wyTop = worldToY(720);
        const wyBot = worldToY(540);
        const wfX = centerX - 245;
        // Rocky cliff & shadow depth
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.roundRect(wfX - 58, wyTop - 10, 116, wyBot - wyTop + 30, 14);
        ctx.fill();
        ctx.fillStyle = '#334155';
        ctx.fillRect(wfX - 44, wyTop, 88, wyBot - wyTop);

        // Multi-tier cascading water gradient
        const wfGrad = ctx.createLinearGradient(wfX - 24, wyTop, wfX + 24, wyBot);
        wfGrad.addColorStop(0, '#38bdf8');
        wfGrad.addColorStop(0.5, '#0284c7');
        wfGrad.addColorStop(1, '#0ea5e9');
        ctx.fillStyle = wfGrad;
        ctx.fillRect(wfX - 24, wyTop + 6, 48, wyBot - wyTop);

        // Fast cascading foam ribbons
        const wfOff = (now * 0.16) % 24;
        ctx.fillStyle = 'rgba(224, 242, 254, 0.78)';
        for (let fy = wyTop + wfOff; fy < wyBot; fy += 24) {
          ctx.fillRect(wfX - 18, fy, 12, 9);
          ctx.fillRect(wfX + 2, fy + 8, 14, 7);
        }

        // Splash pool & animated mist at base
        ctx.fillStyle = '#0369a1';
        ctx.beginPath();
        ctx.ellipse(wfX, wyBot + 18, 52, 24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(240, 249, 255, 0.55)';
        for (let m = 0; m < 6; m += 1) {
          const mx = wfX - 28 + Math.sin(now * 0.004 + m) * 26 + m * 8;
          const my = wyBot + 12 + Math.cos(now * 0.006 + m) * 8;
          ctx.beginPath();
          ctx.arc(mx, my, 7 + (m % 3) * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#bae6fd';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('ALPINE WATERFALL', wfX - 48, wyTop - 16);
      }

      const minM = trainPosM - (height - noseScreenY) / pxPerM - 25;
      const maxM = trainPosM + noseScreenY / pxPerM + 25;

      // 2. Animated Flowing Rivers under Over-Bridges
      VERTICAL_SLICE_CORRIDOR.bridges.forEach((brg) => {
        const yBottom = worldToY(brg.startM);
        const yTop = worldToY(brg.endM);
        if (yBottom < -40 || yTop > height + 40) return;

        const riverH = yBottom - yTop;
        const waterGrad = ctx.createLinearGradient(0, yTop, 0, yBottom);
        waterGrad.addColorStop(0, '#0c4a6e');
        waterGrad.addColorStop(0.5, '#0284c7');
        waterGrad.addColorStop(1, '#0c4a6e');
        ctx.fillStyle = waterGrad;
        ctx.fillRect(0, yTop, width, riverH);

        const flowOffset = (now * 0.08) % 90;
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
        ctx.lineWidth = 2;
        for (let rx = -90 + flowOffset; rx < width + 90; rx += 90) {
          for (let ry = yTop + 18; ry < yBottom - 12; ry += 26) {
            ctx.beginPath();
            ctx.moveTo(rx, ry);
            ctx.lineTo(rx + 32, ry);
            ctx.stroke();
          }
        }
      });

      // 3. 3-Track Curved Ballast Bed (Track 0 = Left, Track 1 = Center, Track 2 = Right Opposing)
      const startSleeper = Math.floor(minM / 1.8) * 1.8;
      const drawTrack = (laneIndex) => {
        // Curved sleepers following corridor curve
        ctx.fillStyle = '#3d312e';
        for (let m = startSleeper; m <= maxM; m += 1.8) {
          const lx = centerX + curveOffsetAt(m) + (laneIndex - 1) * 64;
          const sy = worldToY(m);
          ctx.fillRect(lx - 13, sy - 1.5, 26, 3);
        }
        // Curved steel rails
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.5;
        [-7.5, 7.5].forEach((ro) => {
          ctx.beginPath();
          for (let m = minM; m <= maxM; m += 12) {
            const rx = centerX + curveOffsetAt(m) + (laneIndex - 1) * 64 + ro;
            const ry = worldToY(m);
            if (m === minM) ctx.moveTo(rx, ry);
            else ctx.lineTo(rx, ry);
          }
          ctx.stroke();
        });
      };

      // Curved ballast strip
      ctx.strokeStyle = 'rgba(24, 30, 42, 0.92)';
      ctx.lineWidth = 178;
      ctx.beginPath();
      for (let m = minM; m <= maxM; m += 16) {
        const bx = centerX + curveOffsetAt(m);
        const by = worldToY(m);
        if (m === minM) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
      }
      ctx.stroke();

      drawTrack(0); // Track 1 (Left)
      drawTrack(1); // Track 2 (Center +50% Express)
      drawTrack(2); // Track 3 (Right Opposing)

      // Smoothly curved Left Passing Siding Loop (always extends past train if still in siding)
      if (sidingWindow && maxM >= sidingWindow.startM - 40 && minM <= Math.max(sidingWindow.endM, trainPosM + 120) + 40) {
        const effectiveEnd = sidingLane === -1 ? Math.max(sidingWindow.endM, trainPosM + 180) : sidingWindow.endM;
        const sidX = centerX - TRACK_HALF_GAP_PX - 46;
        const yIn = worldToY(sidingWindow.startM);
        const yMid1 = worldToY(sidingWindow.startM + 55);
        const yMid2 = worldToY(effectiveEnd - 65);
        const yOut = worldToY(effectiveEnd);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.5;
        [-7, 7].forEach((ro) => {
          ctx.beginPath();
          ctx.moveTo(centerX - TRACK_HALF_GAP_PX + ro, yIn);
          ctx.bezierCurveTo(
            centerX - TRACK_HALF_GAP_PX + ro,
            (yIn + yMid1) * 0.5,
            sidX + ro,
            (yIn + yMid1) * 0.5,
            sidX + ro,
            yMid1
          );
          ctx.lineTo(sidX + ro, yMid2);
          ctx.bezierCurveTo(
            sidX + ro,
            (yMid2 + yOut) * 0.5,
            centerX - TRACK_HALF_GAP_PX + ro,
            (yMid2 + yOut) * 0.5,
            centerX - TRACK_HALF_GAP_PX + ro,
            yOut
          );
          ctx.stroke();
        });
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('PASSING SIDING', sidX - 42, (yMid1 + yMid2) * 0.5);
      }

      // 3b. Rail Fencing & Dense Pine Trees along both sides of the track
      const fenceLeftX = centerX - TRACK_HALF_GAP_PX - 28;
      const fenceRightX = centerX + TRACK_HALF_GAP_PX + 28;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fenceLeftX, 0);
      ctx.lineTo(fenceLeftX, height);
      ctx.moveTo(fenceRightX, 0);
      ctx.lineTo(fenceRightX, height);
      ctx.stroke();

      const firstFencePost = Math.floor(minM / 8) * 8;
      ctx.fillStyle = '#cbd5e1';
      for (let m = firstFencePost; m <= maxM; m += 8) {
        const fy = worldToY(m);
        ctx.fillRect(fenceLeftX - 2, fy - 2, 4, 4);
        ctx.fillRect(fenceRightX - 2, fy - 2, 4, 4);
      }

      // Dense procedural evergreen trees along both outer embankments
      const treeStep = 14;
      const firstTree = Math.floor(minM / treeStep) * treeStep;
      for (let m = firstTree; m <= maxM; m += treeStep) {
        const ty = worldToY(m);
        const seed = Math.abs(Math.sin(m * 19.31) * 43758.5453) % 1;
        const leftTx = fenceLeftX - 35 - seed * 140;
        const rightTx = fenceRightX + 35 + ((seed * 5.7) % 1) * 140;
        [leftTx, rightTx].forEach((tx, idx) => {
          const r = 10 + ((seed * (idx + 2)) % 1) * 8;
          ctx.fillStyle = 'rgba(6, 40, 28, 0.9)';
          ctx.beginPath();
          ctx.arc(tx, ty, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(20, 83, 45, 0.85)';
          ctx.beginPath();
          ctx.arc(tx - 2, ty - 2, r * 0.65, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Predefined Physical Switches (SW-1..SW-5) between Track 1 (Left) and Track 2 (Center)
      VERTICAL_SLICE_CORRIDOR.crossovers.forEach((sw) => {
        if (sw.endM < minM || sw.startM > maxM) return;
        const y1 = worldToY(sw.startM);
        const y2 = worldToY(sw.endM);
        const xLeft1 = centerX + curveOffsetAt(sw.startM) - 64;
        const xCenter2 = centerX + curveOffsetAt(sw.endM);
        const xCenter1 = centerX + curveOffsetAt(sw.startM);
        const xLeft2 = centerX + curveOffsetAt(sw.endM) - 64;

        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.5;
        [-7.5, 7.5].forEach((ro) => {
          ctx.beginPath();
          ctx.moveTo(xLeft1 + ro, y1);
          ctx.bezierCurveTo(xLeft1 + ro, (y1 + y2) * 0.5, xCenter2 + ro, (y1 + y2) * 0.5, xCenter2 + ro, y2);
          ctx.moveTo(xCenter1 + ro, y1);
          ctx.bezierCurveTo(xCenter1 + ro, (y1 + y2) * 0.5, xLeft2 + ro, (y1 + y2) * 0.5, xLeft2 + ro, y2);
          ctx.stroke();
        });
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(sw.id, xCenter2 + 16, (y1 + y2) * 0.5);
      });

      // 4. 4-Track Station Split Lanes (P1..P4) with real ballast, sleepers & smooth curved turnouts
      VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
        if (!stn.requiredStop || !stn.splitStartM) return;
        const ySplitStart = worldToY(stn.splitStartM);
        const yPlatStart = worldToY(stn.startM);
        const yPlatEnd = worldToY(stn.endM);
        const ySplitEnd = worldToY(stn.splitEndM);
        if (ySplitStart < -40 || ySplitEnd > height + 40) return;

        const baseTrackX = centerX - TRACK_HALF_GAP_PX;
        for (let p = 1; p <= 4; p += 1) {
          const px = baseTrackX - (p - 1) * PLATFORM_SPACING_PX;
          if (p > 1) {
            // Ballast bed for split track
            ctx.fillStyle = '#242d3c';
            ctx.fillRect(px - 14, yPlatEnd, 28, yPlatStart - yPlatEnd);

            // Sleepers along platform track
            ctx.fillStyle = '#3d312e';
            for (let m = stn.startM; m <= stn.endM; m += 1.8) {
              ctx.fillRect(px - 12, worldToY(m) - 1.5, 24, 3);
            }

            // Smooth Bezier S-curves before AND after every station (no sharp straight diagonal lines!)
            const baseSplitStartX = centerX + curveOffsetAt(stn.splitStartM) - 64;
            const baseSplitEndX = centerX + curveOffsetAt(stn.splitEndM) - 64;
            const platCurveXStart = centerX + curveOffsetAt(stn.startM) - 64 - (p - 1) * PLATFORM_SPACING_PX;
            const platCurveXEnd = centerX + curveOffsetAt(stn.endM) - 64 - (p - 1) * PLATFORM_SPACING_PX;

            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 2.5;
            [-7, 7].forEach((ro) => {
              ctx.beginPath();
              ctx.moveTo(baseSplitStartX + ro, ySplitStart);
              ctx.bezierCurveTo(
                baseSplitStartX + ro,
                (ySplitStart + yPlatStart) * 0.5,
                platCurveXStart + ro,
                (ySplitStart + yPlatStart) * 0.5,
                platCurveXStart + ro,
                yPlatStart
              );
              ctx.lineTo(platCurveXEnd + ro, yPlatEnd);
              ctx.bezierCurveTo(
                platCurveXEnd + ro,
                (yPlatEnd + ySplitEnd) * 0.5,
                baseSplitEndX + ro,
                (yPlatEnd + ySplitEnd) * 0.5,
                baseSplitEndX + ro,
                ySplitEnd
              );
              ctx.stroke();
            });
          }

          // Platform code label P1..P4
          ctx.fillStyle = p === stn.assignedPlatform ? '#facc15' : '#e2e8f0';
          ctx.font = 'bold 11px monospace';
          ctx.fillText(`P${p}`, px - 7, yPlatStart + 14);

          // Parked train blocking non-assigned platform tracks
          if (p !== stn.assignedPlatform) {
            ctx.fillStyle = '#475569';
            ctx.fillRect(px - 9, yPlatEnd + 30, 18, 85);
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(px - 6, yPlatEnd + 112, 4, 3);
            ctx.fillRect(px + 2, yPlatEnd + 112, 4, 3);
          }
        }
      });

      // Steel Truss Over-Bridges
      VERTICAL_SLICE_CORRIDOR.bridges.forEach((brg) => {
        const yBottom = worldToY(brg.startM);
        const yTop = worldToY(brg.endM);
        if (yBottom < -40 || yTop > height + 40) return;
        const deckW = TRACK_HALF_GAP_PX * 2 + 62;
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 4;
        ctx.strokeRect(centerX - deckW / 2, yTop, deckW, yBottom - yTop);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(brg.name.toUpperCase(), centerX + deckW / 2 + 10, (yTop + yBottom) * 0.5);
      });

      // Clean Straight Track Corridor (X-crossovers & C/S/X boards removed)

      // 5. Trackside Infrastructure: Junction Electrical Boxes, 500m Mileposts & Speed Signs
      const boxStep = 350;
      const firstBox = Math.max(200, Math.floor(minM / boxStep) * boxStep);
      for (let m = firstBox; m <= maxM; m += boxStep) {
        const by = worldToY(m);
        const bx = centerX + TRACK_HALF_GAP_PX + 28;
        ctx.fillStyle = '#64748b';
        ctx.fillRect(bx, by - 9, 16, 18);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, by - 9, 16, 18);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(bx + 3, by - 5, 5, 5);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(bx + 10, by - 5, 3, 3);
      }

      const firstMile = Math.max(500, Math.floor(minM / 500) * 500);
      for (let m = firstMile; m <= maxM; m += 500) {
        const my = worldToY(m);
        const mx = centerX + TRACK_HALF_GAP_PX + 54;
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(mx, my - 8, 36, 15);
        ctx.fillStyle = '#090d16';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`${(m / 1000).toFixed(1)}k`, mx + 4, my + 3);
      }

      // Trackside 500m Mileposts (no C/S/X boards)

      // 6. Level Crossings & Stopped Vehicles
      const flashPhase = Math.floor(now / 350) % 2;
      LEVEL_CROSSINGS.forEach((xing) => {
        const xy = worldToY(xing.positionM);
        if (xy < -100 || xy > height + 100) return;
        const distAhead = xing.positionM - trainPosM;
        // Smooth gate animation: 1 = closed across road, 0 = smoothly raised/open after train passes
        let gateClosed = 0;
        if (distAhead < 280 && distAhead > -40) {
          gateClosed = 1;
        } else if (distAhead <= -40 && distAhead > -120) {
          gateClosed = Math.max(0, 1 - (-40 - distAhead) / 80); // Smoothly opens!
        }
        if (gateClosed > 0.5 && !derailed) soundEngine.playCrossingBellIfNear(distAhead);
        if (speedMs < 0.4 && Math.abs(distAhead) < 220 && Math.random() < 0.008) {
          soundEngine.playCarHorn();
        }

        ctx.fillStyle = '#1f2937';
        ctx.fillRect(0, xy - 24, width, 48);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.setLineDash([14, 10]);
        ctx.beginPath();
        ctx.moveTo(0, xy);
        ctx.lineTo(centerX - TRACK_HALF_GAP_PX - 26, xy);
        ctx.moveTo(centerX + TRACK_HALF_GAP_PX + 26, xy);
        ctx.lineTo(width, xy);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#475569';
        ctx.fillRect(centerX - TRACK_HALF_GAP_PX - 22, xy - 22, TRACK_HALF_GAP_PX * 2 + 44, 44);

        const leftStopX = centerX - TRACK_HALF_GAP_PX - 46;
        const rightStopX = centerX + TRACK_HALF_GAP_PX + 46;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(leftStopX - 3, xy + 2, 3, 20);
        ctx.fillRect(rightStopX, xy - 22, 3, 20);

        if (gateClosed > 0.05) {
          const barLen = 44 * gateClosed;
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(leftStopX + 6, xy - 22);
          ctx.lineTo(leftStopX + 6, xy - 22 + barLen);
          ctx.moveTo(rightStopX - 6, xy + 22);
          ctx.lineTo(rightStopX - 6, xy + 22 - barLen);
          ctx.stroke();

          [
            { x: leftStopX + 6, y: xy - 28 },
            { x: rightStopX - 6, y: xy + 28 },
          ].forEach((lamp, idx) => {
            const lit = (flashPhase + idx) % 2 === 0;
            ctx.save();
            ctx.fillStyle = lit ? '#ef4444' : '#450a0a';
            if (lit) {
              ctx.shadowColor = '#ef4444';
              ctx.shadowBlur = 14;
            }
            ctx.beginPath();
            ctx.arc(lamp.x, lamp.y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          });
        }

        const drawVehicle = (vx, vy, color, facingRight) => {
          ctx.save();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.roundRect(vx, vy, 32, 15, 3);
          ctx.fill();
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(facingRight ? vx + 19 : vx + 6, vy + 3, 7, 9);
          ctx.fillStyle = '#ef4444';
          const tailX = facingRight ? vx : vx + 30;
          ctx.fillRect(tailX, vy + 2, 2, 3);
          ctx.fillRect(tailX, vy + 10, 2, 3);
          ctx.restore();
        };

        drawVehicle(leftStopX - 42, xy + 4, '#dc2626', true);
        drawVehicle(leftStopX - 88, xy + 4, '#cbd5e1', true);
        drawVehicle(rightStopX + 10, xy - 19, '#0284c7', false);
        drawVehicle(rightStopX + 56, xy - 19, '#f59e0b', false);

        // Stalled truck on track during crossing gate failure
        if (crossingIncident?.active && crossingIncident.crossingId === xing.id) {
          drawVehicle(centerX - TRACK_HALF_GAP_PX - 16, xy - 7, '#facc15', true);
        }
      });

      // 7. Station Platforms, Yellow Stopping Box & Animated Walking Passengers
      VERTICAL_SLICE_CORRIDOR.stations.forEach((stn) => {
        const yBottom = worldToY(stn.startM);
        const yTop = worldToY(stn.endM);
        if (yBottom < -40 || yTop > height + 40) return;

        const platOffset = stn.requiredStop ? -(stn.assignedPlatform - 1) * PLATFORM_SPACING_PX : 0;
        const targetTrackX = centerX - TRACK_HALF_GAP_PX + platOffset;
        // Place platform deck to the LEFT of all 4 tracks so P1..P4 remain 100% visible!
        const leftmostTrackX = stn.requiredStop
          ? centerX - TRACK_HALF_GAP_PX - 3 * PLATFORM_SPACING_PX
          : centerX - TRACK_HALF_GAP_PX;
        const platX = leftmostTrackX - 78;
        const platW = 54;
        const platH = yBottom - yTop;

        // Tiled concrete platform deck
        ctx.fillStyle = '#334155';
        ctx.fillRect(platX, yTop, platW, platH);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
        ctx.lineWidth = 1;
        for (let ty = yTop; ty < yBottom; ty += 24) {
          ctx.beginPath();
          ctx.moveTo(platX, ty);
          ctx.lineTo(platX + platW, ty);
          ctx.stroke();
        }
        // Yellow tactile edge
        ctx.fillStyle = '#facc15';
        ctx.fillRect(platX + platW - 4, yTop, 4, platH);

        // Station Canopy Roof & Ticket Booth
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(platX + 4, yTop + platH * 0.22, 34, platH * 0.56);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(platX + 4, yTop + platH * 0.22, 34, platH * 0.56);

        // Platform Benches & Warm Overhead Lamps
        for (let b = 0; b < 3; b += 1) {
          const by = yTop + 30 + b * (platH * 0.3);
          ctx.fillStyle = '#78350f';
          ctx.fillRect(platX + 8, by, 14, 24);
          ctx.save();
          ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
          ctx.beginPath();
          ctx.arc(platX + 34, by + 12, 18, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(stn.name.toUpperCase(), platX - 65, yTop + platH * 0.5);

        const boxBottom = worldToY(stn.stopBoxStartM);
        const boxTop = worldToY(stn.stopBoxEndM);
        ctx.save();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.5;
        ctx.fillRect(targetTrackX - 16, boxTop, 32, boxBottom - boxTop);
        ctx.strokeRect(targetTrackX - 16, boxTop, 32, boxBottom - boxTop);
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(`STOP P${stn.assignedPlatform}`, targetTrackX - 24, boxTop - 6);
        ctx.restore();

        // Animated passengers on platform (waiting + walking out when doorsOpen)
        const drawPerson = (px, py, shirtColor, walkingPhase) => {
          const swing = Math.sin(walkingPhase) * 3;
          ctx.save();
          // Legs/feet stride
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(px - 3, py + swing, 2.5, 4);
          ctx.fillRect(px + 0.5, py - swing, 2.5, 4);
          // Shoulders/torso
          ctx.fillStyle = shirtColor;
          ctx.beginPath();
          ctx.roundRect(px - 4.5, py - 3, 9, 6, 3);
          ctx.fill();
          // Head
          ctx.fillStyle = '#fde68a';
          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        };

        const colors = ['#38bdf8', '#f472b6', '#4ade80', '#fb923c', '#a78bfa'];
        if (doorsOpen && Math.abs(trainPosM - stn.stopBoxEndM) < 100) {
          const walkProgress = ((now * 0.012) % 36);
          for (let p = 0; p < 7; p += 1) {
            const px = platX + 38 - ((walkProgress + p * 5) % 32);
            const py = boxTop + 12 + p * 22;
            drawPerson(px, py, colors[p % colors.length], now * 0.015 + p);
          }
        } else {
          // Waiting passengers standing along platform
          for (let p = 0; p < 4; p += 1) {
            drawPerson(platX + 24, boxTop + 20 + p * 28, colors[p % colors.length], now * 0.003 + p);
          }
        }
      });

      // 8. Trackside Pole + 3-Lamp Signal Head (Red / Yellow / Green)
      signals.forEach((sig) => {
        const sy = worldToY(sig.positionM);
        if (sy < -60 || sy > height + 60) return;

        ctx.strokeStyle = sig.aspect === ASPECTS.RED ? 'rgba(239,68,68,0.75)' : 'rgba(148,163,184,0.35)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(centerX - TRACK_HALF_GAP_PX - 20, sy);
        ctx.lineTo(centerX + TRACK_HALF_GAP_PX + 20, sy);
        ctx.stroke();
        ctx.setLineDash([]);

        const poleBaseX = centerX - TRACK_HALF_GAP_PX - 34;
        // Steel pole & cantilever arm
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(poleBaseX - 10, sy + 14);
        ctx.lineTo(poleBaseX - 10, sy - 22);
        ctx.lineTo(poleBaseX + 6, sy - 22);
        ctx.stroke();

        // 3-Lamp Signal Housing (Red / Yellow / Green)
        ctx.fillStyle = '#090d16';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(poleBaseX - 2, sy - 38, 16, 36, 4);
        ctx.fill();
        ctx.stroke();

        const isRed = sig.aspect === ASPECTS.RED;
        const isYel = sig.aspect === ASPECTS.YELLOW || sig.aspect === ASPECTS.DOUBLE_YELLOW;
        const isGrn = sig.aspect === ASPECTS.GREEN;

        [
          { dy: -30, lit: isRed, color: '#ef4444' },
          { dy: -20, lit: isYel, color: '#facc15' },
          { dy: -10, lit: isGrn, color: '#22c55e' },
        ].forEach((l) => {
          ctx.save();
          if (l.lit) {
            ctx.shadowColor = l.color;
            ctx.shadowBlur = 14;
            ctx.fillStyle = l.color;
          } else {
            ctx.fillStyle = '#1e293b';
          }
          ctx.beginPath();
          ctx.arc(poleBaseX + 6, sy + l.dy, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(`${sig.signalId} [${sig.aspect}]`, poleBaseX - 115, sy + 4);
      });

      // 9. AI Trains
      aiTrains.forEach((ai) => {
        const aiX = laneToX(ai.lane, ai.positionM);
        const aiNoseY = worldToY(ai.positionM);
        if (aiNoseY < -250 || aiNoseY > height + 250) return;

        const isOpposing = ai.direction === -1;
        const bodyH = 75;
        const topY = isOpposing ? aiNoseY - bodyH : aiNoseY;

        if (isOpposing) {
          const beam = ctx.createLinearGradient(aiX, aiNoseY, aiX, aiNoseY + 180);
          beam.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
          beam.addColorStop(1, 'rgba(254, 249, 195, 0)');
          ctx.fillStyle = beam;
          ctx.beginPath();
          ctx.moveTo(aiX - 6, aiNoseY);
          ctx.lineTo(aiX - 36, aiNoseY + 180);
          ctx.lineTo(aiX + 36, aiNoseY + 180);
          ctx.lineTo(aiX + 6, aiNoseY);
          ctx.closePath();
          ctx.fill();
        }

        ctx.fillStyle = isOpposing ? '#991b1b' : '#334155';
        ctx.beginPath();
        ctx.roundRect(aiX - 11, topY, 22, bodyH, 5);
        ctx.fill();

        if (!isOpposing) {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(aiX - 8, topY + bodyH - 3, 4, 3);
          ctx.fillRect(aiX + 4, topY + bodyH - 3, 4, 3);
        }

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(ai.id, aiX - 32, topY - 5);
      });

      // High-Priority Express Overtaking on Mainline
      if (priorityOvertake?.active && priorityOvertake.stage === 'COUNTDOWN') {
        const expX = centerX - TRACK_HALF_GAP_PX;
        const expY = worldToY(priorityOvertake.expressPosM);
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.roundRect(expX - 12, expY, 24, 140, 6);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('PRIORITY-EXP-1 (158 KM/H)', expX + 18, expY + 20);
      }

      // 10. Player Train: Locomotive + 5 Visible Wagons Behind
      const locoLenM = 18;
      const carLenM = 16;
      const carGapM = 1.2;
      const locoLenPx = locoLenM * pxPerM;
      const carLenPx = carLenM * pxPerM;

      const getUnitTransform = (centerWorldM, idx) => {
        const halfSample = 5;
        const laneFront = getLaneAtPosition(transitions, centerWorldM + halfSample, playerLane);
        const laneBack = getLaneAtPosition(transitions, centerWorldM - halfSample, playerLane);
        const xFront = laneToX(laneFront, centerWorldM + halfSample);
        const xBack = laneToX(laneBack, centerWorldM - halfSample);
        const dy = -halfSample * 2 * pxPerM;
        const dx = xFront - xBack;
        let angle = Math.atan2(dx, -dy);
        let cx = laneToX(getLaneAtPosition(transitions, centerWorldM, playerLane), centerWorldM);
        const cy = worldToY(centerWorldM);

        if (derailed) {
          const jitter = idx % 2 === 0 ? 1 : -1;
          cx += jitter * (12 + idx * 3);
          angle += jitter * (0.25 + idx * 0.07);
        }
        return { cx, cy, angle };
      };

      let prevTailPos = null;
      for (let i = 0; i < 5; i += 1) {
        const carCenterM = trainPosM - locoLenM - carGapM - i * (carLenM + carGapM) - carLenM * 0.5;
        const { cx, cy, angle } = getUnitTransform(carCenterM, i + 1);

        if (prevTailPos) {
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(prevTailPos.x, prevTailPos.y);
          ctx.lineTo(cx, cy);
          ctx.stroke();
        }
        prevTailPos = { x: cx, y: cy };

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillStyle = '#1e3a8a';
        ctx.beginPath();
        ctx.roundRect(-10, -carLenPx / 2, 20, carLenPx, 3);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.fillRect(-1.5, -carLenPx / 2 + 3, 3, carLenPx - 6);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-6, -carLenPx * 0.25, 12, 8);
        ctx.fillRect(-6, carLenPx * 0.15, 12, 8);

        if (doorsOpen) {
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(-12, -6, 3, 12);
        }
        ctx.restore();
      }

      const locoCenterM = trainPosM - locoLenM * 0.5;
      const locoTf = getUnitTransform(locoCenterM, 0);

      ctx.save();
      ctx.translate(locoTf.cx, locoTf.cy);
      ctx.rotate(locoTf.angle);

      if (lightOn && !derailed) {
        const beamGrad = ctx.createLinearGradient(0, -locoLenPx / 2, 0, -locoLenPx / 2 - 280);
        beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
        beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(-6, -locoLenPx / 2);
        ctx.lineTo(-48, -locoLenPx / 2 - 280);
        ctx.lineTo(48, -locoLenPx / 2 - 280);
        ctx.lineTo(6, -locoLenPx / 2);
        ctx.closePath();
        ctx.fill();
      }

      if (locoSprite) {
        const sx = locoSprite.width * 0.34;
        const sw = locoSprite.width * 0.32;
        const sy = locoSprite.height * 0.02;
        const sh = locoSprite.height * 0.96;
        ctx.drawImage(locoSprite, sx, sy, sw, sh, -13, -locoLenPx / 2, 26, locoLenPx);
      } else {
        ctx.fillStyle = '#0f296b';
        ctx.beginPath();
        ctx.roundRect(-10, -locoLenPx / 2, 20, locoLenPx, [8, 8, 2, 2]);
        ctx.fill();
      }

      if (derailed) {
        ctx.fillStyle = '#ef4444';
        for (let s = 0; s < 14; s += 1) {
          ctx.fillRect(-16 + Math.random() * 32, -locoLenPx / 2 + Math.random() * 24, 3, 3);
        }
      }

      if (horn) {
        ctx.fillStyle = '#facc15';
        ctx.font = 'bold 11px monospace';
        ctx.fillText('HORN!', 18, -locoLenPx / 2 + 10);
      }

      // Pantograph on roof when ELECTRIC mode (P) is active
      if (tel?.pantographUp) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-7, -14);
        ctx.lineTo(0, -24);
        ctx.lineTo(7, -14);
        ctx.moveTo(-9, -24);
        ctx.lineTo(9, -24);
        ctx.stroke();
      }

      // Animated Diesel Exhaust Smoke when throttle is active
      if ((tel?.train?.throttleNotch || 0) > 0 && !derailed) {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.28)';
        for (let e = 0; e < 4; e += 1) {
          const drift = ((now * 0.04 + e * 14) % 45);
          ctx.beginPath();
          ctx.arc((Math.sin(now * 0.01 + e) * 3), 4 + drift, 3 + drift * 0.12, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // 10b. Tunnel Roof & Portal Arch (drawn over train when passing through tunnel)
      (VERTICAL_SLICE_CORRIDOR.tunnels || []).forEach((tun) => {
        const yBottom = worldToY(tun.startM);
        const yTop = worldToY(tun.endM);
        if (yBottom < -40 || yTop > height + 40) return;

        const tunW = TRACK_HALF_GAP_PX * 2 + 74;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
        ctx.fillRect(centerX - tunW / 2, yTop, tunW, yBottom - yTop);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 4;
        ctx.strokeRect(centerX - tunW / 2, yTop, tunW, yBottom - yTop);
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(tun.name.toUpperCase(), centerX + tunW / 2 + 10, (yTop + yBottom) * 0.5);
      });

      // 11. Weather & Winter Snow Overlays
      if (trainPosM >= 3400) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
        snowFlakes.forEach((f) => {
          f.y = (f.y + 0.008 * f.speed + speedMs * 0.0002) % 1;
          f.x = (f.x + Math.sin(now * 0.001 + f.r) * 0.0005 + 1) % 1;
          ctx.beginPath();
          ctx.arc(f.x * width, f.y * height, f.r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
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
