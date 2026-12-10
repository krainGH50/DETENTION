/* DETENTION: music for the browser engine (index.html opened from disk).
 * Same idea as the Python music: a calm drone with a music box, and a tense
 * layer that fades in with danger. No external files.
 */
'use strict';

(function () {
  function LocalAudio() {
    this.ctx = null;
    this.calmGain = null;
    this.tenseGain = null;
    this.tense = 0;
  }

  LocalAudio.prototype.start = function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(function () {});
      return;
    }
    var ctx;
    try {
      ctx = new AC();
    } catch (e) {
      return;
    }
    this.ctx = ctx;

    var master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);

    var calmGain = ctx.createGain();
    calmGain.gain.value = 0.34;
    calmGain.connect(master);
    var tenseGain = ctx.createGain();
    tenseGain.gain.value = 0.0;
    tenseGain.connect(master);
    this.calmGain = calmGain;
    this.tenseGain = tenseGain;

    // calm drone
    [[55.0, 'sine', 0.14], [55.5, 'sine', 0.13], [82.5, 'triangle', 0.10], [110.0, 'sine', 0.05]]
      .forEach(function (p) {
        var o = ctx.createOscillator();
        o.type = p[1];
        o.frequency.value = p[0];
        var g = ctx.createGain();
        g.gain.value = p[2];
        o.connect(g);
        g.connect(calmGain);
        o.start();
      });

    // tense layer
    [[49.0, 'sawtooth', 0.10], [69.3, 'sawtooth', 0.08], [103.8, 'sine', 0.06], [440.0, 'sine', 0.02]]
      .forEach(function (p) {
        var o = ctx.createOscillator();
        o.type = p[1];
        o.frequency.value = p[0];
        var g = ctx.createGain();
        g.gain.value = p[2];
        o.connect(g);
        g.connect(tenseGain);
        o.start();
      });

    // music box: one note every two seconds, D minor
    var self = this;
    var notes = [587.33, 523.25, 466.16, 440.0, 392.0, 466.16, 349.23, 392.0];
    var i = 0;
    this.note(notes[0]);
    setInterval(function () {
      if (!self.ctx || self.ctx.state !== 'running') return;
      self.note(notes[i % notes.length]);
      i = (i + 1) % notes.length;
    }, 2000);

    // heartbeat, only while the tense layer is audible
    setInterval(function () {
      if (!self.ctx || self.ctx.state !== 'running') return;
      if (self.tense > 0.06) self.beat();
    }, 1000);
  };

  LocalAudio.prototype.note = function (f) {
    var ctx = this.ctx;
    if (!ctx) return;
    var t = ctx.currentTime;
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    var o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 2.01;
    var g = ctx.createGain();
    var g2 = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0006, t + 2.2);
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(0.03, t + 0.012);
    g2.gain.exponentialRampToValueAtTime(0.0004, t + 1.9);
    o.connect(g);
    g.connect(this.calmGain);
    o2.connect(g2);
    g2.connect(this.calmGain);
    o.start(t);
    o.stop(t + 2.3);
    o2.start(t);
    o2.stop(t + 2.0);
  };

  LocalAudio.prototype.beat = function () {
    var ctx = this.ctx;
    if (!ctx) return;
    var t = ctx.currentTime;
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(42, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.2);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.12 * Math.min(1, this.tense), t);
    g.gain.exponentialRampToValueAtTime(0.0004, t + 0.25);
    o.connect(g);
    g.connect(this.tenseGain);
    o.start(t);
    o.stop(t + 0.3);
  };

  LocalAudio.prototype.setTension = function (tension, phase) {
    if (!this.ctx) return;
    var t = Math.max(0, Math.min(1, Number(tension) || 0));
    var calm, tense;
    if (phase === 'jumpscare') {
      calm = 0.0;
      tense = 0.5;
    } else if (phase === 'menu') {
      calm = 0.34;
      tense = 0.0;
    } else {
      calm = 0.34 * (1.0 - 0.75 * t);
      tense = 0.10 + 0.40 * t;
    }
    var now = this.ctx.currentTime;
    this.calmGain.gain.setTargetAtTime(calm, now, 0.25);
    this.tenseGain.gain.setTargetAtTime(tense, now, 0.25);
    this.tense = tense;
  };

  window.LocalAudio = LocalAudio;
})();
