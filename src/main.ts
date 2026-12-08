// Platform shell: top bar (with saving and opening projects), start page with the templates,
// one route per area:
//   #/ausstecher[/<example>]   cookie cutter and stamp from an image
//   #/neu/<template>           the editor with a template
//   #/editor                   the editor with a design that is open (a project file)
//   #/spezial/<kachel|gelenk>  special templates
//   #/schachtel[/<template>]   laser box
// What is made is chosen on the start page and stays fixed for the part.
import { costs, setCosts } from './ui/costs';
import './style.css';
import { initCookie, openCookieImage, showCookie } from './tools/cookie';
import { DEFAULT_WORKSPACE, setWorkspace, workspace } from './ui/workspace';
import { showEditor, showFaceEditor, showLoadedEditor, showSpecial, START_CARDS } from './tools/lettering';
import { setImageScope } from './ui/images';
import { ensureFont } from './ui/fonts';
import { openProject, saveProject } from './ui/project';
import type { ProjectArea } from './core/project';
import { BOX_START, boxFaceDesign, boxKind, showBox, storeBoxFace } from './tools/box';
import { kramuriConfig, pingKramuri, setKramuriConfig } from './ui/kramuri';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
let cookieReady = false;
/** the area that is open (for saving) */
let area: ProjectArea | null = null;

