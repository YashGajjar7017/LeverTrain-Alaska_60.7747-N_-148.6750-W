const express = require('express');
const mongoose = require('mongoose');
const { VERTICAL_SLICE_CORRIDOR } = require('@signallock/shared');
const Route = require('../models/Route');
const Leaderboard = require('../models/Leaderboard');
const GhostRun = require('../models/GhostRun');
const DailyShift = require('../models/DailyShift');

const router = express.Router();

const isDbConnected = () => mongoose.connection.readyState === 1;

router.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'signallock-server',
    mongoConnected: isDbConnected(),
    timestamp: new Date().toISOString(),
  });
});

router.get('/routes', async (_req, res) => {
  if (isDbConnected()) {
    const routes = await Route.find({ isPublished: true }).lean();
    if (routes.length > 0) return res.json(routes);
  }
  return res.json([VERTICAL_SLICE_CORRIDOR]);
});

router.get('/daily-shift', async (_req, res) => {
  const dateKey = new Date().toISOString().slice(0, 10);
  if (isDbConnected()) {
    const shift = await DailyShift.findOne({ dateKey }).lean();
    if (shift) return res.json(shift);
  }
  return res.json({
    dateKey,
    seed: `SL-${dateKey}`,
    routeSlug: VERTICAL_SLICE_CORRIDOR.id,
    weather: 'WET',
    timetableTargetS: VERTICAL_SLICE_CORRIDOR.targetTimeS,
    incidents: [],
  });
});

router.get('/leaderboard', async (req, res) => {
  const routeSlug = req.query.routeSlug || VERTICAL_SLICE_CORRIDOR.id;
  if (isDbConnected()) {
    const entries = await Leaderboard.find({ routeSlug })
      .sort({ onTimePct: -1, energyEfficiencyScore: -1 })
      .limit(20)
      .lean();
    return res.json(entries);
  }
  return res.json([]);
});

router.post('/ghost-runs', async (req, res) => {
  if (!isDbConnected()) {
    return res.status(202).json({ stored: false, reason: 'MongoDB offline; kept locally' });
  }
  const doc = await GhostRun.create(req.body);
  return res.status(201).json(doc);
});

module.exports = router;
