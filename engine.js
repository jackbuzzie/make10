// make10 puzzle engine: solver, evaluator and daily carriage.
// Pure (no page needed): also loaded by tools/ and copied into the stats worker by worker/extract.mjs.
'use strict';
const TAP = matchMedia('(hover: hover) and (pointer: fine)').matches ? 'Click' : 'Tap'; // computers with a mouse say Click
// engine (pure; also tested in node)
const EPS = 1e-9;
// 171! is already Infinity to a computer: without the limit, 9!!! would count forever
function factorial(v) { const r = Math.round(v); if (r > 170) return Infinity; let f = 1; for (let k = 2; k <= r; k++) f *= k; return f; }
const LAUNCH = '2026-11-30'; // make10 #0
const MODES = {
  classic:  {name: 'Classic',  adv: false, join: false},
  advanced: {name: 'Advanced', adv: true,  join: false},
  join:     {name: 'Join',     adv: false, join: true},
};
const RAD = '<svg class="rad" viewBox="0 0 12 16" aria-label="square root"><path d="M.8 9.6l2.4-1.1 3 6.6L10 1.2h1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// expression text as HTML, with the drawn square root
const richExpr = s => s.replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c])).replace(/√/g, RAD);
const SYM = {'+': '+', '-': '−', '*': '×', '/': '÷', '^': '^', 'r': '√', '!': '!', '(': '(', ')': ')'};

