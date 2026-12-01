// Rubik's cube solver: a two-phase (Kociemba-style) IDA* search, written from scratch.
// Reads /input/<id>/cube.txt (54-char facelet string, faces U,R,F,D,L,B),
// writes /output/<id>/solution.txt (space-separated moves, half-turn metric).
// Deterministic: fixed node budgets only. No clock, no randomness, no network.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cube model ----------
// Corner positions: URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edge positions:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// cp[i] = cubie at corner position i, co[i] its twist (0..2).
// ep[i] = cubie at edge position i, eo[i] its flip (0..1).
// A move table M applies as: newCp[i] = cp[M.cp[i]], newCo[i] = (co[M.cp[i]] + M.co[i]) % 3
// (edges likewise, mod 2). The six basic quarter turns below are the cube's
// definition (they match the competition's facelet geometry); the 18 moves are
// built from them by composition.
const FACES = 'URFDLB';
const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// 18 moves: move m = face*3 + power (0 = quarter turn clockwise, 1 = half, 2 = counter-quarter).
const MCP: number[][] = [];
const MCO: number[][] = [];
const MEP: number[][] = [];
const MEO: number[][] = [];
for (let face = 0; face < 6; face++) {
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let power = 0; power < 3; power++) {
    const bcp = BASIC_CP[face];
    const bco = BASIC_CO[face];
    const bep = BASIC_EP[face];
    const beo = BASIC_EO[face];
    const ncp = new Array(8);
    const nco = new Array(8);
    const nep = new Array(12);
    const neo = new Array(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[bcp[i]]; nco[i] = (co[bcp[i]] + bco[i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[bep[i]]; neo[i] = (eo[bep[i]] + beo[i]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
    MCP.push(cp.slice()); MCO.push(co.slice()); MEP.push(ep.slice()); MEO.push(eo.slice());
  }
}
export const MOVE_CP = MCP;
export const MOVE_CO = MCO;
export const MOVE_EP = MEP;
export const MOVE_EO = MEO;

const MOVE_NAME: string[] = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) MOVE_NAME.push(FACES[f] + ['', '2', "'"][p]);
// Inverse of each of the 18 moves (same face, complementary power).
const INV_MOVE: number[] = [];
for (let m = 0; m < 18; m++) {
  const p = m % 3;
  INV_MOVE.push(m - p + (p === 0 ? 2 : p === 1 ? 1 : 0));
}

// ---------- facelets ----------
// Facelet indices of each corner / edge position (Kociemba order U,R,F,D,L,B).
const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR: string[] = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR: string[] = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

export function faceletsToCubie(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Set<number>();
  const seenE = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[CORNER_FACELET[i][ori]];
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      const cc = CORNER_COLOR[k];
      if (cc[0] === c0 && cc[1] === c1 && cc[2] === c2) { j = k; break; }
    }
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = -1;
    let o = 0;
    for (let k = 0; k < 12; k++) {
      const ec = EDGE_COLOR[k];
      if (ec[0] === a && ec[1] === b) { j = k; break; }
    }
    if (j < 0) {
      for (let k = 0; k < 12; k++) {
        const ec = EDGE_COLOR[k];
        if (ec[0] === b && ec[1] === a) { j = k; o = 1; break; }
      }
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

export function cubieToFacelets(c: Cubie): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

// Apply move m to cubie arrays in place (no allocation).
const TMP_CP = new Array(8);
const TMP_EP = new Array(12);
export function applyCubie(cp: number[], ep: number[], m: number): void {
  const mc = MCP[m];
  const me = MEP[m];
  for (let i = 0; i < 8; i++) TMP_CP[i] = cp[mc[i]];
  for (let i = 0; i < 12; i++) TMP_EP[i] = ep[me[i]];
  for (let i = 0; i < 8; i++) cp[i] = TMP_CP[i];
  for (let i = 0; i < 12; i++) ep[i] = TMP_EP[i];
}

// ---------- coordinates ----------
// Phase 1: twist (corner orientation, 2187), flip (edge orientation, 2048),
// slice (positions of the 4 UD-slice edges FR,FL,BL,BR among 12, 495).
// Phase 2 (reached once twist=flip=slice=0): corner permutation (40320),
// UD-edge permutation (40320), slice-edge permutation (24).
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C12: number[][] = [];
for (let n = 0; n <= 12; n++) {
  C12.push([]);
  for (let k = 0; k <= 12; k++) {
    C12[n][k] = k === 0 || k === n ? 1 : k > n ? 0 : C12[n - 1][k - 1] + C12[n - 1][k];
  }
}

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function twistToCo(t: number, co: number[]): void {
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function flipToEo(f: number, eo: number[]): void {
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
}
function sliceOf(ep: number[]): number {
  // Positions of the four UD-slice edges (edges 8..11) among the 12 positions.
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return C12[pos[0]][1] + C12[pos[1]][2] + C12[pos[2]][3] + C12[pos[3]][4];
}
function sliceToEp(s: number, ep: number[]): void {
  const pos = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let x = k - 1;
    while (x < 12 && C12[x + 1][k] <= s) x++;
    pos[k - 1] = x;
    s -= C12[x][k];
  }
  let si = 0;
  let e = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && pos[si] === i) { ep[i] = 8 + si; si++; } else { ep[i] = e++; }
  }
}
function permIndex(p: number[]): number {
  let idx = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function permFromIndex(idx: number, n: number, out: number[]): void {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const c = (idx / f) | 0;
    idx -= c * f;
    out[i] = avail[c];
    avail.splice(c, 1);
  }
}

// The slice coordinate of the solved cube is 494 (colex rank of {8,9,10,11}),
// not 0: phase 1 is solved when twist=0, flip=0 and slice=494.
const SLICE_SOLVED = 494;

// Phase-2 moves only: U,U2,U',D,D2,D',R2,L2,F2,B2 (as 18-move numbers).
const P2: number[] = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Coordinate move tables (built once at startup from the cubie move tables).
let TWIST_MOVE: Int16Array;
let FLIP_MOVE: Int16Array;
let SLICE_MOVE: Int16Array;
let CORN_MOVE: Int32Array; // corner perm, phase-2 moves only [40320][10]
let EDGE_MOVE: Int32Array; // UD-edge perm, phase-2 moves only [40320][10]
let SLICE2_MOVE: Int8Array; // slice-edge perm, phase-2 moves only [24][10]
// Pruning tables (BFS distances, -1 = unreachable at that depth is impossible here).
let P1F: Int8Array; // [slice][flip], 18 moves
let P1T: Int8Array; // [slice][twist], 18 moves
let P1TF: Int8Array; // [twist][flip], 18 moves
let P2C: Int8Array; // [slicePerm][cornPerm], phase-2 moves
let P2E: Int8Array; // [slicePerm][edgePerm], phase-2 moves
let tablesBuilt = false;

export function buildTables(): void {
  if (tablesBuilt) return;
  tablesBuilt = true;
  const co = new Array(8);
  const eo = new Array(12);
  const ep = new Array(12);
  const cp = new Array(8);
  // Twist move table.
  TWIST_MOVE = new Int16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    twistToCo(t, co);
    for (let m = 0; m < 18; m++) {
      const mc = MCP[m];
      const mo = MCO[m];
      let nt = 0;
      for (let i = 6; i >= 0; i--) nt = nt * 3 + ((co[mc[i]] + mo[i]) % 3);
      TWIST_MOVE[t * 18 + m] = nt;
    }
  }
  // Flip move table.
  FLIP_MOVE = new Int16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    flipToEo(f, eo);
    for (let m = 0; m < 18; m++) {
      const me = MEP[m];
      const mo = MEO[m];
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = nf * 2 + ((eo[me[i]] + mo[i]) % 2);
      FLIP_MOVE[f * 18 + m] = nf;
    }
  }
  // Slice move table.
  SLICE_MOVE = new Int16Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    sliceToEp(s, ep);
    for (let m = 0; m < 18; m++) {
      const me = MEP[m];
      // New slice positions: positions i whose edge after the move is a slice edge.
      const pos: number[] = [];
      for (let i = 0; i < 12; i++) if (ep[me[i]] >= 8) pos.push(i);
      SLICE_MOVE[s * 18 + m] = C12[pos[0]][1] + C12[pos[1]][2] + C12[pos[2]][3] + C12[pos[3]][4];
    }
  }
  // Phase-2 move tables (corner perm, UD-edge perm, slice-edge perm).
  CORN_MOVE = new Int32Array(40320 * 10);
  EDGE_MOVE = new Int32Array(40320 * 10);
  SLICE2_MOVE = new Int8Array(24 * 10);
  for (let p = 0; p < 40320; p++) {
    permFromIndex(p, 8, cp);
    for (let k = 0; k < 10; k++) {
      const m = P2[k];
      const mc = MCP[m];
      const ncp = [cp[mc[0]], cp[mc[1]], cp[mc[2]], cp[mc[3]], cp[mc[4]], cp[mc[5]], cp[mc[6]], cp[mc[7]]];
      CORN_MOVE[p * 10 + k] = permIndex(ncp);
    }
    permFromIndex(p, 8, ep);
    for (let i = 8; i < 12; i++) ep[i] = i;
    for (let k = 0; k < 10; k++) {
      const m = P2[k];
      const me = MEP[m];
      const nep = [ep[me[0]], ep[me[1]], ep[me[2]], ep[me[3]], ep[me[4]], ep[me[5]], ep[me[6]], ep[me[7]]];
      EDGE_MOVE[p * 10 + k] = permIndex(nep);
    }
  }
  for (let p = 0; p < 24; p++) {
    const sp = new Array(4);
    permFromIndex(p, 4, sp);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + sp[i];
    for (let k = 0; k < 10; k++) {
      const m = P2[k];
      const me = MEP[m];
      const nsp = [ep[me[8]] - 8, ep[me[9]] - 8, ep[me[10]] - 8, ep[me[11]] - 8];
      SLICE2_MOVE[p * 10 + k] = permIndex(nsp);
    }
  }
  // Pruning tables by BFS. The solved state is (slice=494, flip=0, twist=0):
  // slice 494 is the colex rank of the solved slice positions {8,9,10,11}.
  P1F = bfs2(495, 2048, SLICE_MOVE, FLIP_MOVE, 18, 18, 494 * 2048);
  P1T = bfs2(495, 2187, SLICE_MOVE, TWIST_MOVE, 18, 18, 494 * 2187);
  P1TF = bfs2(2187, 2048, TWIST_MOVE, FLIP_MOVE, 18, 18, 0);
  P2C = bfs2(24, 40320, SLICE2_MOVE, CORN_MOVE, 10, 10, 0);
  P2E = bfs2(24, 40320, SLICE2_MOVE, EDGE_MOVE, 10, 10, 0);
}

