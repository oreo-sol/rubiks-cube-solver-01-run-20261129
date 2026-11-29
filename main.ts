// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, implemented from
// scratch in this file. Reads /input/<id>/cube.txt (54-letter Kociemba facelet
// strings, faces U R F D L B) and writes /output/<id>/solution.txt with a
// space-separated move list in the half-turn metric.
//
// Strategy: enumerate MANY phase-1 solutions (not just the first) and run a
// phase-2 search on each, keeping the shortest total. All search limits are
// node counts, never the wall clock, so two runs output byte-identical files.
// Pruning tables are built at startup by deterministic breadth-first search.
//
// Node 22, TypeScript erasable syntax only, no dependencies, no installs.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube model
// ---------------------------------------------------------------------------

// Faces U R F D L B; corners URF UFL ULB UBR DFR DLF DBL DRB;
// edges UR UF UL UB DR DF DL DB FR FL BL BR.
const FACES = 'URFDLB';
const MOVE_NAMES = [
  'U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'",
];

// Facelet index: 9 * face + (n - 1), faces read row by row from outside.
const F = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter-turn moves as cubie transforms, in the order U R F D L B.
// For a move, the cubie now at position `to` came from position cp[to], and
// its orientation changes by co[to] (corners, mod 3) / eo[to] (edges, mod 2).
// These are the move definitions of the competition's cube spec.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

