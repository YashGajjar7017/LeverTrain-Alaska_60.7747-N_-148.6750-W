/**
 * Procedural Web Audio synthesizer for locomotive engine/rail rumble,
 * two-tone horn, crossing bell, brake hiss, and signal/SPAD chimes.
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.hornNodes = null;
    this.engineNodes = null;
    this.bellTimer = null;
    this.lastCrossingDing = 0;
    this.lastRailClackM = 0;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Continuously update diesel-electric engine hum and rail rumble based on speed & notch.
   */
  updateEngineSound(speedMs, throttleNotch) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.engineNodes) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(42, ctx.currentTime);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(160, ctx.currentTime);
      gain.gain.setValueAtTime(0.015, ctx.currentTime);

      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start();
      this.engineNodes = { osc, filter, gain };
    }

    const now = ctx.currentTime;
    const targetFreq = 38 + throttleNotch * 7 + speedMs * 1.1;
    const targetFilter = 140 + throttleNotch * 35 + speedMs * 6;
    const targetGain = Math.min(0.08, 0.012 + throttleNotch * 0.005 + speedMs * 0.0012);

    this.engineNodes.osc.frequency.setTargetAtTime(targetFreq, now, 0.08);
    this.engineNodes.filter.frequency.setTargetAtTime(targetFilter, now, 0.08);
    this.engineNodes.gain.gain.setTargetAtTime(targetGain, now, 0.08);
  }

  playNotchClick(pitch = 420) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.045);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.05);
  }

  playBrakeHiss() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufferSize = ctx.sampleRate * 0.14;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start();
  }

  /**
   * Rhythmic rail-joint clack-clack behind the train every 18m of travel.
   */
  updateRailClack(positionM, speedMs) {
    if (speedMs < 1.0) return;
    if (Math.abs(positionM - this.lastRailClackM) >= 18) {
      this.lastRailClackM = positionM;
      const ctx = this.ensureContext();
      if (!ctx) return;

      const playThud = (delay, freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
        osc.frequency.exponentialRampToValueAtTime(45, ctx.currentTime + delay + 0.06);
        const vol = Math.min(0.07, 0.015 + speedMs * 0.0015);
        gain.gain.setValueAtTime(vol, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.07);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + delay);
        osc.stop(ctx.currentTime + delay + 0.08);
      };

      playThud(0, 125);
      playThud(0.09, 110);
    }
  }

  playCrash() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufferSize = ctx.sampleRate * 0.65;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.5);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start();
  }

  playSignalChime(aspect) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const freq = aspect === 'RED' ? 520 : aspect === 'YELLOW' ? 660 : 880;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.07, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  }

  playCrossingBellIfNear(distanceM) {
    const nowMs = performance.now();
    if (distanceM < 260 && distanceM > -40 && nowMs - this.lastCrossingDing > 520) {
      this.lastCrossingDing = nowMs;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const vol = Math.max(0.015, 0.09 * (1 - Math.abs(distanceM) / 280));
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1320, ctx.currentTime);
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.34);
    }
  }

  startHorn() {
    if (this.hornNodes) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const freqs = [311.13, 392.0];
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.08);
    masterGain.connect(ctx.destination);

    const oscs = freqs.map((f) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, ctx.currentTime);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1100, ctx.currentTime);

      osc.connect(filter).connect(masterGain);
      osc.start();
      return osc;
    });

    this.hornNodes = { oscs, masterGain };
  }

  stopHorn() {
    if (!this.hornNodes || !this.ctx) return;
    const { oscs, masterGain } = this.hornNodes;
    const now = this.ctx.currentTime;
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    oscs.forEach((osc) => osc.stop(now + 0.14));
    this.hornNodes = null;
  }

  playSpadAlarm() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  }
}

export const soundEngine = new SoundEngine();
