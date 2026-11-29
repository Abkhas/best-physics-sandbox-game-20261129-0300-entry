// CANTILEVER — physics.js
// matter.js setup, the world (cliffs, chasm, river), part placement,
// joints, the test cart, wind and tremor. One job: the simulation.

(function () {
  'use strict';

  var M = window.Matter;
  var P = window.CantileverParts;

  // World geometry (canvas 1280x800, 25 px = 1 m).
  var W = 1280, H = 800;
  var DECK_Y = 416;            // driving surface: cliff top AND deck top, flush
  var NEAR_EDGE = 330;         // near cliff ends here (chasm starts)
  var FAR_EDGE = 950;          // far cliff starts here
  var RIVER_Y = 700;           // river surface
  var GRID = 20;               // placement snap, px
  var PX_PER_M = 25;

  var engine = null;
  var world = null;
  var parts = [];              // placed parts: {id, kind, body, joints:[], angle, len}
  var joints = [];             // joint constraints: {id, constraint, partA, partB, strength, load, broken, point}
  var anchors = [];            // static anchor bodies on the cliff edges
  var cart = null;             // the test cart {body, wheels, loadKg}
  var debris = [];             // loose shard bodies from snaps
  var nextPartId = 1;
  var nextJointId = 1;
  var windForce = 0;           // current lateral wind, px-force units
  var tremorAmp = 0;           // current ground shake amplitude
  var simSteps = 0;            // fixed 1/60 s steps since createWorld

  function snap(v) { return Math.round(v / GRID) * GRID; }

  function createWorld() {
    engine = M.Engine.create({ enableSleeping: false });
    engine.gravity.y = 1;
    // A truss is a closed-loop structure (52 constraints here): the
    // solver's default 2 constraint iterations leave it sagging 25-45 px
    // under its own weight, and the cart stalls on the seam steps the sag
    // opens. Raise the iterations so the frame resolves stiff.
    engine.positionIterations = 10;
    engine.velocityIterations = 8;
    engine.constraintIterations = 4;
    world = engine.world;
    parts = []; joints = []; anchors = []; debris = [];
    cart = null; nextPartId = 1; nextJointId = 1;
    windForce = 0; tremorAmp = 0; simSteps = 0;

    // Static terrain: near cliff block, far cliff block, chasm floor (river bed).
    var cliffOpts = { isStatic: true, friction: 0.9, restitution: 0 };
    var nearCliff = M.Bodies.rectangle(NEAR_EDGE / 2, DECK_Y + 185, NEAR_EDGE, 370, cliffOpts);
    var farCliff = M.Bodies.rectangle(FAR_EDGE + (W - FAR_EDGE) / 2, DECK_Y + 185, W - FAR_EDGE, 370, cliffOpts);
    var riverBed = M.Bodies.rectangle(W / 2, H + 40, W, 90, cliffOpts);
    M.Composite.add(world, [nearCliff, farCliff, riverBed]);

    // Anchor points: the cliff edge is where a cantilever roots. TWO bolts
    // in the cliff face — one at deck height (423), one at bottom-chord height
    // (506) — because a single pin cannot resist a moment: a one-bolt root
    // lets the whole truss rotate about it like a drawbridge (verified in
    // capture: the span swung 45 degrees down). The two bolts, 83 px apart,
    // form a couple that clamps the root; the deck's root beam bolts to the
    // upper one, the bottom chord's root to the lower one. (A stay cable roots
    // at the deck's root point itself, not at a floating anchor.)
    [[NEAR_EDGE - 4, DECK_Y + 7], [NEAR_EDGE - 4, 506]].forEach(function (p) {
      var a = M.Bodies.circle(p[0], p[1], 4, { isStatic: true });
      a.label = 'anchor';
      anchors.push(a);
      M.Composite.add(world, a);
    });
    return { engine: engine, world: world };
  }

  // A body endpoint in world space, given a body and its local offset.
  function worldPoint(body, lx, ly) {
    var c = Math.cos(body.angle), s = Math.sin(body.angle);
    return { x: body.position.x + lx * c - ly * s, y: body.position.y + lx * s + ly * c };
  }

  // matter.js 0.20 tracks a constraint point by rotating it with the body
  // from the angle the body had at creation (angleA/angleB). A point passed
  // in the body's LOCAL frame is therefore read as a world offset on the
  // first solve and yanks a rotated beam ~30 px. Pass the offset ROTATED
  // by the body's current angle instead: the world offset at creation.
  function rotatedOffset(body, lx, ly) {
    var c = Math.cos(body.angle), s = Math.sin(body.angle);
    return { x: lx * c - ly * s, y: lx * s + ly * c };
  }

  // Place a beam between two snapped points. Returns the part record, or
  // null when the span is too short or the budget check failed upstream.
  function placeBeam(x1, y1, x2, y2, kind, opts) {
    opts = opts || {};
    var dx = x2 - x1, dy = y2 - y1;
    var len = Math.hypot(dx, dy);
    if (len < GRID) return null;
    var def = P.PARTS[kind];
    var angle = Math.atan2(dy, dx);
    var cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    var body = M.Bodies.rectangle(cx, cy, len, def.thick, {
      angle: angle,
      density: def.density,
      friction: 0.6,
      frictionAir: 0.008,
      restitution: 0,
      collisionFilter: { group: -1 }, // parts never collide with each other
    });
    body.label = 'beam:' + kind;
    M.Composite.add(world, body);

    var part = {
      id: nextPartId++, kind: kind, body: body, len: len,
      angle: angle, x1: x1, y1: y1, x2: x2, y2: y2,
      condition: opts.condition || 'new', joints: [],
    };
    parts.push(part);

    // Bolt each end: to an anchor, to an existing beam end, or to the middle
    // of an existing beam (a vertical's top landing on the top chord's
    // mid-span closes the triangle — without it the truss is a shearing
    // parallelogram, not a structure).
    [[x1, y1, -len / 2], [x2, y2, len / 2]].forEach(function (end) {
      var ex = end[0], ey = end[1], local = end[2];
      var anchor = null;
      for (var a = 0; a < anchors.length; a++) {
        if (Math.abs(anchors[a].position.x - ex) < 6 && Math.abs(anchors[a].position.y - ey) < 6) { anchor = anchors[a]; break; }
      }
      if (anchor) {
        // A cliff bolt holds far more than a wood joint: it is the rock,
        // not the weak link. The failing joint must be a beam joint.
        addJoint(body, { x: local, y: 0 }, anchor, { x: 0, y: 0 }, part, null, 25, ex, ey);
        return;
      }
      // Join to every beam end already at this point.
      for (var i = 0; i < parts.length; i++) {
        var other = parts[i];
        if (other === part || other.kind === 'weight') continue;
        [[other.x1, other.y1, -other.len / 2], [other.x2, other.y2, other.len / 2]].forEach(function (oend) {
          if (Math.abs(oend[0] - ex) < 3 && Math.abs(oend[1] - ey) < 3) {
            addJoint(body, { x: local, y: 0 }, other.body, { x: oend[2], y: 0 }, part, other, def.strength, ex, ey);
          }
        });
      }
      // Or to the middle of a beam this end lands on.
      for (var k = 0; k < parts.length; k++) {
        var seg = parts[k];
        if (seg === part || seg.kind === 'weight' || !seg.body) continue;
        var along = segmentOffset(seg, ex, ey);
        if (along !== null) {
          addJoint(body, { x: local, y: 0 }, seg.body, { x: along, y: 0 }, part, seg, def.strength, ex, ey);
        }
      }
    });
    // And the reverse: an existing beam end landing on THIS beam's middle
    // (the build order must not matter for triangulation).
    for (var m = 0; m < parts.length; m++) {
      var older = parts[m];
      if (older === part || older.kind === 'weight' || !older.body) continue;
      [[older.x1, older.y1, -older.len / 2], [older.x2, older.y2, older.len / 2]].forEach(function (oend) {
        var alongNew = segmentOffset(part, oend[0], oend[1]);
        if (alongNew !== null) {
          addJoint(older.body, { x: oend[2], y: 0 }, body, { x: alongNew, y: 0 }, older, part, def.strength, oend[0], oend[1]);
        }
      });
    }
    return part;
  }

  // The along-beam local offset where point (x, y) crosses a beam's
  // centreline, or null when it misses the beam's middle (ends excluded —
  // those joint end-to-end above).
  function segmentOffset(beam, x, y) {
    var cx = (beam.x1 + beam.x2) / 2, cy = (beam.y1 + beam.y2) / 2;
    var dx = x - cx, dy = y - cy;
    var c = Math.cos(beam.angle), s = Math.sin(beam.angle);
    var along = dx * c + dy * s;
    var across = -dx * s + dy * c;
    if (Math.abs(across) > 4) return null;
    if (Math.abs(along) > beam.len / 2 - 2) return null;
    return along;
  }

  // Place a cable between two points: tension only in spirit, a soft
  // constraint in matter (stiffness below 1 lets it sag and stretch).
  function placeCable(x1, y1, x2, y2) {
    var len = Math.hypot(x2 - x1, y2 - y1);
    if (len < GRID) return null;
    var def = P.PARTS.cable;
    var part = {
      id: nextPartId++, kind: 'cable', body: null, len: len,
      angle: Math.atan2(y2 - y1, x2 - x1), x1: x1, y1: y1, x2: x2, y2: y2,
      condition: 'new', joints: [],
    };
    parts.push(part);
    // A cable needs bodies at both ends: find the beam ends there, or an
    // anchor; a cable end with nothing to hold it is dropped.
    var ends = [{ x: x1, y: y1 }, { x: x2, y: y2 }];
    var holders = ends.map(function (e) { return holderAt(e.x, e.y); });
    if (!holders[0] || !holders[1]) { parts.pop(); return null; }
    var c = M.Constraint.create({
      bodyA: holders[0].body, pointA: rotatedOffset(holders[0].body, holders[0].local.x, holders[0].local.y),
      bodyB: holders[1].body, pointB: rotatedOffset(holders[1].body, holders[1].local.x, holders[1].local.y),
      stiffness: 0.55, damping: 0.08, length: len,
    });
    M.Composite.add(world, c);
    var joint = {
      id: nextJointId++, constraint: c, partA: part, partB: null,
      strength: def.strength, load: 0, broken: false,
      point: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, cable: true, restLen: len,
      localA: holders[0].local, localB: holders[1].local,
    };
    joints.push(joint);
    part.joints.push(joint);
    return part;
  }

  // The body + local point that can hold a cable end at (x, y).
  function holderAt(x, y) {
    for (var a = 0; a < anchors.length; a++) {
      if (Math.abs(anchors[a].position.x - x) < 6 && Math.abs(anchors[a].position.y - y) < 6) {
        return { body: anchors[a], local: { x: 0, y: 0 } };
      }
    }
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p.body) continue;
      var ends = [[p.x1, p.y1, -p.len / 2], [p.x2, p.y2, p.len / 2]];
      for (var e = 0; e < 2; e++) {
        if (Math.abs(ends[e][0] - x) < 3 && Math.abs(ends[e][1] - y) < 3) {
          return { body: p.body, local: { x: ends[e][2], y: 0 } };
        }
      }
    }
    return null;
  }

  // Place a counterweight block on the deck: heavy, bolted to the nearest
  // beam end (or the cliff) so its mass holds the cantilever's root down.
  function placeWeight(x, y) {
    var def = P.PARTS.weight;
    var body = M.Bodies.rectangle(snap(x), snap(y), 44, 44, {
      density: def.density, friction: 0.8, restitution: 0,
      // Default collision group: weights collide with each other, so a
      // stacked counterweight rests on the one below instead of falling
      // through it.
    });
    body.label = 'weight';
    M.Composite.add(world, body);
    var part = {
      id: nextPartId++, kind: 'weight', body: body, len: 44,
      angle: 0, x1: snap(x) - 22, y1: snap(y) - 22, x2: snap(x) + 22, y2: snap(y) + 22,
      condition: 'new', joints: [],
    };
    parts.push(part);
    var holder = holderAt(snap(x), snap(y) + 22);
    if (holder) {
      addJoint(body, { x: 0, y: 22 }, holder.body, holder.local, part, null, def.strength, snap(x), snap(y) + 22);
    }
    return part;
  }

  // One bolted joint between two bodies at a shared grid point. The
  // constraint's length is the two anchor points' distance at creation:
  // an anchor bolt starts 6 px off the beam end, and a length-0 constraint
  // would yank the whole deck 6 px in the first step (which tips every
  // vertical beam, an inverted pendulum, 0.37 rad). Only stretch BEYOND
  // that rest length counts as load (stress.js).
  function addJoint(bodyA, pointA, bodyB, pointB, partA, partB, strength, px, py) {
    var pa = worldPoint(bodyA, pointA.x, pointA.y);
    var pb = bodyB ? worldPoint(bodyB, pointB.x, pointB.y) : pointB;
    var restLen = Math.hypot(pa.x - pb.x, pa.y - pb.y);
    var c = M.Constraint.create({
      bodyA: bodyA, pointA: rotatedOffset(bodyA, pointA.x, pointA.y),
      bodyB: bodyB, pointB: rotatedOffset(bodyB, pointB.x, pointB.y),
      // Rigid joints (stiffness 1): a truss joint does not stretch. The
      // load readout comes from the static moment term in stress.js, not
      // from joint stretch, so rigidity costs nothing there — and it keeps
      // the deck flat enough for the cart to roll.
      stiffness: 1, damping: 0.1, length: restLen,
    });
    M.Composite.add(world, c);
    var joint = {
      id: nextJointId++, constraint: c, partA: partA, partB: partB,
      strength: strength, load: 0, broken: false,
      point: { x: px, y: py }, cable: false, restLen: restLen,
      // The TRUE local offsets, for stress measurement: the constraint's
      // own pointA/pointB are the creation-rotated offsets (see above) and
      // must not be re-rotated.
      localA: pointA, localB: pointB,
    };
    joints.push(joint);
    partA.joints.push(joint);
    if (partB) partB.joints.push(joint);
    return joint;
  }

  // The test cart: a small outlined vehicle that drives the span.
  function spawnCart(loadKg) {
    if (cart) removeCart();
    var x = NEAR_EDGE - 120, y = DECK_Y - 21;
    var chassis = M.Bodies.rectangle(x, y, 64, 22, {
      density: 0.002 + loadKg * 0.000004, friction: 0.4, restitution: 0,
      collisionFilter: { group: -2 },
    });
    chassis.label = 'cart';
    var wheelOpts = { density: 0.003, friction: 0.9, restitution: 0, collisionFilter: { group: -2 } };
    // Wheels sit exactly under the axle points (chassis y + 10), so the
    // axle constraints start at their rest length with no initial yank.
    var w1 = M.Bodies.circle(x - 20, y + 10, 11, wheelOpts);
    var w2 = M.Bodies.circle(x + 20, y + 10, 11, wheelOpts);
    w1.label = 'wheel'; w2.label = 'wheel';
    var ax1 = M.Constraint.create({ bodyA: chassis, pointA: { x: -20, y: 10 }, bodyB: w1, pointB: { x: 0, y: 0 }, stiffness: 1, length: 0 });
    var ax2 = M.Constraint.create({ bodyA: chassis, pointA: { x: 20, y: 10 }, bodyB: w2, pointB: { x: 0, y: 0 }, stiffness: 1, length: 0 });
    M.Composite.add(world, [chassis, w1, w2, ax1, ax2]);
    cart = { body: chassis, wheels: [w1, w2], axles: [ax1, ax2], loadKg: loadKg, speed: 0, reached: false };
    return cart;
  }

  function removeCart() {
    if (!cart) return;
    M.Composite.remove(world, cart.body);
    cart.wheels.forEach(function (w) { M.Composite.remove(world, w); });
    cart.axles.forEach(function (a) { M.Composite.remove(world, a); });
    cart = null;
  }

  // Drive the cart: a steady rightward push plus wheel spin, capped so the
  // cart never outruns the physics.
  function driveCart() {
    if (!cart) return;
    var target = 2.1; // px per step
    var vx = cart.body.velocity.x;
    var push = Math.max(-0.004, Math.min(0.004, (target - vx) * 0.0016));
    M.Body.applyForce(cart.body, cart.body.position, { x: push * cart.body.mass, y: 0 });
    cart.wheels.forEach(function (w) { M.Body.setAngularVelocity(w, 0.22); });
    cart.speed = vx;
    if (cart.body.position.x > FAR_EDGE + 40 && !cart.reached) {
      cart.reached = true;
    }
  }

  // Break a joint: remove the constraint, drop two debris shards, return the
  // world point of the snap for the dust burst.
  function breakJoint(joint) {
    if (joint.broken) return null;
    joint.broken = true;
    M.Composite.remove(world, joint.constraint);
    var p = joint.point;
    var rnd = P.mulberry32(1000 + joint.id);
    for (var i = 0; i < 2; i++) {
      var shard = M.Bodies.rectangle(p.x + (rnd() * 20 - 10), p.y + (rnd() * 10 - 5), 12 + rnd() * 10, 5 + rnd() * 4, {
        angle: rnd() * Math.PI, density: 0.001, friction: 0.4, restitution: 0.2,
        collisionFilter: { group: -1 },
      });
      shard.label = 'debris';
      M.Body.setVelocity(shard, { x: (rnd() - 0.5) * 3, y: -1 - rnd() * 2 });
      M.Composite.add(world, shard);
      debris.push(shard);
    }
    return p;
  }

  function applyWind(force) { windForce = force; }
  function applyTremor(amp) { tremorAmp = amp; }

  // One fixed physics step: engine, wind, tremor, cart drive.
  function stepWorld() {
    if (windForce !== 0) {
      parts.forEach(function (p) {
        if (p.body) M.Body.applyForce(p.body, p.body.position, { x: windForce * p.body.mass * 0.0004, y: 0 });
      });
      if (cart) M.Body.applyForce(cart.body, cart.body.position, { x: windForce * cart.body.mass * 0.0004, y: 0 });
    }
    if (tremorAmp > 0) {
      parts.forEach(function (p) {
        if (p.body) M.Body.applyForce(p.body, p.body.position, { x: (Math.random() - 0.5) * tremorAmp * p.body.mass * 0.0006, y: 0 });
      });
    }
    M.Engine.update(engine, 1000 / 60);
    simSteps++;
    driveCart();
    // Debris that fell into the river is done: remove it so the world stays light.
    for (var i = debris.length - 1; i >= 0; i--) {
      if (debris[i].position.y > RIVER_Y + 60) {
        M.Composite.remove(world, debris[i]);
        debris.splice(i, 1);
      }
    }
  }

  window.CantileverPhysics = {
    W: W, H: H, DECK_Y: DECK_Y, NEAR_EDGE: NEAR_EDGE, FAR_EDGE: FAR_EDGE,
    RIVER_Y: RIVER_Y, GRID: GRID, PX_PER_M: PX_PER_M,
    createWorld: createWorld,
    placeBeam: placeBeam, placeCable: placeCable, placeWeight: placeWeight,
    spawnCart: spawnCart, removeCart: removeCart,
    breakJoint: breakJoint, stepWorld: stepWorld,
    applyWind: applyWind, applyTremor: applyTremor,
    worldPoint: worldPoint,
    get engine() { return engine; },
    get world() { return world; },
    get parts() { return parts; },
    get joints() { return joints; },
    get anchors() { return anchors; },
    get cart() { return cart; },
    get debris() { return debris; },
    get windForce() { return windForce; },
    get simSeconds() { return simSteps / 60; },
  };
})();
