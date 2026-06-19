/* Block Out — Color Sort Puzzle
 * A walled box holds colored brick pieces. Drag each piece freely around the
 * board (up/down/left/right, weaving around the others) and route it out
 * through the wall gate of its own color. Clear the board before time runs out.
 * No lives, no energy timers — infinite, instantly-retryable levels.
 */
(() => {
  "use strict";

  // ---------- Color palette ----------
  const PALETTE = [
    { key: "red",    fill: "#ff5d6c", edge: "#d63a4d" },
    { key: "blue",   fill: "#4aa8ff", edge: "#2b7fd1" },
    { key: "green",  fill: "#48d97a", edge: "#27b259" },
    { key: "yellow", fill: "#ffd24a", edge: "#d9a922" },
    { key: "purple", fill: "#b06bff", edge: "#8a45e0" },
    { key: "orange", fill: "#ff944a", edge: "#dd6e25" },
    { key: "cyan",   fill: "#3fe0d0", edge: "#1fb6a7" },
    { key: "pink",   fill: "#ff6fc8", edge: "#e043a3" },
  ];
  const colorByKey = Object.fromEntries(PALETTE.map((c) => [c.key, c]));
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // ---------- Seeded RNG (mulberry32) ----------
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Pure geometry helpers (shared by engine + generator) ----------
  // ctx = { cols, rows, gates }
  function gateAt(ctx, side, index, color) {
    return ctx.gates.find((g) => g.side === side && g.index === index && g.color === color);
  }
  // Can the shape (array of {c,r}) shift by (dc,dr) and stay on empty cells?
  function stepOK(ctx, cells, dc, dr, occ) {
    for (const cell of cells) {
      const nc = cell.c + dc, nr = cell.r + dr;
      if (nc < 0 || nc >= ctx.cols || nr < 0 || nr >= ctx.rows) return false;
      if (occ.has(nc + "," + nr)) return false;
    }
    return true;
  }
  // Can the shape slide out through matching gates in direction (dc,dr)?
  function exitOK(ctx, cells, color, dc, dr, occ) {
    const side = dc === 1 ? "right" : dc === -1 ? "left" : dr === 1 ? "bottom" : "top";
    if (dc !== 0) {
      const rows = [...new Set(cells.map((c) => c.r))];
      for (const r of rows) if (!gateAt(ctx, side, r, color)) return false;
      for (const r of rows) {
        const colsInRow = cells.filter((c) => c.r === r).map((c) => c.c);
        if (dc === 1) {
          for (let c = Math.max(...colsInRow) + 1; c < ctx.cols; c++) if (occ.has(c + "," + r)) return false;
        } else {
          for (let c = Math.min(...colsInRow) - 1; c >= 0; c--) if (occ.has(c + "," + r)) return false;
        }
      }
    } else {
      const colsArr = [...new Set(cells.map((c) => c.c))];
      for (const c of colsArr) if (!gateAt(ctx, side, c, color)) return false;
      for (const c of colsArr) {
        const rowsInCol = cells.filter((x) => x.c === c).map((x) => x.r);
        if (dr === 1) {
          for (let r = Math.max(...rowsInCol) + 1; r < ctx.rows; r++) if (occ.has(c + "," + r)) return false;
        } else {
          for (let r = Math.min(...rowsInCol) - 1; r >= 0; r--) if (occ.has(c + "," + r)) return false;
        }
      }
    }
    return true;
  }

  // ---------- Level generation (guaranteed solvable) ----------
  // Reverse construction: each piece is placed so that — given only the pieces
  // already present — it can legally travel to its gate and exit. Solving in
  // reverse placement order is therefore always possible (removing pieces only
  // ever frees space).
  function generateLevel(level) {
    const rand = rng(0x9e37 + level * 2654435761);
    const size = Math.min(5 + Math.floor((level - 1) / 3), 8);
    const ctx = { cols: size, rows: size, gates: [] };
    const colorCount = Math.min(2 + Math.floor((level - 1) / 2), PALETTE.length);
    const colors = PALETTE.slice(0, colorCount).map((c) => c.key);
    const target = Math.min(3 + level, Math.floor(size * size * 0.45));
    const maxLen = Math.max(2, Math.min(2 + Math.floor(level / 5), size - 1));
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    const occ = new Map();                 // committed cells -> pieceId
    const gateSlots = new Map();           // "side:index" -> color
    const pieces = [];
    let id = 0, attempts = 0;

    const occHas = (c, r) => occ.has(c + "," + r);

    function canSolve(cells, color, gates) {
      const c2 = { cols: size, rows: size, gates };
      const seen = new Set();
      const startKey = anchorKey(cells);
      const q = [cells];
      seen.add(startKey);
      while (q.length) {
        const cur = q.shift();
        for (const [dc, dr] of DIRS) {
          if (exitOK(c2, cur, color, dc, dr, occ)) return true;
          if (stepOK(c2, cur, dc, dr, occ)) {
            const moved = cur.map((x) => ({ c: x.c + dc, r: x.r + dr }));
            const k = anchorKey(moved);
            if (!seen.has(k)) { seen.add(k); q.push(moved); }
          }
        }
      }
      return false;
    }

    while (pieces.length < target && attempts++ < target * 60) {
      const color = pick(colors);
      const horizontal = rand() < 0.5;
      // bias toward short pieces
      const roll = rand();
      const len = roll < 0.4 ? 1 : roll < 0.78 ? 2 : 2 + Math.floor(rand() * (maxLen - 1));
      const w = horizontal ? len : 1;
      const h = horizontal ? 1 : len;
      // try to place on empty cells
      let cells = null;
      for (let t = 0; t < 25 && !cells; t++) {
        const ac = Math.floor(rand() * (size - w + 1));
        const ar = Math.floor(rand() * (size - h + 1));
        const trial = [];
        let ok = true;
        for (let dx = 0; dx < w && ok; dx++)
          for (let dy = 0; dy < h && ok; dy++) {
            if (occHas(ac + dx, ar + dy)) ok = false;
            else trial.push({ c: ac + dx, r: ar + dy });
          }
        if (ok) cells = trial;
      }
      if (!cells) continue;

      // pick an exit side consistent with orientation, and its gate line
      const side = horizontal ? (rand() < 0.5 ? "left" : "right") : (rand() < 0.5 ? "top" : "bottom");
      const index = side === "left" || side === "right" ? cells[0].r : cells[0].c;
      const slot = side + ":" + index;
      if (gateSlots.has(slot) && gateSlots.get(slot) !== color) continue;
      const tentativeGates = gateSlots.has(slot)
        ? ctx.gates
        : ctx.gates.concat([{ side, index, color }]);

      if (!canSolve(cells, color, tentativeGates)) continue;

      // commit
      if (!gateSlots.has(slot)) { gateSlots.set(slot, color); ctx.gates.push({ side, index, color }); }
      const piece = { id: id++, color, cells };
      for (const c of cells) occ.set(c.c + "," + c.r, piece.id);
      pieces.push(piece);
    }

    const time = Math.round(pieces.length * 6 + 22);
    return { level, cols: size, rows: size, gates: ctx.gates, pieces, time };
  }

  function anchorKey(cells) {
    let mc = Infinity, mr = Infinity;
    for (const c of cells) { if (c.c < mc) mc = c.c; if (c.r < mr) mr = c.r; }
    return mc + "," + mr;
  }
  function bbox(cells) {
    let mc = Infinity, mr = Infinity, Mc = -Infinity, Mr = -Infinity;
    for (const c of cells) {
      if (c.c < mc) mc = c.c; if (c.r < mr) mr = c.r;
      if (c.c > Mc) Mc = c.c; if (c.r > Mr) Mr = c.r;
    }
    return { mc, mr, Mc, Mr };
  }

  // ---------- Game state ----------
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");

  const S = {
    state: null,
    level: 1,
    moves: 0,
    timeLeft: 0,
    lastTick: 0,
    running: false,
    anim: null,        // { piece, dc, dr, start, dur }  (exit slide)
    selected: null,
    particles: [],
    drag: null,        // { piece, grabC, grabR, moved }
    sound: true,
  };
  const L = { cell: 0, wall: 0, ox: 0, oy: 0 };

  // ---------- Persistence ----------
  const SAVE_KEY = "blockout.save.v2";
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY)) || {};
      S.level = s.level || 1;
      S.sound = s.sound !== false;
    } catch { /* ignore */ }
  }
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ level: S.level, sound: S.sound })); }
    catch { /* ignore */ }
  }

  // ---------- Audio ----------
  let actx = null;
  function beep(freq, dur = 0.08, type = "sine", gain = 0.06) {
    if (!S.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = freq; g.gain.value = gain;
      o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime;
      o.start(t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.stop(t + dur);
    } catch { /* ignore */ }
  }
  const sfx = {
    move: () => beep(300, 0.04, "triangle", 0.03),
    exit: () => { beep(660, 0.07, "sine", 0.06); setTimeout(() => beep(880, 0.08, "sine", 0.05), 50); },
    bad:  () => beep(150, 0.1, "sawtooth", 0.04),
    win:  () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.12, "sine", 0.06), i * 90)),
  };

  // ---------- Layout ----------
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    if (!S.state) return;
    L.cell = canvas.width / (S.state.cols + 1);
    L.wall = L.cell * 0.5;
    L.ox = L.wall; L.oy = L.wall;
  }
  window.addEventListener("resize", resize);

  function cellTopLeft(c, r) { return { x: L.ox + c * L.cell, y: L.oy + r * L.cell }; }
  function pixelToCell(px, py) {
    return { c: Math.floor((px - L.ox) / L.cell), r: Math.floor((py - L.oy) / L.cell) };
  }

  // ---------- Engine helpers ----------
  function occupancy(excludeId) {
    const m = new Map();
    for (const p of S.state.pieces) {
      if (p.id === excludeId) continue;
      for (const c of p.cells) m.set(c.c + "," + c.r, p.id);
    }
    return m;
  }
  function pieceAt(c, r) {
    return S.state.pieces.find((p) => p.cells.some((x) => x.c === c && x.r === r)) || null;
  }

  function moveStepLive(p, dc, dr) { for (const c of p.cells) { c.c += dc; c.r += dr; } }

  // Try to walk a piece toward a desired anchor, weaving around obstacles.
  function dragToward(p, desC, desR) {
    let movedAny = false;
    for (let guard = 0; guard < 16; guard++) {
      const a = bbox(p.cells);
      const remC = desC - a.mc, remR = desR - a.mr;
      if (remC === 0 && remR === 0) break;
      const ddc = Math.sign(remC), ddr = Math.sign(remR);
      const order = Math.abs(remC) >= Math.abs(remR)
        ? [[ddc, 0], [0, ddr]]
        : [[0, ddr], [ddc, 0]];
      let stepped = false;
      const occ = occupancy(p.id);
      for (const [dc, dr] of order) {
        if (dc === 0 && dr === 0) continue;
        if (exitOK(S.state, p.cells, p.color, dc, dr, occ)) { startExit(p, dc, dr); return true; }
        if (stepOK(S.state, p.cells, dc, dr, occ)) { moveStepLive(p, dc, dr); stepped = movedAny = true; break; }
      }
      if (!stepped) break;
    }
    return movedAny;
  }

  // Single-step (keyboard); exits if it can't step but can leave.
  function nudge(p, dc, dr) {
    if (S.anim || !S.running) return;
    const occ = occupancy(p.id);
    if (exitOK(S.state, p.cells, p.color, dc, dr, occ)) { S.moves++; updateHud(); startExit(p, dc, dr); return; }
    if (stepOK(S.state, p.cells, dc, dr, occ)) { moveStepLive(p, dc, dr); S.moves++; updateHud(); sfx.move(); }
    else { sfx.bad(); shake(p); }
  }

  function startExit(p, dc, dr) {
    S.anim = { piece: p, dc, dr, start: performance.now(), dur: 300 };
    sfx.exit();
  }
  function finishExit() {
    const a = S.anim; S.anim = null;
    const b = bbox(a.piece.cells);
    const cx = L.ox + ((b.mc + b.Mc) / 2 + 0.5) * L.cell;
    const cy = L.oy + ((b.mr + b.Mr) / 2 + 0.5) * L.cell;
    spawnBurst(cx, cy, a.piece.color);
    S.state.pieces = S.state.pieces.filter((p) => p.id !== a.piece.id);
    if (S.selected === a.piece) S.selected = null;
    if (S.state.pieces.length === 0) win();
  }

  // ---------- Effects ----------
  function spawnBurst(x, y, colorKey) {
    const col = colorByKey[colorKey];
    for (let i = 0; i < 16; i++) {
      const ang = (Math.PI * 2 * i) / 16 + Math.random();
      const sp = (1.5 + Math.random() * 2.5) * (L.cell / 60);
      S.particles.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1, color: col.fill, size: (3 + Math.random() * 3) * (L.cell / 60) });
    }
  }
  const shakeMap = new Map();
  function shake(p) { shakeMap.set(p.id, performance.now()); }

  // ---------- Rendering ----------
  function roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawWalls() {
    const W = canvas.width, H = canvas.height, t = L.wall;
    ctx.fillStyle = "#2a2f4a";
    ctx.fillRect(0, 0, W, t); ctx.fillRect(0, H - t, W, t);
    ctx.fillRect(0, 0, t, H); ctx.fillRect(W - t, 0, t, H);

    const depth = t * 0.62, pad = L.cell * 0.1;
    for (const g of S.state.gates) {
      const col = colorByKey[g.color];
      let x, y, w, h;
      if (g.side === "top")    { x = L.ox + g.index * L.cell; y = t - depth; w = L.cell; h = depth; }
      if (g.side === "bottom") { x = L.ox + g.index * L.cell; y = H - t;     w = L.cell; h = depth; }
      if (g.side === "left")   { x = t - depth; y = L.oy + g.index * L.cell; w = depth; h = L.cell; }
      if (g.side === "right")  { x = W - t;     y = L.oy + g.index * L.cell; w = depth; h = L.cell; }
      ctx.fillStyle = col.fill;
      if (g.side === "top" || g.side === "bottom") roundRect(x + pad, y, w - pad * 2, h, h * 0.35);
      else roundRect(x, y + pad, w, h - pad * 2, w * 0.35);
      ctx.fill();
      // outward arrow
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate({ top: Math.PI, bottom: 0, left: Math.PI / 2, right: -Math.PI / 2 }[g.side]);
      const a = L.cell * 0.12;
      ctx.beginPath(); ctx.moveTo(-a, -a * 0.4); ctx.lineTo(a, -a * 0.4); ctx.lineTo(0, a * 0.7);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayfield() {
    const { cols, rows } = S.state;
    ctx.fillStyle = "rgba(255,255,255,0.03)";
    ctx.fillRect(L.ox, L.oy, cols * L.cell, rows * L.cell);
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = Math.max(1, L.cell * 0.02);
    for (let c = 0; c <= cols; c++) {
      ctx.beginPath(); ctx.moveTo(L.ox + c * L.cell, L.oy); ctx.lineTo(L.ox + c * L.cell, L.oy + rows * L.cell); ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath(); ctx.moveTo(L.ox, L.oy + r * L.cell); ctx.lineTo(L.ox + cols * L.cell, L.oy + r * L.cell); ctx.stroke();
    }
  }

  function drawPiece(p, offX = 0, offY = 0, alpha = 1) {
    const col = colorByKey[p.color];
    const b = bbox(p.cells);
    let sx = 0, sy = 0;
    const sh = shakeMap.get(p.id);
    if (sh != null) {
      const e = performance.now() - sh;
      if (e > 260) shakeMap.delete(p.id);
      else sx = Math.sin(e / 22) * (1 - e / 260) * L.cell * 0.08;
    }
    const inset = L.cell * 0.06;
    const x = L.ox + b.mc * L.cell + inset + offX + sx;
    const y = L.oy + b.mr * L.cell + inset + offY + sy;
    const w = (b.Mc - b.mc + 1) * L.cell - inset * 2;
    const h = (b.Mr - b.mr + 1) * L.cell - inset * 2;
    const rad = L.cell * 0.2;

    ctx.globalAlpha = alpha;
    // drop shadow / 3D base
    ctx.fillStyle = col.edge;
    roundRect(x, y + h * 0.05, w, h, rad); ctx.fill();
    // body
    ctx.fillStyle = col.fill;
    roundRect(x, y, w, h * 0.95, rad); ctx.fill();
    // studs (LEGO dots), one per cell
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    for (const c of p.cells) {
      const cx = L.ox + (c.c + 0.5) * L.cell + offX + sx;
      const cy = L.oy + (c.r + 0.42) * L.cell + offY + sy;
      ctx.beginPath(); ctx.arc(cx, cy, L.cell * 0.16, 0, Math.PI * 2); ctx.fill();
    }
    // gloss strip
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(x + w * 0.08, y + h * 0.1, w * 0.84, h * 0.16, rad * 0.5); ctx.fill();
    // selection outline
    if (p === S.selected && !S.anim) {
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = Math.max(2, L.cell * 0.05);
      roundRect(x - 2, y - 2, w + 4, h + 4, rad); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function render(now) {
    requestAnimationFrame(render);
    if (!S.state) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayfield();
    drawWalls();

    const animPiece = S.anim ? S.anim.piece : null;
    for (const p of S.state.pieces) {
      if (p === animPiece) continue;
      drawPiece(p);
    }

    if (S.anim) {
      const a = S.anim;
      let t = (now - a.start) / a.dur;
      if (t >= 1) { finishExit(); }
      else {
        const e = Math.pow(t, 1.6);
        const span = (S.state.cols + 2) * L.cell;
        drawPiece(a.piece, a.dc * e * span, a.dr * e * span, Math.max(0, 1 - t));
      }
    }

    for (let i = S.particles.length - 1; i >= 0; i--) {
      const p = S.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.12 * (L.cell / 60); p.life -= 0.03;
      if (p.life <= 0) { S.particles.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (S.running) {
      const dt = (now - S.lastTick) / 1000;
      S.lastTick = now;
      S.timeLeft -= dt;
      if (S.timeLeft <= 0) { S.timeLeft = 0; updateHud(); lose("Time's Up!"); }
      else updateHud();
    }
  }

  // ---------- HUD / flow ----------
  const el = (id) => document.getElementById(id);
  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  function updateHud() {
    el("hud-level").textContent = S.level;
    el("hud-moves").textContent = S.moves;
    el("hud-time").textContent = fmtTime(S.timeLeft);
    el("hud-timer").classList.toggle("warning", S.timeLeft <= 5 && S.running);
  }

  function startLevel(level) {
    level = Math.max(1, level);
    S.level = level;
    S.state = generateLevel(level);
    S.moves = 0;
    S.timeLeft = S.state.time;
    S.anim = null;
    S.selected = null;
    S.particles = [];
    S.drag = null;
    shakeMap.clear();
    resize();
    updateHud();
    hideOverlays();
    S.lastTick = performance.now();
    S.running = true;
    el("btn-prev").disabled = level <= 1;
    save();
  }

  function win() {
    S.running = false;
    sfx.win();
    el("win-stats").textContent =
      `Cleared in ${S.moves} move${S.moves === 1 ? "" : "s"} · ${fmtTime(S.timeLeft)} to spare`;
    showOverlay("overlay-win");
    S.level += 1;
    save();
  }
  function lose(msg) {
    if (!S.running) return;
    S.running = false;
    sfx.bad();
    el("lose-title").textContent = msg;
    showOverlay("overlay-lose");
  }
  function showOverlay(id) { hideOverlays(); el(id).classList.remove("hidden"); }
  function hideOverlays() { document.querySelectorAll(".overlay").forEach((o) => o.classList.add("hidden")); }

  // ---------- Input (free drag) ----------
  function localPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left) * (canvas.width / rect.width),
      y: (ev.clientY - rect.top) * (canvas.height / rect.height),
    };
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!S.running || S.anim) return;
    const p = localPoint(ev);
    const { c, r } = pixelToCell(p.x, p.y);
    const piece = pieceAt(c, r);
    if (piece) {
      const b = bbox(piece.cells);
      S.drag = { piece, grabC: c - b.mc, grabR: r - b.mr, moved: false };
      S.selected = piece;
      canvas.setPointerCapture(ev.pointerId);
    } else {
      S.selected = null;
    }
  });

  canvas.addEventListener("pointermove", (ev) => {
    if (!S.drag || S.anim || !S.running) return;
    const p = localPoint(ev);
    const { c, r } = pixelToCell(p.x, p.y);
    const desC = c - S.drag.grabC, desR = r - S.drag.grabR;
    if (dragToward(S.drag.piece, desC, desR)) S.drag.moved = true;
  });

  function endDrag() {
    if (S.drag && S.drag.moved && S.drag.piece && !S.anim) { S.moves++; updateHud(); sfx.move(); }
    S.drag = null;
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", () => { S.drag = null; });

  window.addEventListener("keydown", (ev) => {
    if (!S.running || !S.selected || S.anim) return;
    const map = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    const d = map[ev.key];
    if (d) { ev.preventDefault(); nudge(S.selected, d[0], d[1]); }
  });

  // ---------- Buttons ----------
  el("btn-play").addEventListener("click", () => startLevel(S.level));
  el("btn-restart").addEventListener("click", () => startLevel(S.level));
  el("btn-retry").addEventListener("click", () => startLevel(S.level));
  el("btn-replay").addEventListener("click", () => startLevel(S.level - 1));
  el("btn-continue").addEventListener("click", () => startLevel(S.level));
  el("btn-next").addEventListener("click", () => startLevel(S.level + 1));
  el("btn-prev").addEventListener("click", () => startLevel(S.level - 1));
  el("btn-help").addEventListener("click", () => { S.running = false; showOverlay("overlay-help"); });
  el("btn-help-close").addEventListener("click", () => startLevel(S.level));
  el("btn-sound").addEventListener("click", () => {
    S.sound = !S.sound;
    el("btn-sound").textContent = S.sound ? "🔊" : "🔇";
    el("btn-sound").classList.toggle("off", !S.sound);
    save();
    if (S.sound) sfx.move();
  });

  // ---------- Boot ----------
  load();
  el("btn-sound").textContent = S.sound ? "🔊" : "🔇";
  el("btn-sound").classList.toggle("off", !S.sound);
  showOverlay("overlay-start");
  requestAnimationFrame(render);
})();
