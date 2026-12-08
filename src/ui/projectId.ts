// The id of the part that is open, per area (special templates per route). It stays while the part
// is changed and is saved in the project file, so sending it to Kramuri again updates the same
// design. A new part (template, image) gets a new id.
import { newProjectId } from '../core/project';

const KEY = 'shapesmith.projectIds.v1';
let ids: Record<string, string> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
})();
const store = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* only kept for this session then */
  }
};

export function projectId(key: string): string {
  if (!ids[key]) {
    ids = { ...ids, [key]: newProjectId() };
    store();
  }
  return ids[key];
}
/** a new part was started */
export function resetProjectId(key: string) {
  ids = { ...ids, [key]: newProjectId() };
  store();
}
/** a project file was opened */
export function setProjectId(key: string, id: string) {
  ids = { ...ids, [key]: id };
  store();
}
