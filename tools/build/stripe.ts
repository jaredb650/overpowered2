// The public Payment Link for the free demo. No Stripe credentials are used by the site.
const liveTip = 'https://buy.stripe.com/00w5kE1EF8Ge64zaoZ2oE00';

/** Select the URL before bundling so a sandbox link can't leak into a release. */
export function stripeTipUrl(configured: string | undefined, command: 'serve' | 'build'): string {
  const value = configured?.trim();
  if (value === 'off') return '';
  if (command === 'serve') {
    return value && /^https:\/\/buy\.stripe\.com\/test_[A-Za-z0-9]+$/.test(value) ? value : '';
  }
  const link = value || liveTip;
  if (!/^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/.test(link)) {
    throw new Error('VITE_OP2_TIP_URL must be a live Stripe Payment Link without parameters, or "off".');
  }
  return link;
}
