// Rubik's Cube solver, two-phase (Kociemba) — written from scratch in this
// session. Node 22, stdlib only (node:fs, node:path), no network, no clock,
// fully deterministic: the search is bounded by a node count, never by time.
// Reads /input/<id>/cube.txt (10 cubes), writes /output/<id>/solution.txt.
//
// Method: Kociemba two-phase search. Phase 1 reaches the subgroup
// <U, D, R2, F2, L2, B2> (oriented corners/edges, slice edges in the slice);
// phase 2 solves inside it. Coordinates and pruning tables are built at
// startup from the cubie moves below (derived from 3D geometry this
// session) and searched with iterative deepening, keeping the best solution
// found inside a global node budget. The same search runs on three axes
// (U/D, F/B, R/L) and on each cube and its inverse, keeping the shortest
// solution of the six. No table is shipped: everything is computed at run
// time, so the repository is just this file.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ------------------------------------------------------------------ cubie moves
// The six quarter turns as cubie permutations, derived from 3D geometry in
// this session (a face turn rotates one layer about its axis) and verified
// against the competition's published move semantics on 300 random
// sequences. cp/co: corners URF UFL ULB UBR DFR DLF DBL DRB; ep/eo: edges
// UR UF UL UB DR DF DL DB FR FL BL BR. new[i] = old[m[i]].
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------ facelets
const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  const cp = new Int8Array(8), co = new Int8Array(8), ep = new Int8Array(12), eo = new Int8Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    cp[i] = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function invertCube(c) {
  const cp = new Int8Array(8), co = new Int8Array(8), ep = new Int8Array(12), eo = new Int8Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
// Whole-cube rotations as facelet permutations (perm[new] = old), derived
// from 3D geometry this session. rotXi brings F to U; rotZi brings R to U.
// A rotation alone moves the centres, so the state is re-based by relabelling
// colours (PI_*) until the centres sit right again; the result is the same
// cube seen with a different face pair as U/D. For a rotation, a move on
// face f in the rotated frame is a move on face MAP_*[f] in the original.
const ROT_XI = [18, 19, 20, 21, 22, 23, 24, 25, 26, 15, 12, 9, 16, 13, 10, 17, 14, 11, 27, 28, 29, 30, 31, 32, 33, 34, 35, 53, 52, 51, 50, 49, 48, 47, 46, 45, 38, 41, 44, 37, 40, 43, 36, 39, 42, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const ROT_ZI = [11, 14, 17, 10, 13, 16, 9, 12, 15, 29, 32, 35, 28, 31, 34, 27, 30, 33, 20, 23, 26, 19, 22, 25, 18, 21, 24, 38, 41, 44, 37, 40, 43, 36, 39, 42, 2, 5, 8, 1, 4, 7, 0, 3, 6, 51, 48, 45, 52, 49, 46, 53, 50, 47];
const PI_XI = [5, 1, 0, 2, 4, 3]; // colour relabel after rotXi: F->U, D->F, B->D, U->B
const PI_ZI = [4, 0, 2, 1, 3, 5]; // colour relabel after rotZi: R->U, D->R, L->D, U->L
const MAP_XI = [2, 1, 3, 5, 4, 0]; // rotXi: U->F, R->R, F->D, D->B, L->L, B->U
const MAP_ZI = [1, 3, 2, 4, 0, 5]; // rotZi: U->R, R->D, F->F, D->L, L->U, B->B
function rotateCube(c, perm, pi) {
  const s = toFacelets(c);
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[pi[FACES.indexOf(s[perm[i]])]];
  return fromFacelets(out.join(''));
}

// ------------------------------------------------------------------ combinatorics
const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Int16Array(13));
  for (let k = 0; k <= 12; k++) {
    if (k === 0 || k === n) CNK[n][k] = 1;
    else if (k > n) CNK[n][k] = 0;
    else CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720];
// colex index of sorted positions p[0..k-1] among n slots
function combIndex(p, k) {
  let v = 0;
  for (let i = 0; i < k; i++) v += CNK[p[i]][i + 1];
  return v;
}
// inverse: positions of combination idx (k out of n), ascending
function combUnrank(idx, k, n, out) {
  let x = idx;
  for (let i = k; i >= 1; i--) {
    let c = n - 1;
    while (CNK[c][i] > x) c--;
    out[i - 1] = c;
    x -= CNK[c][i];
    n = c;
  }
}
// Lehmer code of perm p[0..n-1] (a permutation of 0..n-1)
function permIndex(p, n) {
  let v = 0;
  const used = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = 0; j < p[i]; j++) if (!used[j]) smaller++;
    v += smaller * FACT[n - 1 - i];
    used[p[i]] = 1;
  }
  return v;
}
function permUnrank(idx, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  let x = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (x / f) | 0;
    x -= q * f;
    out[i] = avail[q];
    avail.splice(q, 1);
  }
}

