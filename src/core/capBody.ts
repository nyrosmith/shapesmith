// Body of the bottle cap, built from parameters: a lid that snaps onto the mouth of a beer bottle,
// a clip ring around the neck, and a link between them with a pin hinge at each end. All three
// pieces print in place, lying flat (bed face z = 0, lid centre at x = y = 0, hinge towards +y).
// Only the worker builds it (manifold); the result is cached.
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { CapMesh } from './cap';
import { Scope } from './geometry';

/** mm; the fit dimensions (bottle mouth, neck, hinge play) are the ones that matter */
export const CAP_BODY = {
  /** height of all three pieces */
  h: 6,
  lid: {
    /** outer radius, chamfer at the bed face and at the top */
    r: 17.05,
    chamferBed: 0.65,
    chamferTop: 0.5,
    /** thickness of the closed face (the design is sunk into it) */
    floor: 1.75,
    /** pull tab opposite the hinge: radius of its round end, its far end (y), thickness */
    tabR: 5,
    tabEnd: -22.05,
    tabH: 2.1,
  },
  ring: {
    /** centre of the clip ring (y), inner radius (neck), band width, chamfer of the inner edges */
    y: 64.34,
    rIn: 12.4,
    band: 3.6,
    chamfer: 0.7,
    /** half the angle of the opening, from the +y axis (degrees) */
    open: 68.5,
  },
  link: {
    /** half width, ends (y), chamfer of the ends */
    w: 3.25,
    y0: 18.26,
    y1: 47.26,
    chamfer: 0.9,
  },
  hinge: {
    /** pivot positions (y), at half height */
    pivots: [21.93, 43.6],
    /** pin radius, how far a pin reaches out of the link, chamfer of its tip */
    pinR: 1.8,
    pinOut: 1.5,
    pinTip: 0.5,
    /** radial and axial play of a pin in its socket, gap between link and fork */
    play: 0.22,
    gap: 0.2,
    /** outer edge of the fork prongs (x), their reach along y around a pivot, fillet to the body */
    forkX: 8,
    forkReach: 3.6,
    fillet: 3,
  },
};

/**
 * Radius of the lid's cavity over the height: the groove that takes the rim of the bottle mouth
 * (between the centring plug and the wall), the skirt with the widest point above the rim, and
 * the snap bead below it that holds the lid on the bottle. [plug radius or 0, wall radius]
 */
function cavityAt(z: number): [number, number] {
  const f = CAP_BODY.lid.floor;
  const ease = (s: number) => 1 - (1 - s) ** 2;
  const lerp = (pts: [number, number][]) => {
    for (let i = 1; i < pts.length; i++)
      if (z <= pts[i][0]) {
        const [z0, r0] = pts[i - 1], [z1, r1] = pts[i];
        return r0 + ((Math.max(z, z0) - z0) / (z1 - z0)) * (r1 - r0);
      }
    return 0;
  };
  let wall: number;
  // the groove wall follows the rounded top of the bottle rim
  if (z < 3.05) wall = lerp([[f, 11.33], [1.85, 11.62], [2.05, 12.02], [2.4, 12.51], [2.8, 12.88], [3.05, 13.04]]);
  else if (z < 4.45) wall = 13.04 + 0.41 * ease((z - 3.05) / 1.4);
  else if (z < 4.75) wall = 13.45;
  else if (z < 5.55) wall = 13.45 - 0.18 * (1 - Math.cos((Math.PI * (z - 4.75)) / 0.8)) / 2;
  else wall = 13.27 + ((z - 5.55) / 0.4) * 0.26; // lead-in chamfer
  // centring plug: tapers from the floor to its flat top at z = 3
  const p = lerp([[f, 9.85], [1.95, 9.33], [2.4, 8.53], [2.65, 8.2], [2.85, 7.8], [3, 7.3]]);
  return [p, wall];
}

/** the cavity as an (r, z) profile, closed along the axis */
function cavityProfile(): [number, number][] {
  const f = CAP_BODY.lid.floor;
  const zs: number[] = [];
  for (let z = f; z < 6.1; z += 0.05) zs.push(Math.round(z * 1000) / 1000);
  const wall = zs.map((z) => [cavityAt(z)[1], z] as [number, number]);
  const plug = zs.filter((z) => z <= 3).map((z) => [cavityAt(z)[0], z] as [number, number]);
  // closes above the top of the lid (6) so the mouth is open
  return [[0, 3], ...plug.reverse(), ...wall, [wall[wall.length - 1][0] + 0.06, 6.1], [0, 6.1]];
}

