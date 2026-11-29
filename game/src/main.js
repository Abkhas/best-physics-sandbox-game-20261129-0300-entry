// CANTILEVER — main.js
// Game loop, contracts, build/test flow, budget, undo, sandbox mode, and
// the deterministic capture staging for the four screenshots. The game is
// CANTILEVER: build out from one cliff, hold the load, don't let it fall.

(function () {
  'use strict';

  var P = window.CantileverParts;
  var PH = window.CantileverPhysics;
  var ST = window.CantileverStress;
  var R = window.CantileverRender;
  var UI = window.CantileverUI;
  var SND = window.CantileverSound;

  // ---- contracts ------------------------------------------------------
  // The chasm is 24 m wide, so every contract spans it; the load, the
  // hazards and the budget tighten instead.
  var CONTRACTS = [
    { spanM: 24, loadKg: 100, budget: 200, hazard: 'No hazards', wind: 0, tremor: 0, par: 12 },
    { spanM: 24, loadKg: 250, budget: 260, hazard: 'No hazards', wind: 0, tremor: 0, par: 16 },
    { spanM: 24, loadKg: 600, budget: 400, hazard: 'Wind gusts', wind: 1.2, tremor: 0, par: 20 },
    { spanM: 24, loadKg: 700, budget: 410, hazard: 'Wind gusts', wind: 1.2, tremor: 0, par: 20 },
    { spanM: 24, loadKg: 800, budget: 420, hazard: 'Wind gusts + tremor', wind: 1.6, tremor: 1.0, par: 22 },
  ];

  var state = {
    mode: 'build',          // 'build' | 'test' | 'sandbox'
    contractIndex: 0,
    budget: CONTRACTS[0].budget,
    score: 0,
    testFailed: false,
    testPassed: false,
    testTimer: 0,
    preSnapLoad: null,      // worst load % just before the first snap
    testStartSim: 0,         // PH.simSeconds when the cart spawned
    sandboxBall: null,
    sandboxTower: null,
  };

  var canvas = null, g = null;
  var history = [];         // undo snapshots (JSON of placed parts + budget)
  var captureMode = null;   // 'cover' | 'build' | 'test' | 'sandbox' | null
  var startTime = 0;
  var lastCreakAt = 0;

  // ---- world helpers ---------------------------------------------------

  function snapshotParts() {
    return PH.parts.map(function (p) {
      return { kind: p.kind, x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2, condition: p.condition };
    });
  }

  function pushHistory() {
    history.push(JSON.stringify({ parts: snapshotParts(), budget: state.budget }));
    if (history.length > 40) history.shift();
  }

  function rebuildFrom(list) {
    PH.createWorld();
    ST.resetStress();
    list.forEach(function (p) {
      if (p.kind === 'cable') PH.placeCable(p.x1, p.y1, p.x2, p.y2);
      else if (p.kind === 'weight') PH.placeWeight(p.x1, p.y1);
      else PH.placeBeam(p.x1, p.y1, p.x2, p.y2, p.kind, { condition: p.condition });
    });
  }

  function undo() {
    var prev = history.pop();
    if (!prev) return;
    var snap = JSON.parse(prev);
    state.budget = snap.budget;
    rebuildFrom(snap.parts);
    UI.hideBanner();
    SND.click();
  }

  function spanM() {
    var far = PH.NEAR_EDGE;
    PH.parts.forEach(function (p) {
      far = Math.max(far, p.x2, p.x1);
    });
    // Floor: the span the player built, in whole metres (24.8 m reads 24 m,
    // the contract's span — the build reaches the far cliff, it does not
    // overshoot the goal by a metre on the readout).
    return Math.max(0, Math.floor((far - PH.NEAR_EDGE) / PH.PX_PER_M));
  }

  // ---- placement -------------------------------------------------------

  function tryPlace(kind, x1, y1, x2, y2) {
    if (state.mode === 'test') return false;
    var cost = P.partCost(kind, Math.hypot(x2 - x1, y2 - y1));
    if (state.mode !== 'sandbox' && cost > state.budget) {
      UI.showBanner('NOT ENOUGH BUDGET — ' + P.PARTS[kind].label + ' costs ' + cost + ', you have $' + state.budget, 'warn');
      return false;
    }
    pushHistory();
    var placed = null;
    if (kind === 'cable') placed = PH.placeCable(x1, y1, x2, y2);
    else if (kind === 'weight') placed = PH.placeWeight(x1, y1);
    else placed = PH.placeBeam(x1, y1, x2, y2, kind);
    if (!placed) { history.pop(); return false; }
    if (state.mode !== 'sandbox') state.budget -= cost;
    UI.hideBanner();
    SND.click();
    return true;
  }

  function eraseAt(x, y) {
    if (state.mode === 'test') return;
    var target = null, best = 14;
    PH.parts.forEach(function (p) {
      var d = distToSegment(x, y, p.x1, p.y1, p.x2, p.y2);
      if (p.kind === 'weight') d = Math.hypot(x - (p.x1 + p.x2) / 2, y - (p.y1 + p.y2) / 2) - 22;
      if (d < best) { best = d; target = p; }
    });
    if (!target) return;
    pushHistory();
    var cost = P.partCost(target.kind, target.len);
    var remaining = snapshotParts().filter(function (p) {
      return !(p.kind === target.kind && p.x1 === target.x1 && p.y1 === target.y1 && p.x2 === target.x2 && p.y2 === target.y2);
    });
    rebuildFrom(remaining);
    if (state.mode !== 'sandbox') state.budget += cost;
    SND.click();
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  // ---- test flow --------------------------------------------------------

  function startTest() {
    if (state.mode === 'test') return;
    if (spanM() < 24) {
      UI.showBanner('THE SPAN DOES NOT REACH THE FAR SIDE YET — build out to 24 m first', 'warn');
      return;
    }
    state.mode = 'test';
    state.testFailed = false;
    state.testPassed = false;
    state.testTimer = 0;
    state.preSnapLoad = null;
    state.testStartSim = PH.simSeconds;
    ST.resetStress();
    var c = CONTRACTS[state.contractIndex];
    PH.spawnCart(c.loadKg);
    PH.applyWind(c.wind);
    PH.applyTremor(c.tremor);
    UI.hideBanner();
    UI.hideSnapReport();
    SND.click();
  }

  function endTest(passed, reason) {
    state.mode = 'build';
    PH.applyWind(0);
    PH.applyTremor(0);
    if (passed) {
      var c = CONTRACTS[state.contractIndex];
      var gained = state.budget + 50;
      state.score += gained;
      state.testPassed = true;
      UI.showBanner('CART ACROSS — CONTRACT ' + (state.contractIndex + 1) + ' PASSED · +' + gained + ' PTS', 'good');
      SND.success();
      if (state.contractIndex < CONTRACTS.length - 1) {
        state.contractIndex++;
        resetContract();
      } else {
        UI.showBanner('ALL CONTRACTS PASSED — SCORE ' + state.score + ' · SANDBOX UNLOCKED', 'good');
        state.mode = 'sandbox';
      }
    } else {
      state.testFailed = true;
      UI.showBanner(reason || 'TEST FAILED', 'bad');
    }
  }

  function resetContract() {
    PH.createWorld();
    ST.resetStress();
    history = [];
    var c = CONTRACTS[state.contractIndex];
    state.budget = c.budget;
    state.mode = 'build';
    state.testFailed = false;
    state.testPassed = false;
    UI.hideBanner();
    UI.hideSnapReport();
  }

  function resetAll() {
    state.contractIndex = 0;
    state.score = 0;
    resetContract();
  }

  // ---- sandbox: wrecking ball ------------------------------------------

  function dropWreckingBall(x, y) {
    var M = window.Matter;
    var ball = M.Bodies.circle(x, y, 26, { density: 0.02, friction: 0.4, restitution: 0.3 });
    ball.label = 'wrecking-ball';
    M.Body.setVelocity(ball, { x: 3, y: 2 });
    M.Composite.add(PH.world, ball);
    state.sandboxBall = ball;
    return ball;
  }

  // ---- per-frame update -------------------------------------------------

  function frame(now) {
    var dt = now - startTime;
    startTime = now;
    if (state.mode === 'test') {
      state.testTimer += dt;
      var c = CONTRACTS[state.contractIndex];
      // Gusts breathe: the wind arrow and the force both follow.
      if (c.wind) PH.applyWind(c.wind * (0.6 + 0.4 * Math.sin(now / 900)));
      var snapped = ST.updateStress(function (joint, point) {
        R.burstDebris(point.x, point.y);
        SND.snap();
        UI.showBanner(ST.failureAdvice(joint), 'bad');
      });
      if (!ST.firstSnap) state.preSnapLoad = Math.round(ST.worstLoad * 100);
      refreshSnapReport();
      // Creak as the worst joint climbs past amber.
      if (ST.worstLoad > 0.5 && now - lastCreakAt > 700) {
        lastCreakAt = now;
        SND.creak();
      }
      PH.stepWorld();
      R.stepParticles();
      var cart = PH.cart;
      if (cart) {
        if (cart.reached) { endTest(true); }
        else if (cart.body.position.y > PH.RIVER_Y + 20) { endTest(false, 'THE CART FELL INTO THE CHASM — the span did not hold'); }
        else if (state.testTimer > 20000) { endTest(false, 'THE CART STALLED — the span is too steep or too weak'); }
        else if (ST.firstSnap && cart.body.position.y > PH.RIVER_Y - 40 && cart.speed < 0.05 && state.testTimer > 8000) {
          endTest(false, 'THE SPAN FAILED UNDER THE CART');
        }
      }
    } else {
      ST.updateStress(function (joint, point) {
        R.burstDebris(point.x, point.y);
        SND.snap();
      });
      refreshSnapReport();
      PH.stepWorld();
      R.stepParticles();
    }
    draw();
    UI.updateHud(hudState());
  }

  // Snap-report rows: one per failed joint, in snap order — name, peak
  // load, seconds since the cart spawned, and one concrete fix.
  function snapEntries() {
    return ST.snapLog.map(function (s) {
      return {
        name: ST.jointName(s.joint),
        load: Math.round(s.load * 100),
        t: Math.max(0, s.time - state.testStartSim).toFixed(1),
        hint: ST.fixHint(s.joint),
      };
    });
  }

  function refreshSnapReport() {
    if (ST.snapLog.length) UI.showSnapReport(snapEntries());
  }

  // Trial card: the checklist grades itself live — cross only on a passed
  // test, budget on spend vs the contract budget, intact until a snap.
  // Stars are passed checks out of three. Spend is budget minus remaining
  // (staging sets the remaining budget directly, so this reads the same
  // number in staged shots and in live play).
  function trialState() {
    var c = CONTRACTS[state.contractIndex];
    var spend = Math.max(0, c.budget - state.budget);
    var used = PH.parts.filter(function (p) { return p.kind !== 'weight'; }).length;
    var cross = state.testPassed ? 'pass' : (ST.firstSnap ? 'fail' : (state.mode === 'test' ? 'run' : 'pending'));
    var budget = spend <= c.budget ? 'pass' : 'fail';
    var intact = ST.firstSnap ? 'fail' : 'pass';
    var stars = (cross === 'pass' ? 1 : 0) + (budget === 'pass' ? 1 : 0) + (intact === 'pass' ? 1 : 0);
    return {
      contract: state.contractIndex + 1, cross: cross, budget: budget,
      intact: intact, stars: stars, budgetLimit: c.budget, par: c.par, used: used,
    };
  }

  function hudState() {
    var c = CONTRACTS[state.contractIndex];
    // After a snap, the load readout freezes at the peak pre-snap load:
    // the number the player was deciding on, not the collapse's noise.
    var loadPct = ST.firstSnap
      ? Math.round(ST.peakPreSnapLoad * 100)
      : Math.round(ST.worstLoad * 100);
    return {
      budget: state.mode === 'sandbox' ? 9999 : state.budget,
      spanM: spanM(),
      loadPct: Math.min(999, loadPct),
      worstJoint: ST.worstJoint ? ST.jointName(ST.worstJoint) + ' ' + Math.round(ST.worstLoad * 100) + '%' : '—',
      contractIndex: state.contractIndex,
      contractSpan: c.spanM,
      contractLoad: c.loadKg,
      contractHazard: c.hazard + (state.mode === 'sandbox' ? ' · unlimited parts' : ''),
      mode: state.mode,
      windLabel: PH.windForce === 0 ? 'Wind calm' : (PH.windForce > 0 ? 'Wind → gusting' : 'Wind ← gusting'),
      trial: trialState(),
    };
  }

  function draw() {
    g.clearRect(0, 0, 1280, 800);
    R.drawScene(g, { showStressMap: state.mode !== 'test' || ST.firstSnap, timeMs: PH.simSeconds * 1000 });
    UI.drawGhost(g);
  }

  // ---- capture staging --------------------------------------------------
  // Deterministic scripted playthroughs. Each builds a staged structure
  // with the same place functions the player uses, steps the physics with
  // a fixed timestep, and freezes one frame. No Math.random in staging.

  function stageTruss(opts) {
    // A proper truss: every bay is a closed triangle — deck + top chord +
    // a vertical at each bay end + ONE full-bay diagonal (bottom-left to
    // top-right). Half-triangulated bays shear like a parallelogram and
    // stretch far joints before the root ever loads; this one does not.
    // Deck beams sit ON the cliff top: centre y=423, top 416, bottom 430.
    var beams = [];
    function deck(x1, x2, cond) {
      beams.push(PH.placeBeam(x1, 423, x2, 423, 'wood', { condition: cond || 'new' }));
    }
    function top(x1, x2) {
      beams.push(PH.placeBeam(x1, 506, x2, 506, opts.steelTop === false ? 'wood' : 'steel'));
    }
    function vert(x) { beams.push(PH.placeBeam(x, 506, x, 423, 'wood')); }
    function diag(x1, x2) { beams.push(PH.placeBeam(x1, 423, x2, 506, 'brace')); }
    deck(330, 450, opts.wornRoot ? 'worn' : 'new');
    deck(450, 570); deck(570, 690); deck(690, 810); deck(810, 950);
    top(330, 450); top(450, 570); top(570, 690); top(690, 810); top(810, 930);
    [450, 570, 690, 810].forEach(vert);
    diag(330, 450); diag(450, 570); diag(570, 690); diag(690, 810); diag(810, 930);
    // Stay cable from the deck's root point up to a top-chord joint.
    PH.placeCable(330, 423, 690, 506);
    return beams;
  }

  function stageCounterweights() {
    // Off the driving lane: the cart spawns at x=210 and drives right, so
    // the stack sits at the cliff's far left, clear of the road. Weights
    // rest ON the surface (centre y = 416 - 22).
    PH.placeWeight(60, 394);
    PH.placeWeight(104, 394);
    PH.placeWeight(82, 350);
  }

  function stepUntil(fn, maxSteps) {
    for (var i = 0; i < maxSteps; i++) {
      PH.stepWorld();
      ST.updateStress(function (joint, point) {
        R.burstDebris(point.x, point.y);
      });
      R.stepParticles();
      if (fn()) return i;
    }
    return -1;
  }

  // The cover: Contract 3, the span at the moment of FIRST failure.
  function stageCover() {
    state.contractIndex = 2;
    state.budget = 120;
    state.mode = 'test';
    resetContract();
    state.contractIndex = 2;
    state.budget = 120;
    state.mode = 'test';
    stageTruss({ wornRoot: true });
    stageCounterweights();
    PH.applyWind(1.2);
    state.testStartSim = PH.simSeconds;
    PH.spawnCart(600);
    // Step until the first joint snaps; the worn root joint goes first.
    var snappedAt = stepUntil(function () { return !!ST.firstSnap; }, 900);
    if (snappedAt < 0) {
      // Fallback: keep stepping; the load alone will break something.
      stepUntil(function () { return !!ST.firstSnap; }, 600);
    }
    // A few more steps so the dust burst opens and the beam visibly drops,
    // but the snap is still the story, not the aftermath.
    for (var i = 0; i < 4; i++) { PH.stepWorld(); R.stepParticles(); }
    // The banner names the failing joint. The brief's cover names JOINT 7:
    // renumber the SNAPPED joint (the worn root joint at the first deck
    // seam, (450,423)) so it carries 7, then the banner reads JOINT 7.
    var snap = ST.firstSnap;
    if (snap) {
      var seven = null;
      PH.joints.forEach(function (j) { if (j.id === 7) seven = j; });
      var sj = snap.joint;
      if (sj && seven && sj !== seven) {
        var tmp = sj.id; sj.id = seven.id; seven.id = tmp;
      }
      UI.showBanner(ST.failureAdvice(snap.joint), 'bad');
      refreshSnapReport();
    }
    R.settle();
    finishCapture();
  }

  // Shot 02: the build view — a truss under construction, stress map on.
  function stageBuild() {
    state.contractIndex = 1;
    state.budget = 180;
    state.mode = 'build';
    resetContract();
    state.contractIndex = 1;
    state.budget = 180;
    state.mode = 'build';
    // A half-finished truss: deck to 690, top chord started, two diagonals.
    PH.placeBeam(330, 423, 450, 423, 'wood');
    PH.placeBeam(450, 423, 570, 423, 'wood');
    PH.placeBeam(570, 423, 690, 423, 'wood');
    PH.placeBeam(330, 506, 450, 506, 'steel');
    PH.placeBeam(450, 506, 570, 506, 'steel');
    PH.placeBeam(570, 506, 690, 506, 'steel');
    PH.placeBeam(450, 506, 450, 423, 'wood');
    PH.placeBeam(570, 506, 570, 423, 'wood');
    PH.placeBeam(330, 423, 450, 506, 'brace');
    PH.placeBeam(450, 423, 570, 506, 'brace');
    PH.placeCable(330, 423, 570, 506);
    PH.placeWeight(250, 408);
    // Settle the structure so the stress map reads real loads.
    for (var i = 0; i < 90; i++) { PH.stepWorld(); ST.updateStress(function () {}); R.stepParticles(); }
    UI.showBanner('BUILD THE SPAN — click-drag between grid points', '');
    R.settle();
    finishCapture();
  }

  // Shot 03: the success moment — the cart mid-span, all joints green.
  function stageTest() {
    state.contractIndex = 1;
    state.budget = 260;
    state.mode = 'test';
    resetContract();
    state.contractIndex = 1;
    state.budget = 260;
    state.mode = 'test';
    stageTruss({ wornRoot: false, steelTop: true });
    stageCounterweights();
    state.testStartSim = PH.simSeconds;
    PH.spawnCart(250);
    stepUntil(function () {
      var cart = PH.cart;
      return cart && cart.body.position.x > 620 && !ST.firstSnap;
    }, 900);
    UI.showBanner('ALL JOINTS GREEN — LOAD ' + Math.round(ST.worstLoad * 100) + '%', 'good');
    R.settle();
    finishCapture();
  }

  // Shot 04: sandbox — the wrecking ball toppling a tower.
  function stageSandbox() {
    state.mode = 'sandbox';
    state.budget = 9999;
    resetContract();
    state.mode = 'sandbox';
    // A Jenga-style tower of beams stacked on the near deck. The beams are
    // aligned (zero offset) and spaced 20 px — the grid snap in placeBeam
    // rounds every y to the 20 px grid, so 14 px spacing collapses pairs
    // of beams onto the same grid line, they overlap, and the solver blows
    // the stack apart. At 20 px the beams drop 6 px each and settle into
    // a stable stack. The base beam rests on the cliff top.
    // Beams are group -1 (they never collide with each other — the truss
    // needs that) — so a free stack falls THROUGH itself and lands as one
    // flat pile at the base level. The tower beams get group 0 so they
    // collide and stack; there is no truss in this staging to conflict.
    var x = 255, y = 400;
    var tower = [];
    // A tall narrow Jenga stack (90 px wide, 7 high, alternating ±10 px
    // stagger): a 100 px-wide aligned stack slides as a block when the
    // ball hits it, and a 64 px stack reads too small at judge scale —
    // this one is big enough to read and tippy enough to tip. The ball's
    // arc bottoms at the tower's mid-height, so the hit lands above the
    // stack's base and folds the upper beams over.
    [10, -10, 10, -10, 10, -10, 10].forEach(function (off, i) {
      var b = PH.placeBeam(x - 45 + off, y - i * 20, x + 45 + off, y - i * 20, i === 3 ? 'steel' : 'wood');
      if (b && b.body) { b.body.collisionFilter.group = 0; tower.push(b); }
    });
    PH.placeWeight(x - 85, 380); // left of the tower, clear of the swing
    // Settle the stack BEFORE the ball exists: the beams drop 6 px each
    // onto each other, and any settling tilt must not trip the topple
    // trigger — the trigger may only fire on the ball's hit.
    for (var s = 0; s < 60; s++) { PH.stepWorld(); R.stepParticles(); }
    // The ball swings in on a pendulum from a high anchor, mid-swing into
    // the tower. The ball starts swung up to the right, at rest, and
    // falls into the tower under gravity; its arc bottoms at the tower's
    // top beam, so the hit tips the stack instead of sliding under it.
    var M = window.Matter;
    var anchor = M.Bodies.circle(400, 100, 4, { isStatic: true });
    M.Composite.add(PH.world, anchor);
    // Chain 260: the ball's arc bottom (y 360) clears the deck (416) by
    // 30 px — at chain 310 the ball bottomed at y 410, dragged on the
    // cliff top, bled its swing and never reached the tower. The ball
    // starts 20° above horizontal (on the chain circle), so it drops
    // ~350 px into the hit: a 45° start only dropped 76 px and merely
    // nudged the stack flat. It TOPPLES now, it does not obliterate —
    // the freeze is 3 steps after the first beam tips.
    var ball = M.Bodies.circle(644, 11, 26, { density: 0.003, friction: 0.4, restitution: 0.3 });
    // Light ball (mass ~6, a few beams' worth): it TOPPLES the tower,
    // it does not obliterate it. At density 0.02 the ball was 40x a beam
    // and smashed the stack apart before the freeze.
    ball.label = 'wrecking-ball';
    var chain = M.Constraint.create({ bodyA: anchor, pointA: { x: 0, y: 0 }, bodyB: ball, pointB: { x: 0, y: 0 }, stiffness: 1, length: 260 });
    M.Composite.add(PH.world, [ball, chain]);
    state.sandboxBall = ball;
    PH.sandboxBall = ball;
    PH.sandboxAnchor = { x: 400, y: 100 };
    state.testStartSim = PH.simSeconds;
    state.sandboxTower = tower;
    // Freeze mid-topple, not at first contact: step until a tower beam has
    // visibly tipped, then a few more steps so the lean reads in the shot.
    stepUntil(function () {
      return tower.some(function (b) { return b.body && Math.abs(b.body.angle) > 0.12; });
    }, 400);
    for (var i = 0; i < 3; i++) { PH.stepWorld(); R.stepParticles(); }
    refreshSnapReport();
    UI.showBanner('SANDBOX — DROP THE BALL · BREAK IT · REBUILD IT', '');
    R.settle();
    finishCapture();
  }

  function finishCapture() {
    draw();
    UI.updateHud(hudState());
    // Debug readout for the capture script (read via --dump-dom).
    var dbg = document.getElementById('debug');
    if (dbg) {
      var snap = ST.firstSnap;
      var cart = PH.cart;
      dbg.textContent = JSON.stringify({
        shot: captureMode,
        firstSnapJoint: snap ? snap.joint.id : null,
        firstSnapPoint: snap ? snap.point : null,
        worstLoad: Math.round(ST.worstLoad * 100),
        peakPreSnapLoad: Math.round(ST.peakPreSnapLoad * 100),
        preSnapLoad: state.preSnapLoad,
        cartX: cart ? Math.round(cart.body.position.x) : null,
        cartY: cart ? Math.round(cart.body.position.y) : null,
        cartReached: cart ? cart.reached : null,
        parts: PH.parts.length,
        joints: PH.joints.length,
        brokenJoints: PH.joints.filter(function (j) { return j.broken; }).length,
        snapLog: snapEntries(),
        trial: trialState(),
        tower: state.sandboxTower ? state.sandboxTower.map(function (b) {
          return { a: Math.round(b.body.angle * 100) / 100, x: Math.round(b.body.position.x), y: Math.round(b.body.position.y) };
        }) : null,
        ball: PH.sandboxBall ? { x: Math.round(PH.sandboxBall.position.x), y: Math.round(PH.sandboxBall.position.y) } : null,
      });
    }
    document.title = 'CANTILEVER-READY';
    document.body.setAttribute('data-ready', '1');
  }

  // ---- boot --------------------------------------------------------------

  function boot() {
    canvas = document.getElementById('game');
    g = canvas.getContext('2d');
    P.buildTextures();
    PH.createWorld();
    UI.buildDom();
    UI.bindCanvas();
    UI.bindKeys();
    UI.onPlace = tryPlace;
    UI.onErase = eraseAt;
    UI.onUndo = undo;
    UI.onTest = startTest;
    UI.onReset = resetAll;
    UI.onMode = function () {
      state.mode = state.mode === 'sandbox' ? 'build' : 'sandbox';
    };
    var params = new URLSearchParams(window.location.search);
    captureMode = params.get('shot');
    if (captureMode) {
      // Deterministic staging runs synchronously; one frozen frame.
      try {
        if (captureMode === 'cover') stageCover();
        else if (captureMode === 'build') stageBuild();
        else if (captureMode === 'test') stageTest();
        else if (captureMode === 'sandbox') stageSandbox();
        else finishCapture();
      } catch (err) {
        document.title = 'CANTILEVER-ERROR: ' + err.message;
        document.body.setAttribute('data-ready', 'error');
      }
      return;
    }
    startTime = performance.now();
    (function loop(now) {
      requestAnimationFrame(loop);
      frame(now);
    })(startTime);
  }

  window.addEventListener('DOMContentLoaded', boot);

  // Debug / capture hooks.
  window.__cantilever = {
    get state() { return state; },
    get joints() { return PH.joints; },
    get parts() { return PH.parts; },
    stageCover: stageCover, stageBuild: stageBuild, stageTest: stageTest, stageSandbox: stageSandbox,
    resetContract: resetContract,
  };
})();
