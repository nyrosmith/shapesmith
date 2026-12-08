// Platform setting: size of the work area (print bed). The only machine property the tools need –
// to check whether everything fits at once and to draw the grid in the 3D view.
const KEY = 'shapesmith.workspace.v1';
export const WORKSPACE_CHANGED = 'workspace:changed';

export interface Workspace {
  width: number; // mm
  depth: number; // mm
}
export const DEFAULT_WORKSPACE: Workspace = { width: 250, depth: 250 };
export const WORKSPACE_LIMITS = { min: 50, max: 2000 };

const clamp = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(WORKSPACE_LIMITS.max, Math.max(WORKSPACE_LIMITS.min, Math.round(v))) : d);

export function workspace(): Workspace {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const w = JSON.parse(raw);
      return { width: clamp(w.width, DEFAULT_WORKSPACE.width), depth: clamp(w.depth, DEFAULT_WORKSPACE.depth) };
    }
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULT_WORKSPACE };
}

export function setWorkspace(w: Workspace) {
  const v = { width: clamp(w.width, DEFAULT_WORKSPACE.width), depth: clamp(w.depth, DEFAULT_WORKSPACE.depth) };
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(WORKSPACE_CHANGED, { detail: v }));
}
