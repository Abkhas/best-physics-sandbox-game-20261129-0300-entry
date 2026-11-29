// CANTILEVER — stress.js
// Per-joint load readout: every frame each joint's separation is measured
// (how far its two bolted points have pulled apart under load), turned into
// a load ratio, coloured green -> amber -> red, and snapped past breaking
// strength. After a failure the game names the failing joint, so the player
// knows exactly what to rebuild.

(function () {
  'use strict';

  var PH = window.CantileverPhysics;

  // A joint's load is its separation in px over its material's breaking
  // separation. A worn joint (condition 'worn') holds only 60% as much:
  // the cover's Contract 3 ships one worn root joint, and it is the one
  // that snaps first — but it must survive the cart mounting the deck and
  // fail at mid-span, under the full moment, not on the entry jolt.
  var WORN_FACTOR = 0.6;

  // STATIC MOMENT LOAD — the cantilever's real load is a moment, not a
  // separation. Matter's constraint separation is a solver artefact: it
  // spikes on the cart mounting the deck (2.9 px) yet reads only ~0.7 px
  // under the full steady load at mid-span, so a separation-only model
  // can never make the root joint fail at mid-span — it either snaps on
  // the entry jolt or never snaps at all. The static term fixes that with
  // a method-of-sections estimate: a joint at x carries the moment of the
  // TEST LOAD outboard of it (mass x arm), which grows linearly as the
  // cart drives out. The structure's own weight is NOT in this term — the
  // separation term already reads it (~20% at rest). CART_FACTOR weights
  // the test load the way the game's fiction does — the beams are light
  // rods, the cart is the heavy design load — while the cart's physical
  // mass (and so its dynamic jolt) stays unchanged. The joint's load is
  // the larger of the dynamic separation term and this static term.
  // Calibrated: a 600 kg cart snaps the worn wood root (strength 3.6) at
  // mid-span (arm ~190 px); a 250 kg cart on a steel deck (strength 12)
  // peaks at ~60% at the far end and crosses. The two stagings are
  // different bridges — the cover is Contract 3's weaker build, the test
  // is Contract 2's stronger one — which is why both are true at once.
  var STATIC_SCALE = 1350; // moment units per unit of joint strength
  var CART_FACTOR = 3;

  var firstSnap = null;   // {joint, time} of the run's first snap, or null
  var snapLog = [];       // every snap this run: {joint, load, time}
  var worstJoint = null;  // the live joint carrying the highest load ratio
  var worstLoad = 0;
  var peakPreSnapLoad = 0; // highest worst-load seen before any snap

  function resetStress() {
    firstSnap = null; snapLog = []; worstJoint = null; worstLoad = 0; peakPreSnapLoad = 0;
  }

  // World position of a constraint's bodyA anchor point.
  function anchorWorld(body, local) {
    var c = Math.cos(body.angle), s = Math.sin(body.angle);
    return { x: body.position.x + local.x * c - local.y * s, y: body.position.y + local.x * s + local.y * c };
  }

  // Measure every live joint and snap any that exceeded its strength.
  // Two passes: measure all loads first (so the pre-snap peak is the true
  // worst load of the last intact frame), then snap. Returns the joints
  // that snapped this frame.
  function updateStress(onSnap) {
    var snapped = [];
    worstLoad = 0; worstJoint = null;
    var joints = PH.joints;
    var i, j;
    for (i = 0; i < joints.length; i++) {
      j = joints[i];
      if (j.broken) continue;
      var c = j.constraint;
      // The joint's material points, from the stored TRUE local offsets
      // (the constraint's own pointA/pointB are creation-rotated and the
      // solver owns them — never re-rotate them here).
      var pa = anchorWorld(c.bodyA, j.localA);
      var pb = c.bodyB ? anchorWorld(c.bodyB, j.localB) : c.pointB;
      var sep = Math.hypot(pa.x - pb.x, pa.y - pb.y);
      var strength = j.strength;
      if (j.partA && j.partA.condition === 'worn') strength *= WORN_FACTOR;
      if (j.partB && j.partB.condition === 'worn') strength *= WORN_FACTOR;
      var sepLoad = Math.max(0, sep - j.restLen) / strength;
      // Static moment: the test cart's moment about this joint. Only the
      // cart — the structure's own weight is already in the separation term.
      var moment = 0;
      var cart = PH.cart;
      if (cart && cart.body) {
        var cartMass = cart.body.mass + cart.wheels[0].mass + cart.wheels[1].mass;
        if (cart.body.position.x > j.point.x) {
          moment = CART_FACTOR * cartMass * (cart.body.position.x - j.point.x);
        }
      }
      var staticLoad = moment / (strength * STATIC_SCALE);
      j.staticMoment = moment;
      j.staticLoad = staticLoad;
      j.load = Math.max(sepLoad, staticLoad);
      j.sep = sep;
      if (j.load > worstLoad) { worstLoad = j.load; worstJoint = j; }
    }
    if (!firstSnap) peakPreSnapLoad = Math.max(peakPreSnapLoad, worstLoad);
    for (i = 0; i < joints.length; i++) {
      j = joints[i];
      if (j.broken || j.load < 1) continue;
      var p = PH.breakJoint(j);
      // Snap time in simulation seconds since the world was created — the
      // same number in live play and in a synchronous staged capture,
      // where wall-clock time barely advances between steps.
      if (!firstSnap) firstSnap = { joint: j, point: p, time: PH.simSeconds };
      snapLog.push({ joint: j, load: j.load, time: PH.simSeconds });
      snapped.push(j);
      if (onSnap) onSnap(j, p);
    }
    return snapped;
  }

  // Green -> amber -> red ramp for a load ratio 0..1 (and past 1, pulsing).
  function loadColor(load, pulse) {
    var rgb = function (c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; };
    if (load < 0.5) {
      var t = load / 0.5;
      return rgb(mixColor([74, 160, 74], [232, 176, 32], t));
    }
    var t2 = Math.min(1, (load - 0.5) / 0.5);
    var base = mixColor([232, 176, 32], [214, 48, 32], t2);
    if (load >= 0.85 && pulse) {
      // Critical joints pulse: alternate the red brighter each frame.
      var k = 0.75 + 0.25 * Math.sin(pulse / 90);
      return 'rgb(' + Math.round(base[0] * k + 60 * (1 - k)) + ',' + Math.round(base[1] * k) + ',' + Math.round(base[2] * k) + ')';
    }
    return rgb(base);
  }

  function mixColor(a, b, t) {
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t),
    ];
  }

  // "JOINT 7" — joints are named by their build order, the number the player
  // sees on the stress map and in the failure banner.
  function jointName(joint) { return 'JOINT ' + joint.id; }

  // The failure banner: names the joint and tells the player the fix.
  function failureAdvice(joint) {
    if (!joint) return '';
    var kind = joint.partA ? joint.partA.kind : 'beam';
    if (joint.cable) return jointName(joint) + ' SNAPPED — cable overloaded: add a second cable or shorten the span';
    if (kind === 'weight') return jointName(joint) + ' SNAPPED — counterweight bolt failed: add a brace at the root';
    return jointName(joint) + ' SNAPPED — add a brace';
  }

  // One concrete fix per snapped joint, for the snap report: short, in our
  // own words, naming what the joint needs — a brace above it, a stronger
  // member, or a second cable.
  function fixHint(joint) {
    if (!joint) return '';
    if (joint.cable) return 'cable gave way under tension — add a second cable';
    var worn = (joint.partA && joint.partA.condition === 'worn') ||
      (joint.partB && joint.partB.condition === 'worn');
    if (worn) return 'the worn beam gave way — replace it with steel';
    return 'tore under bending — add a diagonal brace above it';
  }

  window.CantileverStress = {
    resetStress: resetStress,
    updateStress: updateStress,
    loadColor: loadColor,
    jointName: jointName,
    failureAdvice: failureAdvice,
    fixHint: fixHint,
    get firstSnap() { return firstSnap; },
    get snapLog() { return snapLog; },
    get worstJoint() { return worstJoint; },
    get worstLoad() { return worstLoad; },
    get peakPreSnapLoad() { return peakPreSnapLoad; },
  };
})();
