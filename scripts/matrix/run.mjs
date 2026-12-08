// Automatic check of the key ring editor's templates over fonts × names × plate variants, in a real browser
// (the browser renders the text exactly as in the tool). Writes a report with pictures to
// test-results/matrix/index.html and fails (exit code 1) when a case breaks a rule.
//
//   npm run check:matrix                         everything (takes a few minutes)
//   npm run check:matrix -- --quick              3 fonts × 2 names
//   npm run check:matrix -- --timeout=120        seconds per case before it counts as hanging (60)
//   npm run check:matrix -- --fonts=pacifico,titan --names=Martin --variants=circle,heart
//
// Chromium: Playwright's own (`npx playwright install chromium`) or CHROMIUM_PATH=/path/to/chrome.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'test-results/matrix');

const NAMES = ['Martin', 'Alexander', 'Li', 'Jürgen', 'Zoë', 'Ich\nliebe\ndich'];
const VARIANTS = ['contour', 'rect', 'rect30', 'oval', 'circle', 'heart', 'contour+frame', 'rect+hole+frame', 'oval+hole', 'heart+hole+frame'];
const SHAPE_LABEL = { contour: 'Kontur', rect: 'Rechteck r4', rect30: 'Rechteck r30', oval: 'Oval', circle: 'Kreis', heart: 'Herz' };
const VARIANT_LABEL = new Proxy({}, { get: (_, v) => String(v).split('+').map((x, i) => (i ? { hole: 'Loch', frame: 'Rahmen' }[x] ?? x : SHAPE_LABEL[x] ?? x)).join(' + ') });

// ---------- arguments ----------
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const quick = process.argv.includes('--quick');
const list = (name) => arg(name)?.split(',').map((x) => x.trim()).filter(Boolean);

// ---------- rules ----------
/** what makes a case fail (errors) and what is only worth a look (notes) */
function judge(c, r) {
  const errors = [], notes = [];
  if (r.error) return { errors: [r.error], notes, state: 'error' };
  if (!r.meshOk) errors.push(`Netz ungültig: ${r.meshErrors.join(', ')}`);
  if (r.shells !== 1) errors.push(`${r.shells} Körper statt 1`);
  if (r.loose) errors.push(`${r.loose} lose Teile`);
  if (r.offPlate > 0.002) errors.push(`Schrift ragt über die Platte (${(r.offPlate * 100).toFixed(1)} %)`);
  if (r.thin) notes.push('dünne Stellen');
  for (const w of r.warnings) if (!/dünne|lose/.test(w)) notes.push(w.replace(/^„[^“]*“: /, ''));
  return { errors, notes, state: errors.length ? 'error' : notes.length ? 'note' : 'ok' };
}

// ---------- run ----------
const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5317, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const executablePath = process.env.CHROMIUM_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath });

const open = async () => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('Seitenfehler:', e.message));
  await page.goto(`${base}scripts/matrix/harness.html`);
  await page.waitForFunction(() => window.matrixReady, null, { timeout: 120000 });
  await page.evaluate(() => window.matrixReady);
  return page;
};