// solver: one way to make 10 from digits in a fixed order (sub-ranges cached)
const SOLVE_CACHE = new Map();
const keyOf = v => (Math.round(v * 1e9) / 1e9).toString();
const wrapN = (n, need) => n.p < need ? '(' + n.s + ')' : n.s;
function valueSet(ds, mode) {
  const ck = (mode.adv ? 'a' : '') + (mode.join ? 'j' : '') + ':' + ds.join('');
  if (SOLVE_CACHE.has(ck)) return SOLVE_CACHE.get(ck);
  if (SOLVE_CACHE.size > 20000) SOLVE_CACHE.clear();
  const res = new Map();
  const add = n => {
    if (!isFinite(n.v) || Math.abs(n.v) > 1e7) return;
    if (Math.abs(n.v) < 1e-9) n.v = 0;            // rounding noise: treat as exactly 0
    else if (Math.abs(n.v) < 1e-6) return;         // tiny values never help and break the value keys
    const k = keyOf(n.v), cur = res.get(k);
    if (!cur || n.s.length < cur.s.length) res.set(k, n);
  };
  if (ds.length === 1) add({v: ds[0], s: String(ds[0]), p: 4});
  else if (mode.join && ds[0] !== 0) { const s = ds.join(''); add({v: Number(s), s, p: 4}); }
  for (let k = 1; k < ds.length; k++) {
    const L = [...valueSet(ds.slice(0, k), mode).values()], R = [...valueSet(ds.slice(k), mode).values()];
    for (const a of L) for (const b of R) {
      add({v: a.v + b.v, s: wrapN(a, 1) + '+' + wrapN(b, 1), p: 1});
      add({v: a.v - b.v, s: wrapN(a, 1) + '-' + wrapN(b, 2), p: 1});
      add({v: a.v * b.v, s: wrapN(a, 2) + '*' + wrapN(b, 2), p: 2});
      if (Math.abs(b.v) > EPS) add({v: a.v / b.v, s: wrapN(a, 2) + '/' + wrapN(b, 3), p: 2});
      if (mode.adv) { const pw = powNode(a, b); if (pw) add(pw); }
    }
  }
  if (mode.adv) addUnary(res, add);
  SOLVE_CACHE.set(ck, res);
  return res;
}
function powNode(a, b) {
  if (Math.abs(b.v - Math.round(b.v)) > EPS || Math.abs(b.v) > 8 || (Math.abs(a.v) < EPS && b.v <= 0)) return null;
  return {v: Math.pow(a.v, Math.round(b.v)), s: wrapN(a, 4) + '^' + wrapN(b, 3), p: 3};
}
function addUnary(res, add) {
  for (const n of [...res.values()]) { // factorial of a whole number 0–10 (1! and 2! change nothing)
    const r = Math.round(n.v);
    if (!n.f && !n.sq && Math.abs(n.v - r) < EPS && r >= 0 && r <= 10 && r !== 1 && r !== 2) {
      let f = 1; for (let k = 2; k <= r; k++) f *= k;
      add({v: f, s: wrapN(n, 4) + '!', p: 4, f: true});
    }
  }
  for (const n of [...res.values()]) {
    if (n.v > EPS && !n.sq && Math.abs(n.v - 1) > EPS) add({v: Math.sqrt(n.v), s: '√' + wrapN(n, 4), p: 4, sq: true});
  }
}
// top level: look up the matching value directly
// with `out`, collects every match instead of returning the first
function findTarget(ds, mode, T, out) {
  const found = s => { if (out) { out.push(s); return false; } return true; };
  for (let k = 1; k < ds.length; k++) {
    const Lm = valueSet(ds.slice(0, k), mode), Rm = valueSet(ds.slice(k), mode);
    for (const a of Lm.values()) {
      let b, s;
      const hit = (v, f) => (b = Rm.get(keyOf(v))) && Math.abs(f(b.v) - T) < 1e-9;
      if (hit(T - a.v, x => a.v + x) && found(s = wrapN(a, 1) + '+' + wrapN(b, 1))) return s;
      if (hit(a.v - T, x => a.v - x) && found(s = wrapN(a, 1) + '-' + wrapN(b, 2))) return s;
      if (Math.abs(a.v) > EPS && hit(T / a.v, x => a.v * x) && found(s = wrapN(a, 2) + '*' + wrapN(b, 2))) return s;
      if (Math.abs(a.v) > EPS && hit(a.v / T, x => Math.abs(x) > EPS ? a.v / x : NaN) && found(s = wrapN(a, 2) + '/' + wrapN(b, 3))) return s;
      if (mode.adv) for (const e of [1, -1, 2, -2, 3, -3]) { // a^e = T
        if ((b = Rm.get(keyOf(e))) && Math.abs(Math.pow(a.v, e) - T) < 1e-9) { const n = powNode(a, b); if (n && found(n.s)) return n.s; }
      }
    }
  }
  if (mode.join && ds[0] !== 0 && Number(ds.join('')) === T && found(ds.join(''))) return ds.join('');
  return null;
}
// several distinct answers, simplest first; reorderings of the same sum count once
function allAnswers(ds, mode, hard, max = 12) {
  const raw = [];
  for (const p of hard ? [ds] : permutations(ds)) {
    if (raw.length >= 20000) break; // a safety stop only: a lower one cut off later digit orders, so some answers never showed
    findTarget(p, mode, 10, raw);
    if (mode.adv) { const h = []; findTarget(p, mode, 100, h); h.forEach(x => raw.push('√(' + x + ')')); }
  }
  const seen = new Set(), out = [];
  for (const s of raw.sort((a, b) => a.length - b.length)) {
    const shape = answerShape(s); if (!shape) continue; // not a real answer (see answerShape)
    if (seen.has(shape)) continue; // by shape, not characters: (67 − 7) ÷ 6 and (76 − 6) ÷ 7 are two answers
    seen.add(shape); out.push(s);
    if (out.length >= max) break;
  }
  return out;
}
// The answer list (Show answer, counts, "Found them all") keeps answers a person would find:
// null for one that takes the square root of a square (√(x^2), √x × √x), goes through a step that isn't a whole
// number or simple fraction (√3!), or a number over 150 ((3 × √4)! = 720); otherwise a key that's the same for
// answers that only differ by × 1, ÷ 1 or ^ 1 ((3! + 4) × (4 − 3) and (3! + 4) ÷ (4 − 3) are one answer)
function answerShape(s) {
  let i = 0;
  const nice = v => isFinite(v) && Math.abs(v) <= 150 && [1, 2, 3, 4, 5, 6, 8, 9, 10, 12].some(k => Math.abs(v * k - Math.round(v * k)) < 1e-9);
  const node = (v, key, op, l, r) => { if (!nice(v)) throw 0; return {v, key, op, l, r}; };
  // + − chains and × ÷ chains are keyed as a sorted list of signed terms, so regrouping or reordering
  // doesn't make a new answer (4! − 3! − 4! ÷ 3 is the same as 4! − (3! + 4! ÷ 3))
  const terms = (n, kind) => n.kind === kind ? n.terms : [(kind === 'a' ? '+' : '*') + n.key];
  const flip = t => t.map(x => ({'+': '-', '-': '+', '*': '/', '/': '*'})[x[0]] + x.slice(1));
  const chain = (v, kind, ts) => { const n = node(v, kind + '[' + ts.slice().sort().join(',') + ']'); n.kind = kind; n.terms = ts; return n; };
  const one = n => Math.abs(n.v - 1) < 1e-9;
  function expr() { let l = term(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], r = term(); const rt = terms(r, 'a'); l = chain(o === '+' ? l.v + r.v : l.v - r.v, 'a', terms(l, 'a').concat(o === '+' ? rt : flip(rt))); } return l; }
  function term() {
    let l = power();
    while (s[i] === '*' || s[i] === '/') {
      const o = s[i++], r = power();
      if (o === '/' && Math.abs(r.v) < 1e-9) throw 0;
      const v = o === '*' ? l.v * r.v : l.v / r.v;
      if (one(r)) { l = {...l, v}; continue; } // × 1, ÷ 1: same answer
      if (o === '*' && one(l)) { l = r; continue; }
      const rt = terms(r, 'm'), lt = terms(l, 'm');
      const n = chain(v, 'm', lt.concat(o === '*' ? rt : flip(rt))); n.op = o; n.l = l; n.r = r; l = n;
    }
    return l;
  }
  function power() { const b = unary(); if (s[i] !== '^') return b; i++; const e = power(); const v = Math.pow(b.v, e.v); return one(e) ? node(v, b.key) : node(v, '(' + b.key + '^' + e.key + ')', '^', b, e); }
  function unary() {
    if (s[i] === '√') {
      i++; const a = unary(), v = Math.sqrt(a.v);
      if (a.op === '^' && Math.abs(a.r.v - 2) < 1e-9) throw 0; // √(x^2)
      if (a.op === '*' && Math.abs(a.l.v - a.r.v) < 1e-9) throw 0; // √(x × x)
      return node(v, 'r' + a.key);
    }
    let n = prim();
    while (s[i] === '!') { i++; const r = Math.round(n.v); if (Math.abs(n.v - r) > 1e-9 || r < 0) throw 0; let f = 1; for (let k = 2; k <= r; k++) f *= k; n = node(f, 'f' + n.key); }
    return n;
  }
  function prim() {
    if (s[i] === '(') { i++; const v = expr(); i++; return v; }
    let d = ''; while (/[0-9]/.test(s[i] || '')) d += s[i++];
    if (!d) throw 0; return node(Number(d), d);
  }
  try { const r = expr(); return i === s.length ? r.key : null; } catch (e) { return null; }
}
function solveOrdered(ds, mode) {
  const direct = findTarget(ds, mode, 10);
  if (direct) return direct;
  if (mode.adv) { const h = findTarget(ds, mode, 100); if (h) return '√(' + h + ')'; } // √100 = 10
  return null;
}

