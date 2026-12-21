require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

const apiRouter = require('./routes/api');
const { DispatchRoomManager } = require('./socket/dispatchRoom');

const PORT = process.env.PORT || 4000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/signallock';

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use('/api', apiRouter);

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const roomManager = new DispatchRoomManager();
io.on('connection', (socket) => {
  roomManager.registerSocketHandlers(io, socket);
});

async function start() {
  try {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 2000 });
    console.log('[SignalLock Server] Connected to MongoDB');
  } catch (err) {
    console.warn('[SignalLock Server] MongoDB not reachable, running in memory fallback mode:', err.message);
  }

  server.listen(PORT, () => {
    console.log(`[SignalLock Server] Listening on http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  start();
}

module.exports = { app, server, io, roomManager };
