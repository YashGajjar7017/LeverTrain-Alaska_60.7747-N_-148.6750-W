/**
 * Fixed-capacity ring buffer storing the last 60 seconds of 60Hz physics frames (3600 frames).
 */
class ReplayRingBuffer {
  constructor(capacity = 3600) {
    this.capacity = capacity;
    this.buffer = new Array(capacity);
    this.head = 0;
    this.size = 0;
  }

  push(frame) {
    this.buffer[this.head] = frame;
    this.head = (this.head + 1) % this.capacity;
    if (this.size < this.capacity) {
      this.size += 1;
    }
  }

  snapshot() {
    if (this.size === 0) return [];
    const result = new Array(this.size);
    const start = (this.head - this.size + this.capacity) % this.capacity;
    for (let i = 0; i < this.size; i += 1) {
      result[i] = this.buffer[(start + i) % this.capacity];
    }
    return result;
  }

  clear() {
    this.head = 0;
    this.size = 0;
  }
}

module.exports = { ReplayRingBuffer };
