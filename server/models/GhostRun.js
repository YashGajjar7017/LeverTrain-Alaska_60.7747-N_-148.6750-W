const mongoose = require('mongoose');

// Compact delta frame recorded whenever throttle/brake/sand changes or at 1Hz keyframes
const ghostFrameSchema = new mongoose.Schema(
  {
    t: { type: Number, required: true }, // elapsed seconds
    notch: { type: Number, required: true },
    brake: { type: Number, required: true },
    sand: { type: Boolean, default: false },
    posM: { type: Number, required: true },
    speedMs: { type: Number, required: true },
  },
  { _id: false }
);

const ghostRunSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    username: { type: String, default: 'Operator' },
    routeSlug: { type: String, required: true, index: true },
    shiftSeed: { type: String, default: null },
    totalTimeS: { type: Number, required: true },
    energyKwh: { type: Number, required: true },
    flowScore: { type: Number, required: true },
    spadCount: { type: Number, default: 0 },
    frames: [ghostFrameSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model('GhostRun', ghostRunSchema);
