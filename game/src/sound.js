// CANTILEVER — sound.js
// WebAudio sounds generated in code: snap, thud, creak, success chime,
// click. No audio files. Everything is guarded: a headless capture or a
// browser without audio never breaks the game.

(function () {
  'use strict';

  var ctx = null;
  var muted = false;

  function audio() {
    if (muted) return null;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) {
      muted = true;
      return null;
    }
  }

  function noiseBuffer(ac, seconds) {
    var buf = ac.createBuffer(1, ac.sampleRate * seconds, ac.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function playNoise(seconds, filterFreq, gain, when) {
    var ac = audio();
    if (!ac) return;
    try {
      var src = ac.createBufferSource();
      src.buffer = noiseBuffer(ac, seconds);
      var filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      var g = ac.createGain();
      var t = ac.currentTime + (when || 0);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      src.connect(filter); filter.connect(g); g.connect(ac.destination);
      src.start(t); src.stop(t + seconds);
    } catch (e) { /* audio is never fatal */ }
  }

  function playTone(freq, seconds, type, gain, when, slideTo) {
    var ac = audio();
    if (!ac) return;
    try {
      var osc = ac.createOscillator();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, ac.currentTime + (when || 0));
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + (when || 0) + seconds);
      var g = ac.createGain();
      var t = ac.currentTime + (when || 0);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      osc.connect(g); g.connect(ac.destination);
      osc.start(t); osc.stop(t + seconds);
    } catch (e) { /* audio is never fatal */ }
  }

  // A beam snapping: a woody crack + a low thud.
  function snap() {
    playNoise(0.12, 3200, 0.5);
    playTone(90, 0.25, 'sine', 0.5, 0.02, 45);
  }

  // Debris hitting the river / ground.
  function thud() {
    playNoise(0.18, 500, 0.35);
    playTone(70, 0.2, 'sine', 0.35, 0, 40);
  }

  // A joint under rising load: a short wooden creak.
  function creak() {
    playTone(140, 0.3, 'sawtooth', 0.06, 0, 90);
  }

  // The cart reaching the far side: a small major arpeggio.
  function success() {
    [523, 659, 784, 1047].forEach(function (f, i) {
      playTone(f, 0.35, 'triangle', 0.22, i * 0.09);
    });
  }

  // Toolbar click.
  function click() {
    playTone(660, 0.06, 'square', 0.08);
  }

  window.CantileverSound = {
    snap: snap, thud: thud, creak: creak, success: success, click: click,
  };
})();
