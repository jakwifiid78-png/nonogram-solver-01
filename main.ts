// Nonogram solver: exact line propagation via a per-line automaton DP (forward/backward
// reachable states give every cell's possible values), plus a deterministic depth-first
// search. The search branches on the most evenly split cell of the line with the fewest
// unknown cells, using an exact completion count of that line to order the two values.
// All budgets are counted in search nodes weighted by puzzle size (work), never read from
// the clock, so two runs of the program write identical bytes.
//   node main.ts   with MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR or the /input, /output defaults.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const UNKNOWN = 0, FILLED = 1, EMPTY = -1;
const CAP = 1e12;

// ---- Per-line automaton -----------------------------------------------------
// States: gap i (next block to place is i, 0..k) and run (i, t) (t cells of block i placed).
// trans[s * 2 + v] = next state on an empty (v = 0) or filled (v = 1) cell, -1 when impossible.
function buildAutomaton(blocks) {
  const k = blocks.length;
  const prefix = new Array(k + 1).fill(0);
  for (let i = 0; i < k; i++) prefix[i + 1] = prefix[i] + blocks[i];
  const S = k + 1 + prefix[k];
  const trans = new Int32Array(S * 2);
  for (let i = 0; i <= k; i++) {
    trans[i * 2] = i;
    trans[i * 2 + 1] = i < k ? k + 1 + prefix[i] : -1;
  }
  for (let i = 0; i < k; i++) {
    for (let t = 1; t <= blocks[i]; t++) {
      const s = k + 1 + prefix[i] + (t - 1);
      if (t < blocks[i]) { trans[s * 2] = -1; trans[s * 2 + 1] = k + 1 + prefix[i] + t; }
      else { trans[s * 2] = i + 1; trans[s * 2 + 1] = -1; }
    }
  }
  const accept = [k];
  if (k > 0) accept.push(k + prefix[k]); // run (k-1, b[k-1]) ending flush with the line's end
  return { S, trans, accept };
}

function makeLine(auto, n) {
  return { auto, n, F: new Uint8Array((n + 1) * auto.S), B: new Uint8Array((n + 1) * auto.S) };
}

// Boolean DP over one line under its current cell values; deduces forced cells into vals
// and lists them in `changed`. Returns -1 on contradiction, else 0.
function lineSolve(L, vals, changed) {
  const { S, trans, accept } = L.auto;
  const n = L.n, F = L.F, B = L.B;
  F.fill(0);
  F[0] = 1;
  for (let p = 0; p < n; p++) {
    const v = vals[p], base = p * S, nb = (p + 1) * S;
    for (let s = 0; s < S; s++) {
      if (!F[base + s]) continue;
      if (v !== FILLED) { const t = trans[s * 2]; if (t >= 0) F[nb + t] = 1; }
      if (v !== EMPTY) { const t = trans[s * 2 + 1]; if (t >= 0) F[nb + t] = 1; }
    }
  }
  let ok = false;
  for (const a of accept) if (F[n * S + a]) ok = true;
  if (!ok) return -1;
  B.fill(0);
  for (const a of accept) B[n * S + a] = 1;
  for (let p = n - 1; p >= 0; p--) {
    const v = vals[p], base = p * S, nb = (p + 1) * S;
    for (let s = 0; s < S; s++) {
      if (v !== FILLED) { const t = trans[s * 2]; if (t >= 0 && B[nb + t]) B[base + s] = 1; }
      if (v !== EMPTY) { const t = trans[s * 2 + 1]; if (t >= 0 && B[nb + t]) B[base + s] = 1; }
    }
  }
  changed.length = 0;
  for (let p = 0; p < n; p++) {
    if (vals[p] !== UNKNOWN) continue;
    const base = p * S, nb = (p + 1) * S;
    let canE = false, canF = false;
    for (let s = 0; s < S; s++) {
      if (!F[base + s]) continue;
      const te = trans[s * 2]; if (te >= 0 && B[nb + te]) canE = true;
      const tf = trans[s * 2 + 1]; if (tf >= 0 && B[nb + tf]) canF = true;
      if (canE && canF) break;
    }
    if (!canE && !canF) return -1;
    if (canF && !canE) { vals[p] = FILLED; changed.push(p); }
    else if (canE && !canF) { vals[p] = EMPTY; changed.push(p); }
  }
  return 0;
}

