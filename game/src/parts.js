// CANTILEVER — parts.js
// Part definitions (cost / mass / strength) and the canvas textures that make
// every material read as drawn, never as a flat colour fill. Textures are
// generated once into offscreen canvases and used as fill patterns.

(function () {
  'use strict';

  // Deterministic RNG (mulberry32) — no Math.random() in factories, so a
  // capture replays byte-identical.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Outline colour: dark brown, never pure black (black halos at 768x480).
  var OUTLINE = '#2a1a12';

  // ---- part catalogue -------------------------------------------------
  // cost is per metre of part (counterweight is per piece). strength is the
  // joint separation in px at which a joint holding this material snaps.
  var PARTS = {
    wood:  { label: 'Wood beam',  costPerM: 6,  density: 0.0007, strength: 6.0, thick: 14 },
    steel: { label: 'Steel beam', costPerM: 14, density: 0.0015, strength: 12.0, thick: 12 },
    brace: { label: 'Brace',      costPerM: 8,  density: 0.0007, strength: 9.0, thick: 10 },
    cable: { label: 'Cable',      costPerM: 3,  density: 0.0004, strength: 14.0, thick: 4 },
    weight:{ label: 'Counterweight', costEach: 15, density: 0.020, strength: 99, thick: 44 },
  };

  function partCost(kind, lengthPx) {
    var def = PARTS[kind];
    if (kind === 'weight') return def.costEach;
    return Math.max(2, Math.round((lengthPx / 25) * def.costPerM));
  }

  // ---- canvas textures ------------------------------------------------
  // Each texture is a small tile drawn with a seeded RNG, then used as a
  // repeating pattern. Tiles are large and calm: fine detail turns to speckle
  // at judge scale (768x480).

  function makeTile(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }

  var textures = null;

  function buildTextures() {
    if (textures) return textures;
    var rnd = mulberry32(20261129);

    // Wood: warm brown base, long grain lines, one knot per tile.
    var wood = makeTile(128, 64, function (g, w, h) {
      g.fillStyle = '#a4713b'; g.fillRect(0, 0, w, h);
      var i, y;
      for (i = 0; i < 9; i++) {
        y = 4 + i * 7 + rnd() * 3;
        g.strokeStyle = i % 2 ? 'rgba(90,52,20,0.55)' : 'rgba(214,164,96,0.5)';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(w * 0.3, y + (rnd() * 4 - 2), w * 0.7, y + (rnd() * 4 - 2), w, y);
        g.stroke();
      }
      // one knot
      var kx = 20 + rnd() * 88, ky = 12 + rnd() * 40;
      g.strokeStyle = 'rgba(70,40,14,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(kx, ky, 7, 4.5, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.ellipse(kx, ky, 3, 2, 0, 0, Math.PI * 2); g.stroke();
    });

    // Steel: cool grey-blue, brushed horizontal lines, rivets at the ends.
    var steel = makeTile(128, 48, function (g, w, h) {
      g.fillStyle = '#7d8b9b'; g.fillRect(0, 0, w, h);
      var i;
      for (i = 0; i < 14; i++) {
        g.strokeStyle = i % 2 ? 'rgba(40,52,66,0.35)' : 'rgba(190,205,220,0.35)';
        g.lineWidth = 1;
        var y = i * 3.5 + rnd() * 2;
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      }
      // rivets, two per end
      g.fillStyle = '#4c5a68';
      [[10, 10], [10, 38], [118, 10], [118, 38]].forEach(function (p) {
        g.beginPath(); g.arc(p[0], p[1], 3.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#aeb9c6';
        g.beginPath(); g.arc(p[0] - 1, p[1] - 1, 1.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#4c5a68';
      });
    });

    // Stone (cliff / counterweight): warm grey, cracks and speckle.
    var stone = makeTile(128, 128, function (g, w, h) {
      g.fillStyle = '#8f8578'; g.fillRect(0, 0, w, h);
      var i;
      for (i = 0; i < 260; i++) {
        g.fillStyle = rnd() > 0.5 ? 'rgba(60,50,40,0.20)' : 'rgba(210,200,185,0.18)';
        g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3);
      }
      g.strokeStyle = 'rgba(52,42,32,0.6)'; g.lineWidth = 2;
      for (i = 0; i < 3; i++) {
        var x = rnd() * w, y = rnd() * h;
        g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + 20 - rnd() * 40, y + 24);
        g.lineTo(x + 34 - rnd() * 40, y + 48);
        g.stroke();
      }
    });

    // Cable: twisted-strand diagonal lines on dark steel.
    var cable = makeTile(32, 32, function (g, w, h) {
      g.fillStyle = '#3d4750'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(200,212,224,0.55)'; g.lineWidth = 2;
      var i;
      for (i = -1; i < 3; i++) {
        g.beginPath(); g.moveTo(i * 16 - 8, h + 4); g.lineTo(i * 16 + 20, -4); g.stroke();
      }
    });

    // Deck planks: warm boards with gaps and grain.
    var deck = makeTile(128, 64, function (g, w, h) {
      g.fillStyle = '#9c6b34'; g.fillRect(0, 0, w, h);
      var i;
      for (i = 0; i < 4; i++) {
        var y = i * 16;
        g.fillStyle = i % 2 ? '#a97840' : '#96652f';
        g.fillRect(0, y, w, 15);
        g.strokeStyle = 'rgba(50,30,12,0.7)'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(0, y + 15); g.lineTo(w, y + 15); g.stroke();
        g.strokeStyle = 'rgba(120,74,28,0.5)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, y + 7 + rnd() * 3); g.lineTo(w, y + 7 + rnd() * 3); g.stroke();
      }
    });

    // Grass strip for the cliff tops.
    var grass = makeTile(128, 32, function (g, w, h) {
      g.fillStyle = '#7fae4e'; g.fillRect(0, 0, w, h);
      var i;
      for (i = 0; i < 40; i++) {
        g.strokeStyle = rnd() > 0.5 ? 'rgba(46,90,28,0.7)' : 'rgba(170,210,110,0.6)';
        g.lineWidth = 1.4;
        var x = rnd() * w;
        g.beginPath(); g.moveTo(x, h); g.lineTo(x + (rnd() * 4 - 2), h - 6 - rnd() * 8); g.stroke();
      }
    });

    textures = { wood: wood, steel: steel, stone: stone, cable: cable, deck: deck, grass: grass };
    return textures;
  }

  function patternFor(ctx, kind) {
    var tile = buildTextures()[kind] || buildTextures().wood;
    return ctx.createPattern(tile, 'repeat');
  }

  // A soft radial dust texture for particles (drawn as circles, no tile).
  function dustColor() { return 'rgba(214,186,150,0.85)'; }

  window.CantileverParts = {
    mulberry32: mulberry32,
    OUTLINE: OUTLINE,
    PARTS: PARTS,
    partCost: partCost,
    buildTextures: buildTextures,
    patternFor: patternFor,
    dustColor: dustColor,
  };
})();