// BFS over a pair of coordinates (a in [0,na), b in [0,nb)) with move tables
// ma[na][stride], mb[nb][stride], nm moves, from the solved index `start`.
// Returns Int8Array of size na*nb with the distance from the solved state.
function bfs2(na: number, nb: number, ma: { [i: number]: number }, mb: { [i: number]: number }, nm: number, stride: number, start: number): Int8Array {
  const size = na * nb;
  const dist = new Int8Array(size);
  dist.fill(-1);
  const q = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  dist[start] = 0;
  q[qt++] = start;
  while (qh < qt) {
    const cur = q[qh++];
    const d = dist[cur];
    const a = (cur / nb) | 0;
    const b = cur - a * nb;
    for (let k = 0; k < nm; k++) {
      const na2 = ma[a * stride + k];
      const nb2 = mb[b * stride + k];
      const ni = na2 * nb + nb2;
      if (dist[ni] < 0) { dist[ni] = d + 1; q[qt++] = ni; }
    }
  }
  return dist;
}

// ---------- search ----------
// IDA* over total length: phase-1 DFS (twist/flip/slice, all 18 moves) and,
// at every phase-1-solved node, a phase-2 DFS (corner/edge/slice perms, the
// 10 phase-2 moves). Pruning is max() of the two combined tables per phase.
// A minimal solution exists whose phase-1 prefix ends at the first depth the
// phase-1 coordinates vanish, so phase 1 never recurses from a solved node.
// Same-face consecutive moves are skipped (they combine into one move), and
// opposite-face pairs are kept in canonical order (U before D, R before L,
// F before B) since opposite faces commute.
let nodes = 0;
let nodeLimit = 0;
let aborted = false;
let firstOnly = false; // stop phase 1 at the first solved node (fallback pass)
let collecting = false; // collect phase-1 prefixes instead of running phase 2
interface Prefix { moves: number[]; cp: number; ep: number; sp: number; d1: number; h2: number; }
let collectList: Prefix[] = [];
let collectMax = 0;
let poolUsed = 0;
let lastStats = { prefixes: 0, tried: 0, nodes: 0, best: 0 };
export { collectPrefixes };
export function dbgPoolUsed(): number { return poolUsed; }
export function dbgStats(): { prefixes: number; tried: number; nodes: number; best: number } { return lastStats; }
const TOTAL_NODES = 80000000;
const COLLECT_DEPTH = 12;
const COLLECT_MAX = 25000;
const COLLECT_NODES = 5000000;
const P2_PER_PREFIX_NODES = 150000;
const P2_PER_LIMIT_NODES = 60000;
const CUBE_STAGE2_NODES = 5000000;
const FALLBACK_NODES = 300000;

