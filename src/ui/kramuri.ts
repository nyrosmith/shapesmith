// Sending a part to Kramuri (a library for maker files, its /api/v1/import). Only shown once Kramuri
// is set up on the start page (address + API token from Kramuri's settings). The project id makes
// Kramuri update the same design when the part is sent again.
import { currentProject } from './project';
import { projectFileName, type ProjectArea } from '../core/project';

export interface KramuriConfig {
  url: string;
  token: string;
}
const KEY = 'shapesmith.kramuri.v1';
/** fired on window when the setup changed: the tools redraw their download buttons */
export const KRAMURI_CHANGED = 'shapesmith:kramuri';

export function kramuriConfig(): KramuriConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return c && typeof c.url === 'string' && c.url && typeof c.token === 'string' && c.token ? c : null;
  } catch {
    return null;
  }
}
export function setKramuriConfig(c: KramuriConfig | null) {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify({ url: c.url.trim().replace(/\/+$/, ''), token: c.token.trim() }));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: then it is not kept */
  }
  window.dispatchEvent(new Event(KRAMURI_CHANGED));
}

/** why a request failed, for people */
async function failure(e: unknown, c: KramuriConfig, resp?: Response): Promise<string> {
  if (resp) {
    if (resp.status === 401) return 'Der API-Token stimmt nicht (oder wurde in Kramuri widerrufen).';
    if (resp.status === 409) return 'Kramuri kann gerade nicht speichern: der Upload-Ordner ist nicht erreichbar.';
    if (resp.status === 413) return 'Die Dateien sind für Kramuri zu groß.';
    if (resp.status === 404) return 'Unter dieser Adresse antwortet kein Kramuri (oder eine zu alte Version).';
    try {
      const j = await resp.json();
      if (j?.message) return `Kramuri meldet: ${j.message}`;
    } catch {
      /* no JSON */
    }
    return `Kramuri antwortet mit Fehler ${resp.status}.`;
  }
  // fetch throws a TypeError when nothing answers (or the browser blocked the request)
  if (location.protocol === 'https:' && c.url.startsWith('http:') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(c.url))
    return 'Kramuri ist nicht erreichbar: eine https-Seite darf keine http-Adresse im Netzwerk ansprechen. shapesmith als Datei öffnen oder Kramuri per https erreichbar machen.';
  return `Kramuri ist unter ${c.url} nicht erreichbar. Läuft es? Der Browser fragt eventuell, ob die Seite auf Geräte im lokalen Netzwerk zugreifen darf.${e instanceof Error && e.message ? ` (${e.message})` : ''}`;
}

/** null = connection and token work, else why not */
export async function pingKramuri(c: KramuriConfig): Promise<string | null> {
  let resp: Response;
  try {
    resp = await fetch(`${c.url}/api/v1/ping`, { headers: { Authorization: `Bearer ${c.token}` } });
  } catch (e) {
    return failure(e, c);
  }
  return resp.ok ? null : failure(null, c, resp);
}

export interface Shipment {
  /** the model files (3MF, SVG …) */
  files: { name: string; data: BlobPart; type: string }[];
  /** picture for the cover */
  cover?: Promise<Blob | null>;
  tags: string[];
}

/**
 * the "An Kramuri senden" button for the open part, or null when Kramuri is not set up
 */
export function sendButton(area: ProjectArea, build: () => Shipment | null): HTMLElement | null {
  const c = kramuriConfig();
  if (!c) return null;
  const wrap = document.createElement('div');
  wrap.className = 'kramuri-send';
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = 'An Kramuri senden';
  b.title = `Datei, Projekt und Vorschaubild an ${c.url} schicken – erneutes Senden aktualisiert dasselbe Design`;
  const msg = document.createElement('span');
  msg.className = 'kramuri-msg';
  b.onclick = async () => {
    const ship = build();
    const p = currentProject(area);
    if (!ship || !p?.id) return;
    b.disabled = true;
    msg.className = 'kramuri-msg';
    msg.textContent = 'wird gesendet …';
    const form = new FormData();
    form.append('app', 'shapesmith');
    form.append('external_id', p.id);
    form.append('name', p.name);
    for (const t of ship.tags) form.append('tags', t);
    for (const f of ship.files) form.append('files', new Blob([f.data], { type: f.type }), f.name);
    form.append('files', new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' }), projectFileName(p.name));
    const cover = await ship.cover?.catch(() => null);
    if (cover) form.append('cover', cover, `${projectFileName(p.name).replace(/\.shapesmith\.json$/, '')}-vorschau.png`);
    let resp: Response | undefined;
    try {
      // no Content-Type: the browser sets the multipart boundary
      resp = await fetch(`${c.url}/api/v1/import`, { method: 'POST', headers: { Authorization: `Bearer ${c.token}` }, body: form });
      if (!resp.ok) throw new Error();
      const r: { url: string; created: boolean } = await resp.json();
      msg.className = 'kramuri-msg ok';
      msg.innerHTML = '';
      const a = document.createElement('a');
      a.href = `${c.url}${r.url}`;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'in Kramuri öffnen';
      msg.append(r.created ? 'In Kramuri angelegt – ' : 'In Kramuri aktualisiert – ', a);
    } catch (e) {
      msg.className = 'kramuri-msg err';
      msg.textContent = await failure(e, c, resp?.ok ? undefined : resp);
    } finally {
      b.disabled = false;
    }
  };
  wrap.append(b, msg);
  return wrap;
}
