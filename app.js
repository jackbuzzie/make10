// make10 page: everything you see and tap. Needs engine.js loaded first.
'use strict';
// ui
if (typeof document !== 'undefined') (function () {
  const $ = id => document.getElementById(id);
  const mem = {}; // fallback when the browser blocks localStorage (e.g. embedded previews)
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem('m10_' + k); if (v !== null) return JSON.parse(v); } catch (e) {}
      return k in mem ? JSON.parse(mem[k]) : d;
    },
    set(k, v) { mem[k] = JSON.stringify(v); try { localStorage.setItem('m10_' + k, mem[k]); } catch (e) {} },
  };
  // Settings: diff easy|hard (any order / in order), ops simple|advanced, join on|off.
  // Older saves used diff easy|normal|hard, where Easy also meant joining digits.
  function cfg(r) {
    let {diff, ops, join} = r || {};
    if (join !== 'on' && join !== 'off') join = diff === 'easy' || diff == null ? 'on' : 'off';
    if (diff !== 'hard') diff = 'easy';
    if (ops !== 'simple') ops = 'advanced';
    return {diff, ops, join};
  }
  // Unlimited New: the hardest setting the carriage can be solved on
  function hardestStart(ds) {
    const order = ALL_SETTINGS.slice().sort((a, b) => rank(b) - rank(a) || DR[b.diff] - DR[a.diff] || OR[b.ops] - OR[a.ops]);
    return order.find(c => canSolve(ds, c)) || order[order.length - 1];
  }
  // daily starts friendly: Easy | Simple if it works, otherwise the fewest extra tools (Joining before Advanced).
  // Keen players use Play again, and answers that fit a stricter setting count as it anyway.
  function dailyStart(ds) {
    const order = SETTING_COSTS.filter(c => c.diff === 'easy');
    return order.find(c => canSolve(ds, c)) || order[order.length - 1];
  }
  const S = {
    tab: 'daily', ...cfg({diff: store.get('diff', 'hard'), ops: store.get('ops', 'simple'), join: store.get('join', 'off')}),
    get hard() { return this.diff === 'hard'; },
    get m() { return modeOf(this); },
    digits: [], tokens: [], active: false, start: 0, tries: 0, tick: null,
    sessSolved: 0, sessStreak: store.get('uStreak', 0), // Unlimited: kept across visits today: sydneyDate(), day: sydneyDate(),
  };
  function modeOf(r) { r = cfg(r); return {adv: r.ops === 'advanced', join: r.join === 'on'}; }
  const cap = s => s[0].toUpperCase() + s.slice(1);
  function label(r) { r = cfg(r); return cap(r.diff) + ' | ' + cap(r.ops) + (r.join === 'on' ? ' | Join' : ''); }
  function setCfg(r) { Object.assign(S, cfg(r)); }
  saveCfg(true); // store settings in the current format
  function saveCfg(load) { store.set('diff', S.diff); store.set('ops', S.ops); store.set('join', S.join); if (!load) store.set('cfgAt', Date.now()); } // cfgAt: when you last chose them (Sync keeps the latest)

  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2000); }
  function feedback(msg, cls) { const f = $('feedback'); f.innerHTML = richExpr(msg || ''); f.className = 'feedback' + (msg ? ' show ' + cls : ''); }

  // options
  // difficulty ranks: higher is harder (Simple is harder than Advanced: fewer tools)
  const DR = {easy: 0, hard: 1}, OR = {advanced: 0, simple: 1}, JR = {on: 0, off: 1};
  const rank = c => DR[c.diff] + OR[c.ops] + JR[c.join];
  const ALL_SETTINGS = ['easy', 'hard'].flatMap(d => ['simple', 'advanced'].flatMap(o => ['on', 'off'].map(j => ({diff: d, ops: o, join: j}))));
  // Every answer on a setting takes a while to work out (seconds on a slow device), so a background worker does it
  // (warm) as soon as a carriage is on screen, and nothing on the page waits: anything needing the list runs in
  // warm(digits).then(...). answersFor works it out on the spot if it isn't ready.
  const ansCache = {}, ansKey = (d, c) => d.join('') + ' ' + c.diff + c.ops + c.join;
  function answersFor(digits, c) { c = cfg(c); const k = ansKey(digits, c); return ansCache[k] || (ansCache[k] = allAnswers(digits, modeOf(c), c.diff === 'hard', 999)); }
  const isWarm = d => ALL_SETTINGS.every(c => ansCache[ansKey(d, c)]);
  const warmJobs = []; let warmWorker = null, warmBusy = null;
  function warm(digits, passing) { // passing: the carriage on screen: goes first, and is dropped if you've moved on before its turn
    const d = digits.slice(), k = d.join('');
    if (isWarm(d)) return Promise.resolve();
    if (passing) for (let i = warmJobs.length - 1; i >= 0; i--) if (warmJobs[i].passing && warmJobs[i].k !== k) warmJobs.splice(i, 1);
    let j = [warmBusy, ...warmJobs].find(x => x && x.k === k);
    if (!j) { j = {k, d, passing}; j.p = new Promise(res => { j.res = res; }); if (passing) warmJobs.unshift(j); else warmJobs.push(j); }
    else if (passing && j !== warmBusy) { warmJobs.splice(warmJobs.indexOf(j), 1); warmJobs.unshift(j); }
    if (!passing) j.passing = false;
    warmNext(); return j.p;
  }
  function warmDone() { const j = warmBusy; warmBusy = null; j.res(); warmNext(); }
  function warmHere() { // no worker: one setting at a time, letting the page breathe in between
    const j = warmBusy, c = ALL_SETTINGS.find(c => !ansCache[ansKey(j.d, c)]);
    if (!c) return warmDone();
    answersFor(j.d, c); setTimeout(warmHere, 30);
  }
  function warmNext() {
    if (warmBusy || !warmJobs.length) return;
    warmBusy = warmJobs.shift();
    if (warmWorker === null) {
      try {
        const src = [...document.scripts].find(x => /\/engine\.js/.test(x.src)).src;
        const code = 'self.matchMedia=()=>({matches:false});importScripts(' + JSON.stringify(src) + ');onmessage=e=>postMessage(e.data.map(j=>allAnswers(j.d,j.m,j.h,999)))';
        warmWorker = new Worker(URL.createObjectURL(new Blob([code], {type: 'text/javascript'})));
        warmWorker.onmessage = e => { ALL_SETTINGS.forEach((c, i) => { ansCache[ansKey(warmBusy.d, c)] = e.data[i]; }); warmDone(); };
        warmWorker.onerror = () => { warmWorker = false; if (warmBusy) warmHere(); };
      } catch (e) { warmWorker = false; }
    }
    if (!warmWorker) { setTimeout(warmHere, 30); return; }
    warmWorker.postMessage(ALL_SETTINGS.map(c => ({d: warmBusy.d, m: modeOf(c), h: c.diff === 'hard'})));
  }
  function stricter(c, b) {
    c = cfg(c); b = cfg(b);
    return DR[c.diff] >= DR[b.diff] && OR[c.ops] >= OR[b.ops] && JR[c.join] >= JR[b.join] && rank(c) > rank(b);
  }
  function allowedNow(c) { return true; } // Play again: any setting
  // greys out a setting the carriage on screen can't be solved with (daily mid-run, unlimited)
  const canCache = {};
  function canSolve(d, c) { c = cfg(c); const k = ansKey(d, c); return k in canCache ? canCache[k] : (canCache[k] = !!solve(d, modeOf(c), c.diff === 'hard')); }
  function possible(c) { return !S.digits.length || canSolve(S.digits, c); }
  // Play again: a setting is greyed out (with ✓) once you've found every answer it would add; turning something
  // off counts every answer still allowed. Answers count once however they're ordered (answer keys)
  const comboKeys = {};
  function keysFor(c) {
    const k = S.digits.join('') + ':' + c.diff + c.ops + c.join;
    if (!comboKeys[k]) comboKeys[k] = new Set(answersFor(S.digits, c)
      .map(a => { const r = textToRaw(prettyExpr(a)); return r && canonKey(r); }).filter(Boolean));
    return comboKeys[k];
  }
  function foundKeys() {
    const rec = timed() && dailyRecord(); if (!rec || !rec.solved) return null;
    const got = new Set();
    levelsOf(rec).forEach((l, i) => answersOf(l, rec).forEach((a, k) => {
      const raw = (l.raws && l.raws[k]) || (i === 0 && k === 0 && rec.raw) || textToRaw(a); const key = raw && canonKey(raw); if (key) got.add(key);
    }));
    return got;
  }
  // a looser setting (Easy, Advanced or Join) is greyed out when it adds no new answers to the current one,
  // so nobody hunts for, say, a joined answer that doesn't exist (same sums reordered count as the same answer)
  function addsAnswers(next) {
    const cur = cfg(S); next = cfg(next);
    if (!S.digits.length || rank(next) >= rank(cur)) return true;
    if (!isWarm(S.digits)) { optionsWhenWarm(); return true; } // greyed out once the answers are in
    const now = keysFor(cur);
    return [...keysFor(next)].some(k => !now.has(k));
  }
  function useful(c) { return possible(c) && addsAnswers(c); }
  let optsFor = null;
  function optionsWhenWarm() { const d = S.digits; if (optsFor === d) return; optsFor = d; warm(d, true).then(() => { optsFor = null; if (S.digits === d) renderOptions(); }); }
  function allFoundFor(next, got) {
    if (!got) return false;
    if (!isWarm(S.digits)) { optionsWhenWarm(); return false; }
    const now = keysFor({diff: S.diff, ops: S.ops, join: S.join}), all = keysFor(next);
    const extra = [...all].filter(k => !now.has(k)), check = extra.length ? extra : [...all];
    return check.length > 0 && check.every(k => got.has(k));
  }
  function modeLocked() { return timed() && !S.active; } // daily: fixed before Start and once done; switchable mid-run
  function renderOptions() {
    if (typeof renderHint === 'function' && S.hint) renderHint(); // a new setting: the hint follows its answers
    const locked = modeLocked(), got = replaying() ? foundKeys() : null;
    document.querySelectorAll('.checks input').forEach(c => {
      c.checked = c.value === S[c.dataset.group];
      const alt = 'toggle' in c.dataset ? (c.checked ? 'off' : 'on') : c.value; // the value a tap would switch to
      const next = {diff: S.diff, ops: S.ops, join: S.join, [c.dataset.group]: alt};
      const done = !c.checked && !!got && useful(next) && allFoundFor(next, got);
      const can = c.checked && !('toggle' in c.dataset) || (allowedNow(next) && useful(next) && !done);
      c.disabled = locked || !can;
      c.closest('.check').classList.toggle('off', !can && !locked);
      c.closest('.check').classList.toggle('all-found', done && !locked);
      c.closest('.check').title = done && !locked ? 'All found' : '';
    });
    document.querySelectorAll('.checks').forEach(g => g.classList.toggle('locked', locked));
    $('board').classList.toggle('adv-on', S.m.adv);
    $('carriageMode').textContent = label(S);
  }
  document.querySelectorAll('.checks input').forEach(c => c.addEventListener('change', () => {
    const v = 'toggle' in c.dataset ? (c.checked ? 'on' : 'off') : c.value;
    const next = {diff: S.diff, ops: S.ops, join: S.join, [c.dataset.group]: v};
    if (!modeLocked() && allowedNow(next) && useful(next)) { S[c.dataset.group] = v; store.set(c.dataset.group, v); }
    onOptionsChanged(); // re-ticks exactly one box per group
  }));
  // does what's typed so far still follow the (new) settings?
  function fitsSettings(tokens) {
    const ds = tokens.filter(t => t.t === 'd');
    if (S.hard && ds.some((t, k) => t.i !== k)) return false; // digits out of order
    if (!S.m.adv && tokens.some(t => t.v === '^' || t.v === 'r' || t.v === '!')) return false;
    if (!S.m.join && tokens.some((t, k) => t.t === 'd' && tokens[k + 1] && tokens[k + 1].t === 'd')) return false;
    return true;
  }
  function onOptionsChanged() {
    renderOptions();
    const keep = fitsSettings(S.tokens); // keep the sum unless it breaks the new settings
    if (S.tab === 'unlimited') { // keep the same carriage
      if (S.revealed) return;
      // same carriage (settings it can't be solved with are greyed out)
      if (!keep) { S.tokens = []; S.cur = 0; }
      S.active = true; feedback(''); renderExpr();
    }
    else if (S.active) { // switch mode mid-run: same clock
      if (!keep) { S.tokens = []; S.cur = 0; }
      saveProgress(); renderExpr();
      feedback('');
    } else showDaily();
  }

  // board
  function renderDigits(hidden) {
    const box = $('digits'); box.innerHTML = '';
    const usedIdx = new Set(S.tokens.filter(t => t.t === 'd').map(t => t.i));
    const nextIdx = S.hard ? S.digits.findIndex((_, i) => !usedIdx.has(i)) : -1;
    const canEasy = S.hard && allowedNow({...cfg(S), diff: 'easy'}) && useful({...cfg(S), diff: 'easy'});
    S.digits.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'digit' + (hidden ? ' hidden' : '') + (usedIdx.has(i) ? ' used' : '') + (S.hard && i === nextIdx && S.active ? ' next' : '');
      b.textContent = hidden ? '' : d;
      b.disabled = hidden || !S.active || (!usedIdx.has(i) && S.hard && i !== nextIdx && !canEasy); // out of order switches to Easy where it can
      if (usedIdx.has(i)) b.title = TAP + ' to remove';
      b.addEventListener('click', () => usedIdx.has(i) ? removeDigit(i) : pushDigit(i));
      box.appendChild(b);
    });
  }
  // S.cur is the cursor: where the next digit or operator goes (0 = before the first token)
  function clampCur() { if (S.cur == null || S.cur > S.tokens.length) S.cur = S.tokens.length; if (S.cur < 0) S.cur = 0; }
  function insertTok(tok) { clampCur(); S.tokens.splice(S.cur, 0, tok); S.cur++; }
  function backspace() { clampCur(); if (S.cur > 0) { S.tokens.splice(S.cur - 1, 1); S.cur--; } feedback(''); renderExpr(); }
  function moveCur(to) { if (!S.active) return; S.cur = to; clampCur(); renderExpr(); }
  function renderExpr() {
    clampCur();
    const e = $('expr');
    if (!S.tokens.length) e.innerHTML = !S.active ? ''
      : TAP === 'Click' ? '' // computers: just the cursor (added below), they'll type
      : '<span class="ph">Tap the numbers and symbols to make 10</span>';
    else {
      let out = '';
      S.tokens.forEach((t, k) => {
        if (S.active && k === S.cur) out += '<span class="caret"></span>';
        const sym = t.t === 'd' ? String(t.v) : t.v === 'r' ? RAD : SYM[t.v];
        const spaced = t.t === 'o' && '+-*/'.includes(t.v) && !isNegSign(S.tokens, k);
        out += '<span class="tk" data-k="' + k + '">' + (spaced ? '&nbsp;' : '') + sym + (spaced ? '&nbsp;' : '') + '</span>';
      });
      e.innerHTML = out;
    }
    if (S.active && S.cur >= S.tokens.length) e.insertAdjacentHTML('beforeend', '<span class="caret"></span>');
    // live preview
    // auto-check: win on 10, red if complete but wrong
    const p = $('preview'); p.textContent = ''; p.className = 'preview';
    let solved = false;
    if (S.tokens.length) {
      try {
        const bt = balanceBrackets(S.tokens);
        const r = evaluate(bt, S.digits, S.m, S.hard);
        const v = Math.abs(r.value - Math.round(r.value)) < EPS ? Math.round(r.value) : +r.value.toFixed(3);
        p.textContent = '= ' + v;
        if (r.complete && (!S.hard || r.ordered)) {
          // solved with brackets filled in: show (and send) the finished sum
          if (Math.abs(r.value - 10) < EPS && S.active && bt !== S.tokens) { S.tokens = bt; S.cur = bt.length; return renderExpr(); }
          if (Math.abs(r.value - 10) < EPS) { p.classList.add('ten'); solved = S.active && JSON.stringify(S.tokens) !== S.justSolved; }
          else {
            p.classList.add('miss');
            const k = S.digits.join('') + ':' + bt.map(t => t.t === 'd' ? 'd' + t.i : t.v).join(''); // a finished sum that misses counts as a wrong try, once
            if (S.active && S.lastMiss !== k) { S.lastMiss = k; S.tries++; if (timed()) saveProgress(); }
          }
        }
      } catch (err) { // incomplete: no preview, but once all four digits are in, say what's wrong (e.g. a minus sign in front of a number)
        if (S.tokens.filter(t => t.t === 'd').length === S.digits.length && err && err.message) { p.textContent = err.message; p.classList.add('miss'); }
      }
    }
    $('exprBox').classList.remove('bad');
    if (S.active) $('exprBox').classList.toggle('ok', !!S.justSolved && JSON.stringify(S.tokens) === S.justSolved);
    renderDigits(false);
    if (solved) win();
  }
  function pushDigit(i) {
    if (!S.active) return;
    if (S.tokens.some(t => t.t === 'd' && t.i === i)) return;
    if (S.hard) {
      const usedIdx = new Set(S.tokens.filter(t => t.t === 'd').map(t => t.i));
      const nextIdx = S.digits.findIndex((_, k) => !usedIdx.has(k));
      if (i !== nextIdx && !autoOn('diff', 'easy', 'Switched to Easy')) return; // out of order: Easy, unless that isn't allowed here
    }
    clampCur();
    const last = S.tokens[S.cur - 1], after = S.tokens[S.cur];
    if (((last && last.t === 'd') || (after && after.t === 'd')) && !S.m.join && !autoOn('join', 'on', 'Joining on')) { feedback('Joining isn\'t available here.', 'info'); return; }
    const tok = {t: 'd', i, v: S.digits[i]};
    // no joined number may start with 0 (05, 08): check the run of digits this one would join
    const run = [...S.tokens.slice(0, S.cur), tok, ...S.tokens.slice(S.cur)];
    let a = S.cur, b = S.cur;
    while (a > 0 && run[a - 1].t === 'd') a--;
    while (b < run.length - 1 && run[b + 1].t === 'd') b++;
    if (b > a && run[a].v === 0) { toast('Numbers can\'t start with 0'); return; }
    insertTok(tok);
    feedback(''); renderExpr();
  }
  // tap a used digit to remove it (in Hard, also remove everything after it)
  function removeDigit(i) {
    if (!S.active) return;
    const k = S.tokens.findIndex(t => t.t === 'd' && t.i === i);
    if (k < 0) return;
    if (S.hard) { S.tokens = S.tokens.slice(0, k); S.cur = k; }
    else { S.tokens.splice(k, 1); S.cur = k; } // the next digit tapped fills this gap
    feedback(''); renderExpr();
  }
  // hint (back Dec 2026 as an opt-in button): appears after 60s (most give-ups came after a minute) on a daily or archive run (not Play again);
  // using it marks the solve 💡 in the share text (no asterisk on times). Each hint points at one answer's route,
  // e.g. 'Try making 18, then take away the 8'; Another steps to a different answer's route. Any answer still counts.
  var HINT_AFTER = 60000;
  function hintOf(a) {
    if (/[\^r!]/.test(a) || /\d\d/.test(a)) return null; // simple, unjoined answers make the clearest hints
    const val = x => { try { const v = Function('return (' + x + ')')(); return Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : null; } catch (e) { return null; } };
    const split = s => {
      let d = 0, pos = -1, pri = 9;
      for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '(') d++; else if (c === ')') d--; else if (!d && i && '+-*/'.includes(c)) { const p = '+-'.includes(c) ? 1 : 2; if (p <= pri) { pri = p; pos = i; } } }
      return pos < 0 ? (s[0] === '(' && s.endsWith(')') ? split(s.slice(1, -1)) : null) : [s.slice(0, pos), s[pos], s.slice(pos + 1)];
    };
    const sp = split(a); if (!sp) return null;
    const [l, o, r] = sp, lv = val(l), rv = val(r), one = x => /^\d$/.test(x);
    if (lv == null || rv == null || lv < 0 || rv < 0) return null;
    if (o === '*') return one(l) && one(r) ? null : 'Try making a ' + lv + ' and a ' + rv + ', then multiply them';
    if (o === '/') return one(r) ? 'Try making ' + lv + ', then divide it by the ' + r : null;
    if (o === '+') return one(r) ? 'Try making ' + lv + ', then add the ' + r : one(l) ? 'Try making ' + rv + ', then add the ' + l : null;
    return one(r) ? 'Try making ' + lv + ', then take away the ' + r : 'Try making ' + lv + ', then take away ' + rv;
  }
  function hintsNow() {
    const out = [];
    for (const a of answersFor(S.digits, S).slice(0, 40)) { const h = hintOf(a); if (h && !out.includes(h)) out.push(h); }
    return out.length ? out : ['Get close to 10 first, then use the last digit to fix it'];
  }
  function hintable() { return timed() && S.active && !S.practice && !S.base; }
  function renderHint() {
    const on = hintable();
    const showBtn = on && !S.hint && Date.now() - S.start >= HINT_AFTER, wasHidden = $('hintBtn').classList.contains('hidden-el');
    $('hintBtn').classList.toggle('hidden-el', !showBtn);
    if (showBtn && wasHidden) { $('hintBtn').classList.remove('arrive'); void $('hintBtn').offsetWidth; $('hintBtn').classList.add('arrive'); } // fade in, pulse twice
    $('hintBox').classList.toggle('hidden-el', !on || !S.hint);
    if (on && S.hint) { const hs = hintsNow(); $('hintText').textContent = hs[(S.hintIdx || 0) % hs.length]; $('hintMore').classList.toggle('hidden-el', hs.length < 2); }
  }
  $('hintBtn').addEventListener('click', () => {
    S.hint = true; S.hintAt = Date.now() - S.start; S.hintIdx = 0; saveProgress(); renderHint();
    if (window.gcEvent) gcEvent('Hint');
  });
  $('hintMore').addEventListener('click', () => { S.hintIdx = (S.hintIdx || 0) + 1; renderHint(); if (window.gcEvent) gcEvent('Hint (another)'); });
  // using Joining or an advanced operator turns that setting on (your result still only counts what your answer used)
  function autoOn(group, v, note) {
    const next = {...cfg(S), [group]: v};
    if (!allowedNow(next) || !useful(next)) return false;
    S[group] = v; store.set(group, v); renderOptions(); toast(note);
    return true;
  }
  // the strictest settings an answer fits: in order → Hard, no ^ √ ! → Simple, no joined digits → no Join
  function answerCfg(tokens) {
    const idx = tokens.filter(t => t.t === 'd').map(t => t.i);
    const joined = tokens.some((t, k) => t.t === 'd' && tokens[k + 1] && tokens[k + 1].t === 'd');
    return {diff: idx.every((x, k) => x === k) ? 'hard' : 'easy', ops: tokens.some(t => t.t === 'o' && '^r!'.includes(t.v)) ? 'advanced' : 'simple', join: joined ? 'on' : 'off'};
  }
  function pushOp(v) {
    if (!S.active) return;
    if ((v === '^' || v === 'r' || v === '!') && !S.m.adv && !autoOn('ops', 'advanced', 'Switched to Advanced')) return;
    insertTok({t: 'o', v}); feedback(''); renderExpr();
  }
  function typeDigit(d) {
    const usedIdx = new Set(S.tokens.filter(t => t.t === 'd').map(t => t.i));
    if (S.hard) {
      const nextIdx = S.digits.findIndex((_, k) => !usedIdx.has(k));
      if (nextIdx >= 0 && S.digits[nextIdx] === d) return pushDigit(nextIdx);
      const j = S.digits.findIndex((x, k) => x === d && !usedIdx.has(k));
      if (j >= 0 && allowedNow({...cfg(S), diff: 'easy'}) && useful({...cfg(S), diff: 'easy'})) return pushDigit(j); // switches to Easy
      if (nextIdx >= 0) feedback('Next digit: ' + S.digits[nextIdx], 'info');
      return;
    }
    const i = S.digits.findIndex((x, k) => x === d && !usedIdx.has(k));
    if (i >= 0) pushDigit(i);
  }
  function submit() {
    if (!S.active) return;
    let r;
    const bt = balanceBrackets(S.tokens);
    try { r = evaluate(bt, S.digits, S.m, S.hard); }
    catch (err) { bad(err.message); return; }
    if (!r.complete) { bad('Use all four digits.'); return; }
    if (S.hard && !r.ordered) { bad('Hard: use the digits in order.'); return; }
    if (Math.abs(r.value - 10) > EPS) {
      const k = S.digits.join('') + ':' + bt.map(t => t.t === 'd' ? 'd' + t.i : t.v).join('');
      if (S.lastMiss !== k) { S.lastMiss = k; S.tries++; if (timed()) saveProgress(); }
      const v = Math.abs(r.value - Math.round(r.value)) < EPS ? Math.round(r.value) : +r.value.toFixed(3);
      bad('That makes ' + v + ', not 10.'); return;
    }
    if (bt !== S.tokens) { S.tokens = bt; S.cur = bt.length; renderExpr(); if (!S.active) return; }
    win();
  }
  function bad(msg) { const b = $('exprBox'); b.classList.remove('bad'); void b.offsetWidth; b.classList.add('bad'); feedback(msg, 'incorrect'); }

  $('exprBox').addEventListener('click', e => {
    if (!S.active) return;
    const tk = e.target.closest('.tk');
    if (!tk) { moveCur(S.tokens.length); return; }
    const r = tk.getBoundingClientRect(), k = Number(tk.dataset.k);
    moveCur(e.clientX < r.left + r.width / 2 ? k : k + 1);
  });
  document.querySelectorAll('#keys .key').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.k;
    if (k === 'clear') { S.tokens = []; S.cur = 0; feedback(''); renderExpr(); }
    else if (k === 'back') backspace();
    else if (k === 'enter') submit();
    else pushOp(k);
  }));
  document.addEventListener('keydown', e => {
    if ($('helpModal').classList.contains('show')) { if (e.key === 'Escape') closeHelp(); return; }
    if ($('syncModal').classList.contains('show')) { if (e.key === 'Escape') closeSync(); else if (e.key === 'Enter' && document.activeElement === $('syncInput')) linkSync(); return; }
    if ($('statsModal').classList.contains('show')) { if (e.key === 'Escape') closeStats(); return; }
    if (S.tab === 'unlimited' && (S.solvedU || S.revealed) && (!S.active || JSON.stringify(S.tokens) === S.justSolved) && e.key === 'Enter') { e.preventDefault(); $('skipBtn').click(); return; }
    if (!S.active || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (/^[0-9]$/.test(k)) typeDigit(Number(k));
    else if ('+-*/()^!'.includes(k)) pushOp(k);
    else if (k === 'x' || k === 'X') pushOp('*');
    else if (k === 'r' || k === 'R') pushOp('r');
    else if (k === 'Backspace') backspace();
    else if (k === 'Delete') { clampCur(); if (S.cur < S.tokens.length) { S.tokens.splice(S.cur, 1); feedback(''); renderExpr(); } }
    else if (k === 'ArrowLeft') moveCur(S.cur - 1);
    else if (k === 'ArrowRight') moveCur(S.cur + 1);
    else if (k === 'Home' || k === 'ArrowUp') moveCur(0);
    else if (k === 'End' || k === 'ArrowDown') moveCur(S.tokens.length);
    else if (k === 'Escape') { S.tokens = []; S.cur = 0; feedback(''); renderExpr(); }
    else if (k === 'Enter') submit();
    else return;
    e.preventDefault();
  });

  // timer
  function startTimer() {
    clearInterval(S.tick);
    const upd = () => {
      $('timer').textContent = fmtTime(Date.now() - S.start);
      if (!S.hint && $('hintBtn').classList.contains('hidden-el') && hintable() && Date.now() - S.start >= HINT_AFTER) renderHint();
      if (timed() && S.active && Date.now() - (S.lastSave || 0) > 5000) { S.lastSave = Date.now(); saveProgress(); }
    };
    upd(); S.tick = setInterval(upd, 250);
  }
  function stopTimer() { clearInterval(S.tick); S.tick = null; }
  // The daily clock only runs while the page is open and showing
  function pauseDaily() { if (!timed() || !S.active || S.pausedAt) return; S.pausedAt = Date.now(); stopTimer(); saveProgress(); }
  function resumeDaily() { if (!S.pausedAt) return; S.start += Date.now() - S.pausedAt; S.pausedAt = null; if (timed() && S.active) startTimer(); saveProgress(); }
  document.addEventListener('visibilitychange', () => document.hidden ? pauseDaily() : resumeDaily());
  addEventListener('pagehide', pauseDaily);
  addEventListener('pageshow', resumeDaily);

  const timed = () => S.tab !== 'unlimited'; // daily and archive: timed, one carriage a day

  // archive: every past daily, newest first
  const dateOf = n => new Date(Date.parse(LAUNCH + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const shortDate = d => { const t = new Date(d + 'T00:00:00Z'), f = o => new Intl.DateTimeFormat('en-AU', {timeZone: 'UTC', ...o}).format(t); return f({weekday: 'short'}) + ' ' + t.getUTCDate() + ' ' + f({month: 'short'}) + ' ' + String(t.getUTCFullYear()).slice(2); };
  // difficulty is the same forever for a day, so keep it rather than work it out each visit (key changes if the ratings are recalibrated)
  // difficulty is hidden until real solve times can rate puzzles (flip to true to show it again)
  const SHOW_DIFF = false;
  const DKEY = 'diffs_' + hashStr(JSON.stringify([TIER_RANKS, DIFF_RANKS, 'sum10', 'lean20', 'brackets'])).toString(36);
  function diffOf(d) {
    const c = store.get(DKEY, {});
    if (c[d] == null) { c[d] = predictedDifficulty(dailyDigits(d)); store.set(DKEY, c); }
    return c[d];
  }
  // on a past day, the header's back arrow goes to the archive list (and says so) instead of jackbuzzie.com
  const inArchiveDay = () => S.tab === 'archive' && $('archiveList').classList.contains('hidden-el');
  function renderBack() {
    const on = inArchiveDay(), b = $('backBtn');
    b.classList.toggle('lbl', on); $('backLbl').textContent = on ? 'Archive' : '';
    b.title = on ? 'Back to the archive' : 'jackbuzzie.com'; b.setAttribute('aria-label', on ? 'Back to the archive' : 'Back to jackbuzzie.com');
  }
  $('backBtn').addEventListener('click', e => { if (inArchiveDay() && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setTab('archive'); } });
  function showArchive() {
    stopTimer(); S.active = false; S.practice = false; S.base = null;
    ['dailyStart', 'dailyResult', 'board', 'settings', 'dailyBtns', 'unlimitedLine', 'unlimitedBtns'].forEach(id => $(id).classList.add('hidden-el'));
    const list = $('archiveList'), last = dayNumber(S.today) - 1;
    const arch = store.get('archive', {}), daily = dailyAll(), cached = store.get(DKEY, {});
    list.innerHTML = last < 0 ? '<p class="arch-empty">Past puzzles show up here.</p>' : '';
    const todo = [], starEls = {};
    for (let n = last; n >= 0; n--) {
      const d = dateOf(n), rec = arch[d] || daily[d];
      const res = !rec ? '' : rec.solved ? fmtTime(levelsOf(rec)[0].time) : 'gave up';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'arch-row';
      b.innerHTML = '<span class="arch-n">#' + n + '</span><span class="arch-date">' + shortDate(d) + '</span>'
        + '<span class="arch-diff">' + (SHOW_DIFF && cached[d] != null ? cached[d] + '%' : '') + '</span>'
        + '<span class="arch-res' + (rec ? rec.solved ? ' ok' : ' no' : '') + '">' + res + '</span>';
      b.addEventListener('click', () => { S.day = d; showDaily(); scrollTo(0, 0); });
      list.appendChild(b); starEls[d] = b.querySelector('.arch-diff');
      if (SHOW_DIFF && cached[d] == null) todo.push([d, b.querySelector('.arch-diff')]);
    }
    list.classList.remove('hidden-el'); renderBack();
    // stars: the ones seen last time straight away, then the latest
    const showStars = (r, all) => { for (const d in starEls) if (r[d]) starEls[d].innerHTML = starsHtml(r[d]); else if (all) starEls[d].textContent = 'Not rated'; };
    showStars(store.get('ratings', {}));
    fetch(API + '/ratings').then(r => r.ok ? r.json() : null).then(j => { if (j && j.ratings) { store.set('ratings', j.ratings); showStars(j.ratings, true); } }).catch(() => {});
    // fill in uncached difficulties a few at a time so the list shows straight away
    (function fill() {
      if (!todo.length || list.classList.contains('hidden-el')) return;
      for (const [d, el] of todo.splice(0, 4)) el.textContent = diffOf(d) + '%';
      setTimeout(fill, 0);
    })();
  }

  // daily
  // daily results: {date: rec}, one per day; rec records the mode you finished in
  function dailyAll() { return store.get('daily3', {}); }
  // archive plays are kept apart from dailies (no streak); its in-progress run too
  const RKEY = () => S.tab === 'archive' ? 'archive' : 'daily3', PKEY = () => S.tab === 'archive' ? 'archProgress' : 'progress';
  // archive: your archive result, else the one from playing it on the day
  function dailyRecord() {
    const r = (S.tab === 'archive' && store.get('archive', {})[S.day]) || dailyAll()[S.day] || null;
    // a day's carriage was swapped after you played it: start fresh
    return r && r.digits && S.digits.length && r.digits !== S.digits.join('') ? null : r;
  }
  function saveProgress() { if (S.practice) return; store.set(PKEY(), {date: S.day, elapsed: (S.pausedAt || Date.now()) - S.start, tries: S.tries, diff: S.diff, ops: S.ops, join: S.join, base: S.base || null, hint: !!S.hint, hintAt: S.hintAt != null ? S.hintAt : null, digits: S.digits.join('')}); }
  function showDaily() {
    S.shareLevel = null;
    const arch = S.tab === 'archive';
    if (!arch) S.day = S.today;
    $('archiveList').classList.add('hidden-el'); renderBack();
    $('dailyResult').querySelectorAll('#resNext, .divider, :scope > .stats').forEach(e => e.classList.toggle('hidden-el', arch)); // streak stats are dailies only
    $('cRateLbl').textContent = arch ? 'Solved' : 'Solved today';
    S.digits = dailyDigits(S.day);
    warm(S.digits, true);
    const n = dayNumber(S.day);
    const diffPct = SHOW_DIFF ? diffOf(S.day) : null;
    $('carriageLabel').innerHTML = 'daily carriage #' + n + (SHOW_DIFF ? ' | difficulty <b>' + diffPct + '%</b>' : '');
    $('resDiff').innerHTML = SHOW_DIFF ? 'Difficulty <b>' + diffPct + '%</b>' : ''; $('resDiff').classList.toggle('hidden-el', !SHOW_DIFF);
    document.querySelector('.carriage-meta').classList.remove('hidden-el');
    $('dailyStartTitle').textContent = 'daily carriage #' + n;
    // your streak above Start (today's daily only), from 2 days up
    // and with no streak going, a nudge to start one (archive days don't count)
    const st = streaks(dailyAll()), sk = arch ? 0 : st.cur;
    $('startStreak').innerHTML = sk >= 2 ? '🔥 ' + sk + '-day streak <span>| keep it going</span>'
      : sk === 1 ? '🔥 1-day streak'
      : st.max >= 2 ? '🔥 Start a new streak <span>| your best is ' + st.max + '</span>'
      : '🔥 Start a streak';
    $('startStreak').classList.toggle('hidden-el', !!arch);
    $('dailyDiff').innerHTML = SHOW_DIFF ? (arch ? shortDate(S.day) + ' | ' : '') + 'Difficulty <b>' + diffPct + '%</b>' : arch ? shortDate(S.day) : '';
    $('timerLabel').textContent = 'Daily';
    document.querySelector('.timer-wrap').classList.remove('hidden-el');
    $('unlimitedLine').classList.add('hidden-el');
    $('unlimitedBtns').classList.add('hidden-el');
    const rec = dailyRecord();
    const prog = store.get(PKEY(), null);
    S.tokens = []; S.cur = 0; feedback('');
    if (prog && prog.date === S.day && (!prog.digits || prog.digits === S.digits.join(''))) {
      // resume an in-progress run (refreshing doesn't reset the clock)
      setCfg(prog); S.start = Date.now() - (prog.elapsed != null ? prog.elapsed : Date.now() - prog.start); S.pausedAt = null; S.tries = prog.tries; S.base = prog.base || null; S.hint = !!prog.hint; S.hintAt = prog.hintAt != null ? prog.hintAt : null;
      beginDailyBoard();
    } else if (rec) {
      S.active = false; stopTimer(); S.base = null;
      setCfg(rec);
      $('timer').textContent = rec.solved ? fmtTime(rec.time) : '–';
      $('dailyStart').classList.add('hidden-el');
      $('board').classList.add('hidden-el');
      showResult(rec);
    } else {
      S.active = false; stopTimer(); $('timer').textContent = '0:00';
      setCfg(dailyStart(S.digits));
      $('dailyStart').classList.remove('hidden-el');
      $('dailyResult').classList.add('hidden-el'); $('settings').classList.remove('hidden-el');
      $('board').classList.add('hidden-el'); renderA2hs();
    }
    renderOptions(); renderStats();
  }
  function beginDailyBoard() {
    S.active = true;
    $('dailyStart').classList.add('hidden-el');
    $('dailyResult').classList.add('hidden-el'); $('settings').classList.remove('hidden-el');
    $('board').classList.remove('hidden-el');
    $('dailyBtns').classList.remove('hidden-el'); renderA2hs(); resetGiveUp();
    startTimer(); renderOptions(); renderExpr(); renderHint();
  }
  // tapping the ? tiles starts too
  document.querySelector('#dailyStart .digits').addEventListener('click', () => $('dailyStartBtn').click());
  $('dailyStartBtn').addEventListener('click', () => {
    S.start = Date.now(); S.tries = 0; S.hint = false; S.hintAt = null; saveProgress(); beginDailyBoard();
    // today's daily started: logged so dailies left unfinished show up in the solve rate
    if (S.tab === 'daily') try { fetch(API + '/start', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({day: S.day, device: deviceId(), pwa: pwa()}), keepalive: true}).catch(() => {}); } catch (e) {}
  });
  // confirm with a second tap (confirm() is blocked in some browsers)
  // on a Play again run (today's result already in) it's View results instead: one tap, back to the result
  const replaying = () => !!(S.base || S.practice);
  $('giveUpBtn').addEventListener('click', () => {
    const b = $('giveUpBtn');
    if (replaying()) { resetGiveUp(); if (window.gcEvent) gcEvent('View results'); finishDaily(false); return; }
    if (!b.classList.contains('confirm')) {
      b.classList.add('confirm'); b.textContent = TAP + ' again to give up';
      clearTimeout(b._t); b._t = setTimeout(resetGiveUp, 3000);
      return;
    }
    resetGiveUp(); if (window.gcEvent) gcEvent('Gave up'); finishDaily(false);
  });
  function resetGiveUp() { const b = $('giveUpBtn'); clearTimeout(b._t); b.classList.remove('confirm'); b.textContent = replaying() ? 'View results' : 'Give up'; }
  // add to home screen, phones only (not once installed): under Start, under the buttons while playing (any tab), and under a daily's result.
  // each ×: first hides that one for the day, after that for a week; × on two of them on the same day hides them all for a week
  let installEvt = null;
  const A2HS = ['a2hs', 'a2hsPlay', 'a2hsStart'].map(id => $(id));
  // the result one keeps its original keys so earlier ×s still count
  const a2Key = (el, k) => el.dataset.k === 'res' ? 'a2hs' + k : el.dataset.k === 'start' ? 'a2hsStart' + k : 'a2hsPlay' + k;
  const a2hideAll = () => A2HS.forEach(el => el.classList.add('hidden-el'));
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; a2Icon(); });
  addEventListener('appinstalled', () => { installEvt = null; a2hideAll(); });
  // the icon of the first button they'll tap in their browser: Install (Chrome, Edge on Android), Safari's Share
  // (or its ⋯ menu from iOS 26), Chrome's Share on iPhone, the ⋯ / ⋮ menu elsewhere, a compass to open a browser from an app
  const A2_SVG = {
    install: '<rect x="6.5" y="2.5" width="11" height="19" rx="2"/><path d="M12 7.5v7M9 11.5l3 3 3-3"/>',
    share: '<path d="M12 3v11M8 7l4-4 4 4M8 10H6v10h12V10h-2"/>',
    more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
    menu: '<circle cx="12" cy="5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="19" r="1.3" fill="currentColor"/>',
    browser: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'
  };
  function a2IconName() {
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (/FBAN|FBAV|Instagram|Snapchat|LinkedInApp|musical_ly|Bytedance|Line\//.test(ua)) return 'browser';
    if (installEvt) return 'install';
    if (!ios) return 'menu';
    if (/CriOS/.test(ua)) return 'share';
    if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua)) return 'more';
    const m = ua.match(/Version\/(\d+)/);
    return m && +m[1] >= 26 ? 'more' : 'share';
  }
  function a2Icon() {
    const svg = '<svg class="a2hs-ico" viewBox="0 0 24 24" aria-hidden="true">' + A2_SVG[a2IconName()] + '</svg>';
    A2HS.forEach(el => { const b = el.querySelector('.a2hs-btn'), old = b.querySelector('.a2hs-ico'); if (old) old.remove(); b.insertAdjacentHTML('afterbegin', svg); });
  }
  function renderA2hs() {
    a2Icon();
    const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
    A2HS.forEach(el => {
      const hidden = installed || !phone || Date.now() < store.get(a2Key(el, 'HideUntil'), 0) || store.get(a2Key(el, 'HideDay'), '') === S.today;
      el.classList.toggle('hidden-el', hidden); el.querySelector('.a2hs-how').classList.add('hidden-el');
    });
  }
  // iPhone steps by browser and iOS version (iOS 26 added "View More" to the share sheet). Safari 26 reports an old
  // iOS version in its user agent, but its Version/ number matches iOS; other browsers report the real iOS version
  function iosSteps() {
    const ua = navigator.userAgent, other = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua), safari = !other && !/GSA\//.test(ua) && /Version\//.test(ua);
    const m = !safari ? ua.match(/OS (\d+)_/) : ua.match(/Version\/(\d+)/);
    const more = m && +m[1] >= 26 ? ' › View More' : '';
    if (/CriOS/.test(ua)) return 'Tap Chrome\'s Share button (in the address bar)' + more + ' › scroll down › Add to Home Screen';
    if (other) return 'In your browser\'s menu: Share' + more + ' › Add to Home Screen';
    // the Google app can't add to the home screen, but its Share menu opens Safari, which can (checked Dec 2026)
    if (/GSA\//.test(ua)) return 'Tap the Share button at the top › Open in Safari, then add it from there';
    if (!safari) return 'Tap the Share button' + more + ' › Add to Home Screen'; // a browser we don't know
    return more ? 'Tap the menu button next to Safari\'s address bar › Share › View More › Add to Home Screen' : 'Tap Safari\'s Share button › Add to Home Screen';
  }
  A2HS.forEach(el => {
    const how = el.querySelector('.a2hs-how');
    el.querySelector('.a2hs-btn').addEventListener('click', async () => {
      if (window.gcEvent) gcEvent(el.dataset.k === 'play' ? 'Home screen (playing)' : el.dataset.k === 'start' ? 'Home screen (start)' : 'Home screen');
      if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; if (r.outcome === 'accepted') a2hideAll(); installEvt = null; return; }
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      // apps' built-in browsers (Instagram, Facebook, TikTok...) can't add to the home screen; Safari, Chrome, Edge and Firefox can
      const inApp = /FBAN|FBAV|Instagram|Snapchat|LinkedInApp|musical_ly|Bytedance|Line\//.test(navigator.userAgent);
      how.textContent = inApp ? 'Open this page in ' + (ios ? 'Safari' : 'your browser') + ' first, then Add to Home Screen'
        : ios ? iosSteps() : 'Open your browser menu, then Add to Home screen';
      how.classList.remove('hidden-el');
    });
    el.querySelector('.a2hs-x').addEventListener('click', () => {
      const n = store.get(a2Key(el, 'Hides'), 0) + 1; store.set(a2Key(el, 'Hides'), n);
      if (n === 1) store.set(a2Key(el, 'HideDay'), S.today); else store.set(a2Key(el, 'HideUntil'), Date.now() + 7 * 864e5);
      store.set(a2Key(el, 'XDay'), S.today);
      if (A2HS.some(o => o !== el && store.get(a2Key(o, 'XDay'), '') === S.today)) { const t = Date.now() + 7 * 864e5; A2HS.forEach(o => store.set(a2Key(o, 'HideUntil'), t)); a2hideAll(); }
      el.classList.add('hidden-el');
    });
  });
  function finishDaily(solved, elapsed, answer, raw) {
    S.shareLevel = null; S.ansIdx = 0; // a new result: show the first solve again
    if (!solved && (S.base || S.practice)) { // gave up on a Play again run: keep the earlier result
      if (S.base) { store.set(PKEY(), null); const all = store.get(RKEY(), {}); if (all[S.day] && all[S.day].solved) { all[S.day].total = Date.now() - S.start; store.set(RKEY(), all); } }
      S.base = null; S.practice = false; S.active = false; stopTimer();
      const prev = dailyRecord(); setCfg(prev);
      $('timer').textContent = prev.solved ? fmtTime(prev.time) : '–';
      $('board').classList.add('hidden-el');
      showResult(prev); renderOptions(); renderStats();
      return;
    }
    const prev = S.base ? dailyRecord() : null;
    S.base = null;
    if (solved && raw) { // count the strictest settings your answer fits, e.g. Advanced on but only + used → Simple
      const a = answerCfg(S.tokens);
      if (label(a) !== label(S)) { setCfg(a); toast('Counted as ' + label(a)); }
    }
    const rec = {solved, time: elapsed != null ? elapsed : Date.now() - S.start, tries: S.tries, diff: S.diff, ops: S.ops, join: S.join, digits: S.digits.join('')};
    if (prev ? prev.at : true) rec.at = (prev && prev.at) || Date.now(); // when it was first finished (sync keeps the first attempt)
    if (S.hint) rec.hint = true;
    if (S.hint && S.hintAt != null) rec.hintMs = S.hintAt; // how far in the hint was used (for stats)
    if (answer) rec.answer = answer;
    if (prev) { if (prev.raw) rec.raw = prev.raw; if (prev.sent) rec.sent = prev.sent; if (prev.hintMs != null) rec.hintMs = prev.hintMs; else delete rec.hintMs; } // stats use the first solve of the day
    else if (raw) rec.raw = raw;
    // Play again: each setting solved today is a share option, with the total clock time it was first solved at;
    // another answer on a setting already solved is added to that setting's answers (its time and the share stay)
    let note = '';
    if (solved && prev && prev.solved) {
      const lv = levelsOf(prev).map((l, i) => ({...l, answers: (l.answers || [l.answer]).filter(Boolean), raws: l.raws || (i === 0 && prev.raw ? [prev.raw] : [])}));
      const same = lv.find(l => label(l) === label(rec));
      // the same sums in a different order count as the same answer (as in the stats)
      const key = canonKey(raw), keyOf = (l, k) => canonKey(l.raws[k] || textToRaw(l.answers[k]));
      const seen = key && lv.some(l => l.answers.some((a, k) => keyOf(l, k) === key));
      const idx = same ? same.answers.findIndex((a, k) => a === rec.answer || (key && keyOf(same, k) === key)) : -1;
      if (!same) { lv.push({...cfg(rec), time: rec.time, answer: rec.answer, answers: [rec.answer], raws: [raw], ...(rec.hint ? {hint: true} : {})}); S.shareLevel = lv.length - 1; note = seen ? 'New setting | same answer, reordered' : 'New setting'; }
      else if (idx < 0) { same.answers.push(rec.answer); same.raws[same.answers.length - 1] = raw; (same.times = same.times || [])[same.answers.length - 1] = rec.time; /* clock time it was found */ S.shareLevel = lv.indexOf(same); S.ansIdx = same.answers.length - 1; note = 'New answer'; }
      else { S.shareLevel = lv.indexOf(same); S.ansIdx = idx; note = same.answers[idx] === rec.answer ? 'Already found' : 'Same answer, reordered'; }
      Object.assign(rec, {levels: lv, total: rec.time, time: lv[0].time, hint: lv[0].hint, answer: lv[0].answer});
      if (!lv[0].hint) delete rec.hint;
    }
    const all = store.get(RKEY(), {}); all[S.day] = rec; store.set(RKEY(), all); store.set(PKEY(), null);
    S.active = false; stopTimer();
    if (solved) $('timer').textContent = fmtTime(rec.time);
    $('board').classList.add('hidden-el');
    showResult(rec); renderOptions(); renderStats(); syncSoon();
    if (note) answerToast(note, raw, rec);
  }
  // Play again: save the new answer (not part of the first-solve stats) and say how many others found it
  function answerToast(note, raw, c) {
    if (note === 'Already found' || note.includes('reordered') || !raw) return toast(note);
    fetch(API + '/extra', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({day: S.day, device: deviceId(), answer: raw, diff: c.diff, ops: c.ops, join: c.join, time: c.total != null ? c.total : null})})
      .then(r => r.ok ? r.json() : null).catch(() => null).then(a => {
        delete foundCache[S.day + raw]; if (!$('community').classList.contains('hidden-el')) showFound(S.day, raw); // now counts this answer
        if (!a || a.others == null) return toast(note);
        toast(!a.others ? 'Nobody else has found this answer yet' : a.others + (a.others === 1 ? ' other player' : ' other players') + ' found this answer');
      });
  }
  // today's numbers from everyone (make10-stats worker on Cloudflare)
  const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8787' : 'https://api.make10game.com';
  // 1 when playing from the home screen icon
  const pwa = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 1 : 0;
  function deviceId() {
    let id = store.get('device', null);
    if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, '').slice(0, 24); store.set('device', id); }
    return id;
  }
  // answer as tile positions and operators, e.g. '0+1*(2-3)', so the server can check it
  function rawAnswer() { return S.tokens.map(t => t.t === 'd' ? String(t.i) : t.v).join(''); }
  function sendResult(day, rec) {
    const first = levelsOf(rec)[0];
    return fetch(API + '/result', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      day, device: deviceId(), solved: rec.solved,
      time: rec.solved ? first.time : rec.time, // gave up: how long they tried
      answer: rec.raw || null,
      diff: first.diff, ops: first.ops, join: first.join, hint_ms: rec.hintMs != null ? rec.hintMs : null, tries: rec.tries != null ? rec.tries : null, pwa: pwa()})})
      .then(r => r.json().then(j => {
        if (r.ok || r.status === 400) { const all = dailyAll(); if (all[day]) { all[day].sent = 2; store.set('daily3', all); } } // 400: the server won't take it, so stop retrying
        return r.ok ? j : null;
      }));
  }
  // difficulty: 1-5 stars from how long people took (worked out by the server), on finished puzzles and in the archive
  const starsHtml = n => '<span class="stars" role="img" aria-label="' + n + ' out of 5 stars">' + '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i></span>';
  function renderStars(st) {
    const el = $('resStars'), n = st && st.stars;
    el.classList.toggle('hidden-el', !st || !st.rateMin);
    if (st && st.rateMin) el.innerHTML = 'Difficulty ' + (n ? starsHtml(n) : S.day < S.today ? '| not rated' : '| rated after ' + st.rateMin + ' players (' + st.players + ' so far)');
  }
  function loadCommunity(rec) {
    const day = S.day, tab = S.tab, box = $('community');
    if (starsDay !== day) { starsDay = day; renderStars(null); }
    if (tab !== 'archive' && !rec.sent && !rec.raw && rec.solved) { box.classList.add('hidden-el'); return; } // finished before stats existed
    // sent before 2 Dec 2026 counts; from then, only sent: 2 (a bug dropped answers from 00:52 to 09:10 that day, so resend those)
    const sent = rec.sent === 2 || (rec.sent && day < '2026-12-02');
    const req = sent || tab === 'archive' // archive: the day's numbers (closed days don't take new results)
      ? fetch(API + '/stats?day=' + day + '&device=' + deviceId()).then(r => r.ok ? r.json() : null)
      : sendResult(day, rec);
    req.then(st => { if (S.day !== day || S.tab !== tab) return; renderStars(st); if (st) renderCommunity(st, rec); else box.classList.add('hidden-el'); })
       .catch(() => box.classList.add('hidden-el'));
  }
  let starsDay = null;
  const MIN_PLAYERS = 5; // too few players and the numbers mean nothing
  function renderCommunity(st, rec) {
    const box = $('community');
    if (!st.players || st.players < MIN_PLAYERS) { box.classList.add('hidden-el'); return; }
    box.classList.remove('hidden-el');
    const mine = !!rec.solved;
    // Faster than ranks your first solve (sent from this device), so it's hidden while a later answer is on show
    const fast = mine && st.answerShare != null && !(S.shareLevel > 0) && !(S.ansIdx > 0);
    $('cFast').classList.toggle('hide', !fast); $('cRare').classList.toggle('hide', !mine);
    const stats = $('community').querySelector('.stats');
    stats.classList.toggle('c1', !mine); stats.classList.toggle('c2', mine && !fast);
    if (mine) {
      $('cFastNum').textContent = (st.fasterThan == null ? '1st' : st.fasterThan + '%');
      $('cFast').title = '';
      $('cFastLbl').textContent = st.fasterThan == null ? 'To solve today' : 'Faster than';
      // the answer on show (Play again answers can be flipped through): share of today's solvers who found it
      const raw = shownRaw(rec), day = S.day;
      setFound(raw === rec.raw && st.sameAnswer != null ? {found: st.sameAnswer, solvers: st.solved} : null);
      if (raw && st.solved) showFound(day, raw);
    }
    $('cRateNum').textContent = st.solveRate == null ? '–' : st.solveRate + '%';
    $('cPlayers').textContent = st.players.toLocaleString() + (st.players === 1 ? ' player' : ' players');
    // fewer, wider bars while there are few players, so the chart isn't mostly gaps
    const g = st.players < 40 ? 2 : 1, raw = st.histogram;
    // orange bar: when the answer on show was found (flips with it), else your first solve
    const t = rec.solved ? shownTime(rec) : null, mineB = t != null ? Math.min(raw.counts.length - 1, Math.floor(t / raw.step)) : raw.mine;
    const h = {step: raw.step * g, mine: mineB == null ? null : Math.floor(mineB / g),
      counts: Array.from({length: Math.ceil(raw.counts.length / g)}, (_, i) => raw.counts.slice(i * g, i * g + g).reduce((x, y) => x + y, 0))};
    const n = h.counts.length, top = Math.max(1, ...h.counts), w = 240 / n;
    $('cCurve').innerHTML = h.counts.map((c, i) => {
      const bh = c ? Math.max(3, 54 * c / top) : 1;
      return '<rect' + (i === h.mine ? ' class="me"' : '') + ' x="' + (i * w + 1.5).toFixed(1) + '" y="' + (56 - bh).toFixed(1) + '" width="' + (w - 3).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2"/>';
    }).join('');
    $('cAxisMax').textContent = fmtTime(h.step * (n - 1)) + '+';
  }
  function levelsOf(r) { return r.levels || [{...cfg(r), time: r.time, answer: r.answer, ...(r.hint ? {hint: true} : {})}]; }
  // which solved setting the result card (answer + share text) is showing; defaults to the first solve
  function pickedLevel(rec) { const lv = levelsOf(rec); return lv[Math.min(S.shareLevel || 0, lv.length - 1)]; }
  function shownTime(rec) {
    const pick = pickedLevel(rec), i = Math.min(S.ansIdx || 0, answersOf(pick, rec).length - 1);
    return i > 0 && pick.times && pick.times[i] != null ? pick.times[i] : pick.time;
  }
  function shownRaw(rec) {
    if (!rec || !rec.solved) return null;
    const pick = pickedLevel(rec), raws = pick.raws || (!(S.shareLevel > 0) ? [rec.raw] : []);
    const i = Math.min(S.ansIdx || 0, answersOf(pick, rec).length - 1);
    return raws[i] || textToRaw(answersOf(pick, rec)[i]); // answers saved before raws were kept
  }
  // '9 − 5 + 3 × 2' back to tile positions, e.g. '2-3+0*1' (a repeated digit takes the next unused tile)
  function textToRaw(text, digits = S.digits) {
    if (!text) return null;
    const op = {}; Object.keys(SYM).forEach(k => { op[SYM[k]] = k; });
    const used = new Set(); let out = '';
    for (const c of text.replace(/\s/g, '')) {
      if (/\d/.test(c)) { const i = digits.findIndex((d, k) => String(d) === c && !used.has(k)); if (i < 0) return null; used.add(i); out += i; }
      else if (op[c]) out += op[c]; else return null;
    }
    return out;
  }
  // an answer's key for 'same answer, different order' (worker/src/canon.js, kept in step)
  const canonKey = (() => {
    function tokensFrom(answer, digits) {
      if (typeof answer !== 'string' || answer.length > 40 || !/^[0-3+\-*/^r!()]+$/.test(answer)) return null;
      return [...answer].map(c => /[0-3]/.test(c) ? {t: 'd', i: +c, v: digits[+c]} : {t: 'o', v: c});
    }

    function parse(tokens) {
      const items = [];
      for (const tk of tokens) {
        const last = items[items.length - 1];
        if (tk.t === 'd' && last && last.t === 'n') { last.s += tk.v; continue; }
        if (last && ((tk.t === 'd' && last.v === ')') || ((tk.v === '(' || tk.v === 'r') && (last.t === 'n' || last.v === ')' || last.v === '!')))) items.push({t: 'o', v: '*'}); // like a calculator: 3(6), 3√4 multiply
        items.push(tk.t === 'd' ? {t: 'n', s: String(tk.v)} : tk);
      }
      let pos = 0;
      const peek = () => items[pos], is = v => peek() && peek().t === 'o' && peek().v === v;
      function expr() {
        let n = term();
        while (is('+') || is('-')) { const o = items[pos++].v; n = {op: o, a: n, b: term()}; }
        return n;
      }
      function term() {
        let n = neg();
        while (is('*') || is('/')) { const o = items[pos++].v; n = {op: o, a: n, b: neg()}; }
        return n;
      }
      function neg() { if (is('-')) { pos++; return {op: 'neg', a: neg()}; } return power(); }
      function power() {
        const b = root();
        if (is('^')) { pos++; return {op: '^', a: b, b: power()}; }
        return b;
      }
      function root() {
        if (is('r')) { pos++; return {op: 'r', a: root()}; }
        let n = primary();
        while (is('!')) { pos++; n = {op: '!', a: n}; }
        return n;
      }
      function primary() {
        const x = items[pos++];
        if (!x) throw new Error('bad');
        if (x.t === 'n') return {num: String(Number(x.s))};
        if (x.v === '(') { const n = expr(); if (!is(')')) throw new Error('bad'); pos++; return n; }
        throw new Error('bad');
      }
      const n = expr();
      if (pos !== items.length) throw new Error('bad');
      return n;
    }

    // flatten a chain of + and − (or × and ÷) into signed parts, then sort them
    // × 1, ÷ 1 and ^ 1 change nothing, as in the answer list: (2 − 1) × 3 + 7 is the same answer as (2 − 1) × (3 + 7)
    function val(n) {
      if (n.num != null) return Number(n.num);
      const a = n.a && val(n.a), b = n.b && val(n.b);
      switch (n.op) {
        case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case 'neg': return -a;
        case '^': return Math.pow(a, b); case 'r': return Math.sqrt(a);
        default: return factorial(a);
      }
    }
    const isOne = n => Math.abs(val(n) - 1) < 1e-9;
    function factors(n) { // a product's parts (÷ parts with sign false), leaving out any that are 1
      const out = [];
      (function walk(x, sign) { if (x.op === '*') { walk(x.a, sign); walk(x.b, sign); } else if (x.op === '/') { walk(x.a, sign); walk(x.b, !sign); } else out.push({n: x, sign}); })(n, true);
      const rest = out.filter(p => !isOne(p.n));
      return rest.length ? rest : out;
    }
    function plain(n) { // drop ^ 1, and a product that's one part times 1s
      for (;;) {
        if (n.op === '^' && isOne(n.b)) { n = n.a; continue; }
        if (n.op === '*' || n.op === '/') { const f = factors(n); if (f.length === 1 && f[0].sign) { n = f[0].n; continue; } }
        return n;
      }
    }
    function chain(n, ops, sign, out) {
      n = plain(n);
      if (n.op === 'neg' && ops === '+-') chain(n.a, ops, !sign, out); // −x + 4 is the same answer as 4 − x
      else if (n.op === ops[0]) { chain(n.a, ops, sign, out); chain(n.b, ops, sign, out); }
      else if (n.op === ops[1]) { chain(n.a, ops, sign, out); chain(n.b, ops, !sign, out); }
      else if (ops === '+-' && (n.op === '*' || n.op === '/')) { const p = prodKey(n); out.push((sign !== p.neg ? '' : '~') + p.k); } // a − b × (c − d) = a + b × (d − c)
      else out.push((sign ? '' : '~') + key(n));
      return out;
    }
    function prodKey(n) {
      // a product or quotient; √a × √b and √a ÷ √b count as √(a × b) and √(a ÷ b) (the same answer by the rules of roots)
      const parts = []; let neg = false;
      // a bracketed sum in a product is written whichever way round sorts first; the sign that carries is handed to the sum around it
      parts.push(...factors(n));
      const roots = parts.filter(p => p.n.op === 'r'), out = parts.filter(p => p.n.op !== 'r').map(p => {
        if (!['+', '-', 'neg'].includes(p.n.op)) return (p.sign ? '' : '~') + key(p.n);
        const a = '[' + chain(p.n, '+-', true, []).sort().join(',') + ']', b = '[' + chain(p.n, '+-', false, []).sort().join(',') + ']';
        if (b < a) neg = !neg;
        return (p.sign ? '' : '~') + (b < a ? b : a);
      });
      if (roots.length > 1) { const inner = []; roots.forEach(p => chain(p.n.a, '*/', p.sign, inner)); out.push('r(' + (inner.length === 1 && inner[0][0] !== '~' ? inner[0] : '{' + inner.sort().join(',') + '}') + ')'); }
      else roots.forEach(p => out.push((p.sign ? '' : '~') + key(p.n)));
      return {k: out.length === 1 && out[0][0] !== '~' ? out[0] : '{' + out.sort().join(',') + '}', neg};
    }
    function key(n) {
      n = plain(n);
      if (n.num != null) return n.num;
      if (n.op === '+' || n.op === '-' || n.op === 'neg') return '[' + chain(n, '+-', true, []).sort().join(',') + ']';
      if (n.op === '*' || n.op === '/') { const p = prodKey(n); return p.neg ? '[~' + p.k + ']' : p.k; }
      if (n.op === '^') return 'p(' + key(n.a) + ',' + key(n.b) + ')';
      if (n.op === 'r') return 'r(' + key(n.a) + ')';
      return 'f(' + key(n.a) + ')';
    }

    function canonical(tokens) {
      try { return key(parse(tokens)); } catch { return null; }
    }
    return (raw, digits = S.digits) => raw ? canonical(tokensFrom(raw, digits) || []) : null;
  })();
  // flipping through saved answers: say so when the one on show is another one reordered (same stats)
  function reorderedNote(rec) {
    const raw = shownRaw(rec), key = canonKey(raw); if (!key) return;
    const others = levelsOf(rec).flatMap((l, li) => answersOf(l, rec).map((a, k) => ({raw: (l.raws || (li === 0 ? [rec.raw] : []))[k] || textToRaw(a)})));
    if (others.filter(o => canonKey(o.raw) === key).length > 1) toast('Same answer, reordered');
  }
  const foundCache = {}, foundNow = {}; // foundNow: the latest /found reply for each answer, for the share text
  function showFound(day, raw) {
    foundShare(day, raw).then(f => { if (f && f.solvers && S.day === day && shownRaw(dailyRecord()) === raw) setFound(f); });
  }
  // under Play again: how many answers you haven't found (any setting)
  function renderAnsLeft() {
    const box = $('ansLeft'), rec = dailyRecord(), mine = foundKeys();
    if (mine && !isWarm(S.digits)) { const d = S.day; box.classList.add('hidden-el'); warm(S.digits, true).then(() => { if (S.day === d) renderAnsLeft(); }); return; }
    if (!rec || !rec.solved || !mine) { box.classList.add('hidden-el'); return; }
    const sr = settingRows(S.digits, myAnswers()), all = sr.flatMap(r => r.ks), more = all.filter(k => !mine.has(k)).length;
    if (!more) { box.classList.add('hidden-el'); return; }
    box.innerHTML = '<b>' + more + ' more answer' + (more === 1 ? '' : 's') + '</b> to find<div class="sub">Find them all for 💯</div>';
    box.classList.remove('hidden-el');
  }
  // the settings that have answers of their own, strictest first: each answer counts once, on the strictest
  // setting it works on (an Easy | Simple answer isn't counted again under Join or Advanced). 🎛️ = one from each
  // An answer of yours counts on the setting you found it on when the list doesn't have it, or only has it written
  // for a looser one (−(0!^6) + 8 + 3 is Hard; the list has 8 + 3 − 0!^6, Easy). mine: answer key -> {c: its setting}
  function settingRows(digits = S.digits, mine = null) {
    const sets = [], placed = new Set();
    for (const diff of ['hard', 'easy']) for (const ops of ['simple', 'advanced']) for (const join of ['off', 'on']) sets.push({diff, ops, join});
    sets.sort((a, b) => rank(b) - rank(a));
    const rows = sets.map(c => { const ks = [...keysOn(c, digits)].filter(k => !placed.has(k)); ks.forEach(k => placed.add(k)); return {c, ks}; });
    if (mine) for (const [k, {c}] of mine) {
      const r = rows.find(r => label(r.c) === label(c)), at = rows.find(r => r.ks.includes(k));
      if (!r || (at && rank(at.c) >= rank(c))) continue;
      if (at) at.ks = at.ks.filter(x => x !== k);
      r.ks.push(k);
    }
    return rows.filter(r => r.ks.length);
  }
  const myAnswers = () => { const rec = dailyRecord(); return rec && rec.solved ? dayAnswers([rec], S.day) : null; };
  // how many found the answer on show; 🦄 when it's unique (same rule as the badge)
  function setFound(f) {
    const badge = (e, t) => '<span class="tile-badge" role="img" title="' + t + '" aria-label="' + t + '">' + e + '</span>';
    const uniq = !!(f && f.found === 1 && f.solvers >= MIN_PLAYERS && f.top != null && f.top >= 2);
    const medal = !uniq && !!(f && f.first);
    // only you so far but not a 🦄 (yet): 1* and why underneath
    const star = !!f && f.found === 1 && !uniq && f.solvers != null;
    $('cRareNum').innerHTML = !f || f.found == null ? '–' : (uniq ? '🦄' : f.found.toLocaleString() + (star ? '<sup class="star">*</sup>' : '')) +
      (medal ? badge('🥇', 'First to this answer') : '');
    $('cRareLbl').textContent = uniq ? 'Unique answer' : 'Found this answer';
    $('cOnlyNote').classList.toggle('hidden-el', !star);
    if (star) $('cOnlyNote').innerHTML = '<b>*</b> 🦄 needs ' + (f.solvers < MIN_PLAYERS ? MIN_PLAYERS + ' solvers (' + f.solvers + ' so far)' : 'two to share an answer');
  }
  function foundShare(day, raw) {
    const k = day + raw;
    if (!foundCache[k]) foundCache[k] = fetch(API + '/found?day=' + day + '&answer=' + encodeURIComponent(raw) + '&device=' + deviceId()).then(r => r.ok ? r.json() : null).catch(() => null)
      .then(f => { if (!f) delete foundCache[k]; else { foundNow[k] = f; setTimeout(renderAnsLeft); if (S.day === day && !$('dailyResult').classList.contains('hidden-el')) renderMarks(); if (S.day === day && igCache) prepIg(); } return f; });
    return foundCache[k];
  }
  function answersOf(l, rec) { return (l.answers || [l.answer || rec.answer]).filter(Boolean); }
  // gave up: every answer, one at a time (tap for the next), like Show answer in unlimited
  function showGaveUpAnswer() {
    const a = S.gaveUpAnswers || [], n = a.length, el = $('resSolution');
    el.classList.toggle('more', n > 1);
    el.innerHTML = (n > 1 ? '<div class="sol-count">Answer ' + (S.gaveUpIdx + 1) + ' of ' + n + ' | ' + TAP.toLowerCase() + ' for another</div>' : '') + richExpr(prettyExpr(a[S.gaveUpIdx] || '') + ' = 10');
  }
  $('resSolution').addEventListener('click', () => {
    const rec = dailyRecord(); if (!rec || S.active) return;
    if (rec.solved) { // the next answer in the order you found them, whatever setting it's on
      const es = answerEntries(rec); if (es.length < 2) return;
      const nx = es[(curEntry(rec, es) + 1) % es.length]; S.shareLevel = nx.li; S.ansIdx = nx.k; showResult(rec); reorderedNote(rec); return;
    }
    const n = (S.gaveUpAnswers || []).length; if (n < 2) return;
    S.gaveUpIdx = (S.gaveUpIdx + 1) % n; showGaveUpAnswer();
  });
  // every answer you've found today, in the order you found them (an answer saved before times were kept
  // counts as just after the one before it on its setting)
  function answerEntries(rec) {
    const out = [];
    levelsOf(rec).forEach((l, li) => { let prev = l.time || 0; answersOf(l, rec).forEach((a, k) => {
      const t = k === 0 ? l.time : (l.times && l.times[k] != null ? l.times[k] : prev + 0.001); prev = t; out.push({li, k, t, l});
    }); });
    return out.map((e, n) => ({...e, n})).sort((a, b) => a.t - b.t || a.n - b.n);
  }
  function curEntry(rec, es) {
    const li = Math.min(S.shareLevel || 0, levelsOf(rec).length - 1), k = S.ansIdx || 0;
    return Math.max(0, es.findIndex(e => e.li === li && e.k === k));
  }
  const setEmoji = c => (c.diff === 'hard' ? '🥵' : '😌') + (c.ops === 'advanced' ? '❗' : '<span class="plus">➕</span>') + (c.join === 'on' ? '🔗' : '');
  // the badges an answer earned, for its chip
  function chipBadges(e, rec) {
    const bd = store.get('badges', {})[S.day] || {};
    const as = answersOf(e.l, rec), raw = (e.l.raws && e.l.raws[e.k]) || (e.li === 0 && e.k === 0 && rec.raw) || textToRaw(as[e.k] || ''), key = raw && canonKey(raw);
    return [['unique', '🦄'], ['first', '🥇'], ['fancy', '🎩']].filter(([b]) => key && badgeList(bd, b).includes(key)).map(([, x]) => x).join('');
  }
  // badges on the result card: each answer's on its chip, the day's (💯, else 🎛️) beside 'you made10'.
  // One answer has no chips: 🎩 goes beside the answer (the rest are beside the numbers)
  function renderMarks() {
    const r0 = dailyRecord();
    if (r0 && r0.solved && !isWarm(S.digits)) { const d = S.day; warm(S.digits, true).then(() => { if (S.day === d && timed() && !$('dailyResult').classList.contains('hidden-el')) renderMarks(); }); return; }
    shareText(); // works out the badges and saves them
    const rec = dailyRecord(); if (!rec || !rec.solved) return;
    const bd = store.get('badges', {})[S.day] || {}, mark = (e, t) => '<span class="res-mark" role="img" title="' + t + '" aria-label="' + t + '">' + e + '</span>';
    $('resTitle').innerHTML = 'you made10' + (bd.all ? mark('💯', 'Found them all') : bd.every ? mark('🎛️', 'Every setting') : '');
    const es = answerEntries(rec), st = $('ansStrip');
    if (es.length > 1) { if (st) es.forEach((e, n) => { const c = st.children[n], b = chipBadges(e, rec); if (c) c.querySelector('.cb').textContent = b ? ' ' + b : ''; }); return; }
    const old = $('resSolution').querySelector('.res-mark'); if (old) old.remove();
    if (es.length && chipBadges(es[0], rec).includes('🎩')) $('resSolution').insertAdjacentHTML('beforeend', mark('🎩', 'Fancy answer'));
  }
  const CHEV = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
  // an arrow at whichever end of the answer chips has more to see
  function chipArrows() {
    const w = $('ansWrap'), st = $('ansStrip'); if (!w || !st) return;
    w.classList.toggle('more-l', st.scrollLeft > 4); w.classList.toggle('more-r', st.scrollLeft + st.clientWidth < st.scrollWidth - 28); // 28: the strip's end padding
  }
  window.addEventListener('resize', chipArrows);
  function showResult(rec) {
    setTimeout(renderAnsLeft);
    $('dailyStart').classList.add('hidden-el'); // e.g. a result arriving from Sync while Start is on show
    const box = $('dailyResult'); box.classList.remove('hidden-el');
    renderA2hs();
    $('settings').classList.add('hidden-el'); // settings aren't needed on the result card; the levels show them
    $('harderBtn').textContent = rec.solved ? 'Play again' : 'Play anyway';
    $('shareBox').classList.add('hidden-el');
    renderIg(rec);
    const modeTxt = label(rec);
    if (rec.solved) {
      $('resTitle').textContent = 'you made10';
      const lv = levelsOf(rec), pick = pickedLevel(rec);
      const all = answersOf(pick, rec), n = all.length, i = Math.min(S.ansIdx || 0, n - 1), ans = all[i];
      // the highlighted time is when the answer on show was found (answers saved before times were kept show the first time)
      const tOf = l => l === pick ? shownTime(rec) : l.time;
      // more than one answer: a row of chips, one per answer in the order found (swipe it), the one on show highlighted
      const es = answerEntries(rec), ci = curEntry(rec, es);
      const was = $('ansStrip') ? $('ansStrip').scrollLeft : null; // keep the strip where it was
      $('resSub').innerHTML = es.length > 1
        ? 'Carriage <b>' + S.digits.join(' ') + '</b><div class="ans-wrap" id="ansWrap"><button type="button" class="ans-nav prev" aria-label="Earlier answers">' + CHEV('M15 5l-7 7 7 7') + '</button><div class="ans-strip" id="ansStrip">' + es.map((e, n) =>
            '<button type="button" class="ans-chip' + (n === ci ? ' on' : '') + '" data-lv="' + e.li + '" data-k="' + e.k + '" title="' + label(e.l) + '">' + setEmoji(e.l) + ' <b>' + fmtTime(e.t) + '</b><span class="cb"></span></button>').join('') + '</div><button type="button" class="ans-nav next" aria-label="More answers">' + CHEV('M9 5l7 7-7 7') + '</button></div>'
        : 'Carriage <b>' + S.digits.join(' ') + '</b> in <b>' + fmtTime(tOf(pick)) + '</b> | ' + modeTxt;
      // then scroll only if the chip on show is out of view (none on the first showing's left edge)
      if (es.length > 1) { const st = $('ansStrip'); if (st && was != null) st.scrollLeft = was;
        st.addEventListener('scroll', chipArrows, {passive: true}); chipArrows(); requestAnimationFrame(chipArrows);
        requestAnimationFrame(() => { const c = st && st.children[ci]; if (!c) return;
          const l = c.offsetLeft - st.offsetLeft, r = l + c.offsetWidth;
          if (l < st.scrollLeft + (st.scrollLeft > 4 ? 40 : 0)) st.scrollTo({left: Math.max(0, l - 44), behavior: 'smooth'}); // clear of the arrows
          else if (r > st.scrollLeft + st.clientWidth - 40) st.scrollTo({left: r - st.clientWidth + 44, behavior: 'smooth'}); }); }
      $('resSolution').classList.toggle('hidden-el', !ans); $('resSolution').classList.toggle('more', es.length > 1);
      if (ans) $('resSolution').innerHTML = (es.length > 1 ? '<div class="sol-count">Answer ' + (ci + 1) + ' of ' + es.length + ' | ' + TAP.toLowerCase() + ' for the next</div>' : '') + richExpr(ans + ' = 10');
    } else {
      $('resTitle').textContent = 'gave up';
      $('resSub').innerHTML = 'Carriage <b>' + S.digits.join(' ') + '</b> | ' + modeTxt;
      $('resSolution').classList.remove('hidden-el');
      // an answer on their settings, or else on the nearest looser one that has one
      const tries = [cfg(rec), {...cfg(rec), ops: 'advanced'}, {...cfg(rec), diff: 'easy'}, {diff: 'easy', ops: 'advanced', join: 'off'}, {diff: 'easy', ops: 'advanced', join: 'on'}];
      let ans = []; for (const t of tries) { ans = answersFor(S.digits, t).slice(0, 12); if (ans.length) break; }
      S.gaveUpAnswers = ans; S.gaveUpIdx = 0; showGaveUpAnswer();
    }
    renderMarks();
    loadCommunity(rec);
  }
  function streaks(all) {
    const dates = Object.keys(all).filter(d => all[d].solved).sort();
    let max = 0, run = 0, prev = null;
    for (const d of dates) { run = prev && dayNumber(d) - dayNumber(prev) === 1 ? run + 1 : 1; max = Math.max(max, run); prev = d; }
    const last = dates[dates.length - 1];
    const gap = last ? dayNumber(S.today) - dayNumber(last) : 99;
    return {cur: gap <= 1 ? run : 0, max};
  }
  function renderStats() {
    const all = dailyAll(), st = streaks(all);
    const times = Object.values(all).filter(r => r.solved).map(r => r.time);
    const set = (k, v) => document.querySelectorAll('[data-stat="' + k + '"]').forEach(e => { e.textContent = v; });
    set('played', Object.keys(all).length); set('streak', st.cur); set('max', st.max);
    set('best', times.length ? fmtTime(Math.min(...times)) : '–');
    // badges: how many times each was earned (dailies and archive, on this device); two unique answers in a day count as two
    const b = Object.values(store.get('badges', {}));
    ['unique', 'first', 'every', 'fancy', 'all'].forEach(k => set('b-' + k, b.reduce((n, d) => n + badgeList(d, k).length, 0)));
    // answers found on dailies: each different answer once per day (Play again included), sorted by what it actually uses:
    // Hard = digits in carriage order, Advanced = ^ √ !, Joining = two digits side by side
    let total = 0, days = 0, hard = 0, adv = 0, join = 0, solved = 0, sum = 0;
    for (const [day, rec] of Object.entries(all)) {
      if (!rec || !rec.solved) continue;
      const digits = recDigits(rec, day);
      solved++; if (rec.time) sum += rec.time;
      const seen = new Map();
      levelsOf(rec).forEach((l, i) => answersOf(l, rec).forEach((a, k) => {
        const raw = (l.raws && l.raws[k]) || (i === 0 && k === 0 && rec.raw) || textToRaw(a, digits);
        const key = raw && canonKey(raw, digits); if (key && !seen.has(key)) seen.set(key, raw);
      }));
      if (seen.size) days++;
      for (const raw of seen.values()) {
        total++;
        const ds = (raw.match(/\d/g) || []).map(Number);
        if (ds.every((d, j) => d === j)) hard++;
        if (/[\^r!]/.test(raw)) adv++;
        if (/\d\d/.test(raw)) join++;
      }
    }
    set('answers', total); set('answers-word', total === 1 ? 'answer' : 'answers');
    set('carriages', days); set('carriages-word', days === 1 ? 'carriage' : 'carriages');
    set('hard-easy', hard + ' | ' + (total - hard)); set('simple-adv', (total - adv) + ' | ' + adv); set('joining', join);
    const played = Object.keys(all).length;
    set('rate', played ? Math.round(100 * solved / played) + '%' : '–');
    set('avg', solved && sum ? fmtTime(sum / solved) : '–');
  }
  // badges: tap one to see how it's earned
  const BADGE_HOW = {
    unique: '🦄 <b>Unique</b>: nobody else found it that day',
    first: '🥇 <b>First</b>: the first to find an answer others found later',
    every: '🎛️ <b>Every setting</b>: an answer from each setting in the answer list',
    fancy: '🎩 <b>Fancy</b>: 3+ advanced operators, or 2 stacked',
    all: '💯 <b>Found all</b>: every answer, on every setting'};
  document.querySelectorAll('.stats.badges [data-b]').forEach(el => el.addEventListener('click', () => {
    const on = !el.classList.contains('on');
    document.querySelectorAll('.stats.badges [data-b]').forEach(e => e.classList.remove('on'));
    el.classList.toggle('on', on);
    $('badgeInfo').innerHTML = on ? BADGE_HOW[el.dataset.b] : 'Tap a badge to see how to earn it';
  }));
  // More stats: open or closed as you last left it
  $('moreStats').classList.toggle('hidden-el', !store.get('moreStats', false));
  $('moreStatsBtn').textContent = store.get('moreStats', false) ? 'Fewer stats' : 'More stats';
  $('moreStatsBtn').addEventListener('click', () => {
    const open = $('moreStats').classList.toggle('hidden-el') === false; store.set('moreStats', open);
    $('moreStatsBtn').textContent = open ? 'Fewer stats' : 'More stats';
  });
  // reads a raw answer (digit slots 0-3, + - * / ( ) ^ r !) as a tree: 3+ advanced moves, or 2 stacked
  // 🎩: three advanced moves, or two with one inside the other. Only moves that change something count:
  // not ! on 1 or 2 (1!!!! is still 1), √ of 0 or 1, or ^ 1
  function isFancy(raw, digits = S.digits) {
    let i = 0; const pk = () => raw[i], ADV = {'^': 1, 'r': 1, '!': 1};
    const expr = () => { let n = term(); while (pk() === '+' || pk() === '-') { const o = raw[i++], b = term(); n = {k: [n, b], v: o === '+' ? n.v + b.v : n.v - b.v}; } return n; };
    const term = () => { let n = pw(); for (;;) { if (pk() === '*' || pk() === '/') { const o = raw[i++], b = pw(); n = {k: [n, b], v: o === '*' ? n.v * b.v : n.v / b.v}; } else if (pk() === '(' || pk() === 'r' || (/\d/.test(pk() || '') && raw[i - 1] === ')')) { const b = pw(); n = {k: [n, b], v: n.v * b.v}; } else return n; } };
    const pw = () => { const b = un(); if (pk() === '^') { i++; const e = pw(); return {op: '^', k: [b, e], v: Math.pow(b.v, e.v), same: Math.abs(e.v - 1) < 1e-9}; } return b; };
    const un = () => { if (pk() === '-') { i++; const a = un(); return {k: [a], v: -a.v}; } if (pk() === 'r') { i++; const a = un(); return {op: 'r', k: [a], v: Math.sqrt(a.v), same: a.v === 0 || a.v === 1}; } return post(); };
    const post = () => { let n = prim(); while (pk() === '!') { i++; const r = Math.round(n.v); n = {op: '!', k: [n], v: factorial(r), same: r === 1 || r === 2}; } return n; };
    const prim = () => { if (pk() === '(') { i++; const n = expr(); if (pk() === ')') i++; return n; } let d = ''; while (/\d/.test(pk() || '')) d += digits[+raw[i++]]; if (!d) throw 0; return {v: Number(d)}; };
    try {
      const t = expr(); let moves = 0, stacked = false;
      (function walk(x, inAdv) { const adv = ADV[x.op] && !x.same; if (adv) { moves++; if (inAdv) stacked = true; } (x.k || []).forEach(c => walk(c, adv)); })(t, false);
      return moves >= 3 || (moves >= 2 && stacked);
    } catch (e) { return false; }
  }
  // remember a badge the share text has shown: once per answer for each kind (Found them all once per day).
  // stored per day as a list of answer keys; an older 1 (one per day) is taken to be the answer seen first
  // a day's badges of one kind; an answer someone else found later is 🥇 (if you were first), no longer 🦄
  function badgeList(d, k) {
    const v = d[k]; if (!Array.isArray(v)) return v ? [null] : [];
    if (k === 'every' && badgeList(d, 'all').length) return []; // 💯 includes 🎛️
    return k === 'unique' && Array.isArray(d.first) ? v.filter(x => !d.first.includes(x)) : v;
  }
  // 🦄 🥇 🎩: one per answer (its key); 💯 🎛️: one per day
  function earnBadges(day, got, key, live) {
    const all = store.get('badges', {}), d = all[day] || {};
    let changed = false;
    // live numbers say it's no longer unique: take the 🦄 back
    if (live && !got.unique && Array.isArray(d.unique) && d.unique.includes(key)) { d.unique = d.unique.filter(x => x !== key); changed = true; }
    for (const k of Object.keys(got)) {
      if (!got[k]) continue;
      const id = k === 'all' || k === 'every' ? k : key;
      if (d[k] === 1) { d[k] = [id]; changed = true; continue; }
      const list = Array.isArray(d[k]) ? d[k] : [];
      if (!list.includes(id)) { d[k] = list.concat(id); changed = true; }
    }
    if (changed) { all[day] = d; store.set('badges', all); }
  }
  // recheck a day's 🦄 and 🥇 with the server and put 🎩 on the current answer keys. Answer keys changed when
  // flipped subtractions started counting as the same answer (so a merged answer may have lost its 🦄); every day is
  // rechecked once, then any day with a badge key that matches none of your answers (e.g. sent by a synced device)
  // a saved result's own digits, never the carriage on screen: read with the wrong ones, answers mix up (and 1!!! became 9!!!)
  const recDigits = (r, day) => r.digits ? [...r.digits].map(Number) : dailyDigits(day);
  function dayAnswers(recs, day) { // answer key -> {raw, c: the setting it was found on, digits}, from the day's daily and archive records
    const out = new Map();
    recs.forEach(r => { if (!r || !r.solved) return; const digits = recDigits(r, day);
      levelsOf(r).forEach((l, i) => answersOf(l, r).forEach((a, k) => {
        const raw = (l.raws && l.raws[k]) || (i === 0 && k === 0 && r.raw) || textToRaw(a, digits), key = raw && canonKey(raw, digits);
        if (key && !out.has(key)) out.set(key, {raw, c: cfg(l), digits});
        else if (key && rank(cfg(l)) > rank(out.get(key).c)) out.get(key).c = cfg(l); // found again on a stricter setting: counts there
      })); });
    return out;
  }
  const recsOf = (data, day) => [(data.daily3 || {})[day], (data.archive || {})[day]];
  function staleBadgeDays(data) {
    return Object.keys(data.badges || {}).filter(day => { const keys = dayAnswers(recsOf(data, day), day), d = data.badges[day];
      return ['unique', 'first', 'fancy'].some(k => Array.isArray(d[k]) && d[k].some(x => !keys.has(x))); });
  }
  // every badge a day's answers have earned, worked out again (with the server for 🦄 🥇). Also awards
  // badges from before they existed, so it runs once for every day you've played
  function recheckBadges(data, days) { // resolves to the badges, rechecked where the server answered
    const badges = JSON.parse(JSON.stringify(data.badges || {}));
    return Promise.all(days.map(day => {
      const ans = dayAnswers(recsOf(data, day), day); if (!ans.size) return true;
      return Promise.all([...ans].map(([key, {raw, c}]) => fetch(API + '/found?day=' + day + '&answer=' + encodeURIComponent(raw) + '&device=' + deviceId() + '&diff=' + c.diff + '&ops=' + c.ops + '&join=' + c.join)
        .then(r => r.ok ? r.json() : null).catch(() => null).then(f => ({key, raw, c, f})))).then(res => {
        if (res.some(x => !x.f)) return false; // offline: next time
        const d = badges[day] = badges[day] || {};
        d.unique = res.filter(({f}) => f.found === 1 && f.solvers >= MIN_PLAYERS && (f.top == null || f.top >= 2)).map(x => x.key);
        d.first = res.filter(x => x.f.first).map(x => x.key);
        d.fancy = res.filter(x => isFancy(x.raw, ans.get(x.key).digits)).map(x => x.key);
        delete d.setFirst; delete d.fast; // 🐣 and ⚡ are gone (Dec 2026)
        // 💯 and 🎛️ from the answer list for that day's carriage
        const digits = ans.get(res[0].key).digits;
        return warm(digits).then(() => { const mine = new Set(ans.keys()), rows = settingRows(digits, ans), all = allAnswerKeys(digits);
        if (all.size > 1 && [...all].every(k => mine.has(k))) d.all = ['all'];
        if (rows.length > 1 && rows.every(r => r.ks.some(k => mine.has(k)))) d.every = ['every'];
        Object.keys(d).forEach(k => { if (Array.isArray(d[k]) && !d[k].length) delete d[k]; });
        if (!Object.keys(d).length) delete badges[day];
        return true; });
      });
    })).then(oks => ({badges, ok: oks.every(Boolean)}));
  }
  // '1m 20s' rather than '1:20' so phones don't read it as a time of day
  function shareTime(ms) { const t = Math.floor(ms / 1000), m = Math.floor(t / 60), x = t % 60; return m ? m + 'm ' + x + 's' : x + 's'; }
  // every answer the game knows for today's carriage, on any setting (the list Show answer goes through), as answer keys
  const allKeysCache = {};
  // answer keys on one setting (cached per carriage and setting)
  function keysOn(c, digits = S.digits) {
    const k = digits.join('') + label(c);
    if (!allKeysCache[k]) allKeysCache[k] = new Set(answersFor(digits, c)
      .map(a => { const r = textToRaw(prettyExpr(a), digits); return r && canonKey(r, digits); }).filter(Boolean));
    return allKeysCache[k];
  }
  function allAnswerKeys(digits = S.digits) {
    const d = digits.join('');
    if (!allKeysCache[d]) allKeysCache[d] = new Set(answersFor(digits, {diff: 'easy', ops: 'advanced', join: 'on'})
      .map(a => { const r = textToRaw(prettyExpr(a), digits); return r && canonKey(r, digits); }).filter(Boolean));
    return allKeysCache[d];
  }
  function shareText(withLink = true) {
    const rec = dailyRecord(); if (!rec) return '';
    const lv = rec.solved ? levelsOf(rec) : null;
    const pick = lv ? pickedLevel(rec) : null;
    const top = cfg(pick || rec); // the level picked on the result card (hardest by default)
    const keycaps = S.digits.map(d => d + '\uFE0F\u20E3').join('');
    // the answer on show: share the clock time it was found, and if it wasn't your first, which answer it was
    // (counted across settings in the order found; the same sum reordered counts once)
    let shareMs = pick && pick.time, nth = 0, allFound = false;
    if (lv) {
      const keyOf = (l, i, k) => { const a = answersOf(l, rec)[k], raw = (l.raws && l.raws[k]) || (i === 0 && k === 0 && rec.raw) || (a && textToRaw(a)); return (raw && canonKey(raw)) || a; };
      const timeOf = (l, k) => k === 0 ? l.time : (l.times && l.times[k]);
      const first = new Map(); // answer -> earliest time found
      // an answer saved before times were kept counts as found just after the one before it on that setting
      lv.forEach((l, i) => { let prev = 0; answersOf(l, rec).forEach((a, k) => { const t0 = timeOf(l, k), t = t0 != null ? t0 : prev + 0.001, key = keyOf(l, i, k); prev = t; if (!first.has(key) || t < first.get(key)) first.set(key, t); }); });
      const pi = Math.min(S.shareLevel || 0, lv.length - 1), ai = Math.min(S.ansIdx || 0, answersOf(pick, rec).length - 1);
      const t = timeOf(pick, ai), key = keyOf(pick, pi, ai);
      const ft = first.get(key); if (t != null) {
        shareMs = ft; nth = [...first.values()].filter(x => x <= ft).length;
        // every answer the game knows for this carriage (any setting) found by then: that replaces the count
        const all = allAnswerKeys(), upTo = new Set([...first].filter(([k, x]) => x <= ft).map(([k]) => k));
        allFound = all.size > 0 && [...all].every(k => upTo.has(k));
      }
    }
    // a badge: the answer on show hasn't been found by anyone else today (once enough people have played),
    // or if others have found it since, you found it first
    const sr = rec.solved ? shownRaw(rec) : null, fd = sr && foundNow[S.day + sr];
    // and only once some answer has been found by 2 or more (else everyone's answer is 'unique' on a quiet morning)
    const unique = !!(fd && fd.found === 1 && fd.solvers >= MIN_PLAYERS && (fd.top == null || fd.top >= 2));
    // fancy: the answer on show uses 3 or more advanced moves (^, √, !; 3!! counts as two),
    // or 2 where one sits directly inside the other (3^√2, √(4!), 3!!)
    const fancy = !!sr && isFancy(sr);
    const medal = !unique && !!(fd && fd.first);
    const rows = lv ? settingRows(S.digits, myAnswers()) : [], mine = lv && foundKeys(), every = !!mine && rows.length > 1 && rows.every(r => r.ks.some(k => mine.has(k)));
    const badges = rec.solved ? [...(fancy ? ['🎩 Fancy answer'] : []),
      ...(unique ? ['🦄 Unique answer'] : medal ? ['🥇 First to this answer'] : []), // (🎛️ is about the whole day, so it's on the card and in Statistics, not in what's shared)
      ...(allFound && nth > 1 ? ['💯 Found them all'] : nth > 1 ? ['🔍 Found ' + nth + ' answers'] : [])] : [];
    if (rec.solved) earnBadges(S.day, {unique, first: medal, fancy, all: allFound && nth > 1, every}, (sr && canonKey(sr)) || sr || '?', !!fd);
    lastShare = rec.solved ? {digits: S.digits.slice(), no: dayNumber(S.day), date: S.day, ms: shareMs, diff: top.diff, ops: top.ops, join: top.join,
      streak: S.tab === 'daily' ? streaks(dailyAll()).cur : 0,
      badges} : null;
    return [
      (rec.solved ? (pick.hint ? '💡' : '✅') : '❌') + keycaps,
      '🔟 make10 #' + dayNumber(S.day),
      ...(rec.solved ? ['⏱️ ' + shareTime(shareMs)] : []),
      ...(rec.solved ? [ // gave up: no settings
        top.diff === 'hard' ? '🥵 Hard' : '😌 Easy',
        top.ops === 'advanced' ? '❗ Advanced' : '➕ Simple',
        ...(top.join === 'on' ? ['🔗 Join'] : []),
      ] : []),
      ...badges,
      ...(withLink ? ['make10game.com'] : []),
    ].join('\n');
  }
  function showShareBox(text) {
    const box = $('shareBox'); box.value = text; box.classList.remove('hidden-el');
    box.style.height = 'auto'; box.style.height = box.scrollHeight + 'px';
    box.focus(); box.select();
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try { // older fallback
      const t = $('shareBox'); t.value = text; t.classList.remove('hidden-el'); t.select();
      if (document.execCommand('copy')) return true;
    } catch (e) {}
    return false;
  }
  async function copyResult() {
    const text = shareText(); if (!text) return;
    const ok = await copyText(text);
    $('shareBox').classList.add('hidden-el');
    if (ok) toast('Copied'); else showShareBox(text); // couldn't copy: show a selectable box instead
  }
  $('resSub').addEventListener('click', e => {
    const nav = e.target.closest('.ans-nav'); if (nav) { const st = $('ansStrip'); st.scrollBy({left: st.clientWidth * .7 * (nav.classList.contains('next') ? 1 : -1), behavior: 'smooth'}); return; }
    const b = e.target.closest('.ans-chip'); if (!b || b.classList.contains('on')) return; // the one on show: nothing to do
    const rec = dailyRecord(); if (!rec) return;
    S.shareLevel = +b.dataset.lv; S.ansIdx = +b.dataset.k; showResult(rec); reorderedNote(rec);
  });
  // computers: a mouse wheel scrolls the answer chips sideways (trackpads and phones swipe them already)
  $('resSub').addEventListener('wheel', e => {
    const st = e.target.closest('.ans-strip'); if (!st || st.scrollWidth <= st.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    st.scrollLeft += e.deltaY; e.preventDefault();
  }, {passive: false});
  // Instagram: Story shares a 1080x1920 result card through the share menu (pick Instagram, then Story);
  // Sticker copies a see-through result (white or dark, like Strava's) to paste over your own photo in a story
  let lastShare = null;
  const IGF = "Barlow, sans-serif";
  function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function igSettings(d) { return [d.diff === 'hard' ? 'Hard' : 'Easy', d.ops === 'advanced' ? 'Advanced' : 'Simple', ...(d.join === 'on' ? ['Join'] : [])].join(' | '); }
  const toBlob = cv => new Promise(r => cv.toBlob(r, 'image/png'));
  async function igFonts() { try { await Promise.all(['600', '700', '800'].map(w => document.fonts.load(w + ' 40px ' + IGF))); } catch (e) {} }
  // split items into rows no wider than max (measured with the context's current font), gap between items
  function wrapRows(c, items, max, gap, pad = 0) {
    const rows = [[]]; let w = 0;
    items.forEach(t => { const iw = c.measureText(t).width + pad; if (rows[rows.length - 1].length && w + gap + iw > max) { rows.push([]); w = 0; } w += (rows[rows.length - 1].length ? gap : 0) + iw; rows[rows.length - 1].push(t); });
    return rows.filter(r => r.length);
  }
  // images: badges as emojis only ('🔍 3' keeps its count)
  const igBadges = d => d.badges.map(b => b.startsWith('🔍') ? '🔍 ' + (b.match(/\d+/) || [''])[0] : b.split(' ')[0]);
  function drawStory(d) {
    const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1920; const c = cv.getContext('2d');
    c.fillStyle = '#f7f8fa'; c.fillRect(0, 0, 1080, 1920); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillStyle = '#1a1a1a'; c.font = '800 64px ' + IGF; c.fillText('make10', 540, 520);
    const w = 180, h = 232, g = 24, x0 = (1080 - 4 * w - 3 * g) / 2, y0 = 610;
    d.digits.forEach((n, i) => {
      const x = x0 + i * (w + g);
      c.save(); c.shadowColor = 'rgba(20,30,50,.10)'; c.shadowBlur = 36; c.shadowOffsetY = 12; rrect(c, x, y0, w, h, 32); c.fillStyle = '#fff'; c.fill(); c.restore();
      c.save(); rrect(c, x, y0, w, h, 32); c.clip(); c.fillStyle = '#F99D1C'; c.fillRect(x, y0, w, 15); c.restore();
      c.fillStyle = '#1a1a1a'; c.font = '800 128px ' + IGF; c.fillText(n, x + w / 2, y0 + h / 2 + 46);
    });
    c.font = '800 220px ' + IGF; c.fillText(fmtTime(d.ms), 540, 1140);
    c.fillStyle = '#6b7280'; c.font = '700 40px ' + IGF; c.fillText(igSettings(d), 540, 1220);
    const pills = [...igBadges(d), ...(d.streak >= 2 ? ['🔥 ' + d.streak] : [])];
    c.font = '700 36px ' + IGF;
    // every badge, in rows that fit
    const rows = wrapRows(c, pills, 980, 18, 64);
    rows.forEach((row, r) => {
      const y = 1290 + r * 94, pw = row.map(t => c.measureText(t).width + 64), tot = pw.reduce((a, b) => a + b, 0) + 18 * (row.length - 1);
      let px = 540 - tot / 2;
      row.forEach((t, i) => {
        c.save(); c.shadowColor = 'rgba(20,30,50,.07)'; c.shadowBlur = 20; c.shadowOffsetY = 6; rrect(c, px, y, pw[i], 76, 38); c.fillStyle = '#fff'; c.fill(); c.restore();
        c.fillStyle = '#1a1a1a'; c.fillText(t, px + pw[i] / 2, y + 51); px += pw[i] + 18;
      });
    });
    c.fillStyle = '#c46f00'; c.font = '700 40px ' + IGF; c.fillText('make10game.com', 540, Math.max(1620, 1290 + rows.length * 94 + 110));
    return cv;
  }
  // stickers: see-through, white or black ink. full: everything; digits: carriage + time; time: just the time
  function drawSticker(d, ink, layout = 'full') {
    const fg = ink === 'dark' ? '#1a1a1a' : '#ffffff', sh = ink === 'dark' ? 'rgba(255,255,255,.45)' : 'rgba(0,0,0,.38)';
    const pen = c => { c.textAlign = 'center'; c.fillStyle = fg; c.strokeStyle = fg; c.shadowColor = sh; c.shadowBlur = 10; c.shadowOffsetY = 2; };
    const tiles = (c, W, y0, w, h, g, fs) => {
      const x0 = (W - 4 * w - 3 * g) / 2;
      d.digits.forEach((n, i) => {
        const x = x0 + i * (w + g); c.lineWidth = 5; rrect(c, x, y0, w, h, 22); c.stroke();
        c.save(); c.shadowColor = 'transparent'; c.fillStyle = '#F99D1C'; rrect(c, x + 14, y0 - 2.5, w - 28, 5, 2.5); c.fill(); c.restore();
        c.font = '800 ' + fs + 'px ' + IGF; c.fillText(n, x + w / 2, y0 + h / 2 + fs * .36);
      });
    };
    if (layout === 'time') {
      const cv = document.createElement('canvas'); cv.width = 620; cv.height = 300; const c = cv.getContext('2d'); pen(c);
      c.font = '800 150px ' + IGF; c.fillText(fmtTime(d.ms), 310, 170);
      c.font = '800 40px ' + IGF; c.fillText('make10 #' + d.no, 310, 250);
      return cv;
    }
    if (layout === 'ticket') {
      // a torn ticket: make10, the carriage, the day
      const W = 520, H = 640, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); pen(c);
      const x = 40, y = 30, w = W - 80, h = 540, z = 22, n = Math.round(w / (z * 2));
      c.lineWidth = 4; c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w, y + h);
      for (let i = 0; i < n; i++) { const sx = x + w - i * (w / n); c.lineTo(sx - w / n / 2, y + h + z); c.lineTo(sx - w / n, y + h); }
      c.stroke();
      c.font = '800 54px ' + IGF; c.fillText('make10', W / 2, y + 100);
      let day = new Date(d.date + 'T12:00:00'); if (isNaN(day)) day = new Date();
      tiles(c, W, y + 160, 76, 98, 14, 58);
      c.font = '800 76px ' + IGF; c.fillText(day.toLocaleDateString('en-AU', {weekday: 'long'}), W / 2, y + 380);
      c.font = '700 28px ' + IGF; c.fillText(day.toLocaleDateString('en-AU', {day: 'numeric', month: 'short'}) + ' | #' + d.no, W / 2, y + 430);
      c.font = '800 44px ' + IGF; c.fillText(fmtTime(d.ms), W / 2, y + 500);
      return cv;
    }
    if (layout === 'stack') {
      // big stacked stats, Strava's tall layout
      const W = 560, rows = [['Time', fmtTime(d.ms)], ['Carriage', d.digits.join(' ')], ['Mode', igSettings(d)], ...(d.streak >= 2 ? [['Streak', '🔥 ' + d.streak]] : [])];
      const H = 80 + rows.length * 170 + 90, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); pen(c);
      rows.forEach(([k, v], i) => { const y = 80 + i * 170; c.font = '700 34px ' + IGF; c.fillText(k, W / 2, y); c.font = '800 ' + (v.length > 12 ? 60 : 92) + 'px ' + IGF; c.fillText(v, W / 2, y + 96); });
      c.font = '800 54px ' + IGF; c.fillText('make10', W / 2, H - 40);
      return cv;
    }
    if (layout === 'digits') {
      const cv = document.createElement('canvas'); cv.width = 620; cv.height = 470; const c = cv.getContext('2d'); pen(c);
      tiles(c, 620, 40, 104, 134, 18, 78);
      c.font = '800 110px ' + IGF; c.fillText(fmtTime(d.ms), 310, 320);
      c.font = '800 40px ' + IGF; c.fillText('make10', 310, 410);
      return cv;
    }
    const W = 760, cols = [[fmtTime(d.ms), 'TIME'], [d.diff === 'hard' ? 'Hard' : 'Easy', 'MODE'], ...(d.streak >= 2 ? [['🔥 ' + d.streak, 'STREAK']] : [])];
    const extra = [d.ops === 'advanced' ? 'Advanced' : '', d.join === 'on' ? 'Join' : ''].filter(Boolean).join(' | ');
    const m = document.createElement('canvas').getContext('2d'); m.font = '700 30px ' + IGF;
    const lines = wrapRows(m, igBadges(d), W - 60, m.measureText('  ').width).map(r => r.join('  ')); // every badge, wrapped
    const H = 560 + lines.length * 48 + (lines.length ? 2 : 0) + (extra ? 40 : 0);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); pen(c);
    c.font = '700 26px ' + IGF; c.fillText('DAILY CARRIAGE #' + d.no, W / 2, 70);
    tiles(c, W, 100, 104, 134, 18, 78);
    const cw = 230, cx0 = W / 2 - (cols.length - 1) * cw / 2;
    cols.forEach(([v, k], i) => { c.font = '800 64px ' + IGF; c.fillText(v, cx0 + i * cw, 340); c.font = '700 22px ' + IGF; c.fillText(k, cx0 + i * cw, 380); });
    let y = 380;
    if (extra) { y += 46; c.font = '700 26px ' + IGF; c.fillText(extra, W / 2, y); }
    lines.forEach((l, i) => { y += i ? 48 : 52; c.font = '700 30px ' + IGF; c.fillText(l, W / 2, y); });
    c.font = '800 46px ' + IGF; c.fillText('make10', W / 2, y + 80);
    return cv;
  }
  // made when the result shows, so copying or sharing can happen straight after the tap (phones need that)
  const LAYOUTS = ['full', 'stack', 'digits', 'ticket', 'time'];
  let igCache = null;
  async function prepIg() {
    igCache = null; shareText(); const d = lastShare; if (!d) return;
    const cache = {key: JSON.stringify(d)};
    igCache = cache; await igFonts(); if (igCache !== cache) return;
    cache.story = await toBlob(drawStory(d));
    for (const ink of ['light', 'dark']) for (const l of LAYOUTS) cache[l + '-' + ink] = await toBlob(drawSticker(d, ink, l));
    cache.ready = true;
    if ($('shareSheet').classList.contains('show')) renderSheet();
  }
  const CAN_FILES = (() => { try { return !!(navigator.canShare && navigator.canShare({files: [new File([new Blob(['x'], {type: 'image/png'})], 'x.png', {type: 'image/png'})]})); } catch (e) { return false; } })();
  const CAN_COPY_IMG = !!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write);
  function renderIg(rec) { if (rec && rec.solved) prepIg(); else igCache = null; }

  // ── share sheet: pick a sticker (or the story card), then copy or save it; text can go anywhere
  const sheet = {pick: 'full', ink: 'light', urls: []};
  const pickKey = () => sheet.pick === 'story' ? 'story' : sheet.pick + '-' + sheet.ink;
  function renderSheet() {
    const box = $('sheetCards'), rec = dailyRecord(), imgs = !!(rec && rec.solved);
    sheet.urls.forEach(u => URL.revokeObjectURL(u)); sheet.urls = []; box.innerHTML = '';
    box.classList.toggle('hidden-el', !imgs); $('sheetInk').classList.toggle('hidden-el', !imgs || sheet.pick === 'story');
    document.querySelectorAll('.sheet-acts .img-act').forEach(b => b.classList.toggle('hidden-el', !imgs || (b.dataset.act === 'copy' && !CAN_COPY_IMG)));
    if (!imgs || !igCache || !igCache.ready) return;
    [...LAYOUTS, 'story'].forEach(l => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.l = l;
      b.className = 'sheet-card' + (l === 'story' ? ' story' : sheet.ink === 'dark' ? ' ink-dark' : '') + (l === sheet.pick ? ' on' : '');
      b.setAttribute('aria-label', l === 'story' ? 'Story card' : {full: 'Full sticker', stack: 'Stacked sticker', digits: 'Carriage and time sticker', ticket: 'Ticket sticker', time: 'Time sticker'}[l]);
      const u = URL.createObjectURL(igCache[l === 'story' ? 'story' : l + '-' + sheet.ink]); sheet.urls.push(u);
      const im = new Image(); im.src = u; im.alt = ''; b.appendChild(im); box.appendChild(b);
    });
  }
  function openSheet() { if (!shareText()) return; $('shareSheet').classList.add('show'); renderSheet(); if (window.gcEvent) gcEvent('Share'); }
  function closeSheet() { $('shareSheet').classList.remove('show'); }
  $('shareBtn').addEventListener('click', openSheet);
  $('sheetClose').addEventListener('click', closeSheet);
  $('shareSheet').addEventListener('click', e => { if (e.target === $('shareSheet')) closeSheet(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('shareSheet').classList.contains('show')) closeSheet(); });
  $('sheetCards').addEventListener('click', e => {
    const b = e.target.closest('.sheet-card'); if (!b) return;
    sheet.pick = b.dataset.l; document.querySelectorAll('.sheet-card').forEach(x => x.classList.toggle('on', x === b));
    $('sheetInk').classList.toggle('hidden-el', sheet.pick === 'story');
  });
  $('sheetInk').addEventListener('click', e => {
    const b = e.target.closest('[data-ink]'); if (!b) return;
    sheet.ink = b.dataset.ink; document.querySelectorAll('#sheetInk button').forEach(x => x.classList.toggle('on', x === b)); renderSheet();
  });
  const imgFile = () => new File([igCache[pickKey()]], 'make10-' + lastShare.no + (sheet.pick === 'story' ? '' : '-sticker') + '.png', {type: 'image/png'});
  document.querySelector('.sheet-acts').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act; if (window.gcEvent) gcEvent('Share ' + act + (b.classList.contains('img-act') ? ' ' + pickKey() : ''));
    if (act === 'text') { const ok = await copyText(shareText()); if (ok) toast('Copied'); else { closeSheet(); showShareBox(shareText()); } return; }
    if (act === 'more') {
      if (!navigator.share) { const ok = await copyText(shareText()); toast(ok ? 'Copied' : "Couldn't copy"); return; }
      // link inside the text, so it lands on its own line (a separate url gets tacked on after a space)
      try { await navigator.share({text: shareText(true)}); } catch (err) { if (!err || err.name !== 'AbortError') copyResult(); }
      return;
    }
    if (!igCache || !igCache.ready) { toast('One sec…'); return; }
    if (act === 'copy') {
      try { await navigator.clipboard.write([new ClipboardItem({'image/png': igCache[pickKey()]})]); toast(sheet.pick === 'story' ? 'Image copied' : 'Sticker copied: paste it in your story'); }
      catch (err) { toast("Couldn't copy the image"); }
      return;
    }
    // save: phones get the share menu (Save Image, Instagram, ...); computers download it
    if (CAN_FILES && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({files: [imgFile()]}); } catch (err) { if (!err || err.name !== 'AbortError') toast("Couldn't open the share menu"); }
    } else {
      const a = document.createElement('a'), u = URL.createObjectURL(igCache[pickKey()]); a.href = u; a.download = imgFile().name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000);
    }
  });
  // Play again: same carriage and settings, any setting allowed; the clock carries on from your total time
  $('harderBtn').addEventListener('click', () => {
    const rec = dailyRecord(); if (!rec) return;
    if (!rec.solved) { // Play anyway (after giving up): the result stays as it is
      S.practice = true; S.base = null; S.start = Date.now(); S.tries = 0; S.hint = false; S.hintAt = null;
      S.tokens = []; S.cur = 0; feedback(''); beginDailyBoard();
      return;
    }
    S.base = cfg(rec);
    setCfg(rec); saveCfg();
    S.start = Date.now() - (rec.total || Math.max(...levelsOf(rec).map(l => l.time))); S.tries = rec.tries || 0; S.hint = false; S.hintAt = null;
    S.tokens = []; S.cur = 0; feedback('');
    saveProgress(); beginDailyBoard();
  });

  // unlimited
  // every unlimited carriage is logged when it ends (solved, Show answer, New without solving, or leaving),
  // with how long it was on screen (time the page was hidden doesn't count), to rate difficulty from real play
  let uPlay = null;
  function uBegin() { uPlay = {digits: S.digits.join(''), start: Date.now(), hidden: 0, hiddenAt: document.hidden ? Date.now() : null, cfg: [S.diff, S.ops, S.join].join(',')}; }
  function uLog(outcome, raw) {
    if (!uPlay) return; const p = uPlay; uPlay = null;
    const now = Date.now(), time = now - p.start - p.hidden - (p.hiddenAt ? now - p.hiddenAt : 0);
    const body = JSON.stringify({device: deviceId(), digits: p.digits, outcome, time, answer: raw || null, diff: S.diff, ops: S.ops, join: S.join, start_cfg: p.cfg,
      hint_ms: S.hint && S.hintAt != null ? S.hintAt : null, tries: S.tries || 0, pwa: pwa()});
    try { fetch(API + '/play', {method: 'POST', headers: {'Content-Type': 'application/json'}, body, keepalive: true}).catch(() => {}); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (!uPlay) return;
    if (document.hidden) { if (!uPlay.hiddenAt) uPlay.hiddenAt = Date.now(); }
    else if (uPlay.hiddenAt) { uPlay.hidden += Date.now() - uPlay.hiddenAt; uPlay.hiddenAt = null; }
  });
  window.addEventListener('pagehide', () => uLog('left'));
  let unlimitedRnd = Math.random;
  function newUnlimited() {
    uLog('skipped');
    // any carriage that can be solved somehow; if your settings can't solve it, switch to the hardest that can
    let d; do { d = Array.from({length: 4}, () => Math.floor(unlimitedRnd() * 10)); } while (!solve(d, LOOSEST, false));
    const chosen = cfg({diff: store.get('diff', S.diff), ops: store.get('ops', S.ops), join: store.get('join', S.join)});
    setCfg(canSolve(d, chosen) ? chosen : hardestStart(d));
    S.digits = d; S.tokens = []; S.cur = 0; S.active = true; S.revealed = false; S.solvedU = false; S.foundU = null; S.justSolved = null; S.hint = false; S.hintAt = null;
    S.start = Date.now(); S.tries = 0; uBegin(); warm(d, true);
    $('skipBtn').textContent = 'New';
    showUnlimitedDiff();
    $('revealBtn').textContent = 'Show answer';
    feedback(''); renderOptions(); renderExpr();
  }
  function showUnlimitedDiff() { const p = SHOW_DIFF && predictedDifficulty(S.digits); $('carriageLabel').innerHTML = p ? 'difficulty <b>' + p + '%</b>' : ''; }
  function showUnlimited() {
    stopTimer();
    $('archiveList').classList.add('hidden-el'); renderBack();
    $('timerLabel').textContent = 'Solved';
    document.querySelector('.timer-wrap').classList.add('hidden-el');
    $('timer').textContent = String(S.sessSolved);
    document.querySelector('.carriage-meta').classList.remove('hidden-el'); // shows the difficulty
    $('dailyStart').classList.add('hidden-el');
    $('dailyResult').classList.add('hidden-el'); $('settings').classList.remove('hidden-el');
    $('dailyBtns').classList.add('hidden-el'); renderA2hs();
    $('board').classList.remove('hidden-el');
    $('unlimitedLine').classList.remove('hidden-el');
    $('unlimitedBtns').classList.remove('hidden-el');
    renderUnlimitedStats();
    newUnlimited();
  }
  // Unlimited Solved: each device's own count (synced, so it's the total across your devices); Streak: the latest
  const uSolvedBy = () => { const m = store.get('uSolvedBy', {}), me = deviceId(); if (m[me] == null) m[me] = store.get('uSolved', 0); return m; };
  const uTotal = () => Object.values(uSolvedBy()).reduce((a, b) => a + b, 0);
  function renderUnlimitedStats() {
    S.sessSolved = uTotal();
    $('sessSolved').textContent = S.sessSolved; $('sessStreak').textContent = S.sessStreak;
    if (S.sessStreak !== store.get('uStreak', 0)) { store.set('uStreak', S.sessStreak); store.set('uStreakAt', Date.now()); }
    $('bestStreak').textContent = store.get('bestStreak', 0);
    if (S.tab === 'unlimited') $('timer').textContent = String(S.sessSolved);
  }
  $('skipBtn').addEventListener('click', () => { if (!S.revealed && !S.solvedU) S.sessStreak = 0; renderUnlimitedStats(); newUnlimited(); });
  // every setting's answers, each once on the strictest setting it works on (strictest first), less the ones you've found
  function answersLeft() {
    const seen = new Set(S.foundU || []), out = [];
    [...ALL_SETTINGS].sort((a, b) => rank(b) - rank(a)).forEach(c => answersFor(S.digits, c).forEach(a => {
      const r = textToRaw(prettyExpr(a)), k = (r && canonKey(r)) || a; if (!seen.has(k)) { seen.add(k); out.push({a, c}); }
    }));
    return out;
  }
  // each tap shows the next distinct answer
  function whenAnswers(fn) { const d = S.digits; if (isWarm(d)) fn(); else warm(d, true).then(() => { if (S.tab === 'unlimited' && S.digits === d) fn(); }); }
  $('revealBtn').addEventListener('click', () => {
    if (!isWarm(S.digits)) { // still being worked out: show it once it's ready
      if (S.waiting !== S.digits) { S.waiting = S.digits; $('revealBtn').textContent = 'One moment…'; whenAnswers(() => { S.waiting = null; $('revealBtn').textContent = S.solvedU ? 'Another answer' : 'Show answer'; $('revealBtn').click(); }); }
      return;
    }
    if (!S.revealed) {
      S.answers = answersLeft();
      if (S.solvedU && !S.answers.length) { toast('💯 You found them all'); return; } // nothing left to show: leave your answer up
      S.ansIdx = 0;
      if (!S.solvedU) { uLog('revealed'); S.sessStreak = 0; } // after solving, seeing other answers costs nothing
      S.revealed = true; S.active = false; renderUnlimitedStats(); renderExpr();
    } else if (S.answers.length) { S.ansIdx = (S.ansIdx + 1) % S.answers.length; if (!S.ansIdx) toast("That's all of them"); }
    const n = S.answers.length;
    if (!n) { feedback('No answer with these settings.', 'info'); return; }
    // shown where the sum is typed, so there's no gap above it
    feedback(''); $('exprBox').classList.remove('bad');
    const cur = S.answers[S.ansIdx];
    $('expr').innerHTML = richExpr(prettyExpr(cur.a) + ' = 10');
    const p = $('preview'); p.className = 'preview'; p.textContent = (S.solvedU ? (n > 1 ? (S.ansIdx + 1) + ' of ' + n : '1') + ' you missed | ' : n > 1 ? 'Answer ' + (S.ansIdx + 1) + ' of ' + n + ' | ' : '') + label(cur.c);
    $('revealBtn').textContent = n > 1 || S.solvedU ? 'Another answer' : 'Show answer';
  });

  // win
  function exprText() {
    return S.tokens.map((t, k) => t.t === 'd' ? String(t.v) : ('+-*/'.includes(t.v) && !isNegSign(S.tokens, k) ? ' ' + SYM[t.v] + ' ' : SYM[t.v])).join('');
  }
  function win() {
    S.active = false;
    if (window.gcEvent) gcEvent('Solved ' + S.tab);
    const c = document.querySelector('#expr .caret'); if (c) c.remove();
    $('exprBox').classList.add('ok');
    const elapsed = Date.now() - S.start;
    if (timed()) stopTimer();
    document.querySelectorAll('#digits .digit').forEach(b => { b.classList.add('win'); b.disabled = true; });
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (timed() && S.practice) {
      afterWin(() => {
        S.practice = false; S.active = false;
        $('board').classList.add('hidden-el'); $('timer').textContent = '–';
        const rec = dailyRecord(); showResult(rec); renderOptions();
        toast('Solved');
      }, reduce ? 300 : 1300);
    } else if (timed()) {
      const answer = exprText(), raw = rawAnswer();
      afterWin(() => finishDaily(true, elapsed, answer, raw), reduce ? 300 : 1300);
    } else {
      const key = canonKey(rawAnswer()) || rawAnswer();
      if (S.solvedU) { // another answer for the same carriage: Solved only counts the carriage once
        if (S.foundU.has(key)) feedback('Same answer, reordered.', 'info');
        else { S.foundU.add(key); feedback(''); whenAnswers(() => toast(answersLeft().length ? S.foundU.size + ' answers' : '💯 You found them all')); }
      } else {
        uLog('solved', rawAnswer());
        { const m = uSolvedBy(), me = deviceId(); m[me]++; store.set('uSolvedBy', m); store.set('uSolved', m[me]); }
        S.sessStreak++; syncSoon();
        if (S.sessStreak > store.get('bestStreak', 0)) store.set('bestStreak', S.sessStreak);
        renderUnlimitedStats();
        feedback('');
        S.solvedU = true; S.foundU = new Set([key]); $('skipBtn').textContent = 'Next'; $('revealBtn').textContent = 'Another answer'; // Next or Enter moves on
        whenAnswers(() => { if (!answersLeft().length) toast('💯 You found them all'); });
      }
      // then keep editing: backspace or clear for another answer (Enter on the solved sum is Next)
      S.justSolved = JSON.stringify(S.tokens);
      setTimeout(() => { if (S.tab === 'unlimited' && S.solvedU && !S.revealed && !S.active && S.justSolved === JSON.stringify(S.tokens)) { S.active = true; renderExpr(); } }, reduce ? 300 : 900);
    }
  }

  // tabs / help / countdown
  // a daily or archive solve is saved after its short win animation; leaving the tab during it
  // saves it straight away, before the other tab's carriage and settings replace this one's
  let pendingWin = null;
  function afterWin(fn, ms) { pendingWin = {fn, t: setTimeout(() => { pendingWin = null; fn(); }, ms)}; }
  function flushWin() { if (!pendingWin) return; const p = pendingWin; pendingWin = null; clearTimeout(p.t); p.fn(); }
  function setTab(t) {
    flushWin(); S.justSolved = null;
    if (S.tab === 'unlimited') uLog('left');
    if (timed() && S.active) { saveProgress(); stopTimer(); S.active = false; S.practice = false; } // the clock pauses until you come back
    S.tab = t;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    if (t === 'daily') { setCfg({diff: store.get('diff', S.diff), ops: store.get('ops', S.ops), join: store.get('join', S.join)}); showDaily(); }
    else if (t === 'archive') showArchive();
    else { store.set('uEver', true); setCfg({diff: store.get('diff', 'easy'), ops: store.get('ops', 'advanced'), join: store.get('join', undefined)}); showUnlimited(); }
    renderHint(); scrollTo(0, 0); // the tabs stay on screen, so you can switch from partway down
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  function openStats() { renderStats(); $('statsModal').classList.add('show'); }
  function closeStats() { $('statsModal').classList.remove('show'); }
  $('statsBtn').addEventListener('click', openStats);
  $('statsClose').addEventListener('click', closeStats);

  // ---- Sync: devices that enter the same code share results, streaks, and badges ----
  // Each device keeps its own copy and merges in the group's (pull), then sends the merged copy back (push).
  // A day both devices played keeps the first attempt (its time and streak); Play again answers and badges
  // from either are combined, the same answer (reordered too) counting once.
  // everything that's yours rather than this device's: results, badges, Unlimited counts, settings, and help seen
  const SYNC_KEYS = ['daily3', 'archive', 'badges', 'bestStreak', 'uSolvedBy', 'uStreak', 'uStreakAt', 'uEver', 'seenHelp', 'diff', 'ops', 'join', 'cfgAt'];
  const SYNC_DEF = {bestStreak: 0, uSolvedBy: {}, uStreak: 0, uStreakAt: 0, uEver: false, seenHelp: false, cfgAt: 0};
  const syncCode = () => store.get('sync', null);
  const fmtCode = c => c ? c.slice(0, 4) + '-' + c.slice(4) : '…';
  function syncCall(body) {
    return fetch(API + '/sync', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({device: deviceId(), ...body})})
      .then(r => r.json().then(j => (r.ok ? j : Promise.reject(j)))).catch(e => Promise.reject(e && e.error ? e : {error: "Can't reach the server"}));
  }
  function mergeLevels(a, b, digits) { // b's settings and answers into a's (a is the first attempt)
    const ka = (l, k) => { const r = (l.raws && l.raws[k]) || textToRaw((l.answers || [l.answer])[k], digits); return (r && canonKey(r, digits)) || (l.answers || [l.answer])[k]; };
    const out = levelsOf(a).map((l, i) => ({...l, answers: (l.answers || [l.answer]).filter(Boolean), raws: l.raws || (i === 0 && a.raw ? [a.raw] : []), times: l.times || []}));
    levelsOf(b).forEach((l, i) => {
      const bl = {...l, answers: (l.answers || [l.answer]).filter(Boolean), raws: l.raws || (i === 0 && b.raw ? [b.raw] : []), times: l.times || []};
      const same = out.find(x => label(x) === label(bl));
      if (!same) { out.push(bl); return; }
      bl.answers.forEach((ans, k) => {
        const key = ka(bl, k);
        if (same.answers.some((x, j) => ka(same, j) === key)) return;
        same.answers.push(ans); same.raws[same.answers.length - 1] = bl.raws[k]; if (bl.times[k] != null) same.times[same.answers.length - 1] = bl.times[k];
      });
    });
    return out;
  }
  function mergeRec(x, y, day) {
    if (!x || !y) return x || y;
    if (x.digits && y.digits && x.digits !== y.digits) return (x.at || 0) >= (y.at || 0) ? x : y; // carriage changed: keep the newer
    // the first attempt counts: earlier finish if both say when, else a solve over a give up, else the faster
    const first = x.at && y.at ? (x.at <= y.at ? x : y) : x.solved !== y.solved ? (x.solved ? x : y) : (x.time <= y.time ? x : y);
    const other = first === x ? y : x;
    if (!first.solved || !other.solved) return first;
    const lv = mergeLevels(first, other, recDigits(first, day));
    const out = {...first};
    if (lv.length > 1 || lv[0].answers.length > 1) Object.assign(out, {levels: lv, total: Math.max(first.total || first.time, other.total || other.time)});
    return out;
  }
  function mergeBadges(a, b) {
    const out = JSON.parse(JSON.stringify(a || {}));
    for (const [day, kinds] of Object.entries(b || {})) {
      const d = out[day] = out[day] || {};
      for (const [k, v] of Object.entries(kinds)) {
        const list = x => (x === 1 ? [k] : Array.isArray(x) ? x : []);
        d[k] = [...new Set(list(d[k]).concat(list(v)))];
      }
    }
    return out;
  }
  function mergeAll(local, remote) {
    const out = {};
    for (const k of ['daily3', 'archive']) {
      const a = local[k] || {}, b = remote[k] || {}, m = {};
      for (const day of new Set([...Object.keys(a), ...Object.keys(b)])) m[day] = mergeRec(a[day], b[day], day);
      out[k] = m;
    }
    out.badges = mergeBadges(local.badges, remote.badges);
    out.bestStreak = Math.max(local.bestStreak || 0, remote.bestStreak || 0);
    // Unlimited solves: each device's highest count (devices only add to their own)
    out.uSolvedBy = {...(local.uSolvedBy || {})};
    for (const [d, n] of Object.entries(remote.uSolvedBy || {})) out.uSolvedBy[d] = Math.max(out.uSolvedBy[d] || 0, n || 0);
    // the most recent current streak and settings
    const s = (remote.uStreakAt || 0) > (local.uStreakAt || 0) ? remote : local, c = (remote.cfgAt || 0) > (local.cfgAt || 0) ? remote : local;
    out.uStreak = s.uStreak || 0; out.uStreakAt = s.uStreakAt || 0;
    for (const k of ['diff', 'ops', 'join', 'cfgAt']) if (c[k] != null) out[k] = c[k];
    out.uEver = !!(local.uEver || remote.uEver); out.seenHelp = !!(local.seenHelp || remote.seenHelp);
    return out;
  }
  const localData = () => ({...Object.fromEntries(SYNC_KEYS.map(k => [k, store.get(k, k in SYNC_DEF ? SYNC_DEF[k] : k === 'diff' || k === 'ops' || k === 'join' ? null : {})])), uSolvedBy: uSolvedBy()});
  function syncNow() { // pull, merge, recheck stale badges, save here, push back
    const code = syncCode(); if (!code) return Promise.resolve();
    let g;
    return syncCall({action: 'pull', code}).then(x => {
      g = x; const local = localData(), merged = mergeAll(local, g.data || {});
      // solves the server has logged for each of your devices (Unlimited counts from before they were kept)
      for (const [d, n] of Object.entries(g.solvedBy || {})) merged.uSolvedBy[d] = Math.max(merged.uSolvedBy[d] || 0, n);
      // badges merge by union, so recheck any day another device added badges to (it may hold ones since taken back)
      const lb = local.badges || {}, added = Object.keys(merged.badges || {}).filter(d => JSON.stringify(merged.badges[d]) !== JSON.stringify(lb[d]));
      return recheckBadges(merged, [...new Set([...staleBadgeDays(merged), ...added])]).then(b => { merged.badges = b.badges; return merged; });
    }).then(merged => {
      const before = JSON.stringify(localData());
      SYNC_KEYS.forEach(k => { if (merged[k] != null) store.set(k, merged[k]); });
      S.sessStreak = store.get('uStreak', 0); renderUnlimitedStats();
      if (!S.active && merged.cfgAt) setCfg({diff: merged.diff || S.diff, ops: merged.ops || S.ops, join: merged.join || S.join});
      if (JSON.stringify(merged) !== before) { renderStats(); renderOptions(); refreshResult(); }
      syncDevices = g.devices;
      return JSON.stringify(merged) === JSON.stringify(g.data || {}) ? null : syncCall({action: 'push', code, data: merged});
    }).catch(e => { if (e && e.error === 'not linked') store.set('sync', null); });
  }
  // a result arriving in the background: only where that day's card belongs, never under the archive list
  function refreshResult() {
    if (S.tab === 'unlimited' || S.active || pendingWin || !$('archiveList').classList.contains('hidden-el')) return;
    const r = dailyRecord(); if (r) showResult(r);
  }
  let syncTimer = null, syncDevices = 0;
  function syncSoon() { if (!syncCode()) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 1500); }
  function renderSync(msg) {
    const code = syncCode();
    $('syncCode').textContent = fmtCode(code);
    $('syncStatus').textContent = msg || (code && syncDevices > 1 ? 'Synced | ' + syncDevices + ' devices' : 'Share your results, streaks, and badges between devices.');
    $('syncUnlink').classList.toggle('hidden-el', !(code && syncDevices > 1));
  }
  function openSync() {
    closeStats(); $('syncErr').textContent = ''; $('syncInput').value = ''; linkReady();
    $('syncModal').classList.add('show'); renderSync();
    const p = syncCode() ? syncNow() : syncCall({action: 'new'}).then(g => { store.set('sync', g.code); syncDevices = g.devices; return syncNow(); });
    p.then(() => renderSync()).catch(e => { $('syncErr').textContent = e.error || "Can't reach the server"; });
  }
  function closeSync() { $('syncModal').classList.remove('show'); }
  function linkSync() {
    const code = $('syncInput').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 8) { $('syncErr').textContent = 'Enter the 8-character code from your other device'; return Promise.resolve(false); }
    if (code === syncCode()) { $('syncErr').textContent = "That's this device's code"; return Promise.resolve(false); }
    $('syncErr').textContent = ''; $('syncLink').disabled = true;
    return syncCall({action: 'link', code}).then(g => {
      store.set('sync', g.code); syncDevices = g.devices; $('syncInput').value = ''; linkReady();
      return syncNow().then(() => { renderSync(); toast('Synced'); return true; });
    }).catch(e => { $('syncErr').textContent = e.error || "Can't reach the server"; return false; }).then(ok => { $('syncLink').disabled = false; return ok; });
  }
  // a full code typed in: Link stands out, and Done links it too (people press Done without Link)
  function linkReady() {
    const full = $('syncInput').value.replace(/[^A-Z0-9]/gi, '').length === 8;
    $('syncLink').classList.toggle('btn-primary', full); $('syncLink').classList.toggle('btn-secondary', !full);
  }
  function doneSync() { if ($('syncInput').value.trim()) linkSync().then(ok => { if (ok) closeSync(); }); else closeSync(); }
  $('syncOpen').addEventListener('click', openSync);
  $('syncClose').addEventListener('click', doneSync);
  $('syncModal').addEventListener('click', e => { if (e.target.id === 'syncModal') closeSync(); });
  $('syncLink').addEventListener('click', linkSync);
  $('syncInput').addEventListener('input', () => {
    const v = $('syncInput').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    $('syncInput').value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v; $('syncErr').textContent = ''; linkReady();
  });
  $('syncCopy').addEventListener('click', () => { const c = fmtCode(syncCode()); navigator.clipboard && navigator.clipboard.writeText(c).then(() => toast('Code copied'), () => {}); });
  $('syncUnlink').addEventListener('click', () => {
    syncCall({action: 'unlink'}).then(() => { store.set('sync', null); syncDevices = 0; closeSync(); toast('Unlinked'); }).catch(e => { $('syncErr').textContent = e.error || "Can't reach the server"; });
  });
  // badges: recheck once (answer keys changed), and any stale day; then catch up with your other devices
  (function () {
    const data = localData(), played = [...new Set([...Object.keys(data.daily3 || {}), ...Object.keys(data.archive || {})])];
    const days = store.get('badgesV', 1) < 10 ? played : staleBadgeDays(data); // 3: the new badges, awarded for past days; 4: 🐣 replaces 🥇; 5: Sync'd devices count as one player; 6: 🎩 ignores moves that change nothing; 7: × 1, ÷ 1 and ^ 1 answers merge; 8: answers with a leading minus count on the setting they were found on; 9: 🐣 dropped, 🥇 back on those answers; 10: ⚡ dropped
    (days.length ? recheckBadges(data, days) : Promise.resolve(null)).then(b => {
      if (b) { const was = JSON.stringify(store.get('badges', {})); store.set('badges', b.badges); if (b.ok) store.set('badgesV', 10);
        if (JSON.stringify(b.badges) !== was) { renderStats(); refreshResult(); } }
      if (syncCode()) syncNow();
    });
  })();
  // and again whenever you come back to the tab or app (a result from your other device shows without a reload)
  let lastSync = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !syncCode() || Date.now() - lastSync < 10000) return;
    lastSync = Date.now(); syncNow();
  });
  $('statsModal').addEventListener('click', e => { if (e.target.id === 'statsModal') closeStats(); });
  function openHelp() { $('helpModal').classList.add('show'); }
  function closeHelp() { $('helpModal').classList.remove('show'); store.set('seenHelp', true); }
  $('helpBtn').addEventListener('click', openHelp);
  $('helpClose').addEventListener('click', closeHelp);
  $('helpModal').addEventListener('click', e => { if (e.target.id === 'helpModal') closeHelp(); });
  function tickCountdown() {
    const now = new Date();
    const t = sydneyDate(now);
    if (t !== S.today) { S.today = t; if (S.tab === 'daily' && !S.active) showDaily(); if (S.tab === 'archive' && !$('archiveList').classList.contains('hidden-el')) showArchive(); }
    // ms until next Sydney midnight
    const parts = new Intl.DateTimeFormat('en-GB', {timeZone: 'Australia/Sydney', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'}).formatToParts(now);
    const g = k => Number(parts.find(p => p.type === k).value);
    const left = 86400 - (g('hour') * 3600 + g('minute') * 60 + g('second'));
    const nextTxt = [Math.floor(left / 3600), Math.floor(left % 3600 / 60), left % 60].map(x => String(x).padStart(2, '0')).join(':');
    document.querySelectorAll('[data-stat=\"next\"]').forEach(e => { e.textContent = nextTxt; });
  }
  setInterval(tickCountdown, 1000); tickCountdown();

  const qs = new URLSearchParams(location.search), qMode = qs.get('mode'), qDay = qs.get('day');
  if (/^\d{4}-\d{2}-\d{2}$/.test(qDay) && qDay >= LAUNCH && qDay < S.today) { setTab('archive'); S.day = qDay; showDaily(); } // /?day=: a past daily, from the archive pages
  else if (qMode === 'unlimited' || qMode === 'archive') setTab(qMode); else showDaily();
  if (!store.get('seenHelp', false)) openHelp();
})();