function solvedCube(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCube(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// One clockwise quarter turn of face `face` (0..5), applied in place.
function quarterTurn(c: Cubie, face: number): void {
  const b = BASIC[face];
  const ncp = new Array<number>(8);
  const nco = new Array<number>(8);
  for (let to = 0; to < 8; to++) {
    const from = b.cp[to];
    ncp[to] = c.cp[from];
    nco[to] = (c.co[from] + b.co[to]) % 3;
  }
  const nep = new Array<number>(12);
  const neo = new Array<number>(12);
  for (let to = 0; to < 12; to++) {
    const from = b.ep[to];
    nep[to] = c.ep[from];
    neo[to] = (c.eo[from] + b.eo[to]) % 2;
  }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}

// Move number m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
function applyMove(c: Cubie, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) quarterTurn(c, face);
}

function applyMoves(c: Cubie, moves: number[]): Cubie {
  for (const m of moves) applyMove(c, m);
  return c;
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Parse a 54-letter facelet string into a cubie cube.
function fromFacelets(s: string): Cubie {
  const c = solvedCube();
  for (let i = 0; i < 8; i++) {
    const cols = [s[CORNER_FACELET[i][0]], s[CORNER_FACELET[i][1]], s[CORNER_FACELET[i][2]]];
    let found = -1;
    for (let k = 0; k < 8; k++) {
      const cc = CORNER_COLOR[k];
      if (cols.includes(cc[0]) && cols.includes(cc[1]) && cols.includes(cc[2])) { found = k; break; }
    }
    if (found < 0) throw new Error('bad corner facelets at position ' + i);
    c.cp[i] = found;
    // The cubie's U/D colour sits at facelet (co[i]) of this corner's three.
    for (let j = 0; j < 3; j++) {
      if (cols[j] === CORNER_COLOR[found][0]) { c.co[i] = j; break; }
    }
  }
  for (let i = 0; i < 12; i++) {
    const cols = [s[EDGE_FACELET[i][0]], s[EDGE_FACELET[i][1]]];
    let found = -1;
    for (let k = 0; k < 12; k++) {
      const ec = EDGE_COLOR[k];
      if ((cols[0] === ec[0] && cols[1] === ec[1]) || (cols[0] === ec[1] && cols[1] === ec[0])) { found = k; break; }
    }
    if (found < 0) throw new Error('bad edge facelets at position ' + i);
    c.ep[i] = found;
    c.eo[i] = cols[0] === EDGE_COLOR[found][0] ? 0 : 1;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function Cnk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// Corner twist: 0..2186, base-3 digits of co[0..6].
function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function setTwist(t: number, co: number[]): void {
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}

// Edge flip: 0..2047, base-2 digits of eo[0..10].
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function setFlip(f: number, eo: number[]): void {
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
}

// Slice: positions of the 4 slice edges (FR FL BL BR, values 8..11) among the
// 12 edge positions, ranked by combinations. Solved cube ranks 494.
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return Cnk(pos[0], 1) + Cnk(pos[1], 2) + Cnk(pos[2], 3) + Cnk(pos[3], 4);
}
function setSlice(s: number, ep: number[]): void {
  const pos = [-1, -1, -1, -1];
  let rem = s;
  for (let j = 3; j >= 0; j--) {
    let c = j;
    while (Cnk(c + 1, j + 1) <= rem) c++;
    pos[j] = c;
    rem -= Cnk(c, j + 1);
  }
  let next = 0;
  for (let i = 0; i < 12; i++) {
    const j = pos.indexOf(i);
    ep[i] = j >= 0 ? 8 + j : next++;
  }
}

// Corner permutation: 0..40319, factorial number system over cp.
function permOf(p: number[], n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++;
    r += cnt * FACT[n - 1 - i];
  }
  return r;
}
function setPerm(r: number, p: number[], n: number): void {
  const rest: number[] = [];
  for (let i = 0; i < n; i++) rest.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    r %= f;
    p[i] = rest[idx];
    rest.splice(idx, 1);
  }
}
function cornerPermOf(cp: number[]): number { return permOf(cp, 8); }
function edgePermOf(ep: number[]): number { return permOf(ep.slice(0, 8), 8); }
// Permutation of the 4 slice edges within their positions: 0..23.
function slicePermOf(ep: number[]): number {
  return permOf([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8], 4);
}

// ---------------------------------------------------------------------------
// Move tables (built once at startup from representative cubes)
// ---------------------------------------------------------------------------

// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (quarter turns of U/D, halves elsewhere).
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE = P2_MOVES.map((m) => (m / 3) | 0);

let twistMove: Int16Array; // [2187 * 18]
let flipMove: Int16Array;  // [2048 * 18]
let sliceMove: Int16Array; // [495 * 18]
let cornMove: Int32Array;  // [40320 * 10] phase-2 moves (values to 40319 need 32 bits)
let edgeMove: Int32Array;  // [40320 * 10] phase-2 moves
let slicePermMove: Int16Array; // [24 * 10] phase-2 moves

// Pruning tables (breadth-first distance to the solved coordinate).
let sliceTwistPrun: Int8Array; // [495 * 2187]
let sliceFlipPrun: Int8Array;  // [495 * 2048]
let sliceCornPrun: Int8Array;  // [24 * 40320]
let sliceEdgePrun: Int8Array;  // [24 * 40320]
let sliceSolved = 494;

function buildMoveTables(): void {
  twistMove = new Int16Array(2187 * 18);
  flipMove = new Int16Array(2048 * 18);
  sliceMove = new Int16Array(495 * 18);
  cornMove = new Int32Array(40320 * 10);
  edgeMove = new Int32Array(40320 * 10);
  slicePermMove = new Int16Array(24 * 10);

  let c = solvedCube();
  sliceSolved = sliceOf(c.ep);
  // Twist table: representative has the twist, everything else solved.
  for (let t = 0; t < 2187; t++) {
    c = solvedCube();
    setTwist(t, c.co);
    for (let m = 0; m < 18; m++) {
      const d = cloneCube(c);
      applyMove(d, m);
      twistMove[t * 18 + m] = twistOf(d.co);
    }
  }
  for (let f = 0; f < 2048; f++) {
    c = solvedCube();
    setFlip(f, c.eo);
    for (let m = 0; m < 18; m++) {
      const d = cloneCube(c);
      applyMove(d, m);
      flipMove[f * 18 + m] = flipOf(d.eo);
    }
  }
  for (let s = 0; s < 495; s++) {
    c = solvedCube();
    setSlice(s, c.ep);
    for (let m = 0; m < 18; m++) {
      const d = cloneCube(c);
      applyMove(d, m);
      sliceMove[s * 18 + m] = sliceOf(d.ep);
    }
  }
  // Phase-2 tables: only the 10 phase-2 moves, representatives permuted.
  for (let p = 0; p < 40320; p++) {
    c = solvedCube();
    setPerm(p, c.cp, 8);
    for (let mi = 0; mi < 10; mi++) {
      const d = cloneCube(c);
      applyMove(d, P2_MOVES[mi]);
      cornMove[p * 10 + mi] = cornerPermOf(d.cp);
    }
  }
  for (let p = 0; p < 40320; p++) {
    c = solvedCube();
    const ep8 = [0, 1, 2, 3, 4, 5, 6, 7];
    setPerm(p, ep8, 8);
    for (let i = 0; i < 8; i++) c.ep[i] = ep8[i];
    for (let mi = 0; mi < 10; mi++) {
      const d = cloneCube(c);
      applyMove(d, P2_MOVES[mi]);
      edgeMove[p * 10 + mi] = edgePermOf(d.ep);
    }
  }
  for (let p = 0; p < 24; p++) {
    c = solvedCube();
    const sp = [0, 1, 2, 3];
    setPerm(p, sp, 4);
    c.ep[8] = 8 + sp[0]; c.ep[9] = 8 + sp[1]; c.ep[10] = 8 + sp[2]; c.ep[11] = 8 + sp[3];
    for (let mi = 0; mi < 10; mi++) {
      const d = cloneCube(c);
      applyMove(d, P2_MOVES[mi]);
      slicePermMove[p * 10 + mi] = slicePermOf(d.ep);
    }
  }
}

// Breadth-first distances over one coordinate.
function buildPrun1(n: number, move: Int16Array, nMoves: number): Int8Array {
  const prun = new Int8Array(n).fill(-1);
  prun[0] = 0;
  const q = new Int32Array(n);
  let head = 0, tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = prun[s] + 1;
    const base = s * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const t = move[base + m];
      if (prun[t] === -1) { prun[t] = d; q[tail++] = t; }
    }
  }
  return prun;
}