// ------------------------------------------------------------------ coordinates
// Scratch cubie state, reused by every coordinate set/get.
const S = {
  cp: new Int8Array(8), co: new Int8Array(8),
  ep: new Int8Array(12), eo: new Int8Array(12),
};
function setIdentity() {
  for (let i = 0; i < 8; i++) { S.cp[i] = i; S.co[i] = 0; }
  for (let i = 0; i < 12; i++) { S.ep[i] = i; S.eo[i] = 0; }
}
function applyQuarter(face) {
  const m = BASIC[face];
  const ncp = new Int8Array(8), nco = new Int8Array(8);
  const nep = new Int8Array(12), neo = new Int8Array(12);
  for (let i = 0; i < 8; i++) { ncp[i] = S.cp[m.cp[i]]; nco[i] = (S.co[m.cp[i]] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { nep[i] = S.ep[m.ep[i]]; neo[i] = (S.eo[m.ep[i]] + m.eo[i]) % 2; }
  S.cp = ncp; S.co = nco; S.ep = nep; S.eo = neo;
}
function applyMove(m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let t = 0; t < times; t++) applyQuarter(face);
}

const _pos = new Int8Array(12);
const _prm = new Int8Array(12);
// twist: base-3 of co[0..6]
function setTwist(idx) {
  setIdentity();
  let s = 0;
  for (let i = 6; i >= 0; i--) { S.co[i] = idx % 3; s += S.co[i]; idx = (idx / 3) | 0; }
  S.co[7] = (3 - (s % 3)) % 3;
}
function getTwist() {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + S.co[i];
  return v;
}
// flip: base-2 of eo[0..10]
function setFlip(idx) {
  setIdentity();
  let s = 0;
  for (let i = 10; i >= 0; i--) { S.eo[i] = idx % 2; s += S.eo[i]; idx = (idx / 2) | 0; }
  S.eo[11] = (2 - (s % 2)) % 2;
}
function getFlip() {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + S.eo[i];
  return v;
}
// FRtoBR: slice edges 8..11 — comb of their 4 slots among 12, then perm.
// idx = comb * 24 + perm.
function setFRtoBR(idx) {
  setIdentity();
  const comb = (idx / 24) | 0, perm = idx % 24;
  combUnrank(comb, 4, 12, _pos);
  permUnrank(perm, 4, _prm);
  let k = 0;
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (k < 4 && _pos[k] === slot) { S.ep[slot] = 8 + _prm[k]; k++; }
    else S.ep[slot] = rest[r++];
  }
}
function getFRtoBR() {
  let k = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (S.ep[slot] >= 8) { _pos[k] = slot; _prm[k] = S.ep[slot] - 8; k++; }
  }
  return combIndex(_pos, 4) * 24 + permIndex(_prm, 4);
}
// URFtoDLF: corners 0..5 — comb of their 6 slots among 8, then perm. idx = comb*720+perm.
function setURFtoDLF(idx) {
  setIdentity();
  const comb = (idx / 720) | 0, perm = idx % 720;
  combUnrank(comb, 6, 8, _pos);
  permUnrank(perm, 6, _prm);
  let k = 0;
  const rest = [6, 7];
  let r = 0;
  for (let slot = 0; slot < 8; slot++) {
    if (k < 6 && _pos[k] === slot) { S.cp[slot] = _prm[k]; k++; }
    else S.cp[slot] = rest[r++];
  }
}
function getURFtoDLF() {
  let k = 0;
  for (let slot = 0; slot < 8; slot++) {
    if (S.cp[slot] <= 5) { _pos[k] = slot; _prm[k] = S.cp[slot]; k++; }
  }
  return combIndex(_pos, 6) * 720 + permIndex(_prm, 6);
}
// URtoUL: edges 0..2 — comb of their 3 slots among 12, then perm. idx = comb*6+perm.
function setURtoUL(idx) {
  setIdentity();
  const comb = (idx / 6) | 0, perm = idx % 6;
  combUnrank(comb, 3, 12, _pos);
  permUnrank(perm, 3, _prm);
  let k = 0;
  const rest = [3, 4, 5, 6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (k < 3 && _pos[k] === slot) { S.ep[slot] = _prm[k]; k++; }
    else S.ep[slot] = rest[r++];
  }
}
function getURtoUL() {
  let k = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (S.ep[slot] <= 2) { _pos[k] = slot; _prm[k] = S.ep[slot]; k++; }
  }
  return combIndex(_pos, 3) * 6 + permIndex(_prm, 3);
}
// UBtoDF: edges 3..5 — same shape.
function setUBtoDF(idx) {
  setIdentity();
  const comb = (idx / 6) | 0, perm = idx % 6;
  combUnrank(comb, 3, 12, _pos);
  permUnrank(perm, 3, _prm);
  let k = 0;
  const rest = [0, 1, 2, 6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (k < 3 && _pos[k] === slot) { S.ep[slot] = 3 + _prm[k]; k++; }
    else S.ep[slot] = rest[r++];
  }
}
function getUBtoDF() {
  let k = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (S.ep[slot] >= 3 && S.ep[slot] <= 5) { _pos[k] = slot; _prm[k] = S.ep[slot] - 3; k++; }
  }
  return combIndex(_pos, 3) * 6 + permIndex(_prm, 3);
}
// URtoDF2: edges 0..5 among the 8 non-slice slots, phase-2 states only.
// idx = comb(6 of 8) * 720 + perm. get returns -1 outside phase 2.
function setURtoDF2(idx) {
  setIdentity();
  const comb = (idx / 720) | 0, perm = idx % 720;
  combUnrank(comb, 6, 8, _pos);
  permUnrank(perm, 6, _prm);
  let k = 0;
  const rest = [6, 7];
  let r = 0;
  for (let slot = 0; slot < 8; slot++) {
    if (k < 6 && _pos[k] === slot) { S.ep[slot] = _prm[k]; k++; }
    else S.ep[slot] = rest[r++];
  }
  for (let slot = 8; slot < 12; slot++) S.ep[slot] = slot;
}
function getURtoDF2() {
  let k = 0;
  for (let slot = 0; slot < 12; slot++) {
    if (S.ep[slot] <= 5) {
      if (slot >= 8) return -1;
      _pos[k] = slot; _prm[k] = S.ep[slot]; k++;
    }
  }
  return combIndex(_pos, 6) * 720 + permIndex(_prm, 6);
}
// corner parity of a cubie state (0 even, 1 odd)
function cornerParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}
// coordinates of a cubie state
function coordsOf(c) {
  S.cp = c.cp; S.co = c.co; S.ep = c.ep; S.eo = c.eo;
  return {
    flip: getFlip(), twist: getTwist(), frtobr: getFRtoBR(),
    urftodlf: getURFtoDLF(), urtoul: getURtoUL(), ubtodf: getUBtoDF(),
    parity: cornerParity(c),
  };
}

