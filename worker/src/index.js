// make10 stats API (Cloudflare Worker + D1)
//   POST /result  {day, device, solved, time, answer, diff, ops, join}  -> stats
//   GET  /stats?day=YYYY-MM-DD&device=ID                               -> stats
//   GET  /ratings                                                       -> {ratings: {day: stars}}  (past days with enough players)
//   POST /extra   {day, device, answer, diff, ops, join}                -> how many others found it
//   POST /play    {device, digits, outcome, time, answer, diff, ops, join, start_cfg, hint_ms} -> {ok}  (unlimited plays)
//   POST /start   {day, device, pwa}                                    -> {ok}  (today's daily started)
//   pwa: 1 when played from the home screen icon (on /result, /play and /start)
//   POST /sync    {device, action: new|link|pull|push|unlink, code, data} -> {code, devices, data}  (devices that share progress)
import {EPS, dailyDigits, evaluate} from './game.js';
import {tokensFrom, canonical} from './canon.js';

const ORIGINS = [/^https:\/\/(www\.)?make10game\.com$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/, DEVICE_RE = /^[a-z0-9]{8,40}$/;
const MAX_PER_IP_PER_DAY = 40;

const pwaOf = b => b.pwa === 1 || b.pwa === true ? 1 : b.pwa === 0 || b.pwa === false ? 0 : null; // null: older page
const sydney = d => new Intl.DateTimeFormat('en-CA', {timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit'}).format(d);

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.some(r => r.test(o)) ? o : 'https://make10game.com',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}
const json = (req, body, status = 200) =>
  new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(req)}});

