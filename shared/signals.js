const { ASPECTS, ASPECT_SPEED_LIMITS } = require('./constants');

/**
 * Determine if a block [startM, endM] is occupied by any train consist [pos - len, pos].
 */
function isBlockOccupied(block, trains) {
  for (let i = 0; i < trains.length; i += 1) {
    const t = trains[i];
    const head = t.positionM;
    const tail = t.positionM - (t.lengthM || 160);
    if (head > block.startM && tail < block.endM) {
      return t.id || true;
    }
  }
  return false;
}

/**
 * Evaluate 4-aspect signal states for an ordered list of blocks/signals.
 * Rules:
 * - If protected block is occupied, has a PHANTOM_RED incident, or an interlocking
 *   rule/point-machine blocks clearance -> RED
 * - If next signal ahead is RED -> YELLOW
 * - If next signal ahead is YELLOW -> DOUBLE_YELLOW
 * - Otherwise -> GREEN
 *
 * @param {Array} blocks - Ordered blocks [{ id, startM, endM, signalId, signalPosM, endOfLine }]
 * @param {Array} trains - Active trains [{ id, positionM, lengthM }]
 * @param {Array} interlockingRules - Optional [{ signalId, lockedOut, requiredPoints }]
 * @param {Array} incidents - Optional [{ type: 'PHANTOM_RED'|'POINT_FAILURE', blockId, active }]
 */
function evaluateBlockSignals(blocks, trains = [], interlockingRules = [], incidents = []) {
  const occupiedBy = blocks.map((block) => isBlockOccupied(block, trains));

  const phantomRedBlocks = new Set(
    incidents
      .filter((inc) => inc.active && inc.type === 'PHANTOM_RED')
      .map((inc) => inc.blockId)
  );
  const failedPointBlocks = new Set(
    incidents
      .filter((inc) => inc.active && inc.type === 'POINT_FAILURE')
      .map((inc) => inc.blockId)
  );
  const lockedSignals = new Set(
    interlockingRules.filter((r) => r.lockedOut).map((r) => r.signalId)
  );

  // Evaluate from the end of the corridor backward so lookahead aspects propagate cleanly
  const signals = new Array(blocks.length);
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i];
    const nextBlock = blocks[i + 1];
    const nextSignal = signals[i + 1];

    let aspect = ASPECTS.GREEN;
    let reason = 'CLEAR';

    const protectedOccupied = nextBlock ? Boolean(occupiedBy[i + 1]) : false;
    const protectedPhantom = nextBlock ? phantomRedBlocks.has(nextBlock.id) : false;
    const protectedPointFail = nextBlock ? failedPointBlocks.has(nextBlock.id) : false;
    const isEndSignal = Boolean(block.endOfLine) || !nextBlock;
    const isLockedOut = lockedSignals.has(block.signalId);

    if (isEndSignal) {
      aspect = ASPECTS.RED;
      reason = 'END_OF_AUTHORITY';
    } else if (protectedOccupied) {
      aspect = ASPECTS.RED;
      reason = 'BLOCK_OCCUPIED';
    } else if (protectedPhantom) {
      aspect = ASPECTS.RED;
      reason = 'TRACK_CIRCUIT_FAULT';
    } else if (protectedPointFail || isLockedOut) {
      aspect = ASPECTS.RED;
      reason = 'INTERLOCKING_LOCKED';
    } else if (nextSignal && nextSignal.aspect === ASPECTS.RED) {
      aspect = ASPECTS.YELLOW;
      reason = 'APPROACH_STOP';
    } else if (nextSignal && nextSignal.aspect === ASPECTS.YELLOW) {
      aspect = ASPECTS.DOUBLE_YELLOW;
      reason = 'PRELIMINARY_CAUTION';
    }

    signals[i] = {
      signalId: block.signalId,
      blockId: block.id,
      positionM: block.signalPosM ?? block.endM,
      aspect,
      speedLimitMs: ASPECT_SPEED_LIMITS[aspect],
      reason,
      occupied: Boolean(occupiedBy[i]),
      occupantId: occupiedBy[i] || null,
    };
  }

  return signals;
}

/**
 * Find the next signal ahead of the train's nose (positionM).
 */
function getNextSignalAhead(signals, positionM) {
  for (let i = 0; i < signals.length; i += 1) {
    if (signals[i].positionM > positionM) {
      return signals[i];
    }
  }
  return null;
}

/**
 * Detect SPAD (Signal Passed at Danger) when a train's front crosses a RED signal.
 */
function detectSPAD(prevPosM, nextPosM, signals, speedMs = 0) {
  if (nextPosM <= prevPosM) return null;
  for (let i = 0; i < signals.length; i += 1) {
    const sig = signals[i];
    if (
      sig.aspect === ASPECTS.RED &&
      prevPosM <= sig.positionM &&
      nextPosM > sig.positionM
    ) {
      return {
        signalId: sig.signalId,
        blockId: sig.blockId,
        positionM: sig.positionM,
        speedMs,
        reason: sig.reason,
      };
    }
  }
  return null;
}

module.exports = {
  isBlockOccupied,
  evaluateBlockSignals,
  getNextSignalAhead,
  detectSPAD,
};