function route() {
  const [r, sub, part] = location.hash.replace(/^#\/?/, '').split('/');
  $('#home').hidden = true;
  $('#app').hidden = true;
  $('#lt-app').hidden = true;
  $('#box-app').hidden = true;
  area = null;
  if (r === 'ausstecher') {
    area = 'ausstecher';
    $('#app').hidden = false;
    $('#top-title').textContent = 'Ausstecher & Stempel';
    document.title = 'Ausstecher & Stempel – shapesmith';
    setImageScope('cookie');
    if (!cookieReady) {
      cookieReady = true;
      initCookie();
    } else showCookie();
    if (sub) {
      void openCookieImage(`sample:${sub}`);
      history.replaceState(null, '', '#/ausstecher');
    }
  } else if ((r === 'neu' && sub) || r === 'editor') {
    area = 'editor';
    $('#lt-app').hidden = false;
    if (r === 'neu') showEditor(sub);
    else showLoadedEditor();
  } else if (r === 'schachtel' && sub === 'teil') {
    // a piece of the box in the editor (it needs the box as built: else back to the box)
    const d = part ? boxFaceDesign(part) : null;
    if (!d) {
      location.hash = '#/schachtel';
      return;
    }
    area = 'schachtel';
    $('#lt-app').hidden = false;
    showFaceEditor(d, boxKind(), (nd) => storeBoxFace(part, nd));
  } else if (r === 'schachtel') {
    area = 'schachtel';
    $('#box-app').hidden = false;
    showBox(sub);
  } else if (r === 'spezial' && sub) {
    area = 'spezial';
    $('#lt-app').hidden = false;
    showSpecial(sub);
  } else {
    $('#home').hidden = false;
    $('#top-title').textContent = '';
    document.title = 'shapesmith';
  }
  $('#proj-save').hidden = !area;
}

// ---------- start page: templates grouped by what is made ----------
const COOKIE_ART = `<svg viewBox="0 0 120 64"><path class="cut" d="M60 8c7 0 12 5 12 11 0 4-2 7-5 9 10 1 20 4 24 9-4 4-12 3-18 1v8l9 14c-3 3-8 3-11 0l-11-12-11 12c-3 3-8 3-11 0l9-14v-8c-6 2-14 3-18-1 4-5 14-8 24-9-3-2-5-5-5-9 0-6 5-11 12-11z"/></svg>`;
const N_ART = `<svg viewBox="-194 -45 712 380"><path class="cut" stroke-width="16" d="M0 0H112L262 248V290H230L52 72V290H0ZM272 0H325V290H272Z"/></svg>`;
// areas: what kind of thing is made – each a world of its own, with its templates
type HomeArea = 'editor' | 'ausstecher' | 'deckel' | 'laser';
const AREA_KEY = 'shapesmith.homeArea';
let homeArea: HomeArea = (() => {
  try {
    const v = localStorage.getItem(AREA_KEY);
    return v === 'ausstecher' || v === 'deckel' || v === 'laser' ? v : 'editor';
  } catch {
    return 'editor';
  }
})();

function renderHome() {
  // the drawings of the cards use embedded fonts: load them (the text redraws when they arrive)
  for (const f of ['pacifico', 'luckiest', 'titan', 'montserrat']) void ensureFont(f);
  const card = (href: string, art: string, label: string, hint: string, cls = '') =>
    `<a class="kind-card${cls}" href="${href}"><span class="kind-art">${art}</span><b>${label}</b><small>${hint}</small></a>`;
  const cards = (group: 'anhaenger' | 'schrift' | 'deckel') =>
    START_CARDS.filter((c) => c.group === group && c.id !== 'leer').map((c) => card(c.route, c.art, c.label, c.hint)).join('');
  const empty = START_CARDS.find((c) => c.id === 'leer')!;
  const capCard = START_CARDS.find((c) => c.group === 'deckel')!;
  const nameCard = START_CARDS.find((c) => c.group === 'anhaenger')!;
  // the areas are tabs (a row of words), the templates cards below: two different things look different
  const areas: { id: HomeArea; label: string; art: string }[] = [
    { id: 'editor', label: 'Anhänger & Schrift', art: nameCard.art },
    { id: 'ausstecher', label: 'Ausstecher', art: COOKIE_ART },
    { id: 'deckel', label: 'Flaschendeckel', art: capCard.art },
    { id: 'laser', label: 'Laser', art: BOX_START[0].art },
  ];
  const laserGroup = (c: (typeof BOX_START)[number]) => (c.spec.kind === 'envelope' || c.spec.kind === 'cardholder' ? 'flat' : c.spec.kind === 'drawers' || c.spec.kind === 'roll' ? 'case' : 'box');
  const laserCards = (g: string) => BOX_START.filter((c) => laserGroup(c) === g).map((c) => card(c.route, c.art, c.label, c.hint)).join('');
  const group = (title: string, body: string) => `<section class="home-group">${title ? `<h2>${title}</h2>` : ''}<div class="kind-grid">${body}</div></section>`;
  const content: Record<HomeArea, string> = {
    editor: group('Anhänger', cards('anhaenger')) + group('Schriftzüge &amp; Schilder', cards('schrift')) + group('Eigenes', card(empty.route, empty.art, empty.label, empty.hint, ' dashed')),
    ausstecher: group('', card('#/ausstecher', COOKIE_ART, 'Aus Bild oder Logo', 'Bild wählen, fertig') + card('#/ausstecher/monogramm-n', N_ART, 'Monogramm N', 'Beispiel aus zwei Teilen')),
    deckel: group('', cards('deckel')),
    laser: group('Schachteln', laserCards('box')) + group('Boxen mit Front', laserCards('case')) + group('Kuverts &amp; Karten', laserCards('flat')),
  };
  $('#home-groups').innerHTML = `
    <nav class="home-tabs" role="tablist" aria-label="Bereich">${areas.map((a) => `<button type="button" role="tab" class="home-tab${a.id === homeArea ? ' on' : ''}" aria-selected="${a.id === homeArea}" data-area="${a.id}"><span class="kind-art tab-art">${a.art}</span>${a.label}</button>`).join('')}</nav>
    <div class="home-templates" role="tabpanel">${content[homeArea]}</div>`;
  $('#home-groups').querySelectorAll<HTMLButtonElement>('.home-tab').forEach((b) =>
    b.addEventListener('click', () => {
      homeArea = b.dataset.area as HomeArea;
      try {
        localStorage.setItem(AREA_KEY, homeArea);
      } catch {
        /* only a convenience */
      }
      renderHome();
    }),
  );
}

// ---------- projects: save, open (button, start page, drop on the page) ----------
async function openFile(file: File) {
  const err = $('#proj-error');
  err.hidden = true;
  const res = await openProject(await file.text());
  if (typeof res === 'string') {
    location.hash = '#/';
    err.textContent = `„${file.name}“ lässt sich nicht öffnen: ${res}`;
    err.hidden = false;
    return;
  }
  if (location.hash === res.route) route();
  else {
    history.pushState(null, '', res.route);
    route();
  }
  await res.after?.();
}
function initProjects() {
  const input = $<HTMLInputElement>('#proj-file');
  $('#proj-open').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) void openFile(f);
  });
  $('#proj-save').addEventListener('click', () => {
    if (area && !saveProject(area)) alert('Noch nichts zu speichern – erst ein Bild wählen.');
  });
  // a project file dropped anywhere on the page (images still go to their drop areas)
  const isProject = (dt: DataTransfer | null) => !!dt && [...dt.items].some((i) => i.kind === 'file' && (i.type === 'application/json' || i.type === ''));
  window.addEventListener('dragover', (e) => {
    if (isProject(e.dataTransfer)) e.preventDefault();
  });
  window.addEventListener(
    'drop',
    (e) => {
      const f = [...(e.dataTransfer?.files ?? [])].find((x) => /\.json$/i.test(x.name));
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      void openFile(f);
    },
    true,
  );
}

