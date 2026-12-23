import { startup } from './startup.js';

export const labels = {
  feedback: 'Player report', fatal: 'Fatal error', error: 'Error', stall: 'Stall', interrupted: 'Interrupted',
  launch: 'Launch', checkpoint: 'Checkpoint', ready: 'Ready', exit: 'Exit', play: 'Gameplay',
};
export const preset = row => ['Low', 'Medium', 'High', 'Ultra'][row.quality] || 'Unknown';
export const browser = row => [row.browser, row.major].filter(Boolean).join(' ');
export const groupValue = (row, field) =>
  (field === 'quality' ? preset(row) : field === 'browser' ? browser(row) : row[field]) || 'Unknown';

export function matches(row, query) {
  if (!query) return true;
  return [row.session, row.build, row.os, browser(row), row.gpu, row.map, row.contract, row.beat, row.role,
    row.stage, row.exception, row.code, row.note, row.asset, row.kind, labels[row.kind], row.id, preset(row),
    row.shader?.id, row.shader?.program, row.shader?.vertex, row.shader?.fragment, row.trail?.map(t => t[1]).join(' '),
    ...(Array.isArray(row.frames) ? row.frames : [])].join(' ').toLowerCase().includes(query);
}

// Show a real checkpoint for each silent visit. Group before filtering so a
// search or a selected event type cannot hide a successful load or an exit.
export function unfinishedStarts(rows, now = Date.now()) {
  const visits = new Map();
  for (const row of rows) {
    if (!visits.has(row.session)) visits.set(row.session, []);
    visits.get(row.session).push(row);
  }
  const results = [];
  for (const events of visits.values()) {
    if (startup(events, now).outcome !== 'incomplete') continue;
    const last = events.filter(e => e.kind === 'checkpoint').sort((a,b) => b.ms - a.ms)[0];
    if (last) results.push(last);
  }
  return results.sort((a,b) => b.at - a.at);
}

// Keep every upload in Telemetry. The inbox counts a retried incident once.
export function incidents(rows) {
  const seen = new Set();
  return rows.filter(row => {
    if (!row.state) return false;
    const id = row.session + '/' + row.id;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function stats(rows) {
  const visits = new Set();
  let ms = 0, frames = 0, spikes = 0, low = Infinity, windows = 0;
  for (const row of rows) {
    visits.add(row.session);
    if (row.kind !== 'play') continue;
    windows++;
    frames += row.frames;
    ms += row.durationMs;
    spikes += row.spikes;
    low = Math.min(low, row.low);
  }
  return { visits: visits.size, windows, ms, fps: ms ? frames * 1000 / ms : null,
    low: windows ? low : null, hitches: ms ? spikes * 60000 / ms : null };
}

export function breakdown(rows, field) {
  const groups = new Map();
  for (const row of rows) {
    const name = groupValue(row, field);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  }
  return [...groups].map(([name, group]) => ({ name, ...stats(group) }))
    .sort((a, b) => b.ms - a.ms || b.visits - a.visits || a.name.localeCompare(b.name));
}
