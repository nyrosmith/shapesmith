// Scale bar for the 2D previews: they always fill the area, so without it a part looks the same
// at 30 and at 90 mm.
export function drawScaleBar(g: CanvasRenderingContext2D, k: number, W: number, H: number) {
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500];
  const L = steps.find((l) => l * k >= 50) ?? steps[steps.length - 1];
  const css = getComputedStyle(document.body);
  const color = css.getPropertyValue('--muted') || '#7a7064';
  const x1 = W - 16, x0 = x1 - L * k, y = H - 22;
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x0, y - 4);
  g.lineTo(x0, y);
  g.lineTo(x1, y);
  g.lineTo(x1, y - 4);
  g.stroke();
  g.font = '12px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText(`${L} mm`, (x0 + x1) / 2, y - 6);
  g.restore();
}