async function hashIp(ip, day) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('make10:' + day + ':' + ip));
  return [...new Uint8Array(buf).slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// whole-day numbers, kept briefly so a rush of players doesn't re-read every row each time
const dayCache = new Map();
// difficulty, 1-5 stars, from how long the middle player took. Giving up counts as very slow. Null until enough have played.
const RATE_MIN = 10, STAR_S = [30, 50, 75, 120];
function starsOf(rows) { // [{solved, time_ms}]
  if (rows.length < RATE_MIN) return null;
  const t = rows.map(r => r.solved ? r.time_ms / 1000 : 900).sort((a, b) => a - b), n = t.length;
  const mid = n % 2 ? t[n >> 1] : (t[n / 2 - 1] + t[n / 2]) / 2;
  return 1 + STAR_S.filter(x => mid >= x).length;
}
// midnight in Sydney at the end of a day: the rating is locked then, though a late result can still arrive
function endOf(day) {
  const z = Date.parse(day + 'T00:00:00Z') + 864e5;
  for (const h of [11, 10]) if (sydney(new Date(z - h * 36e5)) !== day && sydney(new Date(z - h * 36e5 - 1)) === day) return z - h * 36e5;
  return z;
}
let ratingsHit = null;
async function ratings(db) { // every past day with a rating
  if (ratingsHit && Date.now() - ratingsHit.at < 300000) return ratingsHit.v;
  const today = sydney(new Date()), by = {}, v = {};
  for (const r of (await db.prepare('SELECT day, solved, time_ms, created FROM results WHERE day < ?').bind(today).all()).results) (by[r.day] = by[r.day] || []).push(r);
  for (const d in by) { const end = endOf(d), n = starsOf(by[d].filter(r => r.created < end)); if (n) v[d] = n; }
  ratingsHit = {at: Date.now(), v};
  return v;
}

async function dayTotals(db, day) {
  const hit = dayCache.get(day);
  if (hit && Date.now() - hit.at < 15000) return hit.v;
  const {results} = await db.prepare('SELECT solved, time_ms, canon, created FROM results WHERE day = ?').bind(day).all();
  const times = [], answers = {};
  for (const r of results) if (r.solved) { times.push(r.time_ms); answers[r.canon] = (answers[r.canon] || 0) + 1; }
  times.sort((a, b) => a - b);
  const end = endOf(day), v = {players: results.length, times, answers, rate: results.filter(r => r.created < end).map(r => ({solved: r.solved, time_ms: r.time_ms}))};
  dayCache.set(day, {at: Date.now(), v});
  if (dayCache.size > 4) dayCache.delete(dayCache.keys().next().value);
  return v;
}

function histogram(times, mine) {
  const BINS = 12;
  const p90 = times[Math.min(times.length - 1, Math.floor(times.length * 0.9))] || 60000;
  const top = Math.max(p90, mine || 0);
  // a bin width that makes the chart end just past the top time, so the slowest time sits in the last bin
  // (whole-second bins up to a minute wide, then 5 s steps; at least 2 s)
  const raw = top / BINS, unit = raw < 60000 ? 1000 : 5000;
  const step = Math.max(2000, Math.ceil((raw + 1) / unit) * unit);
  const counts = new Array(BINS).fill(0);
  for (const t of times) counts[Math.min(BINS - 1, Math.floor(t / step))]++;
  return {step, counts, mine: mine != null ? Math.min(BINS - 1, Math.floor(mine / step)) : null};
}

// a player's devices: every device linked to this one's Sync code (one player, many devices), or just this one
async function myDevices(db, device) {
  const code = DEVICE_RE.test(device) ? await db.prepare('SELECT code FROM sync_devices WHERE device = ?').bind(device).first('code') : null;
  if (!code) return [device];
  const ds = (await db.prepare('SELECT device FROM sync_devices WHERE code = ?').bind(code).all()).results.map(r => r.device);
  return ds.includes(device) ? ds : [...ds, device];
}
const qs = a => a.map(() => '?').join(',');

async function stats(db, day, device) {
  const mine = await myDevices(db, device);
  let [t, me] = await Promise.all([
    dayTotals(db, day),
    // your first solve, on whichever of your devices it was made
    db.prepare('SELECT solved, time_ms, canon FROM results WHERE day = ? AND device IN (' + qs(mine) + ') ORDER BY solved DESC, created LIMIT 1').bind(day, ...mine).first(),
  ]);
  // a fresh result can miss the briefly cached day totals: count it in so your own bar isn't empty
  if (me && me.solved && !t.times.includes(me.time_ms)) t = {...t, players: t.players + 1, times: [...t.times, me.time_ms].sort((a, b) => a - b), rate: [...t.rate, me]};
  const solvers = t.times.length;
  const out = {day, stars: starsOf(t.rate), rateMin: RATE_MIN, players: t.players, solved: solvers, solveRate: t.players ? Math.round(100 * solvers / t.players) : null, histogram: histogram(t.times, me && me.solved ? me.time_ms : null)};
  if (me && me.solved) {
    const slower = solvers - upperBound(t.times, me.time_ms);
    out.fasterThan = solvers > 1 ? Math.round(100 * slower / (solvers - 1)) : null;
    out.sameAnswer = t.answers[me.canon] || 1;
    out.answerShare = Math.round(100 * out.sameAnswer / solvers);
    out.answerKinds = Object.keys(t.answers).length;
  }
  return out;
}
function upperBound(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m; } return lo; }

async function submit(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, {error: 'bad json'}, 400); }
  const {day, device} = b;
  if (!DAY_RE.test(day || '') || !DEVICE_RE.test(device || '')) return json(req, {error: 'bad request'}, 400);
  const now = new Date();
  if (day !== sydney(now) && day !== sydney(new Date(now - 864e5))) return json(req, {error: 'that carriage has closed'}, 400);
  const diff = b.diff === 'easy' ? 'easy' : 'hard', ops = b.ops === 'advanced' ? 'advanced' : 'simple', join = b.join === 'on' ? 'on' : 'off';
  const solved = b.solved ? 1 : 0;
  let time = null, canon = null, answer = null;
  if (solved) {
    time = Math.round(Number(b.time));
    if (!(time >= 1000 && time < 864e5)) return json(req, {error: 'bad time'}, 400);
    const digits = dailyDigits(day);
    const tokens = tokensFrom(b.answer, digits);
    if (!tokens) return json(req, {error: 'bad answer'}, 400);
    let r;
    try { r = evaluate(tokens, digits, {adv: ops === 'advanced', join: join === 'on'}, diff === 'hard'); } catch { return json(req, {error: 'bad answer'}, 400); }
    if (!r.complete || Math.abs(r.value - 10) > EPS || (diff === 'hard' && !r.ordered) || new Set(tokens.filter(x => x.t === 'd').map(x => x.i)).size !== 4)
      return json(req, {error: 'that doesn\'t make 10'}, 400);
    canon = canonical(tokens); answer = b.answer;
    if (!canon) return json(req, {error: 'bad answer'}, 400);
  } else if (b.time != null) { // gave up: how long they tried (not used in the solve-time stats)
    const t = Math.round(Number(b.time));
    if (t >= 0 && t < 864e5) time = t;
  }
  const ip = await hashIp(req.headers.get('CF-Connecting-IP') || '', day);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM results WHERE day = ? AND ip = ?').bind(day, ip).first('n');
  if (n >= MAX_PER_IP_PER_DAY) return json(req, {error: 'too many'}, 429);
  // first finish of the day counts; later ones (Play again) go to /extra
  // how far in the hint was used, if it was (for hint stats)
  const h = b.hint_ms == null ? null : Math.round(Number(b.hint_ms));
  const hintMs = h >= 0 && h < 864e5 ? h : null;
  const tr = (b.tries == null ? NaN : Math.round(Number(b.tries))), tries = tr >= 0 && tr < 10000 ? tr : null; // wrong sums before solving
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO results (day, device, solved, time_ms, canon, answer, diff, ops, join_, ip, created, hint_ms, tries, pwa) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(day, device, solved, time, canon, answer, diff, ops, join, ip, Date.now(), hintMs, tries, pwaOf(b)).run();
  if (ins.meta.changes) dayCache.delete(day);
  return json(req, await stats(env.DB, day, device));
}

