import type { Params } from '../core/params';

import type { Field as F, Group as G } from './controls';

export type Field = F<Params>;
export type Group = G<Params>;

// Only real design decisions. Construction (blade, flange, stamp back), baking rules and the
// image analysis are fixed in the code; a motif that is read wrongly is fixed with
// "Bild bearbeiten" or the bar editor, not with numbers.
export const schema: Group[] = [
  {
    title: '', // shown flat inside "Gestaltung"
    fields: [
      {
        key: 'outlineShape', label: 'Umriss', type: 'select',
        options: [['auto', 'Automatisch'], ['shape', 'Form des Motivs'], ['hull', 'Hülle um das Motiv'], ['circle', 'Kreis'], ['rect', 'Abgerundetes Rechteck']],
              },
      { key: 'outlineMargin', label: 'Abstand', type: 'number', min: 0, max: 20, step: 0.5, unit: 'mm', show: (p) => p.outlineShape !== 'shape' },
      {
        key: 'interior', label: 'Innenkontur', type: 'select',
        options: [['auto', 'Automatisch erkennen'], ['none', 'Keine (nur Umriss)'], ['lines', 'Linien aus dem Bild'], ['edges', 'Kanten nachzeichnen']],
      },
      { key: 'stampInvert', label: 'Stempel: Linien vertieft statt erhaben', type: 'check', show: (p) => p.objectType !== 'cutter' && p.interior !== 'none' },
      { key: 'gridBars', label: 'Gitter aus Querstegen', type: 'check', show: (p) => p.objectType === 'cutter', hint: 'Versteift und hält lose Innenteile.' },
    ],
  },
];

/** the settings the user chooses (and that are stored); everything else comes from the defaults */
export const USER_KEYS = ['objectType', 'size', 'doughThickness', 'stampRelief', 'outlineShape', 'outlineMargin', 'interior', 'stampInvert', 'gridBars'] as const satisfies readonly (keyof Params)[];