// ------------------------------------------------------------------ move tables
const N_TWIST = 2187, N_FLIP = 2048, N_FR = 11880, N_CORN = 20160, N_E3 = 1320, N_SLICE = 495;
let TWIST_M, FLIP_M, FR_M, CORN_M, UUL_M, UBD_M, UDF2_M, SLICE_M, S24_M;
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
const QUARTER = new Uint8Array(18); // 1 when the move is a quarter turn
for (let m = 0; m < 18; m++) QUARTER[m] = (m % 3 === 1) ? 0 : 1;
// next faces after a move of face `last` (6 = none): no same face twice;
// opposite faces only in the order U D, R L, F B.
function nextFaces(moves) {
  const out = [];
  for (let last = 0; last <= 6; last++) {
    const list = [];
    for (const m of moves) {
      const f = (m / 3) | 0;
      if (last === 6 || (f !== last && f !== last - 3)) list.push(m);
    }
    out.push(Int8Array.from(list));
  }
  return out;
}
const NEXT1 = nextFaces(Array.from({ length: 18 }, (_, i) => i));
const NEXT2 = nextFaces(MOVES2);

function buildMoveTable(size, set, get) {
  const t = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    set(i);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) {
        applyQuarter(f);
        t[i * 18 + f * 3 + k] = get();
      }
      applyQuarter(f); // back to the set state
    }
  }
  return t;
}
function buildTables() {
  TWIST_M = buildMoveTable(N_TWIST, setTwist, getTwist);
  FLIP_M = buildMoveTable(N_FLIP, setFlip, getFlip);
  FR_M = buildMoveTable(N_FR, setFRtoBR, getFRtoBR);
  CORN_M = buildMoveTable(N_CORN, setURFtoDLF, getURFtoDLF);
  UUL_M = buildMoveTable(N_E3, setURtoUL, getURtoUL);
  UBD_M = buildMoveTable(N_E3, setUBtoDF, getUBtoDF);
  // URtoDF2: only phase-2 moves are meaningful; other slots stay 0.
  UDF2_M = new Int32Array(N_CORN * 18);
  for (let i = 0; i < N_CORN; i++) {
    for (const m of MOVES2) {
      setURtoDF2(i);
      applyMove(m);
      UDF2_M[i * 18 + m] = getURtoDF2();
    }
  }
  // slice transition: new slice after move m, from slice alone.
  SLICE_M = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) SLICE_M[s * 18 + m] = (FR_M[(s * 24) * 18 + m] / 24) | 0;
  }
  // slice-permutation transition inside phase 2 (slice comb stays 494).
  S24_M = new Int32Array(24 * 18);
  for (let s = 0; s < 24; s++) {
    for (let m = 0; m < 18; m++) S24_M[s * 18 + m] = FR_M[(494 * 24 + s) * 18 + m] % 24;
  }
}