// Play again: another answer found after the first solve. Saved (one row per device and answer) without changing
// the first-solve stats; replies with how many other players have found it
//   POST /extra {day, device, answer, diff, ops, join}  -> {others}
const MAX_EXTRA_PER_IP_PER_DAY = 300;
async function extra(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, {error: 'bad json'}, 400); }
  const {day, device} = b;
  if (!DAY_RE.test(day || '') || !DEVICE_RE.test(device || '')) return json(req, {error: 'bad request'}, 400);
  const now = new Date();
  if (day !== sydney(now) && day !== sydney(new Date(now - 864e5))) return json(req, {error: 'that carriage has closed'}, 400);
  const diff = b.diff === 'easy' ? 'easy' : 'hard', ops = b.ops === 'advanced' ? 'advanced' : 'simple', join = b.join === 'on' ? 'on' : 'off';
  const digits = dailyDigits(day);
  const tokens = tokensFrom(b.answer, digits);
  if (!tokens) return json(req, {error: 'bad answer'}, 400);
  let r;
  try { r = evaluate(tokens, digits, {adv: ops === 'advanced', join: join === 'on'}, diff === 'hard'); } catch { return json(req, {error: 'bad answer'}, 400); }
  if (!r.complete || Math.abs(r.value - 10) > EPS || (diff === 'hard' && !r.ordered) || new Set(tokens.filter(x => x.t === 'd').map(x => x.i)).size !== 4)
    return json(req, {error: 'that doesn\'t make 10'}, 400);
  const canon = canonical(tokens);
  if (!canon) return json(req, {error: 'bad answer'}, 400);
  const ip = await hashIp(req.headers.get('CF-Connecting-IP') || '', day);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM extra WHERE day = ? AND ip = ?').bind(day, ip).first('n');
  if (n >= MAX_EXTRA_PER_IP_PER_DAY) return json(req, {error: 'too many'}, 429);
  const t = b.time == null ? NaN : Math.round(Number(b.time)), time = t >= 0 && t < 864e5 ? t : null; // total clock time it was found
  await env.DB.prepare('INSERT OR IGNORE INTO extra (day, device, canon, answer, diff, ops, join_, ip, created, time_ms) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(day, device, canon, b.answer, diff, ops, join, ip, Date.now(), time).run();
  const mine = await myDevices(env.DB, device);
  const others = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT device FROM results WHERE day = ? AND canon = ? UNION SELECT device FROM extra WHERE day = ? AND canon = ?) WHERE device NOT IN (' + qs(mine) + ')')
    .bind(day, canon, day, canon, ...mine).first('n');
  return json(req, {others});
}

