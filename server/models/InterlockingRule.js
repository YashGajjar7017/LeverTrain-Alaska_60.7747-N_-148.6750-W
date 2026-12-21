const mongoose = require('mongoose');

const interlockingRuleSchema = new mongoose.Schema(
  {
    routeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Route', required: true, index: true },
    signalId: { type: String, required: true },
    protectedBlockId: { type: String, required: true },
    requiredPoints: [
      {
        pointId: { type: String, required: true },
        position: { type: String, enum: ['NORMAL', 'REVERSE'], default: 'NORMAL' },
      },
    ],
    conflictSignals: [{ type: String }],
    lockedOut: { type: Boolean, default: false },
  },
  { timestamps: true }
);

interlockingRuleSchema.index({ routeId: 1, signalId: 1 }, { unique: true });

module.exports = mongoose.model('InterlockingRule', interlockingRuleSchema);
