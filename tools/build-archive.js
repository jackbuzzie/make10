// builds archive/<date>/index.html for every past daily, archive/index.html and sitemap.xml
// run at deploy time (see .github/workflows/pages.yml); output isn't committed
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..'), SITE = 'https://make10game.com';
const LAUNCH = fs.readFileSync(path.join(ROOT, 'engine.js'), 'utf8').match(/const LAUNCH = '([\d-]+)'/)[1];
const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Australia/Sydney'}).format(new Date());
const dayMs = 864e5, n0 = Date.parse(LAUNCH + 'T00:00:00Z');
const last = Math.round((Date.parse(today + 'T00:00:00Z') - n0) / dayMs) - 1; // yesterday
const dateOf = n => new Date(n0 + n * dayMs).toISOString().slice(0, 10);
const longDate = d => new Intl.DateTimeFormat('en-AU', {timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric'}).format(new Date(d + 'T00:00:00Z'));

const page = (title, desc, url, body) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="make10">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/previews/make10.png?v=2">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icons/make10.svg" type="image/svg+xml">
<link rel="icon" href="/icons/make10-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/icons/make10-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="/icons/make10.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;800&display=swap" rel="stylesheet">
<style>
:root{--bg:#f8f9fa;--text:#1a1a1a;--muted:#6c757d;--line:rgba(0,0,0,.08);--accent:#F99D1C;--on:#fff;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#191919;--text:#ebebeb;--muted:#9b9b9b;--line:rgba(255,255,255,.08);--on:#191919;color-scheme:dark}}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Plus Jakarta Sans',sans-serif;background:var(--bg);color:var(--text);font-variant-numeric:tabular-nums}
main{max-width:460px;margin:0 auto;padding:56px 20px}
h1{font-size:2rem;font-weight:800;letter-spacing:-.03em}
h1 a{color:inherit;text-decoration:none}
p{color:var(--muted);margin:6px 0 28px}
.btn{display:inline-block;background:var(--accent);color:var(--on);font-weight:600;text-decoration:none;border-radius:10px;padding:11px 22px}
.more{display:block;margin-top:20px;color:var(--muted);font-size:.9rem}
ul{list-style:none}
li a{display:flex;justify-content:space-between;padding:12px 2px;border-bottom:1px solid var(--line);color:inherit;text-decoration:none}
li span{color:var(--muted)}
</style>
</head>
<body><main>
${body}
</main></body>
</html>
`;

const out = path.join(ROOT, 'archive');
fs.rmSync(out, {recursive: true, force: true});
const rows = [], urls = [SITE + '/', SITE + '/archive/'];
for (let n = last; n >= 0; n--) {
  const d = dateOf(n), url = `${SITE}/archive/${d}/`;
  fs.mkdirSync(path.join(out, d), {recursive: true});
  fs.writeFileSync(path.join(out, d, 'index.html'), page(
    `make10 #${n}`, `Use all four digits to make 10 | puzzle #${n}, ${longDate(d)}`, url,
    `<h1><a href="/">make10</a> #${n}</h1>
<p>${longDate(d)}</p>
<a class="btn" href="/?day=${d}">Play</a>
<a class="more" href="/archive/">All puzzles</a>`));
  rows.push(`<li><a href="/archive/${d}/">#${n}<span>${longDate(d)}</span></a></li>`);
  urls.push(url);
}
fs.writeFileSync(path.join(out, 'index.html'), page(
  'make10 archive', 'Every past make10 puzzle', SITE + '/archive/',
  `<h1><a href="/">make10</a></h1>
<p>Every past puzzle</p>
<ul>
${rows.join('\n') || '<li>Past puzzles show up here.</li>'}
</ul>`));
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}
</urlset>
`);
console.log(`archive: ${rows.length} puzzles up to ${dateOf(last)}`);

// at deploy, stamp our scripts and stylesheet with a hash of their contents (app.js?v=1a2b3c4d), so a new page
// never runs with an old file the browser kept (GitHub Pages lets it keep them for 10 minutes)
if (process.env.CI) {
  const file = path.join(ROOT, 'index.html');
  const hash = f => require('crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 8);
  let html = fs.readFileSync(file, 'utf8');
  for (const [attr, f] of [['href', 'style.css'], ['src', 'engine.js'], ['src', 'app.js']]) {
    const from = `${attr}="${f}"`;
    if (!html.includes(from)) throw new Error(`index.html: ${from} not found to stamp`);
    html = html.replace(from, `${attr}="${f}?v=${hash(f)}"`);
  }
  fs.writeFileSync(file, html);
}
