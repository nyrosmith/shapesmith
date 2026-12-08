// Test pieces, at hand in the tools ("Testdruck …"): print once, measure, and the limits the
// tools use (finest line, gap, …) can be checked against the own printer and dough.
import stamp3mf from '../assets/calibration/kalibrierstempel.3mf?url';
import stampPng from '../assets/calibration/kalibrierstempel.png';
import lines3mf from '../assets/calibration/linientest.3mf?url';
import linesPng from '../assets/calibration/linientest.png';

const PIECES = [
  {
    file: 'kalibrierstempel.3mf',
    url: stamp3mf,
    img: stampPng,
    title: 'Kalibrierstempel',
    text: 'Drucken, in Teig drücken, backen: Was ist noch zu erkennen? 75 × 76,5 mm.',
  },
  {
    file: 'linientest.3mf',
    url: lines3mf,
    img: linesPng,
    title: 'Linientest',
    text: 'Zeigt, wie fein dein Drucker druckt und ob der Schlüsselring passt. 80 × 44 mm.',
  },
];

/** the test piece of a tool in a dialog: picture with the labels, what it shows, download */
export function openTestPrint(which: 'stamp' | 'lines') {
  const p = PIECES[which === 'stamp' ? 0 : 1];
  let dlg = document.querySelector<HTMLDialogElement>('#test-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'test-dialog';
    document.body.appendChild(dlg);
    // click on the backdrop closes it
    dlg.addEventListener('click', (e) => e.target === dlg && dlg!.close());
    dlg.addEventListener('keydown', (e) => e.key === 'Escape' && dlg!.close());
  }
  dlg.innerHTML = `<button type="button" class="calib-zoom" title="Vergrößern"><img alt="${p.title} – Ansicht mit Beschriftung" src="${p.img}"></button>
    <div class="calib-body"><b>Testdruck: ${p.title}</b>
    <p>${p.text}</p>
    <div class="calib-acts"><a class="calib-dl" download="${p.file}" href="${p.url}">Herunterladen (3MF)</a><button type="button" class="link calib-close">Schließen</button></div></div>`;
  dlg.querySelector('.calib-zoom')!.addEventListener('click', () => zoom(p.img, p.title));
  dlg.querySelector('.calib-close')!.addEventListener('click', () => dlg!.close());
  dlg.showModal();
}

/** the legend at full size (its labels are too small in the card) */
function zoom(src: string, title: string) {
  let dlg = document.querySelector<HTMLDialogElement>('#calib-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'calib-dialog';
    dlg.innerHTML = '<img alt=""><button type="button" class="close" title="Schließen (Esc)">×</button>';
    // click anywhere closes it
    dlg.addEventListener('click', () => dlg!.close());
    document.body.appendChild(dlg);
  }
  const img = dlg.querySelector('img')!;
  img.src = src;
  img.alt = title;
  dlg.showModal();
}