// ------------------------------------------------------------------ pruning tables
let P1_TWIST, P1_FLIP, P2_UDF, P2_CORN;
function bfsPrune(size, moves, next, start) {
  const table = new Uint8Array(size).fill(255);
  table[start] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    for (let k = 0; k < moves.length; k++) {
      const j = next(cur, moves[k]);
      if (table[j] === 255) {
        table[j] = d + 1;
        queue[tail++] = j;
      }
    }
  }
  return table;
}
function buildPruning() {
  const all18 = Array.from({ length: 18 }, (_, i) => i);
  // Solved slice combination is 494 (edges FR FL BL BR in slots 8..11),
  // the largest colex value: phase-1 tables are BFS'd from the solved state.
  const solvedIdx = N_SLICE - 1;
  P1_TWIST = bfsPrune(N_SLICE * N_TWIST, all18, (i, m) => {
    const slice = i % N_SLICE, tw = (i / N_SLICE) | 0;
    return TWIST_M[tw * 18 + m] * N_SLICE + SLICE_M[slice * 18 + m];
  }, solvedIdx);
  P1_FLIP = bfsPrune(N_SLICE * N_FLIP, all18, (i, m) => {
    const slice = i % N_SLICE, fl = (i / N_SLICE) | 0;
    return FLIP_M[fl * 18 + m] * N_SLICE + SLICE_M[slice * 18 + m];
  }, solvedIdx);
  P2_UDF = bfsPrune(N_CORN * 24 * 2, MOVES2, (i, m) => {
    const par = i % 2, s24 = ((i / 2) | 0) % 24, u = ((i / 2 / 24) | 0);
    return (UDF2_M[u * 18 + m] * 24 + S24_M[s24 * 18 + m]) * 2 + (par ^ QUARTER[m]);
  }, 0);
  P2_CORN = bfsPrune(N_CORN * 24 * 2, MOVES2, (i, m) => {
    const par = i % 2, s24 = ((i / 2) | 0) % 24, c = ((i / 2 / 24) | 0);
    return (CORN_M[c * 18 + m] * 24 + S24_M[s24 * 18 + m]) * 2 + (par ^ QUARTER[m]);
  }, 0);
}
const dist1 = (flip, twist, slice) => {
  const a = P1_FLIP[flip * N_SLICE + slice];
  const b = P1_TWIST[twist * N_SLICE + slice];
  return a > b ? a : b;
};
const dist2 = (u, c, s24, par) => {
  const a = P2_UDF[(u * 24 + s24) * 2 + par];
  const b = P2_CORN[(c * 24 + s24) * 2 + par];
  return a > b ? a : b;
};

