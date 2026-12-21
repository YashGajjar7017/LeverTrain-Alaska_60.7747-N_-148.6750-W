/**
 * Default playable corridor: 5km double-track corridor with 1km signal spacing,
 * 4-track station splits with assigned platform codes, predefined crossovers, and river bridges.
 */
const VERTICAL_SLICE_CORRIDOR = Object.freeze({
  id: 'corridor-alpha-5block',
  name: 'Alaska Express Corridor (1km Blocks)',
  totalLengthM: 5000,
  targetTimeS: 220,
  segments: [
    { startM: 0, endM: 1200, gradePct: 0.0, curveRadiusM: 0, speedLimitMs: 38.89 },
    { startM: 1200, endM: 2500, gradePct: 0.8, curveRadiusM: 900, speedLimitMs: 33.33 },
    { startM: 2500, endM: 3800, gradePct: -0.6, curveRadiusM: 0, speedLimitMs: 38.89 },
    { startM: 3800, endM: 5000, gradePct: 0.0, curveRadiusM: 1200, speedLimitMs: 25.0 },
  ],
  blocks: [
    { id: 'BLK-1', startM: 0, endM: 1000, signalId: 'SIG-101', signalPosM: 1000 },
    { id: 'BLK-2', startM: 1000, endM: 2000, signalId: 'SIG-102', signalPosM: 2000 },
    { id: 'BLK-3', startM: 2000, endM: 3000, signalId: 'SIG-103', signalPosM: 3000 },
    { id: 'BLK-4', startM: 3000, endM: 4000, signalId: 'SIG-104', signalPosM: 4000 },
    { id: 'BLK-5', startM: 4000, endM: 5000, signalId: 'SIG-105', signalPosM: 4920, endOfLine: true },
  ],
  stations: [
    {
      id: 'STN-ORIGIN',
      name: 'Central Terminal',
      startM: 0,
      endM: 220,
      stopBoxStartM: 165,
      stopBoxEndM: 215,
      requiredStop: false,
      assignedPlatform: 1,
    },
    {
      id: 'STN-MID',
      name: 'Portage Station',
      splitStartM: 2020,
      startM: 2160,
      endM: 2380,
      splitEndM: 2440,
      stopBoxStartM: 2315,
      stopBoxEndM: 2375,
      requiredStop: true,
      assignedPlatform: 2, // Player must route into Platform P2 (1..4)
    },
    {
      id: 'STN-TERM',
      name: 'Harbor Junction',
      splitStartM: 4510,
      startM: 4650,
      endM: 4890,
      splitEndM: 4960,
      stopBoxStartM: 4820,
      stopBoxEndM: 4885,
      requiredStop: true,
      assignedPlatform: 3, // Player must route into Platform P3 (1..4)
    },
  ],
  crossovers: [
    { id: 'XOV-1', startM: 340, endM: 415, label: 'Terminal Throat' },
    { id: 'XOV-2', startM: 1200, endM: 1275, label: 'Mile 1.2 Crossover' },
    { id: 'XOV-3', startM: 2450, endM: 2525, label: 'Portage Crossover' },
    { id: 'XOV-4', startM: 3640, endM: 3715, label: 'Harbor Approach' },
  ],
  bridges: [
    { id: 'BRG-1', name: 'Twentymile River Bridge', startM: 1440, endM: 1600 },
    { id: 'BRG-2', name: 'Glacier Creek Bridge', startM: 3250, endM: 3410 },
  ],
  tunnels: [
    { id: 'TUN-1', name: 'Portage Glacier Tunnel', startM: 2620, endM: 2820 },
  ],
});

module.exports = {
  VERTICAL_SLICE_CORRIDOR,
};