// share of the day's solvers who found an answer, as a first solve or with Play again
//   GET /found?day=YYYY-MM-DD&answer=RAW&device=ID[&diff&ops&join]  -> {solvers, found, first, top, keys, setFirst, setFastest, setSolvers}
//   top: how many found the day's most common answer (Unique answer waits until it's 2 or more); keys: every answer found today
async function found(req, env, url) {
  const day = url.searchParams.get('day') || '', answer = url.searchParams.get('answer') || '';
  if (!DAY_RE.test(day)) return json(req, {error: 'bad request'}, 400);
  const tokens = tokensFrom(answer, dailyDigits(day));
  const canon = tokens && canonical(tokens);
  if (!canon) return json(req, {error: 'bad answer'}, 400);
  // your devices (linked with Sync) count as one player throughout
  const device = url.searchParams.get('device') || '', mine = await myDevices(env.DB, device), isMine = d => mine.includes(d);
  const [t, finders] = await Promise.all([dayTotals(env.DB, day),
    env.DB.prepare('SELECT device FROM results WHERE day = ? AND canon = ? UNION SELECT device FROM extra WHERE day = ? AND canon = ?').bind(day, canon, day, canon).all()]);
  const fd = finders.results.map(r => r.device), mineN = fd.filter(isMine).length, n = fd.length - Math.max(0, mineN - 1);
  // found it first: the earliest of the devices that found it (first solve or Play again)
  let first = false;
  if (DEVICE_RE.test(device) && n > 1) {
    const f = await env.DB.prepare('SELECT device FROM (SELECT device, created FROM results WHERE day = ? AND canon = ? UNION ALL SELECT device, created FROM extra WHERE day = ? AND canon = ?) ORDER BY created LIMIT 1')
      .bind(day, canon, day, canon).first('device');
    first = isMine(f);
  }
  // the setting it was found on: first to solve on it (🐣) and fastest on it (⚡), once 2+ devices have solved on it
  const diff = url.searchParams.get('diff'), ops = url.searchParams.get('ops'), join = url.searchParams.get('join');
  let setFirst = false, setFastest = false, setSolvers = 0;
  if (DEVICE_RE.test(device) && ['easy', 'hard'].includes(diff) && ['simple', 'advanced'].includes(ops) && ['off', 'on'].includes(join)) {
    const rows = (await env.DB.prepare('SELECT device, MIN(created) AS c, MIN(time_ms) AS t FROM (SELECT device, created, time_ms FROM results WHERE day = ? AND solved = 1 AND diff = ? AND ops = ? AND join_ = ? UNION ALL SELECT device, created, time_ms FROM extra WHERE day = ? AND diff = ? AND ops = ? AND join_ = ?) GROUP BY device')
      .bind(day, diff, ops, join, day, diff, ops, join).all()).results;
    const my = rows.filter(r => isMine(r.device)), others = rows.filter(r => !isMine(r.device));
    setSolvers = others.length + (my.length ? 1 : 0);
    if (my.length && others.length) {
      const c = Math.min(...my.map(r => r.c)), ts = my.filter(r => r.t != null).map(r => r.t), tm = ts.length ? Math.min(...ts) : null;
      setFirst = others.every(r => r.c >= c);
      setFastest = tm != null && others.every(r => r.t == null || r.t >= tm);
    }
  }
  const top = await env.DB.prepare('SELECT MAX(c) AS m FROM (SELECT COUNT(*) AS c FROM (SELECT device, canon FROM results WHERE day = ? AND solved = 1 UNION SELECT device, canon FROM extra WHERE day = ?) GROUP BY canon)')
    .bind(day, day).first('m');
  // keys: every different answer found today, so the page can say how many nobody has found yet
  const keys = (await env.DB.prepare('SELECT canon FROM results WHERE day = ? AND solved = 1 UNION SELECT canon FROM extra WHERE day = ?').bind(day, day).all()).results.map(r => r.canon);
  return json(req, {solvers: t.times.length, found: n, first, top, keys, setFirst, setFastest, setSolvers});
}