// Exact completion count of one line (capped) and, per cell, how many completions fill it.
function lineCount(auto, vals, n) {
  const { S, trans, accept } = auto;
  const FC = new Float64Array((n + 1) * S), BC = new Float64Array((n + 1) * S);
  FC[0] = 1;
  for (let p = 0; p < n; p++) {
    const v = vals[p], base = p * S, nb = (p + 1) * S;
    for (let s = 0; s < S; s++) {
      const c = FC[base + s];
      if (c === 0) continue;
      if (v !== FILLED) { const t = trans[s * 2]; if (t >= 0) FC[nb + t] = Math.min(CAP, FC[nb + t] + c); }
      if (v !== EMPTY) { const t = trans[s * 2 + 1]; if (t >= 0) FC[nb + t] = Math.min(CAP, FC[nb + t] + c); }
    }
  }
  let total = 0;
  for (const a of accept) total += FC[n * S + a];
  if (total === 0) return null;
  for (const a of accept) BC[n * S + a] = 1;
  for (let p = n - 1; p >= 0; p--) {
    const v = vals[p], base = p * S, nb = (p + 1) * S;
    for (let s = 0; s < S; s++) {
      if (v !== FILLED) { const t = trans[s * 2]; if (t >= 0 && BC[nb + t] > 0) BC[base + s] = Math.min(CAP, BC[base + s] + BC[nb + t]); }
      if (v !== EMPTY) { const t = trans[s * 2 + 1]; if (t >= 0 && BC[nb + t] > 0) BC[base + s] = Math.min(CAP, BC[base + s] + BC[nb + t]); }
    }
  }
  const fill = new Float64Array(n);
  for (let p = 0; p < n; p++) {
    const base = p * S, nb = (p + 1) * S;
    let f = 0;
    for (let s = 0; s < S; s++) {
      if (FC[base + s] === 0) continue;
      const t = trans[s * 2 + 1];
      if (t >= 0) f += FC[base + s] * BC[nb + t];
    }
    fill[p] = Math.min(CAP, f);
  }
  return { total: Math.min(CAP, total), fill };
}

// ---- Puzzle -----------------------------------------------------------------
function makeCtx(W, H, rowClues, colClues, nodeCap) {
  return {
    W, H, rowClues, colClues,
    rowLines: rowClues.map((c) => makeLine(buildAutomaton(c), W)),
    colLines: colClues.map((c) => makeLine(buildAutomaton(c), H)),
    nodes: 0, nodeCap,
  };
}

// Line propagation to a fixed point, starting from the seed lines (ids 0..H-1 are rows,
// H..H+W-1 are columns). Returns false on contradiction.
function propagate(cells, ctx, seeds) {
  const { W, H, rowLines, colLines } = ctx;
  const inQ = new Uint8Array(H + W);
  const queue = [];
  for (const s of seeds) if (!inQ[s]) { queue.push(s); inQ[s] = 1; }
  const vals = new Int8Array(Math.max(W, H));
  const changed = [];
  let head = 0;
  while (head < queue.length) {
    const li = queue[head++];
    inQ[li] = 0;
    const isRow = li < H;
    const L = isRow ? rowLines[li] : colLines[li - H];
    const n = L.n;
    for (let p = 0; p < n; p++) vals[p] = isRow ? cells[li * W + p] : cells[p * W + (li - H)];
    if (lineSolve(L, vals, changed) < 0) return false;
    for (const p of changed) {
      if (isRow) cells[li * W + p] = vals[p]; else cells[p * W + (li - H)] = vals[p];
      const cross = isRow ? H + p : p;
      if (!inQ[cross]) { queue.push(cross); inQ[cross] = 1; }
    }
  }
  return true;
}

function gridSatisfies(cells, ctx) {
  const { W, H, rowClues, colClues } = ctx;
  const check = (get, n, clue) => {
    const runs = [];
    let run = 0;
    for (let p = 0; p < n; p++) {
      if (get(p) === FILLED) run++;
      else if (run > 0) { runs.push(run); run = 0; }
    }
    if (run > 0) runs.push(run);
    if (runs.length !== clue.length) return false;
    for (let i = 0; i < runs.length; i++) if (runs[i] !== clue[i]) return false;
    return true;
  };
  for (let r = 0; r < H; r++) if (!check((p) => cells[r * W + p], W, rowClues[r])) return false;
  for (let c = 0; c < W; c++) if (!check((p) => cells[p * W + c], H, colClues[c])) return false;
  return true;
}

