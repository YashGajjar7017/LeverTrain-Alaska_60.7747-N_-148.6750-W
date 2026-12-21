const mongoose = require('mongoose');

const trackSegmentSchema = new mongoose.Schema(
  {
    startM: { type: Number, required: true },
    endM: { type: Number, required: true },
    gradePct: { type: Number, default: 0 },
    curveRadiusM: { type: Number, default: 0 },
    speedLimitMs: { type: Number, default: 38.89 },
  },
  { _id: false }
);

const signalBlockSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    startM: { type: Number, required: true },
    endM: { type: Number, required: true },
    signalId: { type: String, required: true },
    signalPosM: { type: Number, required: true },
    endOfLine: { type: Boolean, default: false },
  },
  { _id: false }
);

const stationSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    startM: { type: Number, required: true },
    endM: { type: Number, required: true },
  },
  { _id: false }
);

const routeSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    totalLengthM: { type: Number, required: true },
    targetTimeS: { type: Number, required: true },
    nodes: [{ id: String, label: String, positionM: Number, type: String }],
    segments: [trackSegmentSchema],
    blocks: [signalBlockSchema],
    stations: [stationSchema],
    isPublished: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Route', routeSchema);