// Unlimited: one row per carriage played, logged when it ends. outcome: solved | revealed (Show answer) |
// skipped (New without solving) | left (switched tab or closed the page). time_ms: on screen, not counting hidden time.
const OUTCOMES = new Set(['solved', 'revealed', 'skipped', 'left']);
const MAX_PLAYS_PER_IP_PER_DAY = 3000;
async function play(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, {error: 'bad json'}, 400); }
  const {device, digits: ds, outcome} = b;
  if (!DEVICE_RE.test(device || '') || !/^\d{4}$/.test(ds || '') || !OUTCOMES.has(outcome)) return json(req, {error: 'bad request'}, 400);
  const time = Math.round(Number(b.time));
  if (!(time >= 0 && time < 864e5)) return json(req, {error: 'bad time'}, 400);
  const diff = b.diff === 'easy' ? 'easy' : 'hard', ops = b.ops === 'advanced' ? 'advanced' : 'simple', join = b.join === 'on' ? 'on' : 'off';
  const startCfg = /^(easy|hard),(simple|advanced),(on|off)$/.test(b.start_cfg || '') ? b.start_cfg : null;
  const h = b.hint_ms == null ? null : Math.round(Number(b.hint_ms)), hintMs = h >= 0 && h < 864e5 ? h : null;
  const digits = [...ds].map(Number);
  let canon = null, answer = null;
  if (outcome === 'solved') {
    const tokens = tokensFrom(b.answer, digits);
    if (!tokens) return json(req, {error: 'bad answer'}, 400);
    let r;
    try { r = evaluate(tokens, digits, {adv: ops === 'advanced', join: join === 'on'}, diff === 'hard'); } catch { return json(req, {error: 'bad answer'}, 400); }
    if (!r.complete || Math.abs(r.value - 10) > EPS || (diff === 'hard' && !r.ordered) || new Set(tokens.filter(x => x.t === 'd').map(x => x.i)).size !== 4)
      return json(req, {error: 'that doesn\'t make 10'}, 400);
    canon = canonical(tokens); answer = b.answer;
  }
  const day = sydney(new Date()), ip = await hashIp(req.headers.get('CF-Connecting-IP') || '', day);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM plays WHERE day = ? AND ip = ?').bind(day, ip).first('n');
  if (n >= MAX_PLAYS_PER_IP_PER_DAY) return json(req, {error: 'too many'}, 429);
  const tr = (b.tries == null ? NaN : Math.round(Number(b.tries))), tries = tr >= 0 && tr < 10000 ? tr : null;
  await env.DB.prepare('INSERT INTO plays (day, device, digits, outcome, time_ms, canon, answer, diff, ops, join_, start_cfg, hint_ms, ip, created, tries, pwa) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(day, device, ds, outcome, time, canon, answer, diff, ops, join, startCfg, hintMs, ip, Date.now(), tries, pwaOf(b)).run();
  return json(req, {ok: true});
}

// today's daily started (first Start per device and day), so unfinished dailies can be counted
async function start(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, {error: 'bad json'}, 400); }
  const {day, device} = b;
  if (!DAY_RE.test(day || '') || !DEVICE_RE.test(device || '')) return json(req, {error: 'bad request'}, 400);
  const now = new Date();
  if (day !== sydney(now) && day !== sydney(new Date(now - 864e5))) return json(req, {error: 'that carriage has closed'}, 400);
  const ip = await hashIp(req.headers.get('CF-Connecting-IP') || '', day);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM starts WHERE day = ? AND ip = ?').bind(day, ip).first('n');
  if (n >= MAX_PER_IP_PER_DAY) return json(req, {error: 'too many'}, 429);
  await env.DB.prepare('INSERT OR IGNORE INTO starts (day, device, pwa, ip, created) VALUES (?,?,?,?,?)').bind(day, device, pwaOf(b), ip, Date.now()).run();
  return json(req, {ok: true});
}

