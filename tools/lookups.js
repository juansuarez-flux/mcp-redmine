/**
 * tools/lookups.js
 * Resolves tracker / status / priority names to Redmine IDs, so users and agents
 * never need to know numeric IDs. Results are cached while the MCP process runs.
 */

import { get } from '../redmineClient.js';

const cache = new Map();

async function cached(key, loader) {
  if (!cache.has(key)) {
    cache.set(key, loader().catch((e) => { cache.delete(key); throw e; }));
  }
  return cache.get(key);
}

export const normalize = (s) =>
  String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

const simplify = (list) => list.map(({ id, name }) => ({ id, name }));

/** All trackers of the instance. */
export const getAllTrackers = () =>
  cached('trackers', async () => simplify((await get('/trackers.json')).trackers || []));

/** Trackers enabled in a project (falls back to all trackers if the project lookup fails). */
export function getProjectTrackers(projectIdentifier) {
  if (!projectIdentifier) return getAllTrackers();
  return cached(`trackers:${projectIdentifier}`, async () => {
    try {
      const data = await get(`/projects/${projectIdentifier}.json`, { include: 'trackers' });
      const list = data.project?.trackers || [];
      return list.length ? simplify(list) : getAllTrackers();
    } catch {
      return getAllTrackers();
    }
  });
}

export const getStatuses = () =>
  cached('statuses', async () => simplify((await get('/issue_statuses.json')).issue_statuses || []));

export const getPriorities = () =>
  cached('priorities', async () =>
    simplify((await get('/enumerations/issue_priorities.json')).issue_priorities || []));

/**
 * Resolves a value that may be a numeric ID, a numeric string or a name.
 * Numbers are returned untouched (no API call), keeping old behavior intact.
 */
async function resolve(value, kind, loadList) {
  if (value === undefined || value === null || value === '') return value;
  if (typeof value === 'number') return value;
  if (/^\d+$/.test(String(value).trim())) return Number(value);

  const list = await loadList();
  const target = normalize(value);
  let matches = list.filter((i) => normalize(i.name) === target);
  if (!matches.length) matches = list.filter((i) => normalize(i.name).includes(target));

  const available = list.map((i) => `${i.name} (${i.id})`).join(', ');
  if (matches.length === 1) return matches[0].id;
  if (matches.length > 1) {
    throw new Error(`${kind} "${value}" is ambiguous. Matches: ${matches.map((m) => m.name).join(', ')}. Available: ${available}`);
  }
  throw new Error(`${kind} "${value}" not found. Available: ${available}`);
}

export const resolveTrackerId = (value, projectIdentifier) =>
  resolve(value, 'Tracker', () => getProjectTrackers(projectIdentifier));
export const resolveStatusId = (value) => resolve(value, 'Status', getStatuses);
export const resolvePriorityId = (value) => resolve(value, 'Priority', getPriorities);
