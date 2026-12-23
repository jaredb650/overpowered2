/** This launch only. Keep the player's saved settings untouched. */
export const safeGraphics = typeof location !== 'undefined' && new URLSearchParams(location.search).get('safe') === '1';

export function safeGraphicsUrl(href: string): string {
  const url = new URL(href);
  url.searchParams.set('safe', '1');
  return url.href;
}
