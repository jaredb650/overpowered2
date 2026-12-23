const graceMinutes = 3;
// Positive evidence of a claimed tab.
const loading = new Set(['engine', 'reconnect', 'physics', 'webgl', 'targets', 'materials', 'gpu-fence', 'sky',
  'environment', 'armoury', 'systems', 'world', 'characters', 'effects', 'light-bake', 'shaders', 'first-draw',
  'menu-warm', 'connection']);
const loaded = new Set(['ready', 'menu', 'playing', 'paused', 'gameover', 'player:died', 'wave:start',
  'wave:clear', 'campaign:complete', 'run:end', 'mission']);
export const startupHelp = 'One outcome per visit. Loaded includes menu or play evidence. Recent starts have less than ' +
  graceMinutes + ' minutes of silence. Unconfirmed launches may be waiting for another tab. ' +
  'Likely incomplete starts reached the engine and went silent. Missing uploads can look like crashes.';

export function startup(events, now) {
  const kinds = new Set(events.map(e => e.kind));
  // An upload can arrive late or be missing. Use the cumulative trail and page clock
  // for progress, and the server's latest receipt time only for the grace period.
  let last;
  if (kinds.has('ready') || kinds.has('play')) return { outcome: 'loaded' };
  for (const e of events) for (const [ms, stage] of e.trail ?? []) {
    if (loaded.has(stage)) return { outcome: 'loaded' };
    if (stage.startsWith('error:')) kinds.add('error');
    if (loading.has(stage) && (!last || ms >= last.ms)) last = { ms, stage };
  }
  for (const outcome of ['fatal', 'error', 'exit', 'interrupted', 'stall']) {
    if (kinds.has(outcome)) return { outcome };
  }
  if (now - events.reduce((latest, e) => Math.max(latest, e.at), 0) < graceMinutes * 60000) return { outcome: 'recent' };
  return last ? { outcome: 'incomplete', stage: last.stage } : { outcome: 'unconfirmed' };
}
