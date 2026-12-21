const mongoose = require('mongoose');

const dailyShiftSchema = new mongoose.Schema(
  {
    dateKey: { type: String, required: true, unique: true }, // YYYY-MM-DD
    seed: { type: String, required: true },
    routeSlug: { type: String, required: true },
    weather: { type: String, enum: ['DRY', 'WET', 'FOG'], default: 'DRY' },
    timetableTargetS: { type: Number, required: true },
    incidents: [
      {
        id: String,
        type: { type: String, enum: ['PHANTOM_RED', 'POINT_FAILURE', 'FOG_BANK', 'PRIORITY_OVERRIDE'] },
        blockId: String,
        triggerAtS: Number,
        durationS: Number,
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('DailyShift', dailyShiftSchema);