const path1: number[] = new Array(24).fill(0);
const path2: number[] = new Array(24).fill(0);
let sol1Len = 0;
let sol2Len = 0;
let solCp = 0;
let solEp = 0;
let solSp = 0;

// Candidate scratch, one row per recursion depth (packed keys, ascending by
// heuristic after insertion sort). Phase 1 also keeps the phase-2 coords.
const CAND1K: Float64Array[] = [];
const CAND2K: Float64Array[] = [];
for (let d = 0; d < 25; d++) {
  CAND1K.push(new Float64Array(18));
  CAND2K.push(new Float64Array(10));
}
const SCR8 = new Array(8);
const SCR4 = new Array(4);

function phase2Coords(cp: number[], ep: number[]): [number, number, number] {
  const c = permIndex(cp);
  for (let i = 0; i < 8; i++) SCR8[i] = ep[i];
  const e = permIndex(SCR8);
  SCR4[0] = ep[8] - 8; SCR4[1] = ep[9] - 8; SCR4[2] = ep[10] - 8; SCR4[3] = ep[11] - 8;
  return [c, e, permIndex(SCR4)];
}

function dfs2(cp: number, ep: number, sp: number, depth: number, maxDepth: number, lastFace: number): boolean {
  if (aborted) return false;
  if (++nodes > nodeLimit) { aborted = true; return false; }
  if (cp === 0 && ep === 0 && sp === 0) { sol2Len = depth; return true; }
  if (depth === maxDepth) return false;
  const rem = maxDepth - depth;
  if (Math.max(P2C[sp * 40320 + cp], P2E[sp * 40320 + ep]) > rem) return false;
  const row = CAND2K[depth];
  let n = 0;
  for (let k = 0; k < 10; k++) {
    const m = P2[k];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace === 3 && face === 0) continue;
    if (lastFace === 4 && face === 1) continue;
    if (lastFace === 5 && face === 2) continue;
    const ncp = CORN_MOVE[cp * 10 + k];
    const nep = EDGE_MOVE[ep * 10 + k];
    const nsp = SLICE2_MOVE[sp * 10 + k];
    const hh = Math.max(P2C[nsp * 40320 + ncp], P2E[nsp * 40320 + nep]);
    if (hh > rem - 1) continue;
    row[n++] = ((((hh * 40320 + ncp) * 40320 + nep) * 24 + nsp) * 10 + k);
  }
  for (let i = 1; i < n; i++) {
    const v = row[i];
    let j = i - 1;
    while (j >= 0 && row[j] > v) { row[j + 1] = row[j]; j--; }
    row[j + 1] = v;
  }
  for (let i = 0; i < n; i++) {
    let key = row[i];
    const k = key % 10; key = Math.floor(key / 10);
    const nsp = key % 24; key = Math.floor(key / 24);
    const nep = key % 40320; key = Math.floor(key / 40320);
    const ncp = key % 40320;
    path2[depth] = P2[k];
    if (dfs2(ncp, nep, nsp, depth + 1, maxDepth, (P2[k] / 3) | 0)) return true;
  }
  return false;
}

