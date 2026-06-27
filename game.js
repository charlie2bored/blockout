/* Block Out — Color Sort Puzzle
 * A packed box of colored bricks. Drag each brick freely around the board —
 * it slides along walls and other bricks — and shove it out through the wall
 * gate of its own color. Clear the board before time runs out.
 * No lives, no energy timers — infinite, instantly-retryable levels.
 */
(() => {
  "use strict";

  const EPS = 1e-6;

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

  // ---------- Seeded RNG ----------
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Pure rect engine (shared by generator + runtime) ----------
  // ctx = { cols, rows, gates };  rect = (c, r, w, h);  occ = Set("c,r")
  const gateAt = (ctx, side, i, color) =>
    ctx.gates.find((g) => g.side === side && g.index === i && g.color === color);

  function stepOK(ctx, c, r, w, h, dc, dr, occ) {
    const nc = c + dc, nr = r + dr;
    if (nc < 0 || nr < 0 || nc + w > ctx.cols || nr + h > ctx.rows) return false;
    for (let x = nc; x < nc + w; x++)
      for (let y = nr; y < nr + h; y++)
        if (occ.has(x + "," + y)) return false;
    return true;
  }

  function exitOK(ctx, c, r, w, h, color, dc, dr, occ) {
    if (dc === 1) {                       // exit right
      for (let y = r; y < r + h; y++) if (!gateAt(ctx, "right", y, color)) return false;
      for (let y = r; y < r + h; y++) for (let x = c + w; x < ctx.cols; x++) if (occ.has(x + "," + y)) return false;
      return true;
    }
    if (dc === -1) {                      // exit left
      for (let y = r; y < r + h; y++) if (!gateAt(ctx, "left", y, color)) return false;
      for (let y = r; y < r + h; y++) for (let x = c - 1; x >= 0; x--) if (occ.has(x + "," + y)) return false;
      return true;
    }
    if (dr === 1) {                       // exit bottom
      for (let x = c; x < c + w; x++) if (!gateAt(ctx, "bottom", x, color)) return false;
      for (let x = c; x < c + w; x++) for (let y = r + h; y < ctx.rows; y++) if (occ.has(x + "," + y)) return false;
      return true;
    }
    for (let x = c; x < c + w; x++) if (!gateAt(ctx, "top", x, color)) return false;   // exit top
    for (let x = c; x < c + w; x++) for (let y = r - 1; y >= 0; y--) if (occ.has(x + "," + y)) return false;
    return true;
  }

  // Can a single piece, alone among `occ`, reach any matching gate and leave?
  function canEscape(ctx, c, r, w, h, color, occ) {
    const seen = new Set([c + "," + r]);
    const q = [[c, r]];
    while (q.length) {
      const [cc, cr] = q.shift();
      for (const [dc, dr] of DIRS) {
        if (exitOK(ctx, cc, cr, w, h, color, dc, dr, occ)) return true;
        if (stepOK(ctx, cc, cr, w, h, dc, dr, occ)) {
          const k = (cc + dc) + "," + (cr + dr);
          if (!seen.has(k)) { seen.add(k); q.push([cc + dc, cr + dr]); }
        }
      }
    }
    return false;
  }

  // ---------- Level generation (guaranteed solvable, densely packed) ----------
  function generateLevel(level) {
    const rand = rng(0x9e37 + level * 2654435761);
    const size = Math.min(5 + Math.floor((level - 1) / 3), 8);
    const ctx = { cols: size, rows: size, gates: [] };
    const colorCount = Math.min(2 + Math.floor((level - 1) / 2), PALETTE.length);
    const colors = PALETTE.slice(0, colorCount).map((c) => c.key);
    const fillRatio = Math.min(0.55 + level * 0.025, 0.82);
    const fillTarget = Math.floor(size * size * fillRatio);

    // shape pool grows with level (capped to board)
    const shapes = [[1, 1], [2, 1], [1, 2], [2, 1], [1, 2]];
    if (level >= 3) shapes.push([3, 1], [1, 3]);
    if (level >= 5) shapes.push([2, 2]);
    if (level >= 8) shapes.push([3, 2], [2, 3]);
    const fits = shapes.filter(([w, h]) => w <= size - 1 && h <= size - 1);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    const occ = new Set();
    const gateSlots = new Map();          // "side:index" -> color
    const pieces = [];
    let id = 0, filled = 0, attempts = 0;
    const maxAttempts = size * size * 14;

    const occHas = (c, r) => occ.has(c + "," + r);
    const rectFree = (c, r, w, h) => {
      if (c < 0 || r < 0 || c + w > size || r + h > size) return false;
      for (let x = c; x < c + w; x++) for (let y = r; y < r + h; y++) if (occHas(x, y)) return false;
      return true;
    };

    while (filled < fillTarget && attempts++ < maxAttempts) {
      const [w, h] = pick(fits);
      const color = pick(colors);
      // random empty placement
      let c = -1, r = -1;
      for (let t = 0; t < 20; t++) {
        const tc = Math.floor(rand() * (size - w + 1));
        const tr = Math.floor(rand() * (size - h + 1));
        if (rectFree(tc, tr, w, h)) { c = tc; r = tr; break; }
      }
      if (c < 0) continue;

      // exit along the thin axis (fewest gates); ties -> random
      const side = w < h ? (rand() < 0.5 ? "top" : "bottom")
                 : h < w ? (rand() < 0.5 ? "left" : "right")
                 : pick(["top", "bottom", "left", "right"]);
      const span = side === "left" || side === "right"
        ? Array.from({ length: h }, (_, i) => r + i)
        : Array.from({ length: w }, (_, i) => c + i);

      // gates needed for this exit; bail if a slot is taken by another color
      let ok = true;
      const newGates = [];
      for (const idx of span) {
        const slot = side + ":" + idx;
        const existing = gateSlots.get(slot);
        if (existing === undefined) newGates.push({ side, index: idx, color });
        else if (existing !== color) { ok = false; break; }
      }
      if (!ok) continue;

      const tentative = { cols: size, rows: size, gates: ctx.gates.concat(newGates) };
      if (!canEscape(tentative, c, r, w, h, color, occ)) continue;

      // commit
      for (const g of newGates) { gateSlots.set(g.side + ":" + g.index, g.color); ctx.gates.push(g); }
      const piece = { id: id++, color, c, r, w, h };
      for (let x = c; x < c + w; x++) for (let y = r; y < r + h; y++) occ.add(x + "," + y);
      filled += w * h;
      pieces.push(piece);
    }

    const time = Math.round(pieces.length * 5 + filled * 1.2 + 16);
    return { level, cols: size, rows: size, gates: ctx.gates, pieces, time };
  }

  // ---------- Game state ----------
  const canvas = document.getElementById("board");
  const ctx2d = canvas.getContext("2d");

  const S = {
    state: null, level: 1, moves: 0, timeLeft: 0, lastTick: 0, running: false,
    selected: null, particles: [], exits: [],
    drag: null, sound: true,
  };
  const L = { cell: 0, wall: 0, ox: 0, oy: 0 };

  // ---------- Persistence ----------
  const SAVE_KEY = "blockout.save.v3";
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
      o.start(t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.stop(t + dur);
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

  const pixToCellX = (px) => (px - L.ox) / L.cell;
  const pixToCellY = (py) => (py - L.oy) / L.cell;

  // ---------- Engine helpers (runtime) ----------
  function occExcept(id) {
    const s = new Set();
    for (const p of S.state.pieces) {
      if (p.id === id) continue;
      for (let x = p.c; x < p.c + p.w; x++) for (let y = p.r; y < p.r + p.h; y++) s.add(x + "," + y);
    }
    return s;
  }
  function pieceAtCell(c, r) {
    return S.state.pieces.find((p) => c >= p.c && c < p.c + p.w && r >= p.r && r < p.r + p.h) || null;
  }
  const allGates = (side, idxs, color) => idxs.every((i) => gateAt(S.state, side, i, color));

  // ---------- Free-drag movement (pixel space, slides along obstacles) ----------
  function beginDrag(piece, cellX, cellY) {
    S.drag = {
      piece, w: piece.w, h: piece.h,
      fx: piece.c, fy: piece.r,
      offX: piece.c - cellX, offY: piece.r - cellY,
      obst: [...occExcept(piece.id)].map((s) => { const [c, r] = s.split(","); return { c: +c, r: +r }; }),
      moved: false,
    };
    S.selected = piece;
  }

  function rowsSpan(fy, h) { return [Math.floor(fy + EPS), Math.floor(fy + h - EPS)]; }
  const alignedTo = (v, dim, max) => Math.abs(v - Math.round(v)) < 0.18 && Math.round(v) >= 0 && Math.round(v) + dim <= max;
  const rangeArr = (start, n) => Array.from({ length: n }, (_, i) => start + i);

  function moveX(tx) {
    const d = S.drag, { cols } = S.state, w = d.w, h = d.h;
    const [lo, hi] = rowsSpan(d.fy, h);
    if (tx > d.fx) {
      let limit = cols - w;
      for (const o of d.obst) if (o.r >= lo && o.r <= hi && o.c >= d.fx + w - EPS) limit = Math.min(limit, o.c - w);
      if (limit >= cols - w - EPS && alignedTo(d.fy, h, S.state.rows) && allGates("right", rangeArr(Math.round(d.fy), h), d.piece.color)) {
        limit = cols; d.fy = Math.round(d.fy);
      }
      d.fx = Math.min(tx, limit);
    } else if (tx < d.fx) {
      let limit = 0;
      for (const o of d.obst) if (o.r >= lo && o.r <= hi && o.c + 1 <= d.fx + EPS) limit = Math.max(limit, o.c + 1);
      if (limit <= EPS && alignedTo(d.fy, h, S.state.rows) && allGates("left", rangeArr(Math.round(d.fy), h), d.piece.color)) {
        limit = -w; d.fy = Math.round(d.fy);
      }
      d.fx = Math.max(tx, limit);
    }
  }
  function moveY(ty) {
    const d = S.drag, { rows } = S.state, w = d.w, h = d.h;
    const [lo, hi] = rowsSpan(d.fx, w); // cols span reuse
    if (ty > d.fy) {
      let limit = rows - h;
      for (const o of d.obst) if (o.c >= lo && o.c <= hi && o.r >= d.fy + h - EPS) limit = Math.min(limit, o.r - h);
      if (limit >= rows - h - EPS && alignedTo(d.fx, w, S.state.cols) && allGates("bottom", rangeArr(Math.round(d.fx), w), d.piece.color)) {
        limit = rows; d.fx = Math.round(d.fx);
      }
      d.fy = Math.min(ty, limit);
    } else if (ty < d.fy) {
      let limit = 0;
      for (const o of d.obst) if (o.c >= lo && o.c <= hi && o.r + 1 <= d.fy + EPS) limit = Math.max(limit, o.r + 1);
      if (limit <= EPS && alignedTo(d.fx, w, S.state.cols) && allGates("top", rangeArr(Math.round(d.fx), w), d.piece.color)) {
        limit = -h; d.fx = Math.round(d.fx);
      }
      d.fy = Math.max(ty, limit);
    }
  }

  function dragTo(cellX, cellY) {
    const d = S.drag;
    const tx = cellX + d.offX, ty = cellY + d.offY;
    const before = d.fx + "," + d.fy;
    if (Math.abs(tx - d.fx) >= Math.abs(ty - d.fy)) { moveX(tx); moveY(ty); }
    else { moveY(ty); moveX(tx); }
    if (d.fx + "," + d.fy !== before) d.moved = true;
    // exit when shoved past a wall (center crosses out)
    const { cols, rows } = S.state, w = d.w, h = d.h;
    if (d.fx + w / 2 >= cols) return commitExit("right");
    if (d.fx + w / 2 <= 0) return commitExit("left");
    if (d.fy + h / 2 >= rows) return commitExit("bottom");
    if (d.fy + h / 2 <= 0) return commitExit("top");
  }

  function commitExit(dir) {
    const d = S.drag, p = d.piece;
    const cx = L.ox + (d.fx + d.w / 2) * L.cell;
    const cy = L.oy + (d.fy + d.h / 2) * L.cell;
    const dv = { right: [1, 0], left: [-1, 0], bottom: [0, 1], top: [0, -1] }[dir];
    S.exits.push({ x: L.ox + d.fx * L.cell, y: L.oy + d.fy * L.cell, w: d.w * L.cell, h: d.h * L.cell,
      color: p.color, vx: dv[0], vy: dv[1], t: 0 });
    spawnBurst(cx, cy, p.color);
    S.state.pieces = S.state.pieces.filter((x) => x.id !== p.id);
    S.drag = null; S.selected = null;
    S.moves++; updateHud(); sfx.exit();
    if (S.state.pieces.length === 0) win();
  }

  function snapRelease() {
    const d = S.drag; if (!d) return;
    const p = d.piece, { cols, rows } = S.state, w = d.w, h = d.h;
    const obs = new Set(d.obst.map((o) => o.c + "," + o.r));
    const free = (c, r) => {
      if (c < 0 || r < 0 || c + w > cols || r + h > rows) return false;
      for (let x = c; x < c + w; x++) for (let y = r; y < r + h; y++) if (obs.has(x + "," + y)) return false;
      return true;
    };
    let bc = Math.round(d.fx), br = Math.round(d.fy), best = Infinity, fc = p.c, fr = p.r;
    for (let c = 0; c <= cols - w; c++) for (let r = 0; r <= rows - h; r++) {
      if (!free(c, r)) continue;
      const dist = (c - d.fx) ** 2 + (r - d.fy) ** 2;
      if (dist < best) { best = dist; fc = c; fr = r; }
    }
    p.c = fc; p.r = fr;
    if (d.moved) { sfx.move(); S.moves++; updateHud(); }
    S.drag = null;
  }

  // keyboard step / exit for the selected piece
  function nudge(p, dc, dr) {
    if (!S.running || S.drag) return;
    const occ = occExcept(p.id);
    if (exitOK(S.state, p.c, p.r, p.w, p.h, p.color, dc, dr, occ)) {
      const cx = L.ox + (p.c + p.w / 2) * L.cell, cy = L.oy + (p.r + p.h / 2) * L.cell;
      S.exits.push({ x: L.ox + p.c * L.cell, y: L.oy + p.r * L.cell, w: p.w * L.cell, h: p.h * L.cell, color: p.color, vx: dc, vy: dr, t: 0 });
      spawnBurst(cx, cy, p.color);
      S.state.pieces = S.state.pieces.filter((x) => x.id !== p.id);
      if (S.selected === p) S.selected = null;
      S.moves++; updateHud(); sfx.exit();
      if (S.state.pieces.length === 0) win();
    } else if (stepOK(S.state, p.c, p.r, p.w, p.h, dc, dr, occ)) {
      p.c += dc; p.r += dr; S.moves++; updateHud(); sfx.move();
    } else { sfx.bad(); shake(p); }
  }

  // ---------- Effects ----------
  function spawnBurst(x, y, colorKey) {
    const col = colorByKey[colorKey];
    for (let i = 0; i < 18; i++) {
      const ang = (Math.PI * 2 * i) / 18 + Math.random();
      const sp = (1.5 + Math.random() * 2.8) * (L.cell / 60);
      S.particles.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1, color: col.fill, size: (3 + Math.random() * 3) * (L.cell / 60) });
    }
  }
  const shakeMap = new Map();
  function shake(p) { shakeMap.set(p.id, performance.now()); }

  // ---------- Rendering ----------
  function roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx2d.beginPath();
    ctx2d.moveTo(x + r, y);
    ctx2d.arcTo(x + w, y, x + w, y + h, r);
    ctx2d.arcTo(x + w, y + h, x, y + h, r);
    ctx2d.arcTo(x, y + h, x, y, r);
    ctx2d.arcTo(x, y, x + w, y, r);
    ctx2d.closePath();
  }

  function drawWalls() {
    const W = canvas.width, H = canvas.height, t = L.wall;
    ctx2d.fillStyle = "#2a2f4a";
    ctx2d.fillRect(0, 0, W, t); ctx2d.fillRect(0, H - t, W, t);
    ctx2d.fillRect(0, 0, t, H); ctx2d.fillRect(W - t, 0, t, H);
    const depth = t * 0.62, pad = L.cell * 0.1;
    for (const g of S.state.gates) {
      const col = colorByKey[g.color];
      let x, y, w, h;
      if (g.side === "top")    { x = L.ox + g.index * L.cell; y = t - depth; w = L.cell; h = depth; }
      if (g.side === "bottom") { x = L.ox + g.index * L.cell; y = H - t;     w = L.cell; h = depth; }
      if (g.side === "left")   { x = t - depth; y = L.oy + g.index * L.cell; w = depth; h = L.cell; }
      if (g.side === "right")  { x = W - t;     y = L.oy + g.index * L.cell; w = depth; h = L.cell; }
      ctx2d.fillStyle = col.fill;
      if (g.side === "top" || g.side === "bottom") roundRect(x + pad, y, w - pad * 2, h, h * 0.35);
      else roundRect(x, y + pad, w, h - pad * 2, w * 0.35);
      ctx2d.fill();
      ctx2d.fillStyle = "rgba(255,255,255,0.6)";
      ctx2d.save();
      ctx2d.translate(x + w / 2, y + h / 2);
      ctx2d.rotate({ top: Math.PI, bottom: 0, left: Math.PI / 2, right: -Math.PI / 2 }[g.side]);
      const a = L.cell * 0.12;
      ctx2d.beginPath(); ctx2d.moveTo(-a, -a * 0.4); ctx2d.lineTo(a, -a * 0.4); ctx2d.lineTo(0, a * 0.7);
      ctx2d.closePath(); ctx2d.fill();
      ctx2d.restore();
    }
  }

  function drawPlayfield() {
    const { cols, rows } = S.state;
    ctx2d.fillStyle = "rgba(255,255,255,0.03)";
    ctx2d.fillRect(L.ox, L.oy, cols * L.cell, rows * L.cell);
    ctx2d.strokeStyle = "rgba(255,255,255,0.05)";
    ctx2d.lineWidth = Math.max(1, L.cell * 0.02);
    for (let c = 0; c <= cols; c++) { ctx2d.beginPath(); ctx2d.moveTo(L.ox + c * L.cell, L.oy); ctx2d.lineTo(L.ox + c * L.cell, L.oy + rows * L.cell); ctx2d.stroke(); }
    for (let r = 0; r <= rows; r++) { ctx2d.beginPath(); ctx2d.moveTo(L.ox, L.oy + r * L.cell); ctx2d.lineTo(L.ox + cols * L.cell, L.oy + r * L.cell); ctx2d.stroke(); }
  }

  function drawPieceAt(p, ax, ay, lifted) {
    const col = colorByKey[p.color];
    let sx = 0;
    const sh = shakeMap.get(p.id);
    if (sh != null) {
      const e = performance.now() - sh;
      if (e > 260) shakeMap.delete(p.id);
      else sx = Math.sin(e / 22) * (1 - e / 260) * L.cell * 0.08;
    }
    const inset = L.cell * 0.06;
    const x = L.ox + ax * L.cell + inset + sx;
    const y = L.oy + ay * L.cell + inset;
    const w = p.w * L.cell - inset * 2;
    const h = p.h * L.cell - inset * 2;
    const rad = L.cell * 0.22;

    if (lifted) {
      ctx2d.save(); ctx2d.shadowColor = "rgba(0,0,0,0.45)"; ctx2d.shadowBlur = L.cell * 0.4; ctx2d.shadowOffsetY = L.cell * 0.12;
    }
    ctx2d.fillStyle = col.edge;
    roundRect(x, y + h * 0.05, w, h, rad); ctx2d.fill();
    ctx2d.fillStyle = col.fill;
    roundRect(x, y, w, h * 0.95, rad); ctx2d.fill();
    if (lifted) ctx2d.restore();

    // studs
    ctx2d.fillStyle = "rgba(255,255,255,0.16)";
    for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) {
      const cx = L.ox + (ax + i + 0.5) * L.cell + sx;
      const cy = L.oy + (ay + j + 0.42) * L.cell;
      ctx2d.beginPath(); ctx2d.arc(cx, cy, L.cell * 0.15, 0, Math.PI * 2); ctx2d.fill();
    }
    // gloss
    ctx2d.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(x + w * 0.08, y + h * 0.08, w * 0.84, Math.min(h * 0.16, L.cell * 0.18), rad * 0.5); ctx2d.fill();

    if (p === S.selected && !S.drag) {
      ctx2d.strokeStyle = "rgba(255,255,255,0.9)";
      ctx2d.lineWidth = Math.max(2, L.cell * 0.05);
      roundRect(x - 2, y - 2, w + 4, h + 4, rad); ctx2d.stroke();
    }
  }

  function render(now) {
    requestAnimationFrame(render);
    if (!S.state) return;
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    drawPlayfield();
    drawWalls();

    const dragPiece = S.drag ? S.drag.piece : null;
    for (const p of S.state.pieces) {
      if (p === dragPiece) continue;
      drawPieceAt(p, p.c, p.r, false);
    }
    if (S.drag) drawPieceAt(S.drag.piece, S.drag.fx, S.drag.fy, true);

    // exit animations (non-blocking)
    for (let i = S.exits.length - 1; i >= 0; i--) {
      const e = S.exits[i];
      e.t += 0.06;
      if (e.t >= 1) { S.exits.splice(i, 1); continue; }
      const off = e.t * L.cell * 2.2;
      ctx2d.globalAlpha = Math.max(0, 1 - e.t);
      ctx2d.fillStyle = colorByKey[e.color].fill;
      roundRect(e.x + e.vx * off, e.y + e.vy * off, e.w, e.h, L.cell * 0.22);
      ctx2d.fill();
      ctx2d.globalAlpha = 1;
    }

    for (let i = S.particles.length - 1; i >= 0; i--) {
      const p = S.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.12 * (L.cell / 60); p.life -= 0.03;
      if (p.life <= 0) { S.particles.splice(i, 1); continue; }
      ctx2d.globalAlpha = Math.max(0, p.life);
      ctx2d.fillStyle = p.color;
      ctx2d.beginPath(); ctx2d.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx2d.fill();
      ctx2d.globalAlpha = 1;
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
  const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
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
    S.moves = 0; S.timeLeft = S.state.time;
    S.selected = null; S.particles = []; S.exits = []; S.drag = null;
    shakeMap.clear();
    resize(); updateHud(); hideOverlays();
    S.lastTick = performance.now(); S.running = true;
    el("btn-prev").disabled = level <= 1;
    save();
  }

  function win() {
    S.running = false; sfx.win();
    el("win-stats").textContent = `Cleared in ${S.moves} move${S.moves === 1 ? "" : "s"} · ${fmtTime(S.timeLeft)} to spare`;
    showOverlay("overlay-win");
    S.level += 1; save();
  }
  function lose(msg) {
    if (!S.running) return;
    S.running = false; sfx.bad();
    el("lose-title").textContent = msg;
    showOverlay("overlay-lose");
  }
  const showOverlay = (id) => { hideOverlays(); el(id).classList.remove("hidden"); };
  const hideOverlays = () => document.querySelectorAll(".overlay").forEach((o) => o.classList.add("hidden"));

  // ---------- Input ----------
  function localPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    return { x: (ev.clientX - rect.left) * (canvas.width / rect.width), y: (ev.clientY - rect.top) * (canvas.height / rect.height) };
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!S.running) return;
    const p = localPoint(ev);
    const cx = pixToCellX(p.x), cy = pixToCellY(p.y);
    const piece = pieceAtCell(Math.floor(cx), Math.floor(cy));
    if (piece) { beginDrag(piece, cx, cy); canvas.setPointerCapture(ev.pointerId); }
    else S.selected = null;
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!S.drag || !S.running) return;
    const p = localPoint(ev);
    dragTo(pixToCellX(p.x), pixToCellY(p.y));
  });
  canvas.addEventListener("pointerup", () => { if (S.drag) snapRelease(); });
  canvas.addEventListener("pointercancel", () => { if (S.drag) snapRelease(); });

  window.addEventListener("keydown", (ev) => {
    if (!S.running || !S.selected || S.drag) return;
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
    save(); if (S.sound) sfx.move();
  });

  // ---------- Boot ----------
  load();
  el("btn-sound").textContent = S.sound ? "🔊" : "🔇";
  el("btn-sound").classList.toggle("off", !S.sound);
  showOverlay("overlay-start");
  requestAnimationFrame(render);
})();