/** a pin along x at (y, z), from x0 outwards by `len` with a chamfered tip; `sign` = side */
function pin(wasm: ManifoldToplevel, s: Scope, y: number, z: number, r: number, x0: number, len: number, tip: number, sign: 1 | -1): Manifold {
  const { Manifold: M } = wasm;
  const shaft = s.t(M.cylinder(len - tip, r, r, 64));
  const cone = s.t(s.t(M.cylinder(tip, r, r - tip, 64)).translate([0, 0, len - tip]));
  const p = s.t(shaft.add(cone));
  // cylinder axis z -> x (or -x)
  return s.t(s.t(p.rotate([0, sign * 90, 0])).translate([sign * x0, y, z]));
}

/** fork of a hinge around a pivot: two prongs, the slot for the link between them */
function forkPlan(wasm: ManifoldToplevel, s: Scope, y: number): CrossSection {
  const { CrossSection: CS } = wasm;
  const { forkX, forkReach, gap } = CAP_BODY.hinge;
  const xi = CAP_BODY.link.w + gap;
  const prong = (sign: 1 | -1) => {
    const a = sign * xi, b = sign * forkX, c = 0.6;
    const y0 = y - forkReach, y1 = y + forkReach;
    const pts: [number, number][] = [[a, y0], [b - sign * c, y0], [b, y0 + c], [b, y1 - c], [b - sign * c, y1], [a, y1]];
    return s.t(new CS([sign > 0 ? pts : pts.reverse()]));
  };
  return s.t(prong(1).add(prong(-1)));
}

/** concave corners between a body and its fork prongs rounded, the link slot kept free */
function filleted(wasm: ManifoldToplevel, s: Scope, plan: CrossSection, slot: CrossSection): CrossSection {
  const r = CAP_BODY.hinge.fillet;
  const closed = s.t(s.t(plan.offset(r, 'Round')).offset(-r, 'Round'));
  return s.t(closed.subtract(slot));
}

/** sockets for the pins of the link in a fork at pivot y */
function sockets(wasm: ManifoldToplevel, s: Scope, y: number): Manifold {
  const { pinR, pinOut, pinTip, play, gap } = CAP_BODY.hinge;
  const x0 = CAP_BODY.link.w + gap / 2, z = CAP_BODY.h / 2;
  const len = pinOut - gap / 2 + play;
  const one = (sign: 1 | -1) => pin(wasm, s, y, z, pinR + play, x0, len, pinTip, sign);
  return s.t(one(1).add(one(-1)));
}