// ------------------------------------------------------------------ search
const MAX_LEN = 22;
const path = new Int8Array(64);
let budget = 0, spent = 0, stopFlag = false;
let best = null, bestLen = MAX_LEN + 1, firstOnly = false;
// initial coordinates of the cube being solved
let C0 = null;

function phase2(depth, togo, u, c, s24, par, last) {
  if (++spent > budget) { stopFlag = true; return false; }
  if (togo === 0) return u === 0 && c === 0 && s24 === 0 && par === 0;
  if (dist2(u, c, s24, par) > togo) return false;
  const next = NEXT2[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    path[depth] = m;
    if (phase2(depth + 1, togo - 1, UDF2_M[u * 18 + m], CORN_M[c * 18 + m], S24_M[s24 * 18 + m], par ^ QUARTER[m], (m / 3) | 0)) return true;
    if (stopFlag) return false;
  }
  return false;
}
function combineU(uul, ubd) {
  // decode both 3-edge coordinates, merge into the 6-edge phase-2 coordinate
  const pos = new Int8Array(8).fill(-1);
  const vals = new Int8Array(8);
  let k = 0;
  combUnrank((uul / 6) | 0, 3, 12, _pos);
  const p1 = _pos.slice(0, 3);
  permUnrank(uul % 6, 3, _prm);
  const v1 = _prm.slice(0, 3);
  combUnrank((ubd / 6) | 0, 3, 12, _pos);
  const p2 = _pos.slice(0, 3);
  permUnrank(ubd % 6, 3, _prm);
  const v2 = _prm.slice(0, 3);
  for (let i = 0; i < 3; i++) { pos[p1[i]] = 1; vals[p1[i]] = v1[i]; }
  for (let i = 0; i < 3; i++) { pos[p2[i]] = 1; vals[p2[i]] = 3 + v2[i]; }
  let n = 0;
  const slots = [], order = [];
  for (let s = 0; s < 8; s++) if (pos[s] === 1) { slots.push(s); order.push(vals[s]); n++; }
  if (n !== 6) return -1;
  return combIndex(slots, 6) * 720 + permIndex(order, 6);
}
function startPhase2(d1) {
  let c = C0.urftodlf, fr = C0.frtobr, uul = C0.urtoul, ubd = C0.ubtodf, par = C0.parity;
  for (let i = 0; i < d1; i++) {
    const m = path[i];
    c = CORN_M[c * 18 + m];
    fr = FR_M[fr * 18 + m];
    uul = UUL_M[uul * 18 + m];
    ubd = UBD_M[ubd * 18 + m];
    par ^= QUARTER[m];
  }
  const u = combineU(uul, ubd);
  if (u < 0) return;
  const s24 = fr % 24;
  const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
  const d2min = dist2(u, c, s24, par);
  for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
    if (phase2(d1, d2, u, c, s24, par, last)) {
      best = Array.from(path.subarray(0, d1 + d2));
      bestLen = d1 + d2;
      if (firstOnly) stopFlag = true;
      return;
    }
    if (stopFlag) return;
  }
}
function phase1(depth, togo, flip, twist, slice, last) {
  if (++spent > budget) { stopFlag = true; return; }
  if (togo === 0) {
    if (flip === 0 && twist === 0 && slice === N_SLICE - 1 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
    return;
  }
  if (dist1(flip, twist, slice) > togo) return;
  const next = NEXT1[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    path[depth] = m;
    phase1(depth + 1, togo - 1, FLIP_M[flip * 18 + m], TWIST_M[twist * 18 + m], SLICE_M[slice * 18 + m], (m / 3) | 0);
    if (stopFlag) return;
  }
}
// Solve one cubie state with a node budget cap (absolute `spent` value).
// Returns the best move list found, or null.
function solveState(cube, cap, first) {
  C0 = coordsOf(cube);
  const slice0 = (C0.frtobr / 24) | 0;
  best = null; bestLen = MAX_LEN + 1; firstOnly = first; stopFlag = false;
  budget = cap;
  for (let d1 = 0; d1 < bestLen && !stopFlag; d1++) {
    phase1(0, d1, C0.flip, C0.twist, slice0, 6);
  }
  return best;
}
function invertSeq(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    out.push(((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : 2 - (m % 3)));
  }
  return out;
}
function relabelSeq(moves, map) {
  return moves.map((m) => map[(m / 3) | 0] * 3 + (m % 3));
}
// Solve one cube across 6 orientations (3 axes x cube/inverse) sharing a
// node pool; returns the shortest move list found, or null.
function solveCube(cube, pool) {
  const start = spent;
  let bestMoves = null;
  const axes = [
    { perm: null, pi: null, map: null },
    { perm: ROT_XI, pi: PI_XI, map: MAP_XI },
    { perm: ROT_ZI, pi: PI_ZI, map: MAP_ZI },
  ];
  for (let a = 0; a < axes.length; a++) {
    for (let inv = 0; inv < 2; inv++) {
      if (bestMoves !== null && bestMoves.length <= 17) return bestMoves;
      const cap = start + ((pool * (a * 2 + inv + 1)) / 6);
      let state = axes[a].perm ? rotateCube(cube, axes[a].perm, axes[a].pi) : cube;
      if (inv === 1) state = invertCube(state);
      let moves = solveState(state, cap, false);
      if (moves === null) continue;
      if (inv === 1) moves = invertSeq(moves);
      if (axes[a].map) moves = relabelSeq(moves, axes[a].map);
      if (bestMoves === null || moves.length < bestMoves.length) bestMoves = moves;
    }
  }
  return bestMoves;
}

// ------------------------------------------------------------------ driver
buildTables();
buildPruning();

const TOTAL_BUDGET = 110000000; // node budget for the whole set: practice saturates here (220M scores identical); ~11 s single-core, far inside the 60 s wall
const ids = readdirSync(INPUT_DIR).sort();
let remaining = TOTAL_BUDGET;
for (let idx = 0; idx < ids.length; idx++) {
  const id = ids[idx];
  const cube = fromFacelets(readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const left = ids.length - idx;
  const pool = Math.floor(remaining / left);
  const before = spent;
  let moves = solveCube(cube, pool);
  if (moves === null) {
    // emergency: first-solution-only search, extra budget
    moves = solveState(cube, spent + 3000000, true) ?? [];
  }
  remaining -= (spent - before);
  if (remaining < 0) remaining = 0;
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