let exit = 0;
try {
  const first = await open();
  const allFonts = await first.evaluate(() => window.fonts());
  const fontIds = list('fonts') ?? (quick ? ['pacifico', 'montserrat', 'luckiest'] : allFonts.map((f) => f.id));
  const fonts = allFonts.filter((f) => fontIds.includes(f.id));
  const names = list('names')?.map((n) => n.replace(/\\n/g, '\n')) ?? (quick ? ['Martin', 'Jürgen'] : NAMES);
  const variants = list('variants') ?? VARIANTS;
  const cases = fonts.flatMap((f) => names.flatMap((text) => variants.map((variant) => ({ font: f.id, text, variant }))));
  console.log(`${fonts.length} Schriften × ${names.length} Namen × ${variants.length} Varianten = ${cases.length} Fälle`);

  // a few pages in parallel
  const pages = [first, ...(await Promise.all(Array.from({ length: Math.max(0, Math.min(3, cpus().length - 2)) }, open)))];
  // a case that hangs is an error of its own; its page is replaced
  const LIMIT = Number(arg('timeout') ?? 60) * 1000;
  const results = new Array(cases.length);
  let next = 0, done = 0;
  const t0 = Date.now();
  await Promise.all(
    pages.map(async (start) => {
      let page = start;
      while (next < cases.length) {
        const i = next++;
        const c = cases[i];
        let r, timer;
        try {
          r = await Promise.race([
            page.evaluate((cc) => window.runCase(cc), c),
            new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`Zeitüberschreitung (> ${LIMIT / 1000} s)`)), LIMIT))),
          ]);
        } catch (e) {
          r = { error: String(e.message ?? e).split('\n')[0] };
          if (/Zeitüberschreitung/.test(r.error)) {
            await page.close().catch(() => {});
            page = await open();
          }
        } finally {
          clearTimeout(timer);
        }
        results[i] = { ...c, ...r, ...judge(c, r) };
        done++;
        if (done % 10 === 0 || done === cases.length) process.stdout.write(`\r${done}/${cases.length} (${Math.round((Date.now() - t0) / 1000)} s)`);
      }
    }),
  );
  process.stdout.write('\n');

  // ---------- report ----------
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'img'), { recursive: true });
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const label = (t) => t.replace(/\n/g, ' / ');
  results.forEach((r, i) => {
    if (r.image) {
      const file = `img/${i}.png`;
      writeFileSync(join(OUT, file), Buffer.from(r.image.split(',')[1], 'base64'));
      r.file = file;
      delete r.image;
    }
  });
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  const count = (s) => results.filter((r) => r.state === s).length;
  const cell = (r) => `<td class="${r.state}">
      ${r.file ? `<a href="${r.file}"><img src="${r.file}" alt=""></a>` : ''}
      <div class="m">${r.sizeMm ? `${r.sizeMm[0].toFixed(1)} × ${r.sizeMm[1].toFixed(1)} mm · ${r.ms} ms` : ''}</div>
      ${r.errors.map((e) => `<div class="e">✗ ${esc(e)}</div>`).join('')}
      ${r.notes.map((n) => `<div class="n">${esc(n)}</div>`).join('')}</td>`;
  const sections = fonts
    .map((f) => {
      const rows = names
        .map((n) => `<tr><th>${esc(label(n))}</th>${variants.map((v) => cell(results.find((r) => r.font === f.id && r.text === n && r.variant === v))).join('')}</tr>`)
        .join('');
      return `<h2>${esc(f.label)} <small>${esc(f.group)}</small></h2><table><tr><th></th>${variants.map((v) => `<th>${VARIANT_LABEL[v] ?? v}</th>`).join('')}</tr>${rows}</table>`;
    })
    .join('');
  writeFileSync(
    join(OUT, 'index.html'),
    `<!doctype html><html lang="de"><meta charset="utf-8"><title>shapesmith – Prüfmatrix</title>
<style>
body{font:13px system-ui,sans-serif;margin:20px;background:#fbf8f3;color:#2b2621}
h1{font-size:20px}h2{font-size:16px;margin:28px 0 8px}h2 small{color:#888;font-weight:400}
table{border-collapse:collapse}td,th{border:1px solid #ddd3c6;padding:6px;vertical-align:top}
th{background:#f1ebe2;text-align:left}td{width:230px;background:#fff}
td img{width:220px;display:block}td.error{background:#fde3e0}td.note{background:#fff6dc}td.locked{background:#eee}
.m{color:#777;font-size:11px;margin-top:3px}.e{color:#b3261e;font-weight:600}.n{color:#7a5a00}
.sum span{display:inline-block;margin-right:14px;padding:2px 8px;border-radius:10px}
</style>
<h1>Prüfmatrix „Name“ – ${new Date().toLocaleString('de-AT')}</h1>
<p class="sum"><span style="background:#e3f3e1">ok ${count('ok')}</span><span style="background:#fff6dc">Hinweis ${count('note')}</span><span style="background:#fde3e0">Fehler ${count('error')}</span></p>
<p>Regeln: gültiges Netz, 1 Körper, keine losen Teile, die Schrift liegt ganz auf der Platte. Hinweise (dünne Stellen, wenig Platz in der Form) sind keine Fehler, aber anschauen.</p>
${sections}`,
  );
  const bad = results.filter((r) => r.state === 'error');
  console.log(`ok ${count('ok')} · Hinweis ${count('note')} · Fehler ${bad.length}`);
  for (const r of bad) console.log(`  ✗ ${r.font} „${label(r.text)}“ ${VARIANT_LABEL[r.variant]}: ${r.errors.join('; ')}`);
  console.log(`Bericht: ${join(OUT, 'index.html')}`);
  exit = bad.length ? 1 : 0;
} finally {
  await browser.close();
  await server.close();
}
process.exit(exit);
