// Bottle cap (insect protection that clips onto a beer bottle, print in place: clip ring, hinge,
// lid). The body is built from parameters (src/core/capBody.ts); the editor designs the
// outside of the lid, a fixed circle. The lid prints with its outside on the bed, so the design
// is mirrored onto the bed face and becomes a part of its own (another filament in the slicer).
// Per object:
//  - flush:  sunk CAP.depth into the lid, the face stays flat
//  - raised: a moat of CAP.moat around it is recessed by CAP.depth as well, the content stays on
//            the bed – it stands out of the face (the lid bridges over the moat)
import type { CrossSection, Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Scope } from './geometry';
import type { CapStyle } from './design';

export const CAP = {
  /** mm, diameter of the circle the design must stay in (the flat face of the lid is about 32.5) */
  d: 30,
  /** mm, depth of the content (2 layers of 0.2 mm – still opaque); the lid is at least 1.5 mm thick */
  depth: 0.4,
  /** mm, recessed around raised content */
  moat: 1.5,
};

export const CAP_STYLE_LABEL: Record<CapStyle, string> = { flush: 'Bündig', raised: 'Erhaben' };

/** the body as a mesh (src/core/capBody.ts loads it; only the worker needs it) */
export interface CapMesh {
  vert: Float32Array;
  tri: Uint32Array;
}

/**
 * The two parts: the body ("Deckel") and the content ("Logo"), in print position.
 * `content` (all of it) and `raised` (the raised objects) are in the design frame (seen from
 * outside, up = towards the hinge), clipped to the circle.
 */
export function capParts(wasm: ManifoldToplevel, s: Scope, body: CapMesh, content: CrossSection, raised: CrossSection, d: number): { body: Manifold; logo: Manifold } {
  const { Manifold: M, Mesh, CrossSection: CS } = wasm;
  let solid = s.t(new M(new Mesh({ numProp: 3, vertProperties: body.vert, triVerts: body.tri })));
  // seen from below the bed face is mirrored: design x -> -x
  const bed = (c: CrossSection) => s.t(c.scale([-1, 1]));
  const t = CAP.depth;
  const moat = raised.isEmpty() ? raised : s.t(s.t(raised.offset(CAP.moat, 'Round')).intersect(s.t(CS.circle(d / 2, 180))));
  const pocket = bed(s.t(content.add(moat)));
  // a little below the bed so the cut is clean
  solid = s.t(solid.subtract(s.t(s.t(pocket.extrude(t + 0.01)).translate([0, 0, -0.01]))));
  const logo = s.t(bed(content).extrude(t));
  return { body: solid, logo };
}
