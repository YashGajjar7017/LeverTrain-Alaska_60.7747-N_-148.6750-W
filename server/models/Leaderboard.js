const mongoose = require('mongoose');

const leaderboardSchema = new mongoose.Schema(
  {
    routeSlug: { type: String, required: true, index: true },
    dateKey: { type: String, default: 'ALL_TIME', index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    username: { type: String, required: true },
    onTimePct: { type: Number, required: true, min: 0, max: 100 },
    energyEfficiencyScore: { type: Number, required: true },
    flowScore: { type: Number, required: true },
    spadCount: { type: Number, default: 0 },
    totalTimeS: { type: Number, required: true },
  },
  { timestamps: true }
);

leaderboardSchema.index({ routeSlug: 1, dateKey: 1, onTimePct: -1, energyEfficiencyScore: -1 });

module.exports = mongoose.model('Leaderboard', leaderboardSchema);