function permutations(a) {
  if (a.length <= 1) return [a.slice()];
  const out = [], seen = new Set();
  a.forEach((x, i) => {
    if (seen.has(x)) return; seen.add(x);
    for (const p of permutations(a.slice(0, i).concat(a.slice(i + 1)))) out.push([x, ...p]);
  });
  return out;
}

function solve(ds, mode, hard) {
  if (hard) return solveOrdered(ds, mode);
  for (const p of permutations(ds)) { const s = solveOrdered(p, mode); if (s) return s; }
  return null;
}

// tokens: {t:'d', i, v} digit tile, {t:'o', v} operator
// brackets work like a calculator: any left open are closed at the end, and a ")" with no "(" before it
// gets one added at the very start (so "7 − 4)! + 8 − 4" means "(7 − 4)! + 8 − 4")
// a minus in front of a number (start, after "(" or another operator) is a negative sign: shown without spaces
function isNegSign(tokens, k) {
  const t = tokens[k], p = tokens[k - 1];
  return t && t.t === 'o' && t.v === '-' && (!p || (p.t === 'o' && p.v !== ')' && p.v !== '!'));
}
function balanceBrackets(tokens) {
  let depth = 0, lead = 0;
  for (const t of tokens) {
    if (t.t !== 'o') continue;
    if (t.v === '(') depth++;
    else if (t.v === ')') { if (depth) depth--; else lead++; }
  }
  if (!lead && !depth) return tokens;
  return [...Array(lead)].map(() => ({t: 'o', v: '('})).concat(tokens, [...Array(depth)].map(() => ({t: 'o', v: ')'})));
}
function evaluate(tokens, digits, mode, hard) {
  // merge adjacent digits into numbers
  const items = [];
  for (const tk of tokens) {
    if (tk.t === 'd') {
      const last = items[items.length - 1];
      if (last && last.t === 'n') {
        if (!mode.join) throw new Error('Put an operator between digits, or turn on Join');
        if (last.s === '0') throw new Error('Numbers can\'t start with 0');
        last.s += tk.v; last.v = Number(last.s); continue;
      }
      if (last && last.v === ')') items.push({t: 'o', v: '*'}); // (6)3 = (6)×3
      items.push({t: 'n', s: String(tk.v), v: tk.v});
    } else {
      if ((tk.v === '(' || tk.v === 'r') && items.length && (items[items.length - 1].t === 'n' || items[items.length - 1].v === ')' || items[items.length - 1].v === '!')) items.push({t: 'o', v: '*'}); // like a calculator: 3(6) = 3×(6), 3√4 = 3×√4
      const last = items[items.length - 1];
      if (tk.v === '!' && (!last || (last.t === 'o' && last.v !== ')' && last.v !== '!'))) throw new Error('! goes straight after a number or bracket');
      items.push({t: 'o', v: tk.v});
    }
    if (tk.t === 'd') {
      const last = items[items.length - 1], prev = items[items.length - 2];
      if (prev && prev.t === 'o' && prev.v === '!' && last.t === 'n') throw new Error('Put an operator after !');
    }
  }
  if (!mode.adv && items.some(x => x.v === '^' || x.v === 'r' || x.v === '!')) throw new Error('Powers, roots and factorials need Advanced operators');
  let pos = 0;
  const peek = () => items[pos], take = () => items[pos++];
  const isOp = (x, v) => x && x.t === 'o' && x.v === v;
  function expr() {
    let v = term();
    while (isOp(peek(), '+') || isOp(peek(), '-')) { const o = take().v; const r = term(); v = o === '+' ? v + r : v - r; }
    return v;
  }
  function term() {
    let v = neg();
    while (isOp(peek(), '*') || isOp(peek(), '/')) {
      const o = take().v; const r = neg();
      if (o === '/' && Math.abs(r) < EPS) throw new Error('Can\'t divide by zero');
      v = o === '*' ? v * r : v / r;
    }
    return v;
  }
  // a minus sign in front of a number or bracket: −3 + 4, (−3 + 4), 3 × −2 (as usual, −3^2 is −(3^2))
  function neg() {
    if (isOp(peek(), '-')) { take(); return -neg(); }
    return power();
  }
  function power() {
    const b = root();
    if (isOp(peek(), '^')) {
      take(); const e = power();
      if (Math.abs(b) < EPS && e <= 0) throw new Error('0 to that power is undefined');
      const r = Math.pow(b, e);
      if (!isFinite(r) || isNaN(r)) throw new Error('That power doesn\'t give a real number');
      return r;
    }
    return b;
  }
  function root() {
    if (isOp(peek(), 'r')) {
      take(); const v = root();
      if (v < -EPS) throw new Error('Can\'t take the square root of a negative');
      return Math.sqrt(Math.max(0, v));
    }
    return post();
  }
  function post() {
    let v = primary();
    while (isOp(peek(), '!')) {
      take();
      const r = Math.round(v);
      if (Math.abs(v - r) > EPS || r < 0) throw new Error('Factorials only work on whole numbers 0 or more');
      if (r > 20) throw new Error('That factorial is too big');
      let f = 1; for (let k = 2; k <= r; k++) f *= k; v = f;
    }
    return v;
  }
  function primary() {
    const x = take();
    if (!x) throw new Error('Unfinished expression');
    if (x.t === 'n') return x.v;
    if (x.v === '(') {
      const v = expr();
      if (!isOp(take(), ')')) throw new Error('Missing a closing bracket');
      return v;
    }
    throw new Error('Unexpected ' + SYM[x.v]);
  }
  if (!items.length) throw new Error('Unfinished expression');
  const v = expr();
  if (pos < items.length) throw new Error(isOp(peek(), ')') ? 'Too many closing brackets' : 'Unexpected ' + (SYM[peek().v] || peek().v));
  const used = tokens.filter(t => t.t === 'd').map(t => t.i);
  return {value: v, complete: used.length === digits.length, ordered: used.every((x, k) => x === k)};
}

