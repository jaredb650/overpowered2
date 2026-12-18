import { expect, it } from 'vitest';
import { legacyGameLink } from '../../src/landing/links';

const target = (path: string) => legacyGameLink(new URL(path, 'https://overpowered2.com'));

it('keeps normal visits, referrals, signup and email confirmations on the landing page', () => {
  for (const path of ['/', '/?utm_source=video', '/#newsletter', '/#support', '/?join=abc#confirm=abc', '/landing/#confirm=abc']) {
    expect(target(path)).toBeUndefined();
  }
});

it('preserves the full co-op, PvP and game query without redirecting a second time', () => {
  for (const query of ['?join=ABCD&net=loop', '?server=wss%3A%2F%2Fexample.com%2F&name=A+B',
    '?pvp=1', '?pvp_quickhost=1', '?contract=outpost&beat=gate#chapter', '?map=crucible&autostart=1']) {
    expect(target('/' + query)).toBe('/play/' + query);
    expect(target('/index.html' + query)).toBe('/play/' + query);
    expect(target('/play/' + query)).toBeUndefined();
  }
});