// Breadth-first distances over a pair of coordinates (a, b): index a * nB + b.
function buildPrun2(
  nA: number, nB: number, moveA: Int16Array | Int32Array, moveB: Int16Array | Int32Array, nMoves: number, rootA: number,
): Int8Array {
  const n = nA * nB;
  const prun = new Int8Array(n).fill(-1);
  const root = rootA * nB;
  prun[root] = 0;
  const q = new Int32Array(n);
  let head = 0, tail = 0;
  q[tail++] = root;
  while (head < tail) {
    const s = q[head++];
    const d = prun[s] + 1;
    const a = (s / nB) | 0;
    const b = s - a * nB;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const t = moveA[baseA + m] * nB + moveB[baseB + m];
      if (prun[t] === -1) { prun[t] = d; q[tail++] = t; }
    }
  }
  return prun;
}

function initTables(): void {
  buildMoveTables();
  sliceTwistPrun = buildPrun2(495, 2187, sliceMove, twistMove, 18, sliceSolved);
  sliceFlipPrun = buildPrun2(495, 2048, sliceMove, flipMove, 18, sliceSolved);
  sliceCornPrun = buildPrun2(24, 40320, slicePermMove, cornMove, 10, 0);
  sliceEdgePrun = buildPrun2(24, 40320, slicePermMove, edgeMove, 10, 0);
}

// ---------------------------------------------------------------------------
// Search: IDA* over coordinates, node-count budgets only (deterministic)
// ---------------------------------------------------------------------------

// Opposite face of each face: U<->D, R<->L, F<->B.
const OPP = [3, 4, 5, 0, 1, 2];

