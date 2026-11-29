// CANTILEVER — render.js
// Canvas drawing: golden-hour sky, cliffs, river, and every part drawn with
// its material texture and a 2-3 px dark-brown outline. Force effects live
// here too: dust bursts, debris, stress glow, impact flash, wind streaks,
// screen shake, contact shadows.

(function () {
  'use strict';

  var P = window.CantileverParts;
  var PH = window.CantileverPhysics;
  var ST = window.CantileverStress;

  var W = 1280, H = 800;
  var shake = 0;            // remaining shake magnitude, px
  var flash = 0;            // impact flash 0..1, decays per frame
  var flashAt = null;       // {x, y} of the latest snap
  var particles = [];       // {x,y,vx,vy,life,maxLife,size,color,kind}
  var windStreaks = [];     // wind particles, recycled

  // Clouds drift slowly; seeded so a capture replays the same sky.
  var clouds = [];
  (function () {
    var rnd = P.mulberry32(777);
    for (var i = 0; i < 7; i++) {
      clouds.push({ x: rnd() * W, y: 40 + rnd() * 130, s: 0.7 + rnd() * 0.9, v: 0.08 + rnd() * 0.12 });
    }
  })();

  function addShake(mag) { shake = Math.max(shake, mag); }
  function addFlash(x, y) { flash = 1; flashAt = { x: x, y: y }; }

  // Deterministic dust: seeded from a counter, never from the clock, so a
  // capture replays the same burst.
  var dustSeed = 1000;
  function burstDust(x, y, n) {
    var rnd = P.mulberry32((dustSeed += 7919) + Math.round(x));
    for (var i = 0; i < n; i++) {
      var a = rnd() * Math.PI * 2, sp = 0.6 + rnd() * 2.4;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2,
        life: 0, maxLife: 34 + rnd() * 22, size: 3 + rnd() * 6,
        color: P.dustColor(), kind: 'dust',
      });
    }
  }

  function burstDebris(x, y) {
    // Debris shards are physics bodies (physics.js); the dust is the visual.
    burstDust(x, y, 10);
    addShake(3);
    addFlash(x, y);
  }

  function stepParticles() {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life++;
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.985;
      if (p.life >= p.maxLife) particles.splice(i, 1);
    }
    if (flash > 0) flash = Math.max(0, flash - 0.5);
    if (shake > 0) shake = Math.max(0, shake - 0.6);
    // Wind streaks: recycle across the frame, drifting with the wind.
    var wind = PH.windForce;
    if (wind !== 0 && windStreaks.length < 26) {
      windStreaks.push({ x: wind > 0 ? -20 : W + 20, y: 60 + Math.random() * 300, len: 26 + Math.random() * 30 });
    }
    for (var s = windStreaks.length - 1; s >= 0; s--) {
      windStreaks[s].x += wind * 0.09;
      if (windStreaks[s].x < -60 || windStreaks[s].x > W + 60) windStreaks.splice(s, 1);
    }
    clouds.forEach(function (c) {
      c.x += c.v;
      if (c.x > W + 160) c.x = -160;
    });
  }

  // ---- scene ----------------------------------------------------------

  function drawSky(g) {
    var grad = g.createLinearGradient(0, 0, 0, 520);
    grad.addColorStop(0, '#ffd9a0');
    grad.addColorStop(0.55, '#ffc27a');
    grad.addColorStop(1, '#f7a95c');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, 560);
    // Low sun, soft halo.
    var sun = g.createRadialGradient(1060, 150, 8, 1060, 150, 150);
    sun.addColorStop(0, 'rgba(255,244,200,0.95)');
    sun.addColorStop(0.35, 'rgba(255,214,140,0.55)');
    sun.addColorStop(1, 'rgba(255,214,140,0)');
    g.fillStyle = sun;
    g.fillRect(880, -10, 360, 320);
    g.fillStyle = '#fff3c4';
    g.beginPath(); g.arc(1060, 150, 42, 0, Math.PI * 2); g.fill();
    // Clouds: big soft ellipses, low contrast.
    g.fillStyle = 'rgba(255,246,230,0.85)';
    clouds.forEach(function (c) {
      g.beginPath();
      g.ellipse(c.x, c.y, 90 * c.s, 20 * c.s, 0, 0, Math.PI * 2);
      g.ellipse(c.x + 50 * c.s, c.y + 6, 60 * c.s, 15 * c.s, 0, 0, Math.PI * 2);
      g.fill();
    });
  }

  function drawCliffs(g) {
    var stone = P.patternFor(g, 'stone');
    var grass = P.patternFor(g, 'grass');
    // Near cliff.
    g.fillStyle = stone;
    g.fillRect(0, PH.DECK_Y, PH.NEAR_EDGE, H - PH.DECK_Y);
    // Far cliff.
    g.fillRect(PH.FAR_EDGE, PH.DECK_Y, W - PH.FAR_EDGE, H - PH.DECK_Y);
    // Cliff faces: darker inner edge where the chasm cuts.
    g.fillStyle = 'rgba(40,26,16,0.35)';
    g.fillRect(PH.NEAR_EDGE - 8, PH.DECK_Y, 8, H - PH.DECK_Y);
    g.fillRect(PH.FAR_EDGE, PH.DECK_Y, 8, H - PH.DECK_Y);
    // Grass tops.
    g.fillStyle = grass;
    g.fillRect(0, PH.DECK_Y - 10, PH.NEAR_EDGE, 12);
    g.fillRect(PH.FAR_EDGE, PH.DECK_Y - 10, W - PH.FAR_EDGE, 12);
    // Deck planks on the cliff tops (the build surface).
    var deck = P.patternFor(g, 'deck');
    g.fillStyle = deck;
    g.fillRect(0, PH.DECK_Y, PH.NEAR_EDGE, 10);
    g.fillRect(PH.FAR_EDGE, PH.DECK_Y, W - PH.FAR_EDGE, 10);
    // River at the chasm bottom, with glints.
    var river = g.createLinearGradient(0, PH.RIVER_Y, 0, H);
    river.addColorStop(0, '#7ec8e8');
    river.addColorStop(1, '#3f8fb8');
    g.fillStyle = river;
    g.fillRect(PH.NEAR_EDGE, PH.RIVER_Y, PH.FAR_EDGE - PH.NEAR_EDGE, H - PH.RIVER_Y);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    for (var i = 0; i < 9; i++) {
      var gx = PH.NEAR_EDGE + 30 + i * 66;
      g.fillRect(gx, PH.RIVER_Y + 18 + (i % 3) * 22, 34, 3);
    }
  }

  function drawBeam(g, part) {
    var b = part.body;
    var def = P.PARTS[part.kind];
    g.save();
    g.translate(b.position.x, b.position.y);
    g.rotate(b.angle);
    var w = part.len, h = def.thick;
    // Texture fill, then the 2-3 px dark-brown outline.
    g.fillStyle = P.patternFor(g, part.kind === 'brace' ? 'wood' : part.kind);
    g.fillRect(-w / 2, -h / 2, w, h);
    // Worn beams read as cracked: a dark zig-zag across the middle.
    if (part.condition === 'worn') {
      g.strokeStyle = 'rgba(30,16,8,0.85)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-6, -h / 2);
      g.lineTo(2, 0);
      g.lineTo(-4, h / 2);
      g.stroke();
    }
    g.strokeStyle = P.OUTLINE;
    g.lineWidth = part.kind === 'brace' ? 2 : 3;
    g.strokeRect(-w / 2, -h / 2, w, h);
    // Steel gets rivets at the ends (the texture has them, the outline
    // keeps them readable); wood keeps its grain.
    g.restore();
  }

  function drawCable(g, part) {
    var j = part.joints[0];
    if (!j || j.broken) return;
    var c = j.constraint;
    // Cable endpoints are the holders' material points (true local offsets).
    var pa = anchorWorld(c.bodyA, j.localA);
    var pb = c.bodyB ? anchorWorld(c.bodyB, j.localB) : c.pointB;
    g.save();
    g.strokeStyle = '#3d4750';
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
    g.strokeStyle = 'rgba(200,212,224,0.7)';
    g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
    g.restore();
  }

  function anchorWorld(body, local) {
    var c = Math.cos(body.angle), s = Math.sin(body.angle);
    return { x: body.position.x + local.x * c - local.y * s, y: body.position.y + local.x * s + local.y * c };
  }

  function drawWeight(g, part) {
    var b = part.body;
    g.save();
    g.translate(b.position.x, b.position.y);
    g.rotate(b.angle);
    g.fillStyle = P.patternFor(g, 'stone');
    g.fillRect(-22, -22, 44, 44);
    g.fillStyle = 'rgba(60,44,28,0.9)';
    g.font = 'bold 20px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('500', 0, 1);
    g.strokeStyle = P.OUTLINE;
    g.lineWidth = 3;
    g.strokeRect(-22, -22, 44, 44);
    g.restore();
  }

  function drawCart(g) {
    var cart = PH.cart;
    if (!cart) return;
    var b = cart.body;
    // Contact shadow under the cart (on the driving surface, DECK_Y).
    g.fillStyle = 'rgba(30,18,8,0.25)';
    g.beginPath(); g.ellipse(b.position.x, PH.DECK_Y + 2, 40, 6, 0, 0, Math.PI * 2); g.fill();
    g.save();
    g.translate(b.position.x, b.position.y);
    g.rotate(b.angle);
    // Safety-orange chassis with outline.
    g.fillStyle = '#e86a1e';
    g.fillRect(-32, -11, 64, 22);
    g.fillStyle = '#f7c948';
    g.fillRect(-26, -22, 26, 12); // cab
    g.strokeStyle = P.OUTLINE;
    g.lineWidth = 2.5;
    g.strokeRect(-32, -11, 64, 22);
    g.strokeRect(-26, -22, 26, 12);
    g.restore();
    // Wheels: dark tyres, light hubs, outline.
    cart.wheels.forEach(function (w) {
      g.save();
      g.translate(w.position.x, w.position.y);
      g.fillStyle = '#26221e';
      g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#c8b89a';
      g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = P.OUTLINE; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.stroke();
      g.restore();
    });
  }

  function drawDebris(g) {
    PH.debris.forEach(function (d) {
      g.save();
      g.translate(d.position.x, d.position.y);
      g.rotate(d.angle);
      g.fillStyle = '#8a6a42';
      g.fillRect(-7, -3, 14, 6);
      g.strokeStyle = P.OUTLINE; g.lineWidth = 1.5;
      g.strokeRect(-7, -3, 14, 6);
      g.restore();
    });
  }

  function drawParticles(g) {
    particles.forEach(function (p) {
      var a = 1 - p.life / p.maxLife;
      g.globalAlpha = a * 0.9;
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x, p.y, p.size * (0.6 + a * 0.6), 0, Math.PI * 2); g.fill();
    });
    g.globalAlpha = 1;
  }

  function drawJoints(g, showStressMap, timeMs) {
    PH.joints.forEach(function (j) {
      if (j.broken) { drawSnapMark(g, j); return; }
      var color = ST.loadColor(j.load || 0, timeMs);
      g.save();
      if (showStressMap || (j.load || 0) >= 0.5) {
        // Stress glow: a soft halo around the joint.
        var glow = g.createRadialGradient(j.point.x, j.point.y, 1, j.point.x, j.point.y, 16);
        glow.addColorStop(0, color);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalAlpha = 0.55;
        g.fillStyle = glow;
        g.beginPath(); g.arc(j.point.x, j.point.y, 16, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
      }
      g.fillStyle = color;
      g.beginPath(); g.arc(j.point.x, j.point.y, 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = P.OUTLINE; g.lineWidth = 1.5;
      g.beginPath(); g.arc(j.point.x, j.point.y, 5, 0, Math.PI * 2); g.stroke();
      // The joint number, small, so the banner can name it.
      if (showStressMap) {
        g.fillStyle = '#fff';
        g.font = 'bold 9px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(j.id), j.point.x, j.point.y - 11);
      }
      g.restore();
    });
  }

  // A snapped joint stays visible without the banner: a big red glow, a
  // jagged crack starburst and a bold ring + cross at the break point.
  // The angles are seeded from the joint id, so a capture replays the
  // same crack. At 768x480 the glow is ~28 px across — it reads.
  function drawSnapMark(g, j) {
    var x = j.point.x, y = j.point.y;
    g.save();
    var glow = g.createRadialGradient(x, y, 2, x, y, 46);
    glow.addColorStop(0, 'rgba(230,40,20,0.85)');
    glow.addColorStop(0.55, 'rgba(230,40,20,0.35)');
    glow.addColorStop(1, 'rgba(230,40,20,0)');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, y, 46, 0, Math.PI * 2); g.fill();
    // Crack spokes: dark zig-zags radiating from the break.
    var rnd = P.mulberry32(j.id * 7919 + 13);
    g.strokeStyle = 'rgba(60,8,4,0.95)';
    g.lineWidth = 4;
    for (var i = 0; i < 5; i++) {
      var a = rnd() * Math.PI * 2, r1 = 12 + rnd() * 6, r2 = 26 + rnd() * 12;
      var mx = x + Math.cos(a + 0.5) * ((r1 + r2) / 2), my = y + Math.sin(a + 0.5) * ((r1 + r2) / 2);
      g.beginPath();
      g.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      g.lineTo(mx, my);
      g.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2);
      g.stroke();
    }
    // Bold ring + cross at the break point.
    g.strokeStyle = '#e62814';
    g.lineWidth = 5;
    g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    g.moveTo(x - 8, y - 8); g.lineTo(x + 8, y + 8);
    g.moveTo(x + 8, y - 8); g.lineTo(x - 8, y + 8);
    g.stroke();
    g.restore();
  }

  function drawWind(g) {
    if (PH.windForce === 0) return;
    var dir = PH.windForce > 0 ? 1 : -1;
    // A wind arrow at the top of the chasm + drifting streaks.
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 4;
    var y = 90, x0 = dir > 0 ? 420 : 860, x1 = x0 + dir * 120;
    g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
    g.beginPath();
    g.moveTo(x1, y); g.lineTo(x1 - dir * 16, y - 8); g.lineTo(x1 - dir * 16, y + 8);
    g.closePath(); g.fill();
    g.font = 'bold 15px sans-serif';
    g.textAlign = 'center';
    g.fillText(dir > 0 ? 'WIND →' : '← WIND', x0 + dir * 60, y - 16);
    g.restore();
    windStreaks.forEach(function (s) {
      g.save();
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x + dir * s.len, s.y); g.stroke();
      g.restore();
    });
  }

  function drawFlash(g) {
    if (flash <= 0 || !flashAt) return;
    var grad = g.createRadialGradient(flashAt.x, flashAt.y, 2, flashAt.x, flashAt.y, 90);
    grad.addColorStop(0, 'rgba(255,240,180,' + (0.7 * flash) + ')');
    grad.addColorStop(1, 'rgba(255,240,180,0)');
    g.fillStyle = grad;
    g.fillRect(flashAt.x - 90, flashAt.y - 90, 180, 180);
  }

  // One full frame. `opts.showStressMap` toggles the numbered joint dots.
  function drawScene(g, opts) {
    opts = opts || {};
    g.save();
    if (shake > 0) {
      g.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
    }
    drawSky(g);
    drawCliffs(g);
    PH.parts.forEach(function (part) {
      if (part.kind === 'cable') drawCable(g, part);
      else if (part.kind === 'weight') drawWeight(g, part);
      else if (part.body) drawBeam(g, part);
    });
    drawDebris(g);
    drawCart(g);
    drawWreckingBall(g);
    drawJoints(g, !!opts.showStressMap, opts.timeMs || 0);
    drawParticles(g);
    drawWind(g);
    drawFlash(g);
    g.restore();
  }

  // The sandbox wrecking ball: a dark steel ball on a chain from a high
  // anchor. It is a raw world body (not a part), so draw it here from the
  // physics module's staging handles, set by stageSandbox.
  function drawWreckingBall(g) {
    var ball = PH.sandboxBall, anchor = PH.sandboxAnchor;
    if (!ball || !anchor) return;
    g.save();
    g.strokeStyle = '#3a3230';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(anchor.x, anchor.y);
    g.lineTo(ball.position.x, ball.position.y);
    g.stroke();
    var grad = g.createRadialGradient(
      ball.position.x - 8, ball.position.y - 8, 2,
      ball.position.x, ball.position.y, 26);
    grad.addColorStop(0, '#6a625e');
    grad.addColorStop(1, '#2e2a28');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(ball.position.x, ball.position.y, 26, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#2a1a12';
    g.lineWidth = 2;
    g.stroke();
    g.restore();
  }

  // Settle the frame for a capture: kill the shake offset (a frozen frame
  // must not carry a random translate) while keeping dust and flash.
  function settle() { shake = 0; }

  window.CantileverRender = {
    drawScene: drawScene,
    stepParticles: stepParticles,
    burstDust: burstDust,
    burstDebris: burstDebris,
    addShake: addShake,
    addFlash: addFlash,
    settle: settle,
  };
})();
