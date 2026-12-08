// Built-in motifs so the tool can be tried without an own image.

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  return { c, g };
}

/** Gingerbread man as a line drawing (outline + face + buttons + icing). */
export function gingerbread(): HTMLCanvasElement {
  const { c, g } = canvas(700, 800);
  const body = new Path2D();
  body.arc(350, 170, 105, 0, Math.PI * 2);
  body.roundRect(230, 250, 240, 300, 90);
  const limbs: [number, number, number, number][] = [
    [260, 330, 110, 430], // left arm
    [440, 330, 590, 430], // right arm
    [290, 520, 210, 700], // left leg
    [410, 520, 490, 700], // right leg
  ];
  const drawSilhouette = (extra: number, color: string) => {
    g.fillStyle = color;
    g.strokeStyle = color;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.lineWidth = extra * 2;
    g.fill(body);
    if (extra > 0) g.stroke(body);
    g.lineWidth = 110 + extra * 2;
    for (const [x1, y1, x2, y2] of limbs) {
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
  };
  drawSilhouette(12, '#000');
  drawSilhouette(0, '#fff');

  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  for (const [x, y] of [[312, 150], [388, 150]]) {
    g.beginPath();
    g.arc(x, y, 16, 0, Math.PI * 2);
    g.fill();
  }
  g.lineWidth = 12;
  g.beginPath();
  g.arc(350, 180, 50, 0.2 * Math.PI, 0.8 * Math.PI);
  g.stroke();
  for (const y of [320, 395, 470]) {
    g.beginPath();
    g.arc(350, y, 18, 0, Math.PI * 2);
    g.fill();
  }
  // icing zigzags on arms and legs
  g.lineWidth = 10;
  const zig = (x: number, y: number, dx: number, dy: number) => {
    g.beginPath();
    for (let i = 0; i <= 4; i++) g.lineTo(x + (dx * i) / 4 + (i % 2 ? -dy : dy) * 0.25, y + (dy * i) / 4 + (i % 2 ? dx : -dx) * 0.25);
    g.stroke();
  };
  zig(120, 385, 0, 80);
  zig(580, 385, 0, 80);
  zig(180, 650, 70, 0);
  zig(450, 650, 70, 0);
  return c;
}

/** Simple filled heart (good for "edges" mode and stamps). */
export function heart(): HTMLCanvasElement {
  const { c, g } = canvas(600, 560);
  g.fillStyle = '#000';
  g.beginPath();
  g.moveTo(300, 520);
  g.bezierCurveTo(40, 340, 20, 120, 160, 70);
  g.bezierCurveTo(240, 40, 290, 100, 300, 140);
  g.bezierCurveTo(310, 100, 360, 40, 440, 70);
  g.bezierCurveTo(580, 120, 560, 340, 300, 520);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(200, 190, 40, 0, Math.PI * 2);
  g.fill();
  return c;
}

/** Text rendered as a motif. */
export function textMotif(text: string, font: string, outline: boolean): HTMLCanvasElement {
  const lines = text.split('\n').filter((l) => l.trim().length);
  const fontPx = 200;
  const [weight, family] = font.includes('|') ? font.split('|') : ['bold', font];
  const css = `${weight} ${fontPx}px ${family}`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = css;
  const w = Math.max(...lines.map((l) => probe.measureText(l).width), 10);
  const pad = 80;
  const lh = fontPx * 1.15;
  const { c, g } = canvas(Math.ceil(w + pad * 2), Math.ceil(lines.length * lh + pad * 2));
  g.font = css;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  lines.forEach((l, i) => {
    const y = pad + lh * (i + 0.5);
    if (outline) {
      // thick stroke merges the letters into one cookie shape
      g.strokeStyle = '#000';
      g.lineJoin = 'round';
      g.lineWidth = 70;
      g.strokeText(l, c.width / 2, y);
      g.fillStyle = '#fff';
      g.strokeStyle = '#fff';
      g.lineWidth = 46;
      g.strokeText(l, c.width / 2, y);
      g.fillStyle = '#000';
      g.fillText(l, c.width / 2, y);
    } else {
      g.fillStyle = '#000';
      g.fillText(l, c.width / 2, y);
    }
  });
  return c;
}
