/** Used before the game loads, including by the inline launch diagnostics. */
export function isPhone(): boolean {
  const { userAgent, maxTouchPoints, userAgentData } = navigator as Navigator & { userAgentData?: { mobile: boolean } };
  if (/iPad|Tablet/i.test(userAgent)) return false;
  if (userAgentData?.mobile || /iPhone|iPod|Windows Phone|\bMobile\b/i.test(userAgent)) return true;

  // A phone requesting the desktop site can hide its mobile markers. Check the
  // screen's short side, so rotating a phone or resizing a desktop window doesn't change the result.
  return maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 600
    && !globalThis.matchMedia?.('(any-pointer: fine)').matches;
}
