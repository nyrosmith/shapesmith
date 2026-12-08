// Text rasters for tests/texte.test.ts: every connected script font with each pair of
// neighbouring small letters (ab, bc … yz), the dots and umlauts, and each capital followed by "a" – rendered by Chromium exactly like the
// tool (src/ui/textRaster.ts). Run after changing fonts or the raster code:
//   node scripts/texte/make-fixtures.mjs
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { PNG } from 'pngjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'tests/fixtures/texte');
export const FONTS = ['pacifico', 'leckerli', 'norican', 'dancing', 'cookie'];
const ABC = 'abcdefghijklmnopqrstuvwxyz';
export const CASES = [...[...ABC].slice(1).map((c, i) => ABC[i] + c), 'äöüßij', ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ'].map((c) => c + 'a')];

const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5318, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const executablePath = process.env.CHROMIUM_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
await page.goto(`${base}scripts/matrix/harness.html`);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const meta = {};
for (const font of FONTS)
  for (const [i, text] of CASES.entries()) {
    const r = await page.evaluate(
      async ([font, text]) => {
        const fonts = await import('/src/ui/fonts.ts');
        const { rasterizeText } = await import('/src/ui/textRaster.ts');
        const f = await fonts.ensureFont(font);
        const r = rasterizeText(text, f, 0);
        return { width: r.width, height: r.height, baseline: r.baseline, data: Array.from(r.data) };
      },
      [font, text],
    );
    const png = new PNG({ width: r.width, height: r.height, colorType: 0, inputColorType: 0, bitDepth: 8 });
    png.data = Buffer.from(r.data);
    const name = `${font}-${String(i).padStart(2, '0')}`;
    writeFileSync(join(OUT, `${name}.png`), PNG.sync.write(png, { colorType: 0, inputColorType: 0 }));
    meta[name] = { font, text, baseline: r.baseline };
  }
writeFileSync(join(OUT, 'fixtures.json'), JSON.stringify(meta, null, 1));
await browser.close();
await server.close();
console.log(Object.keys(meta).length, 'Raster in', OUT);