// sydney date + seeded daily carriage
function sydneyDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);
}
function dayNumber(dateStr) {
  return Math.round((Date.parse(dateStr + 'T00:00:00Z') - Date.parse(LAUNCH + 'T00:00:00Z')) / 864e5);
}
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function randomDigits(rnd) { return Array.from({length: 4}, () => Math.floor(rnd() * 10)); }
// daily carriage: any number solvable in at least one mode
const LOOSEST = {adv: true, join: true};
// hand-picked carriages for particular days (everything else is generated)
const PINNED = {'2026-12-02': [3, 2, 9, 5], '2026-12-03': [3, 4, 3, 4], '2026-12-04': [4, 7, 3, 6], '2026-12-05': [2, 2, 9, 4], '2026-12-06': [2, 7, 3, 9],
  '2026-12-07': [9, 3, 5, 2], '2026-12-08': [4, 6, 3, 4], '2026-12-09': [6, 2, 4, 3], '2026-12-10': [3, 4, 6, 8], '2026-12-11': [5, 7, 2, 3], '2026-12-12': [7, 4, 8, 6], '2026-12-13': [8, 2, 6, 4]};
function dailyDigits(dateStr) {
  if (PINNED[dateStr]) return PINNED[dateStr].slice();
  const rnd = mulberry32(hashStr('make10:' + dateStr));
  const pinned = new Set(Object.values(PINNED).map(d => d.join('')));
  for (;;) { const d = randomDigits(rnd); if (solve(d, LOOSEST, false) && !pinned.has(d.join(''))) return d; }
}
// settings by how many tricks they need: any digit order 1, joining 1, advanced operators 1.5
const SETTING_COSTS = ['hard', 'easy'].flatMap(diff => ['simple', 'advanced'].flatMap(ops => ['off', 'on'].map(join =>
  ({diff, ops, join, cost: (diff === 'easy' ? 1 : 0) + (join === 'on' ? 1 : 0) + (ops === 'advanced' ? 1.5 : 0)})))).sort((a, b) => a.cost - b.cost);
function fmtTime(ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function prettyExpr(s) { return s.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/([+−×÷])/g, ' $1 '); }

if (typeof module !== 'undefined') { module.exports = {allAnswers, solve, solveOrdered, evaluate, dailyDigits, dayNumber, sydneyDate, MODES, prettyExpr}; }
