// Video drafts kept in this browser only. Nothing here talks to a network. Storage is injected so it can be absent.
import { sanitizeProject } from './project.mjs';

const KEY = 'vession.create.projects.v1';
export const MAX_DRAFTS = 20;
export const newProjectId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function createDraftStore(storage) {
  const read = () => {
    let raw = null;
    try { raw = storage.getItem(KEY); return new Map(Object.entries(JSON.parse(raw ?? '{}'))); } catch {
      // Unreadable data is set aside, never silently overwritten.
      try { if (raw) storage.setItem(`${KEY}.unreadable`, raw); } catch { /* storage unavailable */ }
      return new Map();
    }
  };
  const write = (map) => { try { storage.setItem(KEY, JSON.stringify(Object.fromEntries(map))); return true; } catch { return false; } };
  const get = (id) => sanitizeProject(read().get(id)?.project);
  /** Returns '' on success, else why the draft was not saved. */
  const save = (project) => {
    const map = read();
    if (!map.has(project.id) && map.size >= MAX_DRAFTS) return `This device already holds ${MAX_DRAFTS} drafts. Delete one to save another.`;
    map.set(project.id, { project, updatedAt: Date.now() });
    return write(map) ? '' : 'This browser did not allow saving. Keep this tab open and copy your script somewhere safe.';
  };
  return {
    get, save,
    list: () => [...read().values()].map((r) => ({ project: sanitizeProject(r?.project), updatedAt: Number(r?.updatedAt) || 0 }))
      .filter((r) => r.project).sort((a, b) => b.updatedAt - a.updatedAt),
    remove(id) { const map = read(); map.delete(id); return write(map); },
    duplicate(id) {
      const source = get(id);
      if (!source) return null;
      const copy = { ...source, id: newProjectId(), revision: 1, compiled: null, title: `${source.title || source.script.trim().split('\n')[0].slice(0, 60)} (copy)` };
      return save(copy) ? null : copy;
    },
  };
}
