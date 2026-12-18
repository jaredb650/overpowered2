# Owner dashboard

Pages hosts an unlisted admin interface. Its static HTML is public. No credentials or subscriber records are included in that build. The separate `op2-admin` Cloudflare Worker checks the Google ID token for every private operation. The browser keeps the token in memory until expiry, sign-out or reload. Configure a Google web client for the exact JavaScript origin `https://overpowered2.com` and keep the one verified Gmail address in the Worker's `ADMIN_EMAIL` secret.

## Maintaining the Worker

Use Node 22.13+ and run `npm ci --ignore-scripts` and `npm test` here. The tests use local signing keys, in-memory SQLite and mocked providers. Bundle `worker.js` as a browser-targeted ES module with esbuild, including the pinned jose dependency. Deploy that module separately from Pages, using the Workers compatibility date from the newsletter configuration. Update the existing Worker with its bindings intact. A Pages push alone only updates the frontend.

- Bind `DB` to the newsletter D1 database and apply the idempotent [draft schema](schema.sql) after the [signup schema](../newsletter/schema.sql). Bind `LIMIT` to a separate per-IP rate limiter of 90 requests per minute.
- Set `GOOGLE_CLIENT_ID` to the public web client ID. Use the signup Worker's `FROM` and `SEGMENT_ID`. Set `TIP_LINK_ID` to the Stripe Payment Link ID that matches the public tip URL.
- Keep `ADMIN_EMAIL`, `RESEND_API_KEY` and `STRIPE_READ_KEY` in Worker secrets. Use a restricted live Stripe key with read access to Checkout Sessions, Payment Intents and Charges. Payment Links read access is useful to verify the link ID. No Stripe writes are needed.
- Keep preview URLs and request logging disabled. Check that unauthenticated reads and writes return 401 from the site origin and requests from other origins fail.

## Operating the list

The dashboard shows the latest 100 saved updates and up to 2,000 contacts and 2,000 completed checkouts. Resend manages membership and unsubscribes. Removal affects only the game's segment. Broadcasts go to the entire eligible segment, independent of search filters. Sender and mailing address are visible in each broadcast and are stored with that draft. Review the subject, body, footer and audience before confirming.

Submitted means Resend accepted the request. Use its delivery reports for actual delivery. If a draft remains in sending or check Resend, inspect the matching broadcast in Resend before making another attempt. The API locks uncertain sends to prevent duplicate mail. Tip amounts are shown after refunds and before fees, with disputes flagged separately. Stripe is authoritative for settlement and disputes.