// Depth-first search: propagate, then branch on the most evenly split unknown cell of the
// line with the fewest unknown cells (majority value first, from the exact completion count).
function search(cells, ctx, seeds) {
  if (ctx.nodes > ctx.nodeCap) return null;
  ctx.nodes++;
  const work = Int8Array.from(cells);
  if (!propagate(work, ctx, seeds)) return null;
  const { W, H, rowLines, colLines } = ctx;
  let bestLi = -1, bestUnk = Infinity;
  for (let li = 0; li < H + W; li++) {
    const isRow = li < H, n = isRow ? W : H;
    let unk = 0;
    for (let p = 0; p < n; p++) if ((isRow ? work[li * W + p] : work[p * W + (li - H)]) === UNKNOWN) unk++;
    if (unk > 0 && unk < bestUnk) { bestUnk = unk; bestLi = li; }
  }
  if (bestLi < 0) return gridSatisfies(work, ctx) ? work : null;
  const isRow = bestLi < H;
  const L = isRow ? rowLines[bestLi] : colLines[bestLi - H];
  const n = L.n;
  const vals = new Int8Array(n);
  for (let p = 0; p < n; p++) vals[p] = isRow ? work[bestLi * W + p] : work[p * W + (bestLi - H)];
  const cnt = lineCount(L.auto, vals, n);
  if (!cnt) return null;
  let cellP = -1, cellFrac = 0, bestSplit = Infinity;
  for (let p = 0; p < n; p++) {
    if (vals[p] !== UNKNOWN) continue;
    const frac = cnt.fill[p] / cnt.total;
    const split = Math.abs(frac - 0.5);
    if (split < bestSplit) { bestSplit = split; cellP = p; cellFrac = frac; }
  }
  if (cellP < 0) return null;
  const gi = isRow ? bestLi * W + cellP : cellP * W + (bestLi - H);
  const r = isRow ? bestLi : cellP, c = isRow ? cellP : bestLi - H;
  const firstVal = cellFrac >= 0.5 ? FILLED : EMPTY;
  for (const v of [firstVal, -firstVal]) {
    const next = Int8Array.from(work);
    next[gi] = v;
    const solved = search(next, ctx, [r, H + c]);
    if (solved) return solved;
    if (ctx.nodes > ctx.nodeCap) return null;
  }
  return null;
}

// Work budgets: one node costs roughly (W + H) units of work. A per-puzzle cap and a
// whole-set cap keep the total run far inside the wall on any draw, deterministically.
const PER_PUZZLE_UNITS = 70000;
const TOTAL_UNITS = 300000;
let unitsLeft = TOTAL_UNITS;

function solvePuzzle(W, H, rowClues, colClues) {
  const perNode = W + H;
  const nodeCap = Math.max(0, Math.min(Math.floor(PER_PUZZLE_UNITS / perNode), Math.floor(unitsLeft / perNode)));
  const ctx = makeCtx(W, H, rowClues, colClues, nodeCap);
  const all = [];
  for (let i = 0; i < H + W; i++) all.push(i);
  const solved = search(new Int8Array(W * H), ctx, all);
  unitsLeft -= ctx.nodes * perNode;
  if (solved) return solved;
  // Budget spent: answer with the propagated grid so the instance is still answered in format.
  const partial = new Int8Array(W * H);
  propagate(partial, ctx, all);
  for (let i = 0; i < partial.length; i++) if (partial[i] === UNKNOWN) partial[i] = EMPTY;
  return partial;
}

// ---- Main -------------------------------------------------------------------
for (const id of readdirSync(IN).sort()) {
  const text = readFileSync(join(IN, id, 'puzzle.txt'), 'utf8');
  const lines = text.split('\n').filter((s) => s.length > 0);
  const [W, H] = lines[0].split(' ').map(Number);
  const clue = (s) => (s.trim() === '0' ? [] : s.trim().split(' ').map(Number));
  const rowClues = [], colClues = [];
  for (let r = 0; r < H; r++) rowClues.push(clue(lines[1 + r]));
  for (let c = 0; c < W; c++) colClues.push(clue(lines[1 + H + c]));
  const cells = solvePuzzle(W, H, rowClues, colClues);
  const out = [];
  for (let r = 0; r < H; r++) {
    let row = '';
    for (let c = 0; c < W; c++) row += cells[r * W + c] === FILLED ? '#' : '.';
    out.push(row);
  }
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), out.join('\n') + '\n');
}