function dfs1(t: number, f: number, s: number, cp: number[], ep: number[], depth: number, maxDepth: number, lastFace: number): boolean {
  if (aborted) return false;
  if (++nodes > nodeLimit) { aborted = true; return false; }
  if (t === 0 && f === 0 && s === SLICE_SOLVED) {
    sol1Len = depth;
    const [cc, ee, ss] = phase2Coords(cp, ep);
    solCp = cc; solEp = ee; solSp = ss;
    if (collecting) {
      const h2 = Math.max(P2C[ss * 40320 + cc], P2E[ss * 40320 + ee]);
      collectList.push({ moves: path1.slice(0, depth), cp: cc, ep: ee, sp: ss, d1: depth, h2 });
      if (collectList.length >= collectMax) aborted = true;
      return false; // keep searching for more prefixes
    }
    if (firstOnly) return true;
    if (dfs2(cc, ee, ss, 0, maxDepth - depth, -1)) return true;
    return false;
  }
  if (depth === maxDepth) return false;
  const rem = maxDepth - depth;
  if (Math.max(P1F[s * 2048 + f], P1T[s * 2187 + t], P1TF[t * 2048 + f]) > rem) return false;
  const row = CAND1K[depth];
  let n = 0;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace === 3 && face === 0) continue;
    if (lastFace === 4 && face === 1) continue;
    if (lastFace === 5 && face === 2) continue;
    const nt = TWIST_MOVE[t * 18 + m];
    const nf = FLIP_MOVE[f * 18 + m];
    const ns = SLICE_MOVE[s * 18 + m];
    const hh = Math.max(P1F[ns * 2048 + nf], P1T[ns * 2187 + nt], P1TF[nt * 2048 + nf]);
    if (hh > rem - 1) continue;
    row[n++] = ((((hh * 2187 + nt) * 2048 + nf) * 495 + ns) * 18 + m);
  }
  for (let i = 1; i < n; i++) {
    const v = row[i];
    let j = i - 1;
    while (j >= 0 && row[j] > v) { row[j + 1] = row[j]; j--; }
    row[j + 1] = v;
  }
  for (let i = 0; i < n; i++) {
    let key = row[i];
    const m = key % 18; key = Math.floor(key / 18);
    const ns = key % 495; key = Math.floor(key / 495);
    const nf = key % 2048; key = Math.floor(key / 2048);
    const nt = key % 2187;
    path1[depth] = m;
    applyCubie(cp, ep, m);
    const ok = dfs1(nt, nf, ns, cp, ep, depth + 1, maxDepth, (m / 3) | 0);
    applyCubie(cp, ep, INV_MOVE[m]);
    if (ok) return true;
  }
  return false;
}