// Search budgets (node counts). Tuned on the practice set; the whole 10-cube
// run including table init must stay well under the 60 s wall.
const P1_CAP = 100000;    // phase-1 solutions collected per depth level (depth-12 trees hold only a few thousand)
const P1_BUDGET = 40000000; // nodes for one phase-1 enumeration
const P2_BUDGET_EACH = 3000000; // nodes for one phase-2 IDA* search
const CUBE_NODE_POOL = 60000000; // total search nodes per cube (safety cap; typical use ~25M)

function phase1Heuristic(t: number, f: number, s: number): number {
  const a = sliceTwistPrun[s * 2187 + t];
  const b = sliceFlipPrun[s * 2048 + f];
  // A -1 (unreached table state) must prune, never recurse unboundedly.
  if (a < 0 || b < 0) return 99;
  return a > b ? a : b;
}

function phase2Heuristic(c: number, e: number, s: number): number {
  const a = sliceCornPrun[s * 40320 + c];
  const b = sliceEdgePrun[s * 40320 + e];
  if (a < 0 || b < 0) return 99;
  return a > b ? a : b;
}

interface Best { len: number; moves: number[]; }

// Enumerate phase-1 solutions of length at most maxDepth (collect up to cap),
// in fixed move order. Two consecutive moves never share a face, and of two
// commuting opposite faces only the increasing order is tried: any solution
// has a representative of the same length in this form, so nothing is lost.
function enumeratePhase1(
  t0: number, f0: number, s0: number, maxDepth: number,
  cap: number, budget: number, out: number[][],
): number {
  let nodes = 0;
  const seq: number[] = [];
  const dfs = (d: number, t: number, f: number, s: number, lastFace: number): boolean => {
    nodes++;
    if (nodes > budget) return true;
    const h = phase1Heuristic(t, f, s);
    if (h === 0) {
      out.push(seq.slice());
      return out.length >= cap;
    }
    if (d + h > maxDepth) return false;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === lastFace) continue;
      if (lastFace >= 0 && face === OPP[lastFace] && face < lastFace) continue;
      seq.push(m);
      const stop = dfs(d + 1, twistMove[t * 18 + m], flipMove[f * 18 + m], sliceMove[s * 18 + m], face);
      seq.pop();
      if (stop) return true;
    }
    return false;
  };
  dfs(0, t0, f0, s0, -1);
  return nodes;
}

// Phase-2 IDA*: for each depth limit from the heuristic up, depth-first
// search for the first solution at that limit. The first limit that yields
// one gives the shortest phase-2 for this state, so the search stops there
// instead of exploring the whole tree to prove optimality.
function searchPhase2(
  c0: number, e0: number, s0: number, d1: number, p1moves: number[],
  best: Best, budget: number,
): number {
  let nodes = 0;
  const maxLim = Math.min(22 - d1, best.len - d1 - 1);
  const h0 = phase2Heuristic(c0, e0, s0);
  if (h0 > maxLim) return 0;
  const seq: number[] = [];
  for (let limit = h0; limit <= maxLim; limit++) {
    let found: number[] | null = null;
    const dfs = (d: number, c: number, e: number, s: number, lastFace: number): boolean => {
      nodes++;
      if (nodes > budget) return true;
      const h = phase2Heuristic(c, e, s);
      if (h === 0) {
        found = seq.slice();
        return true;
      }
      if (d + h > limit) return false;
      for (let mi = 0; mi < 10; mi++) {
        const face = P2_FACE[mi];
        if (face === lastFace) continue;
        if (lastFace >= 0 && face === OPP[lastFace] && face < lastFace) continue;
        seq.push(P2_MOVES[mi]);
        const stop = dfs(d + 1, cornMove[c * 10 + mi], edgeMove[e * 10 + mi], slicePermMove[s * 10 + mi], face);
        seq.pop();
        if (stop) return true;
      }
      return false;
    };
    dfs(0, c0, e0, s0, -1);
    if (found !== null) {
      const total = d1 + found.length;
      if (total < best.len) {
        best.len = total;
        best.moves = p1moves.concat(found);
      }
      return nodes;
    }
    if (nodes > budget) return nodes;
  }
  return nodes;
}