// platform settings: a dialog from the top bar
function initSettings() {
  const dlg = $<HTMLDialogElement>('#settings-dlg');
  $('#settings-open').addEventListener('click', () => dlg.showModal());
  $('#settings-close').addEventListener('click', () => dlg.close());
  // a click on the backdrop closes it
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close());
  const w = $<HTMLInputElement>('#ws-width'), d = $<HTMLInputElement>('#ws-depth');
  const show = () => {
    const ws = workspace();
    w.value = String(ws.width);
    d.value = String(ws.depth);
  };
  const apply = () => {
    const ws = workspace();
    const n = (i: HTMLInputElement, fallback: number) => (i.value !== '' && Number.isFinite(Number(i.value)) ? Number(i.value) : fallback);
    setWorkspace({ width: n(w, ws.width || DEFAULT_WORKSPACE.width), depth: n(d, ws.depth || DEFAULT_WORKSPACE.depth) });
    show(); // clamped values
  };
  w.addEventListener('change', apply);
  d.addEventListener('change', apply);
  show();
  const fil = $<HTMLInputElement>('#cost-fil'), sheet = $<HTMLInputElement>('#cost-sheet');
  const showCosts = () => {
    const c = costs();
    fil.value = String(c.filament);
    sheet.value = String(c.sheet);
  };
  const applyCosts = () => {
    setCosts({ filament: Number(fil.value.replace(',', '.')), sheet: Number(sheet.value.replace(',', '.')) });
    showCosts();
  };
  fil.addEventListener('change', applyCosts);
  sheet.addEventListener('change', applyCosts);
  showCosts();
}

// Kramuri (optional): address + token; the send buttons appear once it is set up
function initKramuri() {
  const url = $<HTMLInputElement>('#kr-url'), token = $<HTMLInputElement>('#kr-token'), status = $('#kr-status');
  const hint = status.textContent ?? '';
  const say = (text: string, cls = '') => {
    status.textContent = text;
    status.className = cls;
  };
  const c = kramuriConfig();
  if (c) {
    url.value = c.url;
    token.value = c.token;
    say(`Verbunden mit ${c.url}`, 'ok');
  }
  $('#kr-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const next = { url: url.value.trim().replace(/\/+$/, ''), token: token.value.trim() };
    if (!/^https?:\/\//.test(next.url) || !next.token) return say('Adresse (mit http:// oder https://) und Token eintragen.', 'err');
    say('wird geprüft …');
    const err = await pingKramuri(next);
    if (err) return say(err, 'err');
    setKramuriConfig(next);
    say(`Verbunden mit ${next.url}`, 'ok');
  });
  $('#kr-remove').addEventListener('click', () => {
    setKramuriConfig(null);
    url.value = '';
    token.value = '';
    say(hint);
  });
}

renderHome();
initSettings();
initKramuri();
initProjects();
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);
route();
