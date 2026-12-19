# Overpowered 2 landing page

On [overpowered2.com](https://overpowered2.com/), the homepage is the landing page. Play the demo and Copy demo link both point to [the browser game](https://overpowered2.com/play/). Existing co-op invites, PvP invites and saved game URLs at the root forward to the game with their parameters intact. The old `/landing/` page still handles bookmarks and newsletter confirmations. Neither landing address loads the game or performance reporting.

The usual Vite server keeps the game at `/` for local development and the page at `/landing/`. Use `OP2_DEMO_BUILD=1 npm run build` for the published layout. The admin dashboard is a separate entry point.

Play opens an optional newsletter and support dialog before launching the demo. Skip and play requires no email or payment. Direct demo links and multiplayer invites bypass the dialog. The two signup forms use the same confirmation flow.

The four [screenshots](./shots/) are in-game captures. The [silent video loops](./footage/) reuse gameplay recorded for Action, Strike, Crasher and the Frame duel. Only the hero starts on page load. Hover or focus a gameplay card to preview its clip, or open it to watch the full clip and switch to the original screenshot. Reduced motion and data saver disable automatic playback. Keep each video under the 5 MB Pages check, with its MP4 index at the front for streaming.

## Launch the page

The existing Pages workflow publishes from `dev`. Review the landing changes separately from other work in this checkout before publishing. No new accounts or repository variables are needed for the page and demo link.

Tips and the newsletter work independently. The production build uses the approved public Payment Link by default. The newsletter stays hidden until its Worker URL is configured. Build again after changing repository variables. Never put an API key in a `VITE_` variable.

## Tips

Support opens a Stripe-hosted [customer-chosen Payment Link](https://docs.stripe.com/payment-links/create) for a one-time tip for the free demo already available to play. [Stripe’s rules for tips](https://support.stripe.com/questions/requirements-for-accepting-tips-or-donations?locale=en-GB) apply. Playing, sharing and newsletter signup are independent of payments.

- **Development** — Set `VITE_OP2_TIP_URL` to a sandbox Payment Link in the ignored `.env.development.local` file. Run `npm run dev` and open `/landing/`. The development server hides support when the setting is missing or isn’t a sandbox URL.
- **Production** — Review [the default public link](../tools/build/stripe.ts) before publishing. A production build, including one previewed locally, opens **real checkout**. To rotate the link, update the default or set the GitHub Actions variable `VITE_OP2_TIP_URL` to another live Payment Link. An empty variable uses the default. Set it to `off` and rebuild to hide support. Builds reject sandbox URLs, other hosts and links containing parameters.
- **Operations** — Use the Stripe Dashboard for successful and failed payment records, refunds and payout settings. Check the [hosted confirmation and receipt settings](https://docs.stripe.com/payment-links/post-payment). Keep the same terms in the checkout description and on the landing page.

> Overpowered 2 is a solo development project. Every tip helps fund more time to work on the game. No pre-order, perks, early access, key or future copy.

The static site never handles payment details or grants anything after checkout. If payment-dependent behavior is added later, verify [Stripe webhook events](https://docs.stripe.com/checkout/fulfillment) on a server before acting on a payment.

## Email

The footer links to contact, support, business and press at overpowered2.com. Cloudflare routes those addresses to the owner. Gmail sending aliases are configured separately. Set both Workers' `REPLY_TO` to `contact@overpowered2.com` so replies to signup confirmations, tests and campaigns reach the monitored inbox. Keep the verified newsletter sender in `FROM`.

## Newsletter

The public form lives at [overpowered2.com/#newsletter](https://overpowered2.com/#newsletter). The Pages repository variable `VITE_OP2_NEWSLETTER_URL` selects the separate `op2-newsletter` Worker. The Worker uses a private D1 binding, the verified sender `updates@news.overpowered2.com`, and a Worker secret named `RESEND_API_KEY`. The public configuration template leaves account-specific IDs blank. Keep production credentials outside the repository.

The only automatic message is a confirmation request. A signup starts a 24-hour window. The Worker stores a pending address and a token hash in D1. Opening the link displays a prompt. Only an explicit confirmation can add a contact to the [Resend segment](https://resend.com/docs/dashboard/contacts/manage-segments). The Worker respects global opt-outs, deletes completed pending rows and retains a consent receipt keyed by Resend contact ID. Expired requests are purged hourly. A failed provider sync can be retried from the same link. Keep email click tracking off for confirmation links.

### Provisioning a new environment

1. Authorize Resend, the domain’s DNS provider and Cloudflare Workers with D1. Choose a sender and a valid business name and address for broadcasts. Verify a [sending subdomain](https://resend.com/docs/dashboard/domains/introduction) such as `news.overpowered2.com` using the DNS records Resend supplies. Preserve the website’s existing DNS records.
2. Create an **OP2 Updates** segment. In [the Worker configuration](../tools/newsletter/wrangler.jsonc) set `FROM` to the verified sender and `SEGMENT_ID` to its segment ID. Check `LANDING_URL` against the public page. Its origin is the only browser origin allowed to call the Worker.
3. From `tools/newsletter/`, create a dedicated D1 database with `npx wrangler d1 create op2-newsletter`. Set the binding’s `database_id` to the returned ID. Apply [the schema](../tools/newsletter/schema.sql) with `npx wrangler d1 execute op2-newsletter --remote --file=schema.sql`.
4. Run `npx wrangler deploy --dry-run` to verify the bindings. When authorized, deploy with `npx wrangler deploy` and set `RESEND_API_KEY` via the secure prompt from `npx wrangler secret put RESEND_API_KEY`. Use a dedicated [Resend key](https://resend.com/docs/dashboard/api-keys/introduction) with permission to send mail and manage contacts and segments. Keep it out of GitHub Pages, Vite and chat.
5. Set `VITE_OP2_NEWSLETTER_URL` to the HTTPS origin of the Worker. The form posts to `/signup` and `/confirm` on that origin. Verify with an approved test inbox before public promotion. Check that opening a link alone creates no contact, confirming twice creates just one contact, and unsubscribing prevents re-enrollment. The IP rate limit and 15-minute address cooldown help control abuse. Monitor sending quotas and bounces.
6. When a build is ready, send a [Resend Broadcast](https://resend.com/guides/email/send-newsletter-from-your-own-domain) manually to **OP2 Updates**. Include the sender information, reason for receiving the email and unsubscribe link required by [Resend](https://resend.com/legal/acceptable-use). For deletion requests, also remove any pending request and the consent receipt for that contact.

Run `npm test -- --no-fs-module-cache tools/newsletter/worker.test.js` from the repository root for offline signup and confirmation tests.
