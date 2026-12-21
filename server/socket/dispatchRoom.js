const {
  VERTICAL_SLICE_CORRIDOR,
  WEATHER_CONDITIONS,
  evaluateBlockSignals,
} = require('@signallock/shared');
const { SOCKET_EVENTS } = require('./contract');

class DispatchRoomManager {
  constructor() {
    this.rooms = new Map();
  }

  getOrCreateRoom(roomId) {
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, {
        roomId,
        corridor: VERTICAL_SLICE_CORRIDOR,
        weather: WEATHER_CONDITIONS.DRY,
        trains: new Map(),
        interlockingRules: [],
        incidents: [],
      });
    }
    return this.rooms.get(roomId);
  }

  serializeRoom(room) {
    const trainList = Array.from(room.trains.values());
    const signals = evaluateBlockSignals(
      room.corridor.blocks,
      trainList,
      room.interlockingRules,
      room.incidents
    );

    return {
      roomId: room.roomId,
      corridor: room.corridor,
      weather: room.weather,
      trains: trainList,
      signals,
      interlockingRules: room.interlockingRules,
      incidents: room.incidents,
    };
  }

  registerSocketHandlers(io, socket) {
    socket.on(SOCKET_EVENTS.ROOM_JOIN, ({ roomId = 'corridor-1', trainId, username = 'Operator' }) => {
      socket.join(roomId);
      const room = this.getOrCreateRoom(roomId);
      if (trainId) {
        room.trains.set(trainId, {
          id: trainId,
          username,
          socketId: socket.id,
          positionM: 120,
          speedMs: 0,
          lengthM: 160,
          throttleNotch: 0,
          brakeCommand: 0,
        });
      }
      io.to(roomId).emit(SOCKET_EVENTS.ROOM_STATE, this.serializeRoom(room));
    });

    socket.on(SOCKET_EVENTS.TRAIN_TELEMETRY, (payload) => {
      const { roomId = 'corridor-1', trainId, positionM, speedMs, lengthM, throttleNotch, brakeCommand } = payload;
      const room = this.getOrCreateRoom(roomId);
      const existing = room.trains.get(trainId) || { id: trainId, socketId: socket.id };
      room.trains.set(trainId, {
        ...existing,
        positionM,
        speedMs,
        lengthM: lengthM || 160,
        throttleNotch,
        brakeCommand,
      });

      const signals = evaluateBlockSignals(
        room.corridor.blocks,
        Array.from(room.trains.values()),
        room.interlockingRules,
        room.incidents
      );

      io.to(roomId).emit(SOCKET_EVENTS.SIGNALS_UPDATE, {
        signals,
        trains: Array.from(room.trains.values()),
        timestamp: Date.now(),
      });
    });

    socket.on(SOCKET_EVENTS.INTERLOCKING_TOGGLE, ({ roomId = 'corridor-1', signalId, lockedOut }) => {
      const room = this.getOrCreateRoom(roomId);
      const idx = room.interlockingRules.findIndex((r) => r.signalId === signalId);
      if (idx >= 0) {
        room.interlockingRules[idx].lockedOut = Boolean(lockedOut);
      } else {
        room.interlockingRules.push({ signalId, lockedOut: Boolean(lockedOut) });
      }
      io.to(roomId).emit(SOCKET_EVENTS.ROOM_STATE, this.serializeRoom(room));
    });

    socket.on(SOCKET_EVENTS.INCIDENT_TRIGGER, ({ roomId = 'corridor-1', type, blockId, active = true }) => {
      const room = this.getOrCreateRoom(roomId);
      room.incidents = room.incidents.filter((i) => !(i.type === type && i.blockId === blockId));
      if (active) {
        room.incidents.push({ id: `${type}-${blockId}`, type, blockId, active: true });
      }
      io.to(roomId).emit(SOCKET_EVENTS.INCIDENT_UPDATE, { incidents: room.incidents });
      io.to(roomId).emit(SOCKET_EVENTS.ROOM_STATE, this.serializeRoom(room));
    });

    socket.on(SOCKET_EVENTS.TRAIN_SPAD, (payload) => {
      const { roomId = 'corridor-1', trainId, signalId, positionM, speedMs } = payload;
      io.to(roomId).emit(SOCKET_EVENTS.TRAIN_SPAD_ALERT, {
        trainId,
        signalId,
        positionM,
        speedMs,
        timestamp: Date.now(),
      });
    });

    socket.on('disconnect', () => {
      for (const [roomId, room] of this.rooms.entries()) {
        let removed = false;
        for (const [trainId, train] of room.trains.entries()) {
          if (train.socketId === socket.id) {
            room.trains.delete(trainId);
            removed = true;
          }
        }
        if (removed) {
          io.to(roomId).emit(SOCKET_EVENTS.ROOM_STATE, this.serializeRoom(room));
        }
      }
    });
  }
}

module.exports = {
  DispatchRoomManager,
};