// Sync: devices that enter the same code share one copy of their progress (results, streaks, badges).
// The page merges its own copy with the group's and pushes the result back; the server only stores it.
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE_RE = /^[A-Z2-9]{8}$/;
const MAX_SYNC_BYTES = 400000, MAX_BAD_CODES_PER_IP_PER_DAY = 30;
function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map(x => CODE_CHARS[x % CODE_CHARS.length]).join('');
}
async function sync(req, env) {
  let b; try { b = await req.json(); } catch { return json(req, {error: 'bad json'}, 400); }
  const {device, action} = b, db = env.DB;
  if (!DEVICE_RE.test(device || '')) return json(req, {error: 'bad request'}, 400);
  const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const group = async c => {
    const g = await db.prepare('SELECT data FROM sync_groups WHERE code = ?').bind(c).first();
    if (!g) return null;
    const n = await db.prepare('SELECT COUNT(*) AS n FROM sync_devices WHERE code = ?').bind(c).first('n');
    // Unlimited solves logged for each of the group's devices
    const solvedBy = Object.fromEntries((await db.prepare("SELECT device, COUNT(*) AS n FROM plays WHERE outcome = 'solved' AND device IN (SELECT device FROM sync_devices WHERE code = ?) GROUP BY device").bind(c).all()).results.map(r => [r.device, r.n]));
    return {code: c, devices: n, data: JSON.parse(g.data || '{}'), solvedBy};
  };
  const link = c => db.prepare('INSERT INTO sync_devices (device, code, created) VALUES (?,?,?) ON CONFLICT(device) DO UPDATE SET code = excluded.code').bind(device, c, Date.now()).run();
  const mine = await db.prepare('SELECT code FROM sync_devices WHERE device = ?').bind(device).first('code');
  if (action === 'new') { // this device's code (made the first time it's asked for)
    if (mine) { const g = await group(mine); if (g) return json(req, g); }
    let c = newCode();
    while (await db.prepare('SELECT 1 FROM sync_groups WHERE code = ?').bind(c).first()) c = newCode();
    await db.prepare('INSERT INTO sync_groups (code, data, updated) VALUES (?,?,?)').bind(c, '{}', Date.now()).run();
    await link(c);
    return json(req, await group(c));
  }
  if (action === 'link') { // join another device's code
    const day = sydney(new Date()), ip = await hashIp(req.headers.get('CF-Connecting-IP') || '', day);
    const bad = await db.prepare('SELECT COUNT(*) AS n FROM sync_fails WHERE day = ? AND ip = ?').bind(day, ip).first('n');
    if (bad >= MAX_BAD_CODES_PER_IP_PER_DAY) return json(req, {error: 'Too many tries today'}, 429);
    const g = CODE_RE.test(code) ? await group(code) : null;
    if (!g) { await db.prepare('INSERT INTO sync_fails (day, ip, created) VALUES (?,?,?)').bind(day, ip, Date.now()).run(); return json(req, {error: "That code doesn't exist"}, 404); }
    await link(code);
    return json(req, await group(code));
  }
  if (action === 'unlink') { await db.prepare('DELETE FROM sync_devices WHERE device = ?').bind(device).run(); return json(req, {ok: true}); }
  if (!mine || mine !== code) return json(req, {error: 'not linked'}, 403);
  if (action === 'pull') return json(req, await group(code));
  if (action === 'push') {
    const data = JSON.stringify(b.data || {});
    if (data.length > MAX_SYNC_BYTES) return json(req, {error: 'too big'}, 413);
    await db.prepare('UPDATE sync_groups SET data = ?, updated = ? WHERE code = ?').bind(data, Date.now(), code).run();
    const n = await db.prepare('SELECT COUNT(*) AS n FROM sync_devices WHERE code = ?').bind(code).first('n');
    return json(req, {ok: true, code, devices: n});
  }
  return json(req, {error: 'bad request'}, 400);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors(req)});
    try {
      if (req.method === 'POST' && url.pathname === '/result') return await submit(req, env);
      if (req.method === 'GET' && url.pathname === '/stats') {
        const day = url.searchParams.get('day') || '', device = url.searchParams.get('device') || '';
        if (!DAY_RE.test(day) || !DEVICE_RE.test(device)) return json(req, {error: 'bad request'}, 400);
        return json(req, await stats(env.DB, day, device));
      }
      if (req.method === 'GET' && url.pathname === '/ratings') return json(req, {ratings: await ratings(env.DB)});
      if (req.method === 'POST' && url.pathname === '/extra') return await extra(req, env);
      if (req.method === 'GET' && url.pathname === '/found') return await found(req, env, url);
      if (req.method === 'POST' && url.pathname === '/play') return await play(req, env);
      if (req.method === 'POST' && url.pathname === '/start') return await start(req, env);
      if (req.method === 'POST' && url.pathname === '/sync') return await sync(req, env);
      return json(req, {error: 'not found'}, 404);
    } catch (e) {
      return json(req, {error: 'server error'}, 500);
    }
  },
};
