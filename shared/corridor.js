/**
 * Default playable vertical-slice corridor: 4 signal blocks (0m to 4800m)
 * with realistic gradients, curves, and station platform at the terminus.
 */
const VERTICAL_SLICE_CORRIDOR = Object.freeze({
  id: 'corridor-alpha-4block',
  name: 'Northbound Express Corridor (4-Block)',
  totalLengthM: 4800,
  targetTimeS: 210,
  segments: [
    { startM: 0, endM: 1200, gradePct: 0.0, curveRadiusM: 0, speedLimitMs: 38.89 },
    { startM: 1200, endM: 2400, gradePct: 0.8, curveRadiusM: 900, speedLimitMs: 33.33 },
    { startM: 2400, endM: 3600, gradePct: -0.6, curveRadiusM: 0, speedLimitMs: 38.89 },
    { startM: 3600, endM: 4800, gradePct: 0.0, curveRadiusM: 1200, speedLimitMs: 25.0 },
  ],
  blocks: [
    { id: 'BLK-1', startM: 0, endM: 1200, signalId: 'SIG-101', signalPosM: 1200 },
    { id: 'BLK-2', startM: 1200, endM: 2400, signalId: 'SIG-102', signalPosM: 2400 },
    { id: 'BLK-3', startM: 2400, endM: 3600, signalId: 'SIG-103', signalPosM: 3600 },
    { id: 'BLK-4', startM: 3600, endM: 4800, signalId: 'SIG-104', signalPosM: 4720, endOfLine: true },
  ],
  stations: [
    { id: 'STN-ORIGIN', name: 'Central Terminal', startM: 0, endM: 220 },
    { id: 'STN-TERM', name: 'Harbor Junction', startM: 4460, endM: 4700 },
  ],
});

module.exports = {
  VERTICAL_SLICE_CORRIDOR,
};
