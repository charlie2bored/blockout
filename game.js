/* Block Out — Color Sort Puzzle
 * A walled box holds a cluster of colored blocks. Slide each block out
 * through the wall gate of its own color before time runs out.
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

  const SIDES = ["top", "right", "bottom", "left"];
  // inward direction for a block entering from a gate on each side
  const INWARD = {
    top:    { dx: 0,  dy: 1 },
    bottom: { dx: 0,  dy: -1 },
    left:   { dx: 1,  dy: 0 },
    right:  { dx: -1, dy: 0 },
  };

  // ---------- Level generation (guaranteed solvable) ----------
  // We build by reverse-solving: blocks are "inserted" from their gate along a
  // clear path. Removing them in reverse insertion order is always possible.
  function generateLevel(level) {
    const rand = rng(0x9e37 + level * 2654435761);
    const size = Math.min(5 + Math.floor((level - 1) / 3), 8);
    const cols = size, rows = size;
    const colorCount = Math.min(2 + Math.floor((level - 1) / 2), PALETTE.length);
    const colors = PALETTE.slice(0, colorCount).map((c) => c.key);
    const targetBlocks = Math.min(4 + level, Math.floor(cols * rows * 0.55));

    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    // --- Place gates: each used color gets 1-2 gates on unique wall cells. ---
    const gates = [];
    const usedSlots = new Set(); // `${side}:${index}`
    const gateColorsAvailable = [];
    for (const color of colors) {
      const n = 1 + (rand() < 0.4 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        let tries = 0, placed = false;
        while (tries++ < 20 && !placed) {
          const side = pick(SIDES);
          const max = side === "top" || side === "bottom" ? cols : rows;
          const index = Math.floor(rand() * max);
          const slot = `${side}:${index}`;
          if (usedSlots.has(slot)) continue;
          usedSlots.add(slot);
          gates.push({ side, index, color });
          placed = true;
        }
      }
      gateColorsAvailable.push(color);
    }
    if (gates.length === 0) gates.push({ side: "top", index: 0, color: colors[0] });

    // --- Place blocks along clear paths from random gates. ---
    const grid = Array.from({ length: rows }, () => new Array(cols).fill(null));
    const blocks = [];
    let id = 0, attempts = 0;
    while (blocks.length < targetBlocks && attempts++ < targetBlocks * 40) {
      const g = pick(gates);
      const { dx, dy } = INWARD[g.side];
      // starting border-adjacent cell for this gate
      let c, r;
      if (g.side === "top")    { c = g.index; r = 0; }
      if (g.side === "bottom") { c = g.index; r = rows - 1; }
      if (g.side === "left")   { c = 0; r = g.index; }
      if (g.side === "right")  { c = cols - 1; r = g.index; }
      // walk inward over consecutive empty cells
      const candidates = [];
      while (c >= 0 && c < cols && r >= 0 && r < rows && grid[r][c] === null) {
        candidates.push({ c, r });
        c += dx; r += dy;
      }
      if (candidates.length === 0) continue;
      // bias toward deeper cells so the box fills up and ordering matters
      const idx = Math.min(
        candidates.length - 1,
        Math.floor(Math.pow(rand(), 0.6) * candidates.length)
      );
      const cell = candidates[idx];
      const block = { id: id++, c: cell.c, r: cell.r, color: g.color };
      grid[cell.r][cell.c] = block;
      blocks.push(block);
    }

    const time = Math.round(blocks.length * 4.5 + 18);
    return { level, cols, rows, gates, blocks, time };
  }

  // ---------- Game state ----------
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");

  const S = {
    state: null,        // current level data
    level: 1,
    moves: 0,
    timeLeft: 0,
    lastTick: 0,
    running: false,
    anim: null,         // active slide animation
    selected: null,     // block selected via click (keyboard control)
    particles: [],
    drag: null,         // { block, sx, sy }
    sound: true,
  };

  // layout (recomputed each frame from canvas size)
  const L = { cell: 0, wall: 0, ox: 0, oy: 0, dpr: 1 };

  // ---------- Persistence ----------
  const SAVE_KEY = "blockout.save.v1";
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY)) || {};
      S.level = s.level || 1;
      S.sound = s.sound !== false;
    } catch { /* ignore */ }
  }
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ level: S.level, sound: S.sound }));
    } catch { /* ignore */ }
  }

  // ---------- Audio (tiny WebAudio blips) ----------
  let actx = null;
  function beep(freq, dur = 0.08, type = "sine", gain = 0.06) {
    if (!S.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.value = gain;
      o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime;
      o.start(t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.stop(t + dur);
    } catch { /* ignore */ }
  }
  const sfx = {
    move: () => beep(330, 0.05, "triangle", 0.04),
    exit: () => { beep(660, 0.07, "sine", 0.06); setTimeout(() => beep(880, 0.08, "sine", 0.05), 50); },
    bad:  () => beep(150, 0.1, "sawtooth", 0.04),
    win:  () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.12, "sine", 0.06), i * 90)),
  };

  // ---------- Layout ----------
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    L.dpr = dpr;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    if (!S.state) return;
    const cols = S.state.cols;
    // cell sized so the wall thickness is half a cell on every side
    L.cell = canvas.width / (cols + 1);
    L.wall = L.cell * 0.5;
    L.ox = L.wall;
    L.oy = L.wall;
  }
  window.addEventListener("resize", resize);

  function cellTopLeft(c, r) {
    return { x: L.ox + c * L.cell, y: L.oy + r * L.cell };
  }
  function pixelToCell(px, py) {
    const c = Math.floor((px - L.ox) / L.cell);
    const r = Math.floor((py - L.oy) / L.cell);
    return { c, r };
  }

  // ---------- Core block logic ----------
  function blockAt(c, r) {
    if (!S.state) return null;
    return S.state.blocks.find((b) => b.c === c && b.r === r) || null;
  }
  function gateMatch(side, index, color) {
    return S.state.gates.find(
      (g) => g.side === side && g.index === index && g.color === color
    );
  }

  // Compute where a block ends up sliding in (dx,dy). Returns
  // { type:"none" } | { type:"move", c, r } | { type:"exit", c, r, side }
  function computeSlide(block, dx, dy) {
    const { cols, rows } = S.state;
    let c = block.c, r = block.r;
    while (true) {
      const nc = c + dx, nr = r + dy;
      const inside = nc >= 0 && nc < cols && nr >= 0 && nr < rows;
      if (inside) {
        if (blockAt(nc, nr)) break;        // blocked by another block
        c = nc; r = nr;                     // step forward
      } else {
        // reached the border — can we exit through a matching gate?
        const side = dx === 1 ? "right" : dx === -1 ? "left" : dy === 1 ? "bottom" : "top";
        const index = side === "left" || side === "right" ? r : c;
        if (gateMatch(side, index, block.color)) {
          return { type: "exit", c: nc, r: nr, side };
        }
        break;                              // solid wall, stop
      }
    }
    if (c === block.c && r === block.r) return { type: "none" };
    return { type: "move", c, r };
  }

  function attemptMove(block, dx, dy) {
    if (S.anim || !S.running) return;
    const res = computeSlide(block, dx, dy);
    if (res.type === "none") {
      sfx.bad();
      shake(block);
      return;
    }
    S.moves++;
    updateHud();
    const from = cellTopLeft(block.c, block.r);
    const to = cellTopLeft(res.c, res.r);
    S.anim = {
      block, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y,
      start: performance.now(),
      dur: res.type === "exit" ? 220 : Math.max(90, 150 + dist(block.c, block.r, res.c, res.r) * 22),
      exit: res.type === "exit",
      target: res,
    };
    if (res.type === "move") block.c = res.c, block.r = res.r;
    sfx.move();
  }

  function dist(c1, r1, c2, r2) { return Math.abs(c1 - c2) + Math.abs(r1 - r2); }

  function finishAnim() {
    const a = S.anim;
    S.anim = null;
    if (a.exit) {
      spawnBurst(a.toX + L.cell / 2, a.toY + L.cell / 2, a.block.color);
      S.state.blocks = S.state.blocks.filter((b) => b.id !== a.block.id);
      sfx.exit();
      if (S.state.blocks.length === 0) { win(); return; }
    }
    if (S.selected && !S.state.blocks.includes(S.selected)) S.selected = null;
    checkDeadlock();
  }

  function anyMoveAvailable() {
    for (const b of S.state.blocks) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (computeSlide(b, dx, dy).type !== "none") return true;
      }
    }
    return false;
  }
  function checkDeadlock() {
    if (S.state.blocks.length > 0 && !anyMoveAvailable()) {
      // Rare with generated levels, but be graceful about it.
      lose("Stuck — no moves left!");
    }
  }

  // ---------- Effects ----------
  function spawnBurst(x, y, colorKey) {
    const col = colorByKey[colorKey];
    for (let i = 0; i < 14; i++) {
      const ang = (Math.PI * 2 * i) / 14 + Math.random();
      const sp = (1.5 + Math.random() * 2.5) * (L.cell / 60);
      S.particles.push({
        x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        life: 1, color: col.fill, size: (3 + Math.random() * 3) * (L.cell / 60),
      });
    }
  }
  const shakeMap = new Map();
  function shake(block) { shakeMap.set(block.id, performance.now()); }

  // ---------- Rendering ----------
  function roundRect(x, y, w, h, r) {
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
    const { cols, rows } = S.state;
    ctx.fillStyle = "#2a2f4a";
    // four bars
    ctx.fillRect(0, 0, W, t);
    ctx.fillRect(0, H - t, W, t);
    ctx.fillRect(0, 0, t, H);
    ctx.fillRect(W - t, 0, t, H);

    // gates as colored notches flush with the inner edge
    const depth = t * 0.62;
    for (const g of S.state.gates) {
      const col = colorByKey[g.color];
      let x, y, w, h;
      if (g.side === "top")    { x = L.ox + g.index * L.cell; y = t - depth; w = L.cell; h = depth; }
      if (g.side === "bottom") { x = L.ox + g.index * L.cell; y = H - t;     w = L.cell; h = depth; }
      if (g.side === "left")   { x = t - depth; y = L.oy + g.index * L.cell; w = depth; h = L.cell; }
      if (g.side === "right")  { x = W - t;     y = L.oy + g.index * L.cell; w = depth; h = L.cell; }
      const pad = L.cell * 0.1;
      ctx.fillStyle = col.fill;
      if (g.side === "top" || g.side === "bottom") roundRect(x + pad, y, w - pad * 2, h, h * 0.35);
      else roundRect(x, y + pad, w, h - pad * 2, w * 0.35);
      ctx.fill();
      // little arrow hint pointing outward
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.save();
      const cx = x + w / 2, cy = y + h / 2;
      ctx.translate(cx, cy);
      const rot = { top: Math.PI, bottom: 0, left: Math.PI / 2, right: -Math.PI / 2 }[g.side];
      ctx.rotate(rot);
      const a = L.cell * 0.12;
      ctx.beginPath();
      ctx.moveTo(-a, -a * 0.4); ctx.lineTo(a, -a * 0.4); ctx.lineTo(0, a * 0.7);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function drawCellGrid() {
    const { cols, rows } = S.state;
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = Math.max(1, L.cell * 0.02);
    ctx.fillStyle = "rgba(255,255,255,0.02)";
    ctx.fillRect(L.ox, L.oy, cols * L.cell, rows * L.cell);
    for (let c = 0; c <= cols; c++) {
      ctx.beginPath();
      ctx.moveTo(L.ox + c * L.cell, L.oy);
      ctx.lineTo(L.ox + c * L.cell, L.oy + rows * L.cell);
      ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(L.ox, L.oy + r * L.cell);
      ctx.lineTo(L.ox + cols * L.cell, L.oy + r * L.cell);
      ctx.stroke();
    }
  }

  function drawBlock(b, x, y, selected) {
    const col = colorByKey[b.color];
    const inset = L.cell * 0.07;
    let dx = 0, dy = 0;
    const sh = shakeMap.get(b.id);
    if (sh != null) {
      const e = performance.now() - sh;
      if (e > 260) shakeMap.delete(b.id);
      else dx = Math.sin(e / 22) * (1 - e / 260) * L.cell * 0.08;
    }
    const w = L.cell - inset * 2, h = L.cell - inset * 2;
    const px = x + inset + dx, py = y + inset + dy;
    // body
    ctx.fillStyle = col.edge;
    roundRect(px, py + h * 0.06, w, h, L.cell * 0.18); ctx.fill();
    ctx.fillStyle = col.fill;
    roundRect(px, py, w, h * 0.94, L.cell * 0.18); ctx.fill();
    // gloss
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    roundRect(px + w * 0.14, py + h * 0.12, w * 0.72, h * 0.22, L.cell * 0.1); ctx.fill();
    if (selected) {
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = Math.max(2, L.cell * 0.05);
      roundRect(px - 2, py - 2, w + 4, h + 4, L.cell * 0.2); ctx.stroke();
    }
  }

  function render(now) {
    requestAnimationFrame(render);
    if (!S.state) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    drawCellGrid();
    drawWalls();

    // blocks (skip the one being animated; draw it separately)
    const animBlock = S.anim ? S.anim.block : null;
    for (const b of S.state.blocks) {
      if (b === animBlock) continue;
      const { x, y } = cellTopLeft(b.c, b.r);
      drawBlock(b, x, y, b === S.selected);
    }

    // animated block
    if (S.anim) {
      const a = S.anim;
      let t = (now - a.start) / a.dur;
      if (t >= 1) { t = 1; finishAnim(); }
      else {
        const e = 1 - Math.pow(1 - t, 3); // ease-out cubic
        const x = a.fromX + (a.toX - a.fromX) * e;
        const y = a.fromY + (a.toY - a.fromY) * e;
        ctx.save();
        if (a.exit) ctx.globalAlpha = Math.max(0, 1 - Math.max(0, (t - 0.5) * 2));
        drawBlock(a.block, x, y, false);
        ctx.restore();
      }
    }

    // particles
    for (let i = S.particles.length - 1; i >= 0; i--) {
      const p = S.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.12 * (L.cell / 60); p.life -= 0.03;
      if (p.life <= 0) { S.particles.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // timer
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
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  }
  function updateHud() {
    el("hud-level").textContent = S.level;
    el("hud-moves").textContent = S.moves;
    el("hud-time").textContent = fmtTime(S.timeLeft);
    el("hud-timer").classList.toggle("warning", S.timeLeft <= 5 && S.running);
  }

  function startLevel(level) {
    S.level = level;
    S.state = generateLevel(level);
    S.moves = 0;
    S.timeLeft = S.state.time;
    S.anim = null;
    S.selected = null;
    S.particles = [];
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

  function showOverlay(id) {
    hideOverlays();
    el(id).classList.remove("hidden");
  }
  function hideOverlays() {
    document.querySelectorAll(".overlay").forEach((o) => o.classList.add("hidden"));
  }

  // ---------- Input ----------
  function localPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (canvas.width / rect.width);
    const y = (ev.clientY - rect.top) * (canvas.height / rect.height);
    return { x, y };
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!S.running || S.anim) return;
    const p = localPoint(ev);
    const { c, r } = pixelToCell(p.x, p.y);
    const b = blockAt(c, r);
    if (b) {
      S.drag = { block: b, sx: p.x, sy: p.y };
      S.selected = b;
      canvas.setPointerCapture(ev.pointerId);
    } else {
      S.selected = null;
    }
  });

  canvas.addEventListener("pointerup", (ev) => {
    if (!S.drag) return;
    const p = localPoint(ev);
    const dx = p.x - S.drag.sx, dy = p.y - S.drag.sy;
    const block = S.drag.block;
    S.drag = null;
    const threshold = L.cell * 0.22;
    if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return; // a tap = select only
    if (Math.abs(dx) > Math.abs(dy)) attemptMove(block, dx > 0 ? 1 : -1, 0);
    else attemptMove(block, 0, dy > 0 ? 1 : -1);
  });
  canvas.addEventListener("pointercancel", () => { S.drag = null; });

  window.addEventListener("keydown", (ev) => {
    if (!S.running || !S.selected || S.anim) return;
    const map = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    const d = map[ev.key];
    if (d) { ev.preventDefault(); attemptMove(S.selected, d[0], d[1]); }
  });

  // ---------- Buttons ----------
  el("btn-play").addEventListener("click", () => startLevel(S.level));
  el("btn-restart").addEventListener("click", () => startLevel(S.level));
  el("btn-retry").addEventListener("click", () => startLevel(S.level));
  el("btn-replay").addEventListener("click", () => startLevel(S.level - 1));
  el("btn-continue").addEventListener("click", () => startLevel(S.level));
  el("btn-next").addEventListener("click", () => startLevel(S.level + 1));
  el("btn-prev").addEventListener("click", () => startLevel(Math.max(1, S.level - 1)));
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
  // show start screen on the player's furthest level
  showOverlay("overlay-start");
  requestAnimationFrame(render);
})();
