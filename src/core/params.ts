/** A bar from (x1,y1) to (x2,y2); coordinates as fraction of the cookie size, image orientation, centre = 0. */
export interface BarSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number; // mm
}

export type ObjectType = 'cutter' | 'stamp' | 'cutterStamp';
export type OutlineShape = 'auto' | 'shape' | 'hull' | 'circle' | 'rect';
export type InteriorMode = 'auto' | 'none' | 'lines' | 'edges';

export interface Params {
  // image (auto* = derive from the image, the manual value is ignored)
  autoThreshold: boolean;
  threshold: number; // 0..1
  blur: number; // px
  autoInvert: boolean;
  invertImage: boolean;
  resolution: number; // max image side in px used for tracing
  noiseArea: number; // mm², smaller islands are dropped
  faintLines: boolean; // follow faint hairlines (low-res logos) that continue from solid ink
  lineWidth: number; // mm, width of followed hairlines so they leave an imprint
  autoCloseGaps: boolean; // close small gaps until the outline is one piece
  closeGaps: number; // mm, morphological closing of the outline
  outlineShape: OutlineShape; // shape = follow the motif; hull/circle/rect = common outline around it
  outlineMargin: number; // mm between motif and a generated outline

  // general
  objectType: ObjectType;
  doughThickness: number; // mm, rolled-out dough
  autoDepth: boolean; // derive imprint depth and stamp relief from the dough thickness
  interior: InteriorMode;
  size: number; // mm, longest side of the cookie
  mirror: boolean; // mirror for printing (cookie shows the image the right way round)

  // blade: the wall has its full thickness up to the cutting edge, which is sloped to tipWidth
  // over chamferHeight – the same for every size
  bladeHeight: number; // mm, minimum total height; grows with the dough thickness
  bladeThickness: number; // mm, wall thickness
  tipWidth: number;
  chamferHeight: number;

  // base / flange
  baseHeight: number;
  baseWidth: number;

  // imprint (inside the cutter)
  imprintDepth: number; // distance from blade top, 0 = flush (only used when autoDepth is off)
  imprintBaseWidth: number;
  edgesOnly: boolean; // no imprint floor
  lineThicken: number; // mm, extra offset on interior lines
  autoThicken: boolean; // widen interior lines thinner than minWall
  edgeWidth: number; // mm, wall width for "edges" mode
  outerEdgeRemoval: number; // mm, -1 = auto
  autoBars: boolean; // true: place bars automatically; false: use `bars`
  gridBars: boolean; // cutter: regular grid of bars as pressing surface and stiffening
  gridSpacing: number; // mm
  barWidth: number;
  bars: BarSeg[];

  // stamp
  stampTolerance: number;
  stampBack: number;
  stampRelief: number; // stamp only: relief depth; cutter + stamp: used when autoDepth is off
  stampInvert: boolean;

  // checks
  minWall: number; // mm, thinnest printable rib
  autoDetail: boolean; // merge/enlarge/remove imprint details that would disappear when baking
  minDetail: number; // mm, smallest gap or detail that survives baking

  // work area (platform setting)
  bedWidth: number; // mm
  bedDepth: number; // mm
}

export const defaultParams: Params = {
  autoThreshold: true,
  threshold: 0.5,
  blur: 1,
  autoInvert: true,
  invertImage: false,
  resolution: 700,
  noiseArea: 2,
  faintLines: true,
  lineWidth: 1.5,
  autoCloseGaps: true,
  closeGaps: 0,
  outlineShape: 'auto',
  outlineMargin: 3,

  objectType: 'cutterStamp', // works for any dough thickness: the stamp depth is set by hand
  doughThickness: 6,
  autoDepth: true,
  interior: 'auto',
  size: 80,
  mirror: true,

  bladeHeight: 12, // minimum; at least dough + 5 mm
  bladeThickness: 1.8, // stiff enough for large cutters as well
  tipWidth: 0.45,
  chamferHeight: 3,

  baseHeight: 2.5,
  baseWidth: 5,

  imprintDepth: 4,
  imprintBaseWidth: 1.5,
  edgesOnly: false,
  lineThicken: 0,
  autoThicken: true,
  edgeWidth: 1.2,
  outerEdgeRemoval: -1,
  autoBars: true,
  gridBars: true,
  gridSpacing: 20,
  barWidth: 3,
  bars: [],

  stampTolerance: 0.6,
  stampBack: 4,
  stampRelief: 2.4, // = 40 % of 6 mm dough, like the derived value
  stampInvert: false,

  minWall: 0.8,
  autoDetail: true,
  minDetail: 3,

  bedWidth: 250,
  bedDepth: 250,
};
