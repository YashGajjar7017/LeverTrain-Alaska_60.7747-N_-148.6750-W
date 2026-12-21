/**
 * Socket.io Event Contract for SignalLock Real-Time Dispatch & Interlocking.
 *
 * Client -> Server events:
 * - `room:join`            { roomId, trainId, username, role: 'DRIVER'|'DISPATCHER' }
 * - `train:telemetry`      { roomId, trainId, positionM, speedMs, lengthM, throttleNotch, brakeCommand }
 * - `interlocking:toggle`  { roomId, signalId, lockedOut }
 * - `incident:trigger`     { roomId, type: 'PHANTOM_RED'|'POINT_FAILURE', blockId, active }
 * - `train:spad`           { roomId, trainId, signalId, positionM, speedMs }
 *
 * Server -> Client events:
 * - `room:state`           { roomId, corridor, trains, signals, interlockingRules, incidents, weather }
 * - `signals:update`       { signals, timestamp }
 * - `train:spad_alert`     { trainId, signalId, positionM, speedMs, timestamp }
 * - `incident:update`      { incidents }
 */

const SOCKET_EVENTS = Object.freeze({
  ROOM_JOIN: 'room:join',
  ROOM_STATE: 'room:state',
  TRAIN_TELEMETRY: 'train:telemetry',
  INTERLOCKING_TOGGLE: 'interlocking:toggle',
  INCIDENT_TRIGGER: 'incident:trigger',
  SIGNALS_UPDATE: 'signals:update',
  TRAIN_SPAD: 'train:spad',
  TRAIN_SPAD_ALERT: 'train:spad_alert',
  INCIDENT_UPDATE: 'incident:update',
});

module.exports = {
  SOCKET_EVENTS,
};
