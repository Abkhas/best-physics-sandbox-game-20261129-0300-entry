// CANTILEVER — ui.js
// Toolbar, HUD and contract panel (DOM over the canvas) plus mouse and
// keyboard placement. HUD lives in a tight edge grid; the centre stays
// clear for the structure. Must-read numbers are 24 px or bigger.

(function () {
  'use strict';

  var P = window.CantileverParts;
  var PH = window.CantileverPhysics;

  var selected = 'wood';       // currently chosen toolbar part
  var erasing = false;
  var ghost = null;            // {x1,y1,x2,y2} drag preview, or null
  var dragStart = null;
  var onPlace = null;          // main.js hook: (kind, x1,y1,x2,y2) -> bool
  var onErase = null;
  var onUndo = null;
  var onTest = null;
  var onReset = null;
  var onMode = null;           // sandbox / build mode switch

  var el = {};                 // HUD element handles

  function money(n) { return '$' + n; }

  function buildDom() {
    var root = document.getElementById('ui');
    // Top-left: contract panel.
    el.contract = div('panel contract');
    el.contract.innerHTML = '<div class="panel-title" id="contract-title">CONTRACT 1</div>' +
      '<div class="panel-line" id="contract-goal">SPAN 12 m · HOLD 100 kg</div>' +
      '<div class="panel-line small" id="contract-hazard">No hazards</div>';
    root.appendChild(el.contract);

    // Below the contract: the trial card — the checklist, stars and par
    // for this contract. It is the build-break-improve loop made visible:
    // every trial grades itself as it runs.
    el.trial = div('panel trial');
    el.trial.innerHTML = '<div class="panel-title trial-title" id="trial-title">TRIAL CARD</div>' +
      '<div class="trial-row" id="trial-cross">○ Cart crosses the chasm</div>' +
      '<div class="trial-row" id="trial-budget">○ Under budget</div>' +
      '<div class="trial-row" id="trial-intact">○ No joint snaps</div>' +
      '<div class="trial-stars" id="trial-stars">☆☆☆ · 0 / 3 STARS</div>' +
      '<div class="trial-par" id="trial-par">PAR 12 PARTS · USED 0</div>';
    root.appendChild(el.trial);

    // Right side, below the stats: the snap report — one row per failed
    // joint, with its peak load, snap time and a concrete fix. Hidden
    // until the first joint snaps.
    el.report = div('panel report');
    el.report.style.display = 'none';
    root.appendChild(el.report);

    // Top-right: budget / span / load, the must-read numbers.
    el.stats = div('panel stats');
    el.stats.innerHTML =
      '<div class="stat"><span class="stat-label">BUDGET</span><span class="stat-value" id="stat-budget">$200</span></div>' +
      '<div class="stat"><span class="stat-label">SPAN</span><span class="stat-value" id="stat-span">0 m</span></div>' +
      '<div class="stat"><span class="stat-label">LOAD</span><span class="stat-value" id="stat-load">0%</span></div>' +
      '<div class="stat"><span class="stat-label">WORST JOINT</span><span class="stat-value" id="stat-joint">—</span></div>';
    root.appendChild(el.stats);

    // Centre-top: the failure / status banner (empty until something happens).
    el.banner = div('banner');
    el.banner.style.display = 'none';
    root.appendChild(el.banner);

    // Bottom: the build toolbar.
    el.toolbar = div('toolbar');
    var parts = [
      ['wood', 'Wood beam', '$6/m'],
      ['steel', 'Steel beam', '$14/m'],
      ['brace', 'Brace', '$8/m'],
      ['cable', 'Cable', '$3/m'],
      ['weight', 'Counterweight', '$15'],
    ];
    parts.forEach(function (p) {
      var b = document.createElement('button');
      b.className = 'tool' + (p[0] === selected ? ' active' : '');
      b.dataset.kind = p[0];
      b.innerHTML = '<span class="tool-name">' + p[1] + '</span><span class="tool-cost">' + p[2] + '</span>';
      b.addEventListener('click', function () { selectPart(p[0]); });
      el.toolbar.appendChild(b);
    });
    var erase = document.createElement('button');
    erase.className = 'tool';
    erase.innerHTML = '<span class="tool-name">Erase</span><span class="tool-cost">click a part</span>';
    erase.addEventListener('click', function () { erasing = !erasing; erase.classList.toggle('active', erasing); });
    el.toolbar.appendChild(erase);
    var undo = document.createElement('button');
    undo.className = 'tool';
    undo.innerHTML = '<span class="tool-name">Undo</span><span class="tool-cost">U</span>';
    undo.addEventListener('click', function () { if (onUndo) onUndo(); });
    el.toolbar.appendChild(undo);
    var test = document.createElement('button');
    test.className = 'tool test';
    test.innerHTML = '<span class="tool-name">SEND CART ▶</span><span class="tool-cost">test the span · T</span>';
    test.addEventListener('click', function () { if (onTest) onTest(); });
    el.toolbar.appendChild(test);
    var reset = document.createElement('button');
    reset.className = 'tool';
    reset.innerHTML = '<span class="tool-name">Reset</span><span class="tool-cost">R</span>';
    reset.addEventListener('click', function () { if (onReset) onReset(); });
    el.toolbar.appendChild(reset);
    root.appendChild(el.toolbar);

    // Bottom-left: mode + wind readout, small.
    el.mode = div('panel mode');
    el.mode.innerHTML = '<span id="mode-label">BUILD MODE</span> · <span id="wind-label">Wind calm</span>';
    root.appendChild(el.mode);
  }

  function div(cls) {
    var d = document.createElement('div');
    d.className = cls;
    return d;
  }

  function selectPart(kind) {
    selected = kind;
    erasing = false;
    var tools = el.toolbar.querySelectorAll('.tool');
    tools.forEach(function (t) {
      t.classList.toggle('active', t.dataset.kind === kind);
    });
  }

  function showBanner(text, tone) {
    el.banner.textContent = text;
    el.banner.className = 'banner ' + (tone || '');
    el.banner.style.display = 'block';
  }

  function hideBanner() {
    el.banner.style.display = 'none';
  }

  // Snap report: one row per failed joint — name, peak load, snap time,
  // and one concrete fix. Entries arrive in snap order; the panel caps at
  // the first four so it never covers the scene.
  function showSnapReport(entries) {
    if (!entries || !entries.length) return;
    var html = '<div class="panel-title report-title">SNAP REPORT — ' +
      entries.length + (entries.length === 1 ? ' JOINT' : ' JOINTS') + ' FAILED</div>';
    entries.slice(0, 4).forEach(function (e) {
      html += '<div class="report-row"><span class="report-joint">' + e.name +
        ' · ' + e.load + '% · t+' + e.t + 's</span><span class="report-hint">' + e.hint + '</span></div>';
    });
    el.report.innerHTML = html;
    el.report.style.display = 'block';
  }

  function hideSnapReport() {
    el.report.style.display = 'none';
  }

  // Trial card: checklist marks (✓ passed, ✗ failed, … running, ○ not yet),
  // stars earned out of three, and parts used against par.
  function updateTrial(t) {
    if (!t) return;
    var mark = { pass: '✓', fail: '✗', run: '…', pending: '○' };
    document.getElementById('trial-title').textContent = 'TRIAL CARD — CONTRACT ' + t.contract;
    document.getElementById('trial-cross').textContent = mark[t.cross] + ' Cart crosses the chasm';
    document.getElementById('trial-budget').textContent = mark[t.budget] + ' Under $' + t.budgetLimit + ' budget';
    document.getElementById('trial-intact').textContent = mark[t.intact] + ' No joint snaps';
    var stars = '';
    for (var i = 0; i < 3; i++) stars += i < t.stars ? '★' : '☆';
    document.getElementById('trial-stars').textContent = stars + ' · ' + t.stars + ' / 3 STARS';
    document.getElementById('trial-par').textContent = 'PAR ' + t.par + ' PARTS · USED ' + t.used;
  }

  // HUD numbers, called every frame (cheap text updates only on change).
  var lastHud = '';
  function updateHud(state) {
    var t = state.trial || {};
    var key = [state.budget, state.spanM, state.loadPct, state.worstJoint, state.contractIndex,
      t.cross, t.budget, t.intact, t.stars, t.used].join('|');
    if (key === lastHud) return;
    lastHud = key;
    document.getElementById('stat-budget').textContent = money(state.budget);
    document.getElementById('stat-span').textContent = state.spanM + ' m';
    document.getElementById('stat-load').textContent = state.loadPct + '%';
    document.getElementById('stat-joint').textContent = state.worstJoint;
    document.getElementById('contract-title').textContent = 'CONTRACT ' + (state.contractIndex + 1) + ' / 5';
    document.getElementById('contract-goal').textContent =
      'SPAN ' + state.contractSpan + ' m · HOLD ' + state.contractLoad + ' kg';
    document.getElementById('contract-hazard').textContent = state.contractHazard;
    document.getElementById('mode-label').textContent = state.mode === 'sandbox' ? 'SANDBOX MODE' : state.mode === 'test' ? 'TEST MODE' : 'BUILD MODE';
    document.getElementById('wind-label').textContent = state.windLabel;
    updateTrial(state.trial);
  }

  // ---- mouse placement ----------------------------------------------
  // Drag from one snapped grid point to another to place a beam / brace /
  // cable; click to place a counterweight; click a part while erasing to
  // remove it. Ghost preview follows the drag.

  function canvasPos(evt) {
    var canvas = document.getElementById('game');
    var rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1280, (evt.clientX - rect.left) * 1280 / rect.width)),
      y: Math.max(0, Math.min(800, (evt.clientY - rect.top) * 800 / rect.height)),
    };
  }

  function bindCanvas() {
    var canvas = document.getElementById('game');
    canvas.addEventListener('mousedown', function (evt) {
      var p = canvasPos(evt);
      dragStart = { x: PH.GRID ? Math.round(p.x / PH.GRID) * PH.GRID : p.x, y: Math.round(p.y / PH.GRID) * PH.GRID };
      if (selected === 'weight' && !erasing) {
        if (onPlace) onPlace('weight', dragStart.x, dragStart.y, dragStart.x, dragStart.y);
        dragStart = null;
      }
    });
    canvas.addEventListener('mousemove', function (evt) {
      if (!dragStart) return;
      var p = canvasPos(evt);
      ghost = {
        x1: dragStart.x, y1: dragStart.y,
        x2: Math.round(p.x / PH.GRID) * PH.GRID, y2: Math.round(p.y / PH.GRID) * PH.GRID,
      };
    });
    canvas.addEventListener('mouseup', function (evt) {
      if (!dragStart) return;
      var p = canvasPos(evt);
      var x2 = Math.round(p.x / PH.GRID) * PH.GRID, y2 = Math.round(p.y / PH.GRID) * PH.GRID;
      if (erasing) {
        if (onErase) onErase(dragStart.x, dragStart.y);
      } else if (selected !== 'weight') {
        if (onPlace) onPlace(selected, dragStart.x, dragStart.y, x2, y2);
      }
      dragStart = null;
      ghost = null;
    });
    canvas.addEventListener('mouseleave', function () { ghost = null; dragStart = null; });
  }

  function bindKeys() {
    document.addEventListener('keydown', function (evt) {
      if (evt.key === '1') selectPart('wood');
      else if (evt.key === '2') selectPart('steel');
      else if (evt.key === '3') selectPart('brace');
      else if (evt.key === '4') selectPart('cable');
      else if (evt.key === '5') selectPart('weight');
      else if (evt.key === 't' || evt.key === 'T') { if (onTest) onTest(); }
      else if (evt.key === 'u' || evt.key === 'U') { if (onUndo) onUndo(); }
      else if (evt.key === 'r' || evt.key === 'R') { if (onReset) onReset(); }
      else if (evt.key === 'Escape') { ghost = null; dragStart = null; }
    });
  }

  // Ghost preview drawn on the canvas after the scene.
  function drawGhost(g) {
    if (!ghost) return;
    var len = Math.hypot(ghost.x2 - ghost.x1, ghost.y2 - ghost.y1);
    if (len < PH.GRID) return;
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 2;
    g.setLineDash([8, 6]);
    g.beginPath(); g.moveTo(ghost.x1, ghost.y1); g.lineTo(ghost.x2, ghost.y2); g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.font = 'bold 14px sans-serif';
    var midX = (ghost.x1 + ghost.x2) / 2, midY = (ghost.y1 + ghost.y2) / 2;
    var label = (len / 25).toFixed(1) + ' m · ' + money(P.partCost(selected, len));
    g.fillText(label, midX + 10, midY - 10);
    g.restore();
  }

  window.CantileverUI = {
    buildDom: buildDom,
    bindCanvas: bindCanvas,
    bindKeys: bindKeys,
    updateHud: updateHud,
    showBanner: showBanner,
    hideBanner: hideBanner,
    showSnapReport: showSnapReport,
    hideSnapReport: hideSnapReport,
    updateTrial: updateTrial,
    selectPart: selectPart,
    drawGhost: drawGhost,
    get selected() { return selected; },
    get erasing() { return erasing; },
    set onPlace(f) { onPlace = f; },
    set onErase(f) { onErase = f; },
    set onUndo(f) { onUndo = f; },
    set onTest(f) { onTest = f; },
    set onReset(f) { onReset = f; },
    set onMode(f) { onMode = f; },
  };
})();