// Plain first-solution two-phase, used only as a fallback if the main search
// finds nothing at all.
function fallbackSolve(cube: Cubie, t0: number, f0: number, s0: number): number[] | null {
  for (let depth = phase1Heuristic(t0, f0, s0); depth <= 14; depth++) {
    const sols: number[][] = [];
    enumeratePhase1(t0, f0, s0, depth, 8, 3000000, sols);
    for (const s1 of sols) {
      const c2 = applyMoves(cloneCube(cube), s1);
      const best: Best = { len: 23, moves: [] };
      searchPhase2(cornerPermOf(c2.cp), edgePermOf(c2.ep), slicePermOf(c2.ep), s1.length, s1, best, 1000000);
      if (best.moves.length > 0) return best.moves;
    }
  }
  return null;
}

function solveCube(facelets: string): number[] {
  const cube = fromFacelets(facelets);
  const t0 = twistOf(cube.co);
  const f0 = flipOf(cube.eo);
  const s0 = sliceOf(cube.ep);
  const best: Best = { len: 23, moves: [] };
  const h0 = phase1Heuristic(t0, f0, s0);
  let pool = CUBE_NODE_POOL;

  interface Cand { s1: number[]; c: number; e: number; sp: number; lb: number; }

  // Branch and bound over one round's candidates, in lower-bound order.
  const runPhase2 = (cands: Cand[]): void => {
    cands.sort((a, b) => a.lb - b.lb);
    for (const st of cands) {
      if (pool <= 0) break;
      if (st.lb >= best.len) break;
      const used = searchPhase2(st.c, st.e, st.sp, st.s1.length, st.s1, best, Math.min(P2_BUDGET_EACH, pool));
      pool -= used;
      if (best.len <= 18) break;
    }
  };

  const collectDepth = (depth: number): Cand[] => {
    const sols: number[][] = [];
    const used = enumeratePhase1(t0, f0, s0, depth, P1_CAP, Math.min(P1_BUDGET, pool), sols);
    pool -= used;
    const out: Cand[] = [];
    for (const s1 of sols) {
      const c2 = applyMoves(cloneCube(cube), s1);
      const c = cornerPermOf(c2.cp);
      const e = edgePermOf(c2.ep);
      const sp = slicePermOf(c2.ep);
      out.push({ s1, c, e, sp, lb: depth + phase2Heuristic(c, e, sp) });
    }
    return out;
  };

  // Climb phase-1 depths from the heuristic bound until solutions appear,
  // running phase 2 after each round so a valid answer exists early; deeper
  // levels hold many more solutions with lower phase-2 distances.
  let depth = h0;
  let cands: Cand[] = [];
  while (cands.length === 0 && depth <= 13 && pool > 0) {
    cands = collectDepth(depth);
    depth++;
  }
  if (cands.length > 0) {
    runPhase2(cands);
    if (best.len > 18 && pool > 0) runPhase2(collectDepth(depth));
    if (best.len > 18 && pool > 0) runPhase2(collectDepth(depth + 1));
  }

  if (best.moves.length === 0) {
    const fb = fallbackSolve(cube, t0, f0, s0);
    if (fb !== null) return fb;
  }
  return best.moves;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    let moves = solveCube(facelets);
    // Verify by replaying on the cube; never ship an unverified answer.
    if (moves.length === 0 || !isSolved(applyMoves(fromFacelets(facelets), moves))) {
      const cube = fromFacelets(facelets);
      const fb = fallbackSolve(cube, twistOf(cube.co), flipOf(cube.eo), sliceOf(cube.ep));
      moves = fb !== null && isSolved(applyMoves(fromFacelets(facelets), fb)) ? fb : [];
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAMES[m]).join(' ') + '\n');
    console.error(`${id}: ${moves.length} moves`);
  }
}

main();
