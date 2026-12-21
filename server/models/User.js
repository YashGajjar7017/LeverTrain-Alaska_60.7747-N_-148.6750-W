const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    badges: [{ type: String }],
    zeroSpadStreak: { type: Number, default: 0 },
    unlockedThemes: {
      type: [String],
      default: ['dark-glass'],
    },
    unlockedHorns: {
      type: [String],
      default: ['classic-two-tone'],
    },
    stats: {
      totalRuns: { type: Number, default: 0 },
      totalDistanceKm: { type: Number, default: 0 },
      bestFlowScore: { type: Number, default: 0 },
      spadCount: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
