# Block Out — Color Sort Puzzle (web clone)

A free, browser-based clone of *Block Out! — Color Sort Puzzle*.

A walled box is packed with colored blocks. The walls have colored **gates**.
Slide each block out through the gate of its **own color** before the timer runs
out. Blocks slide in a straight line until a wall or another block stops them, so
the order you clear them in matters.

### The whole point of this version 😄
**No lives. No energy. No 30-minute waits.** Run out of time? Hit *Retry Now* and
you're playing again instantly. Levels are generated endlessly and always
solvable, so you can play as long as you want.

## How to play
- **Drag or swipe** a block up / down / left / right to slide it.
- Land a block on a matching-colored gate and it pops out.
- Clear every block to finish the level.
- Desktop bonus: click a block, then use the **arrow keys**.

## Run it
No build step, no dependencies. Just open `index.html` in a browser, or serve the
folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

## Files
- `index.html` — markup, HUD, and overlays
- `styles.css` — styling
- `game.js` — game logic, level generation, rendering (vanilla JS + canvas)

## How levels are generated
Levels are built by *reverse-solving*: blocks are inserted from a gate along a
clear path, so removing them in reverse order is always possible. Grid size,
color count, block count, and timer all scale with the level number. Progress and
your sound preference are saved in `localStorage`.