function buildBody(wasm: ManifoldToplevel, s: Scope): Manifold {
  const { Manifold: M, CrossSection: CS } = wasm;
  const { h, lid, ring, link, hinge } = CAP_BODY;
  const [pLid, pRing] = hinge.pivots;
  const xi = link.w + hinge.gap;

  // ---- lid: a revolved shell with the cavity, the fork and the pull tab
  const outer: [number, number][] = [[0, 0], [lid.r - lid.chamferBed, 0], [lid.r, lid.chamferBed], [lid.r, h - lid.chamferTop], [lid.r - lid.chamferTop, h], [0, h]];
  let lidBody = s.t(M.revolve(s.t(new CS([outer])), 180));
  lidBody = s.t(lidBody.subtract(s.t(M.revolve(s.t(new CS([cavityProfile()])), 180))));
  const disc = s.t(CS.circle(lid.r, 180));
  const lidSlot = s.t(s.t(CS.square([2 * xi, 3 * hinge.forkReach]).translate([-xi, lid.r - 2]))).subtract(disc);
  // prongs start inside the wall (r > cavity) so they join the lid without reaching the cavity
  const lidRoot = s.t(s.t(CS.square([2 * hinge.forkX, pLid - 14])).translate([-hinge.forkX, 14]));
  const lidFork = s.t(s.t(forkPlan(wasm, s, pLid).add(lidRoot)).subtract(s.t(s.t(CS.square([2 * xi, 20])).translate([-xi, 10]))));
  const lidPlan = filleted(wasm, s, s.t(disc.add(lidFork)), s.t(lidSlot));
  // extruded: what lies outside the round body, and the roots of the prongs inside its wall
  // (the round body itself is the revolved shell, with its chamfers)
  const wall = s.t(disc.subtract(s.t(CS.circle(lid.r - 1.2, 180))));
  // (only on the hinge side: elsewhere lidPlan - disc leaves slivers of the polygonal circle)
  const hingeSide = s.t(s.t(CS.square([4 * lid.r, 2 * lid.r])).translate([-2 * lid.r, 10]));
  const forkPlanOut = s.t(s.t(s.t(s.t(lidPlan.subtract(disc)).intersect(hingeSide))).add(s.t(lidFork.intersect(wall))));
  lidBody = s.t(lidBody.add(s.t(forkPlanOut.extrude(h))));
  lidBody = s.t(lidBody.subtract(sockets(wasm, s, pLid)));
  const tabPlan = s.t(CS.hull([s.t(CS.circle(lid.tabR, 90).translate([0, lid.tabEnd + lid.tabR])), s.t(CS.square([2 * lid.tabR, 1]).translate([-lid.tabR, -lid.r + 2]))]));
  const tab = s.t(s.t(tabPlan.subtract(s.t(CS.circle(lid.r - 1, 180)))).extrude(lid.tabH));
  lidBody = s.t(lidBody.add(tab));

  // ---- clip ring: a C around the neck with rounded tips, its fork towards the link
  const rOut = ring.rIn + ring.band, rMid = ring.rIn + ring.band / 2;
  const a = (ring.open * Math.PI) / 180;
  const wedge = s.t(new CS([[[0, 0], [Math.sin(a) * 40, Math.cos(a) * 40], [0, 40], [-Math.sin(a) * 40, Math.cos(a) * 40]]]));
  let c = s.t(s.t(CS.circle(rOut, 180)).subtract(s.t(CS.circle(ring.rIn, 180))));
  c = s.t(c.subtract(wedge));
  const tip = (sign: 1 | -1) => s.t(CS.circle(ring.band / 2, 48).translate([sign * Math.sin(a) * rMid, Math.cos(a) * rMid]));
  c = s.t(s.t(c.add(tip(1))).add(tip(-1)));
  c = s.t(c.translate([0, ring.y]));
  const ringDisc = s.t(CS.circle(rOut, 180).translate([0, ring.y]));
  const ringSlot = s.t(s.t(CS.square([2 * xi, 3 * hinge.forkReach]).translate([-xi, pRing - 1.5 * hinge.forkReach]))).subtract(ringDisc);
  const ringRoot = s.t(s.t(CS.square([2 * hinge.forkX, ring.y - rOut + 3 - pRing])).translate([-hinge.forkX, pRing]));
  const ringFork = s.t(s.t(forkPlan(wasm, s, pRing).add(ringRoot)).subtract(s.t(s.t(CS.square([2 * xi, 20])).translate([-xi, pRing - 5]))));
  // the hole of the ring must stay free of the fillet: fill only outside the inner circle
  let ringPlan = filleted(wasm, s, s.t(c.add(ringFork)), s.t(ringSlot));
  ringPlan = s.t(ringPlan.subtract(s.t(CS.circle(ring.rIn, 180).translate([0, ring.y]))));
  ringPlan = s.t(s.t(ringPlan.subtract(s.t(wedge.translate([0, ring.y])))).add(c));
  let ringBody = s.t(ringPlan.extrude(h));
  // chamfered inner edges: the ring slides over the bottle neck from either side
  const ch: [number, number][] = [[0, -1], [ring.rIn + ring.chamfer + 1, -1], [ring.rIn, ring.chamfer], [ring.rIn, h - ring.chamfer], [ring.rIn + ring.chamfer + 1, h + 1], [0, h + 1]];
  ringBody = s.t(ringBody.subtract(s.t(s.t(M.revolve(s.t(new CS([ch])), 180)).translate([0, ring.y, 0]))));
  ringBody = s.t(ringBody.subtract(sockets(wasm, s, pRing)));

  // ---- link: a bar with chamfered ends and a pin on each side at both ends
  const side: [number, number][] = [[link.y0 + link.chamfer, 0], [link.y1 - link.chamfer, 0], [link.y1, link.chamfer], [link.y1, h - link.chamfer], [link.y1 - link.chamfer, h], [link.y0 + link.chamfer, h], [link.y0, h - link.chamfer], [link.y0, link.chamfer]];
  // (y, z) plan extruded along x
  let bar = s.t(s.t(new CS([side])).extrude(2 * link.w));
  bar = s.t(s.t(bar.rotate([90, 0, 90])).translate([-link.w, 0, 0]));
  for (const y of hinge.pivots)
    for (const sign of [1, -1] as const) bar = s.t(bar.add(pin(wasm, s, y, h / 2, hinge.pinR, link.w - 0.3, hinge.pinOut + 0.3, hinge.pinTip, sign)));

  return s.t(s.t(lidBody.add(bar)).add(ringBody));
}

let cached: CapMesh | null = null;

/** the body of the cap as a mesh (bed face z = 0, lid centre at 0,0, hinge towards +y) */
export function capMesh(wasm: ManifoldToplevel): CapMesh {
  if (cached) return cached;
  const s = new Scope();
  try {
    const m = buildBody(wasm, s).getMesh();
    const vert = new Float32Array(m.numVert * 3);
    for (let i = 0; i < m.numVert; i++) for (let k = 0; k < 3; k++) vert[i * 3 + k] = m.vertProperties[i * m.numProp + k];
    cached = { vert, tri: Uint32Array.from(m.triVerts) };
    return cached;
  } finally {
    s.free();
  }
}
