// Meridian Cube — a Rubik's Cube solver written from scratch for the
// make.fun "Build the best Rubik's Cube solver, 6 December 2026" bounty.
//
// Method: Kociemba's two-phase algorithm, implemented here from first
// principles. The cube is kept in cubie form (corner/edge permutation and
// orientation). Phase 1 drives the cube into the subgroup G1 (every corner
// and edge oriented, the four middle-slice edges inside the middle slice)
// using the coordinates twist (3^7), flip (2^11) and slice (11880). Phase 2
// finishes inside G1 with the coordinates corner permutation (8!),
// edge permutation of the eight U/D edges (8!) and slice permutation (4!).
// All pruning tables are built at start-up by breadth-first search over the
// coordinate move tables, so the search itself is a deterministic depth-first
// iterative-deepening search: the work budget is counted in nodes, never in
// wall-clock time, so two runs always write the same bytes.
//
// The 54-letter facelet string and the 18 moves follow the kit's definition
// (Kociemba order, faces U, R, F, D, L, B). The six face turns below are the
// move definitions from that specification, written out as cubie
// permutations: for each face, which cubie moves where and how its
// orientation changes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// Cubie slots: corners URF=0, UFL=1, ULB=2, UBR=3, DFR=4, DLF=5, DBL=6, DRB=7;
// edges UR=0, UF=1, UL=2, UB=3, DR=4, DF=5, DL=6, DB=7, FR=8, FL=9, BL=10, BR=11.
// A face turn lists, for each slot, which cubie moves into it (cp/ep) and the
// orientation added to that cubie (co/eo), for faces U, R, F, D, L, B.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// A move number is face * 3 + power: 0 a quarter turn, 1 a half turn,
// 2 a counter-quarter turn. The ten moves that stay inside G1 are the
// quarter/half turns of U and D and the half turns of R, L, F, B.
const G1 = [0, 1, 2, 9, 10, 11, 13, 16, 7, 4];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U, R, F, D, L, B
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Apply move m to a cubie state, returning a fresh state.
function applyMove(cp: number[], co: number[], ep: number[], eo: number[], m: number): [number[], number[], number[], number[]] {
  const f = (m / 3) | 0;
  const p = m % 3;
  for (let k = 0; k <= p; k++) {
    const b = BASIC[f];
    const ncp = new Array<number>(8);
    const nco = new Array<number>(8);
    const nep = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[b.cp[i]]; nco[i] = (co[b.cp[i]] + b.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[b.ep[i]]; neo[i] = (eo[b.ep[i]] + b.eo[i]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  return [cp, co, ep, eo];
}

// ---- Coordinates ----------------------------------------------------------
// twist: corner orientations of the first seven corners, base 3 (3^7 = 2187).
// The eighth corner's orientation follows from the orientation sum being 0.
function encTwist(co: number[]): number { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function decTwist(t: number): number[] {
  const co = new Array<number>(8).fill(0);
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
// flip: edge orientations of the first eleven edges, base 2 (2^11 = 2048).
function encFlip(eo: number[]): number { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }
function decFlip(f: number): number[] {
  const eo = new Array<number>(12).fill(0);
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; f = (f / 2) | 0; s += eo[i]; }
  eo[11] = (2 - (s % 2)) % 2;
  return eo;
}
// Small binomial table for the slice combination rank.
const C: number[][] = [];
for (let n = 0; n <= 12; n++) {
  C[n] = [];
  for (let k = 0; k <= 4; k++) C[n][k] = k === 0 ? 1 : n === 0 ? 0 : C[n - 1][k - 1] + C[n - 1][k];
}
function combRank(pos: number[]): number { let r = 0; for (let i = 0; i < 4; i++) r += C[pos[i]][i + 1]; return r; }
function combUnrank(r: number): number[] {
  const pos: number[] = [];
  let x = r;
  for (let i = 3; i >= 0; i--) { let v = i; while (C[v + 1][i + 1] <= x) v++; pos[i] = v; x -= C[v][i + 1]; }
  return pos;
}
// slice: where the four middle-slice edges (FR, FL, BL, BR, numbers 8..11)
// sit among the twelve edge slots, and in which order. Encoded as
// combination rank (495) * 24 + Lehmer code of their order (24): 11880.
// The home combination {8, 9, 10, 11} has rank 494, so a cube is in G1
// exactly when slice >= 494 * 24 = 11856, and then slice - 11856 is the
// permutation of the slice edges inside the slice.
function encSlice(ep: number[]): number {
  const pos: number[] = [];
  const perm: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { pos.push(i); perm.push(ep[i] - 8); }
  let p = 0;
  for (let i = 0; i < 4; i++) { let c = 0; for (let j = i + 1; j < 4; j++) if (perm[j] < perm[i]) c++; p = p * (4 - i) + c; }
  return combRank(pos) * 24 + p;
}
function decSlice(s: number): number[] {
  const pos = combUnrank((s / 24) | 0);
  const digits: number[] = [];
  let rem = s % 24;
  for (let f = 1; f <= 4; f++) { digits.push(rem % f); rem = (rem / f) | 0; }
  digits.reverse();
  const avail = [0, 1, 2, 3];
  const out: number[] = [];
  for (let i = 0; i < 4; i++) out.push(avail.splice(digits[i], 1)[0]);
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const used = new Set(pos);
  const others = [0, 1, 2, 3, 4, 5, 6, 7];
  let oi = 0;
  for (let i = 0; i < 12; i++) if (!used.has(i)) ep[i] = others[oi++];
  for (let i = 0; i < 4; i++) ep[pos[i]] = 8 + out[i];
  return ep;
}
// Permutation code (Lehmer code, factorial number system) for an array whose
// values are a permutation of 0..n-1.
function encPerm(a: number[]): number {
  let c = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i + 1; j < n; j++) if (a[j] < a[i]) s++; c = c * (n - i) + s; }
  return c;
}
function decPerm(c: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const a = new Array<number>(n);
  let rem = c;
  const dig: number[] = [];
  for (let f = 1; f <= n; f++) { dig.push(rem % f); rem = (rem / f) | 0; }
  dig.reverse();
  for (let i = 0; i < n; i++) a[i] = avail.splice(dig[i], 1)[0];
  return a;
}

// ---- Move tables and pruning tables (built once at start-up) --------------
const IDCP = [0, 1, 2, 3, 4, 5, 6, 7];
const IDEP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const Z12 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

const twistMove = new Uint16Array(2187 * 18);
for (let t = 0; t < 2187; t++) {
  const co = decTwist(t);
  for (let m = 0; m < 18; m++) { const [, nc] = applyMove(IDCP, co, IDEP, Z12, m); twistMove[t * 18 + m] = encTwist(nc); }
}
const flipMove = new Uint16Array(2048 * 18);
for (let f = 0; f < 2048; f++) {
  const eo = decFlip(f);
  for (let m = 0; m < 18; m++) { const [, , , ne] = applyMove(IDCP, Z8, IDEP, eo, m); flipMove[f * 18 + m] = encFlip(ne); }
}
const sliceMove = new Uint16Array(11880 * 18);
for (let s = 0; s < 11880; s++) {
  const ep = decSlice(s);
  for (let m = 0; m < 18; m++) { const [, , ne] = applyMove(IDCP, Z8, ep, Z12, m); sliceMove[s * 18 + m] = encSlice(ne); }
}

// Phase-1 pruning: exact distance to solved in the (twist, flip) projection
// (2187 * 2048 states) and exact distance of the slice coordinate to G1
// (11880 states, all slice values inside G1 at depth 0).
const TF = new Uint8Array(2187 * 2048).fill(255);
TF[0] = 0;
{
  const q = new Int32Array(2187 * 2048);
  let qh = 0, qt = 0;
  q[qt++] = 0;
  while (qh < qt) {
    const s = q[qh++];
    const d = TF[s] + 1;
    const tw = (s / 2048) | 0, fl = s % 2048;
    for (let m = 0; m < 18; m++) {
      const ns = twistMove[tw * 18 + m] * 2048 + flipMove[fl * 18 + m];
      if (TF[ns] === 255) { TF[ns] = d; q[qt++] = ns; }
    }
  }
}
const SD = new Uint8Array(11880).fill(255);
{
  const q = new Int32Array(11880);
  let qh = 0, qt = 0;
  for (let s = 11856; s < 11880; s++) { SD[s] = 0; q[qt++] = s; }
  while (qh < qt) {
    const s = q[qh++];
    const d = SD[s] + 1;
    for (let m = 0; m < 18; m++) {
      const ns = sliceMove[s * 18 + m];
      if (SD[ns] === 255) { SD[ns] = d; q[qt++] = ns; }
    }
  }
}

// Phase-2 move tables (the ten G1 moves only) and pruning tables: exact
// distance to solved in the (corner permutation, slice permutation) and
// (edge permutation, slice permutation) projections (40320 * 24 each).
const cornerMove = new Uint16Array(40320 * 10);
for (let c = 0; c < 40320; c++) {
  const cp = decPerm(c, 8);
  for (let i = 0; i < 10; i++) { const [nc] = applyMove(cp, Z8, IDEP, Z12, G1[i]); cornerMove[c * 10 + i] = encPerm(nc); }
}
const edgeMove = new Uint16Array(40320 * 10);
for (let e = 0; e < 40320; e++) {
  const ep = [...decPerm(e, 8), 8, 9, 10, 11];
  for (let i = 0; i < 10; i++) { const [, , ne] = applyMove(IDCP, Z8, ep, Z12, G1[i]); edgeMove[e * 10 + i] = encPerm(ne.slice(0, 8)); }
}
const slicePermMove = new Uint8Array(24 * 10);
for (let p = 0; p < 24; p++) for (let i = 0; i < 10; i++) slicePermMove[p * 10 + i] = sliceMove[(11856 + p) * 18 + G1[i]] - 11856;

function bfsPair(moveA: Uint16Array, moveB: Uint8Array, sizeA: number): Uint8Array {
  const tab = new Uint8Array(sizeA * 24).fill(255);
  tab[0] = 0;
  const q = new Int32Array(sizeA * 24);
  let h = 0, t = 0;
  q[t++] = 0;
  while (h < t) {
    const s = q[h++];
    const d = tab[s] + 1;
    const a = (s / 24) | 0, b = s % 24;
    for (let i = 0; i < 10; i++) {
      const ns = moveA[a * 10 + i] * 24 + moveB[b * 10 + i];
      if (tab[ns] === 255) { tab[ns] = d; q[t++] = ns; }
    }
  }
  return tab;
}
const CS = bfsPair(cornerMove, slicePermMove, 40320);
const ES = bfsPair(edgeMove, slicePermMove, 40320);

// ---- Facelet parsing ------------------------------------------------------
// Facelet numbers in the 54-letter string: face f occupies indices 9*f..9*f+8.
const fidx = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [fidx('U', 9), fidx('R', 1), fidx('F', 3)], [fidx('U', 7), fidx('F', 1), fidx('L', 3)],
  [fidx('U', 1), fidx('L', 1), fidx('B', 3)], [fidx('U', 3), fidx('B', 1), fidx('R', 3)],
  [fidx('D', 3), fidx('F', 9), fidx('R', 7)], [fidx('D', 1), fidx('L', 9), fidx('F', 7)],
  [fidx('D', 7), fidx('B', 9), fidx('L', 7)], [fidx('D', 9), fidx('R', 9), fidx('B', 7)],
];
const EDGE_FACELET = [
  [fidx('U', 6), fidx('R', 2)], [fidx('U', 8), fidx('F', 2)], [fidx('U', 4), fidx('L', 2)], [fidx('U', 2), fidx('B', 2)],
  [fidx('D', 6), fidx('R', 8)], [fidx('D', 2), fidx('F', 8)], [fidx('D', 4), fidx('L', 8)], [fidx('D', 8), fidx('B', 8)],
  [fidx('F', 6), fidx('R', 4)], [fidx('F', 4), fidx('L', 6)], [fidx('B', 6), fidx('L', 4)], [fidx('B', 4), fidx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s: string): { cp: number[]; co: number[]; ep: number[]; eo: number[] } {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---- Search ---------------------------------------------------------------
// Work budgets are node counts, never wall-clock time, so the search is
// deterministic: the same cube always yields the same solution.
const BUDGET = 60000000; // nodes per cube, safety net only
const P2_CALL_CAP = 100000; // nodes per phase-2 attempt
const STOP_AT = 19; // stop improving a cube once its solution is this short
let nodes1 = 0;
let nodes2 = 0;
let best: number[] | null = null;
let bestLen = Infinity;
let p1Tried = 0;
let TARGET = 22; // accept totals up to this while no solution is known yet
let initState: { cp: number[]; co: number[]; ep: number[]; eo: number[] } | null = null;

// Phase 2: depth-first search inside G1 with a fixed depth limit, pruned by
// the corner/edge-slice tables. Returns the move list, or null.
function p2dfs(cp: number, ep: number, sp: number, d: number, limit: number, prevFace: number, seq: number[]): number[] | null {
  nodes2++;
  if (nodes1 + nodes2 > BUDGET) return null;
  if (cp === 0 && ep === 0 && sp === 0) return seq.slice();
  if (d === limit) return null;
  if (d + Math.max(CS[cp * 24 + sp], ES[ep * 24 + sp]) > limit) return null;
  for (let i = 0; i < 10; i++) {
    const m = G1[i];
    const f = (m / 3) | 0;
    if (prevFace >= 0) {
      if (f === prevFace) continue;
      if (OPP[f] === prevFace && f < prevFace) continue;
    }
    seq.push(m);
    const r = p2dfs(cornerMove[cp * 10 + i], edgeMove[ep * 10 + i], slicePermMove[sp * 10 + i], d + 1, limit, f, seq);
    seq.pop();
    if (r) return r;
  }
  return null;
}

// Try to finish a phase-1 sequence (already known to reach G1) with phase 2.
// The phase-2 limit is deepened one move at a time from its lower bound, so
// the first solution found for this prefix is the shortest one for it.
function tryPhase2(seq1: number[], L1: number): void {
  p1Tried++;
  const st = initState!;
  let cp = st.cp.slice();
  let co = st.co.slice();
  let ep = st.ep.slice();
  let eo = st.eo.slice();
  for (const m of seq1) { [cp, co, ep, eo] = applyMove(cp, co, ep, eo, m); }
  const cpC = encPerm(cp);
  const epC = encPerm(ep.slice(0, 8));
  const spC = encSlice(ep) - 11856;
  const LB2 = Math.max(CS[cpC * 24 + spC], ES[epC * 24 + spC]);
  const cap2 = best ? bestLen - L1 - 1 : TARGET - L1;
  if (LB2 > cap2) return;
  const n2start = nodes2;
  for (let lim2 = LB2; lim2 <= cap2; lim2++) {
    const r = p2dfs(cpC, epC, spC, 0, lim2, -1, []);
    if (r) { best = seq1.concat(r); bestLen = best.length; return; }
    if (nodes2 - n2start > P2_CALL_CAP) return;
    if (bestLen <= STOP_AT) return;
  }
}

// Phase 1: enumerate sequences of exactly L1 moves that reach G1, in fixed
// move order. Two moves on the same face in a row, and the second order of a
// commuting opposite-face pair, are skipped: any solution using them has a
// shorter equivalent, which a smaller depth already covers. The search walks
// coordinates only; the cubie state is replayed from the sequence when a
// G1 state is found, which keeps the hot loop allocation-free.
function enumP1(tw: number, fl: number, sl: number, d: number, L1: number, prevFace: number, seq: number[], capCount: number): boolean {
  nodes1++;
  if (bestLen <= STOP_AT) return true;
  if (nodes1 + nodes2 > BUDGET) return true;
  if (d === L1) {
    if (tw === 0 && fl === 0 && sl >= 11856) {
      tryPhase2(seq.slice(), L1);
      return p1Tried >= capCount || bestLen <= STOP_AT;
    }
    return false;
  }
  if (d + Math.max(TF[tw * 2048 + fl], SD[sl]) > L1) return false;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (prevFace >= 0) {
      if (f === prevFace) continue;
      if (OPP[f] === prevFace && f < prevFace) continue;
    }
    seq.push(m);
    const stop = enumP1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], d + 1, L1, f, seq, capCount);
    seq.pop();
    if (stop) return true;
  }
  return false;
}

