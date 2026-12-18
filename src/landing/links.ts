// Older invites and saved game links point to / with game-specific query parameters.
const gameKeys = [
  'join', 'server', 'pvp', 'pvp_quickhost', 'contract', 'map', 'mission', 'beat',
  'autostart', 'deploy', 'starter', 'demo', 'dev', 'sandbox', 'unlock',
];

export function legacyGameLink(url: URL): string | undefined {
  if (url.pathname !== '/' && url.pathname !== '/index.html') return;
  if (url.hash.startsWith('#confirm=')) return;
  if (gameKeys.some(key => url.searchParams.has(key))) return '/play/' + url.search + url.hash;
}
