(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  // Soft warm late-night salon jazz chords (Cmaj9 -> Am9 -> Dm9 -> G13)
  const LOUNGE_CHORDS = [
    [261.63, 329.63, 392.0, 493.88, 587.33],
    [220.0, 261.63, 329.63, 392.0, 493.88],
    [293.66, 349.23, 440.0, 523.25, 659.25],
    [196.0, 246.94, 349.23, 440.0, 493.88],
  ];

  class CasinoAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.sfxBus = null;
      this.ambBus = null;
      this.noiseBuf = null;
      this.sfxEnabled = true;
      this.ambEnabled = false; // Whisper-pure casino foley by default; toggleable lounge jazz!
      this.ambTimer = null;
      this.chordIdx = 0;
    }

    ensure() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 4;

        const master = this.ctx.createGain();
        master.gain.value = 0.65;
        master.connect(comp);
        comp.connect(this.ctx.destination);
        this.master = master;

        const sfxBus = this.ctx.createGain();
        sfxBus.gain.value = this.sfxEnabled ? 0.9 : 0;
        sfxBus.connect(master);
        this.sfxBus = sfxBus;

        const ambBus = this.ctx.createGain();
        ambBus.gain.value = this.ambEnabled ? 0.24 : 0;
        ambBus.connect(master);
        this.ambBus = ambBus;

        const sr = this.ctx.sampleRate;
        const buf = this.ctx.createBuffer(1, Math.floor(sr * 0.4), sr);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleSfx() {
      this.sfxEnabled = !this.sfxEnabled;
      const ctx = this.ensure();
      if (ctx && this.sfxBus) {
        this.sfxBus.gain.setTargetAtTime(this.sfxEnabled ? 0.9 : 0, ctx.currentTime, 0.02);
      }
      if (this.sfxEnabled) this.chipClack(1);
      return this.sfxEnabled;
    }

    toggleAmbience() {
      this.ambEnabled = !this.ambEnabled;
      const ctx = this.ensure();
      if (ctx && this.ambBus) {
        this.ambBus.gain.setTargetAtTime(this.ambEnabled ? 0.24 : 0, ctx.currentTime, 0.15);
      }
      if (this.ambEnabled) this._startAmbienceLoop();
      else this._stopAmbienceLoop();
      return this.ambEnabled;
    }

    _startAmbienceLoop() {
      if (this.ambTimer) return;
      this._playLoungeChord();
      this.ambTimer = global.setInterval(() => {
        if (this.ambEnabled) this._playLoungeChord();
      }, 3600);
    }

    _stopAmbienceLoop() {
      if (this.ambTimer) {
        global.clearInterval(this.ambTimer);
        this.ambTimer = null;
      }
    }

    _playLoungeChord() {
      const ctx = this.ensure();
      if (!ctx || !this.ambEnabled) return;
      const now = ctx.currentTime;
      const notes = LOUNGE_CHORDS[this.chordIdx % LOUNGE_CHORDS.length];
      this.chordIdx++;

      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(1100, now);
      filt.frequency.exponentialRampToValueAtTime(420, now + 3.2);
      filt.connect(this.ambBus);

      notes.forEach((f, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = idx === 0 ? 'sine' : 'triangle';
        o.frequency.setValueAtTime(f, now + idx * 0.055);
        g.gain.setValueAtTime(0.0001, now + idx * 0.055);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.18 : 0.075, now + idx * 0.055 + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
        o.connect(g);
        g.connect(filt);
        o.start(now + idx * 0.055);
        o.stop(now + 3.5);
      });
    }

    // Crisp linen playing card slide & snap onto baize felt
    dealCard(delay = 0) {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled || !this.noiseBuf) return;
      const t = ctx.currentTime + delay;

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1900, t);
      f.frequency.exponentialRampToValueAtTime(3400, t + 0.055);
      f.Q.value = 1.6;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start(t);
      src.stop(t + 0.085);
    }

    // Authentic clay casino chip clack (ceramic dual-partial ping + soft transient)
    chipClack(count = 2) {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled) return;
      const n = Math.min(6, Math.max(1, count));
      for (let i = 0; i < n; i++) {
        const t = ctx.currentTime + i * 0.036 + Math.random() * 0.008;
        const p1 = 2950 + Math.random() * 420;
        const p2 = 4680 + Math.random() * 520;

        [p1, p2].forEach((freq, idx) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = 'sine';
          o.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(idx === 0 ? 0.14 : 0.09, t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
          o.connect(g);
          g.connect(this.sfxBus);
          o.start(t);
          o.stop(t + 0.038);
        });
      }
    }

    potSweep() {
      this.chipClack(6);
      setTimeout(() => this.chipClack(4), 120);
    }

    // Knuckle double-tap on velvet felt ("tok-tok")
    checkTap() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled) return;
      [0, 0.11].forEach((delay, idx) => {
        const t = ctx.currentTime + delay;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(idx === 0 ? 150 : 168, t);
        o.frequency.exponentialRampToValueAtTime(58, t + 0.06);
        g.gain.setValueAtTime(0.32, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
        o.connect(g);
        g.connect(this.sfxBus);
        o.start(t);
        o.stop(t + 0.085);
      });
    }

    foldWhoosh() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled || !this.noiseBuf) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1100, t);
      f.frequency.exponentialRampToValueAtTime(320, t + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start(t);
      src.stop(t + 0.14);
    }

    // Tactile linen paper flex / corner-peel rustle
    cardSqueeze() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled || !this.noiseBuf) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(2600, t);
      f.frequency.linearRampToValueAtTime(3900, t + 0.06);
      f.Q.value = 2.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start(t);
      src.stop(t + 0.08);
    }

    // Crisp upward flick as Hero lifts cards toward their eyes
    cardFlipOpen() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled || !this.noiseBuf) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1800, t);
      f.frequency.exponentialRampToValueAtTime(4200, t + 0.075);
      f.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start(t);
      src.stop(t + 0.11);
    }

    // Weighted soft thud as cards lay face-down back onto velvet felt
    cardCoverDown() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(135, t);
      o.frequency.exponentialRampToValueAtTime(52, t + 0.065);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      o.connect(g);
      g.connect(this.sfxBus);
      o.start(t);
      o.stop(t + 0.09);

      if (this.noiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(950, t);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.11, t);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
        src.connect(f);
        f.connect(ng);
        ng.connect(this.sfxBus);
        src.start(t);
        src.stop(t + 0.075);
      }
    }

    allInSting() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled) return;
      this.chipClack(5);
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.32);
      g.gain.setValueAtTime(0.42, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      o.connect(g);
      g.connect(this.sfxBus);
      o.start(t);
      o.stop(t + 0.38);
    }

    showdownWin() {
      const ctx = this.ensure();
      if (!ctx || !this.sfxEnabled) return;
      const t = ctx.currentTime;
      [392.0, 493.88, 587.33, 783.99].forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t + i * 0.06);
        g.gain.setValueAtTime(0.001, t + i * 0.06);
        g.gain.linearRampToValueAtTime(0.16, t + i * 0.06 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 0.45);
        o.connect(g);
        g.connect(this.sfxBus);
        o.start(t + i * 0.06);
        o.stop(t + i * 0.06 + 0.48);
      });
    }
  }

  VH.audio = new CasinoAudio();
})(typeof window !== 'undefined' ? window : globalThis);