function solveCube(st: { cp: number[]; co: number[]; ep: number[]; eo: number[] }): number[] | null {
  const tw = encTwist(st.co);
  const fl = encFlip(st.eo);
  const sl = encSlice(st.ep);
  const LB1 = Math.max(TF[tw * 2048 + fl], SD[sl]);
  best = null;
  bestLen = Infinity;
  nodes1 = 0;
  nodes2 = 0;
  TARGET = 22;
  initState = st;
  for (let L1 = LB1; L1 <= 12; L1++) {
    if (best && (L1 >= bestLen || bestLen <= STOP_AT)) break;
    if (L1 === 12) {
      // First the plain depth-first enumeration, then a second pass that
      // spreads the remaining budget evenly over all eighteen first moves,
      // so the tried prefixes cover every face. The best solution found is
      // kept throughout; each pass only accepts strictly shorter totals.
      p1Tried = 0;
      enumP1(tw, fl, sl, 0, 12, -1, [], 2000);
      for (let m0 = 0; m0 < 18; m0++) {
        if (bestLen <= STOP_AT) break;
        if (nodes1 + nodes2 > BUDGET) break;
        p1Tried = 0;
        enumP1(twistMove[tw * 18 + m0], flipMove[fl * 18 + m0], sliceMove[sl * 18 + m0], 1, 12, (m0 / 3) | 0, [m0], 550);
      }
    } else {
      p1Tried = 0;
      enumP1(tw, fl, sl, 0, L1, -1, [], 2000);
    }
    if (nodes1 + nodes2 > BUDGET) break;
  }
  if (!best) {
    // Last resort: accept a longer total rather than leaving a cube unsolved.
    TARGET = 24;
    enumP1(tw, fl, sl, 0, 12, -1, [], 2000);
  }
  return best;
}

// ---- Driver ---------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const st = fromFacelets(facelets);
  const sol = solveCube(st);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), sol ? sol.map(moveName).join(' ') + '\n' : '\n');
}
