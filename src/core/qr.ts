// QR codes as shapes: the dark modules, merged into runs along each row, in the box -0.5 … 0.5.
// Error correction M (a scratched or slightly blurred print still reads); UTF-8 for umlauts.
import qrcode from 'qrcode-generator';

type Pt = [number, number];

/** the modules (true = dark), or null when the text is empty or too long for a QR code */
export function qrModules(text: string): boolean[][] | null {
  if (!text) return null;
  try {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    const q = qrcode(0, 'M');
    q.addData(text, 'Byte');
    q.make();
    const n = q.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
  } catch {
    return null;
  }
}

/** the dark modules as rectangles (counter-clockwise), scaled to w × h around 0; row 0 at the top */
export function qrPolys(text: string, w: number, h: number): Pt[][] | null {
  const m = qrModules(text);
  if (!m) return null;
  const n = m.length;
  const out: Pt[][] = [];
  // modules that only touch at a corner would meet in a single edge (not a solid): every run
  // grows a little, so such neighbours overlap
  const gx = (0.03 * w) / n, gy = (0.03 * h) / n;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (!m[r][c] || (c > 0 && m[r][c - 1])) continue;
      let e = c;
      while (e + 1 < n && m[r][e + 1]) e++;
      const x0 = (c / n - 0.5) * w - gx, x1 = ((e + 1) / n - 0.5) * w + gx;
      const y1 = (0.5 - r / n) * h + gy, y0 = (0.5 - (r + 1) / n) * h - gy;
      out.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    }
  return out;
}

/** WLAN login as QR text (the format phones read); special characters escaped */
export const wifiText = (ssid: string, pass: string) => {
  const e = (s: string) => s.replace(/([\;,:"])/g, '\\$1');
  return pass ? `WIFI:T:WPA;S:${e(ssid)};P:${e(pass)};;` : `WIFI:T:nopass;S:${e(ssid)};;`;
};
/** the network and password of a WLAN QR text, or null */
export function parseWifi(text: string): { ssid: string; pass: string } | null {
  if (!text.startsWith('WIFI:')) return null;
  const field = (k: string) => {
    const m = text.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`));
    return m ? m[1].replace(/\\(.)/g, '$1') : '';
  };
  return { ssid: field('S'), pass: field('P') };
}