// First-solution fallback: phase 1 to depth d1 (first solved node), then
// phase 2 to depth d2 (first solution). Tries the three pairs in order and
// returns null if all three fail (no solution is guaranteed within the
// per-pair node caps); the caller uses the result as-is.
function fallback(c: Cubie, t0: number, f0: number, s0: number): number[] | null {
  const pairs: [number, number][] = [[9, 12], [10, 14], [12, 18]];
  for (const [d1, d2] of pairs) {
    nodes = 0;
    nodeLimit = FALLBACK_NODES;
    aborted = false;
    firstOnly = true;
    const cpArr = c.cp.slice();
    const epArr = c.ep.slice();
    if (!dfs1(t0, f0, s0, cpArr, epArr, 0, d1, -1)) continue;
    const prefix = path1.slice(0, sol1Len);
    nodes = 0;
    nodeLimit = FALLBACK_NODES;
    aborted = false;
    if (dfs2(solCp, solEp, solSp, 0, d2, -1)) {
      return prefix.concat(path2.slice(0, sol2Len));
    }
  }
  return null;
}

export function solveCube(c: Cubie): number[] | null {
  buildTables();
  const poolBefore = poolUsed;
  const t0 = twistOf(c.co);
  const f0 = flipOf(c.eo);
  const s0 = sliceOf(c.ep);
  if (t0 === 0 && f0 === 0 && s0 === SLICE_SOLVED) {
    const [cc, ee, ss] = phase2Coords(c.cp, c.ep);
    if (cc === 0 && ee === 0 && ss === 0) return [];
    for (let limit = Math.max(P2C[ss * 40320 + cc], P2E[ss * 40320 + ee]); limit <= 18; limit++) {
      nodes = 0;
      nodeLimit = FALLBACK_NODES;
      aborted = false;
      firstOnly = false;
      if (dfs2(cc, ee, ss, 0, limit, -1)) return path2.slice(0, sol2Len);
      if (aborted) break;
    }
    // Fall through to the general collect + stage-2 + fallback path below.
  }
  // Stage 1: collect phase-1 prefixes (depth <= COLLECT_DEPTH = 12), most promising first by
  // (d1 + phase-2 lower bound). Stage 2: run phase 2 on them in that order,
  // each time only if it can beat the best solution so far.
  const prefs = collectPrefixes(c, t0, f0, s0);
  prefs.sort((a, b) => (a.d1 + a.h2) - (b.d1 + b.h2) || a.d1 - b.d1);
  let best: number[] | null = null;
  let cubeUsed = 0;
  let tried = 0;
  for (const p of prefs) {
    if (best && p.d1 + p.h2 >= best.length) continue;
    const maxLim = best ? best.length - 1 - p.d1 : 18;
    if (maxLim < 0) continue;
    if (cubeUsed >= CUBE_STAGE2_NODES || poolUsed >= TOTAL_NODES) break;
    const budget = Math.min(P2_PER_PREFIX_NODES, TOTAL_NODES - poolUsed, CUBE_STAGE2_NODES - cubeUsed);
    const before = poolUsed;
    tried++;
    const tail = solvePhase2(p.cp, p.ep, p.sp, maxLim, budget);
    cubeUsed += poolUsed - before;
    if (tail >= 0) {
      const sol = p.moves.concat(path2.slice(0, tail));
      if (!best || sol.length < best.length) best = sol;
    }
  }
  if (!best) best = fallback(c, t0, f0, s0);
  lastStats = { prefixes: prefs.length, tried, nodes: poolUsed - poolBefore, best: best ? best.length : -1 };
  return best;
}

// Collect phase-1 prefixes (depth <= COLLECT_DEPTH) by DFS; each entry holds
// the prefix moves, the phase-2 coordinates it reaches, and the phase-2
// lower bound h2. Stops at COLLECT_MAX prefixes or COLLECT_NODES nodes.
function collectPrefixes(c: Cubie, t0: number, f0: number, s0: number): Prefix[] {
  collectList = [];
  collectMax = COLLECT_MAX;
  nodes = 0;
  nodeLimit = Math.min(COLLECT_NODES, Math.max(0, TOTAL_NODES - poolUsed));
  aborted = false;
  firstOnly = false;
  collecting = true;
  const cpArr = c.cp.slice();
  const epArr = c.ep.slice();
  dfs1(t0, f0, s0, cpArr, epArr, 0, COLLECT_DEPTH, -1);
  collecting = false;
  poolUsed += nodes;
  return collectList;
}

// Exports for offline verification (dev scripts only; the entry does not use them).
export { twistOf, flipOf, sliceOf, phase2Coords, P2, MOVE_NAME };
export function dbgNodes(): number { return nodes; }
export function dbgAborted(): boolean { return aborted; }
export function dbgSetLimit(n: number): void { nodeLimit = n; nodes = 0; aborted = false; }
export function dbgSetFirstOnly(b: boolean): void { firstOnly = b; }
export function dbgSol(): { s1: number; s2: number; cp: number; ep: number; sp: number } { return { s1: sol1Len, s2: sol2Len, cp: solCp, ep: solEp, sp: solSp }; }
export { dfs1, dfs2, fallback };
export function dbgPhase2Min(cp: number, ep: number, sp: number, maxLim: number): number {
  return solvePhase2(cp, ep, sp, maxLim, 10000000);
}
export function tableRefs(): { tw: Int16Array; fl: Int16Array; sl: Int16Array; cm: Int32Array; em: Int32Array; s2: Int8Array; p1f: Int8Array; p1t: Int8Array; p1tf: Int8Array; p2c: Int8Array; p2e: Int8Array } {
  return { tw: TWIST_MOVE, fl: FLIP_MOVE, sl: SLICE_MOVE, cm: CORN_MOVE, em: EDGE_MOVE, s2: SLICE2_MOVE, p1f: P1F, p1t: P1T, p1tf: P1TF, p2c: P2C, p2e: P2E };
}

// Find the SHORTEST phase-2 tail for a prefix (IDA* from the lower bound h2
// upward), within a node budget shared across the increasing limits. Returns
// the tail length, or -1 when none is found within maxLim / the budget.
function solvePhase2(cp: number, ep: number, sp: number, maxLim: number, budget: number): number {
  const h2 = Math.max(P2C[sp * 40320 + cp], P2E[sp * 40320 + ep]);
  let used = 0;
  for (let lim = h2; lim <= maxLim; lim++) {
    nodes = 0;
    nodeLimit = Math.min(budget - used, P2_PER_LIMIT_NODES);
    if (nodeLimit <= 0) return -1;
    aborted = false;
    firstOnly = false;
    collecting = false;
    if (dfs2(cp, ep, sp, 0, lim, -1)) {
      poolUsed += nodes;
      return sol2Len;
    }
    used += nodes;
    poolUsed += nodes;
    if (aborted) return -1;
  }
  return -1;
}

// ---------- main ----------
function main(): void {
  buildTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    let sol: number[] = [];
    try {
      const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const cubie = faceletsToCubie(text);
      if (cubie) sol = solveCube(cubie) ?? [];
    } catch {
      sol = [];
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), sol.map((m) => MOVE_NAME[m]).join(' ') + '\n');
  }
}

if (process.argv[1] && /main\.ts$/.test(process.argv[1])) main();
