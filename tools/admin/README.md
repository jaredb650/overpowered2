# Owner dashboard

Pages hosts an unlisted admin interface. Its static HTML is public. No credentials or subscriber records are included in that build. The separate `op2-admin` Cloudflare Worker checks the Google ID token for every private operation. The browser keeps the token in memory until expiry, sign-out or reload. Configure a Google web client for the exact JavaScript origin `https://overpowered2.com` and keep the one verified Gmail address in the Worker's `ADMIN_EMAIL` secret.

## Maintaining the Worker

Use Node 22.13+ and run `npm ci --ignore-scripts` and `npm test` here. The tests use local signing keys, in-memory SQLite and mocked providers. Bundle `worker.js` as a browser-targeted ES module with esbuild, including the pinned jose dependency and [shared email renderer](../../admin/newsletter.js). Deploy that module separately from Pages, using the Workers compatibility date from the newsletter configuration. Update the existing Worker with its bindings intact. A Pages push alone only updates the frontend.

- Bind `DB` to the newsletter D1 database and apply the idempotent [draft and triage schema](schema.sql) after the [signup schema](../newsletter/schema.sql). Bind `LIMIT` to a separate per-IP rate limiter of 90 requests per minute.
- Bind `REPORTS` directly to the private `op2-performance` R2 bucket used by the [demo collector](../performance/README.md). Keep the bucket private. The public app and admin frontend require no bucket credentials or collector read key.
- Set `GOOGLE_CLIENT_ID` to the public web client ID. Use the signup Worker's `FROM`, `REPLY_TO` and `SEGMENT_ID`. Keep `REPLY_TO` set to the monitored inbox `contact@overpowered2.com`. The editor shows the reply destination during composition and review. Changing it invalidates pending reviews. Set `TIP_LINK_ID` to the Stripe Payment Link ID that matches the public tip URL.
- Keep `ADMIN_EMAIL`, `RESEND_API_KEY` and `STRIPE_READ_KEY` in Worker secrets. Use a restricted live Stripe key with read access to Checkout Sessions, Payment Intents and Charges. Payment Links read access is useful to verify the link ID. No Stripe writes are needed.
- Keep preview URLs and request logging disabled. Check that unauthenticated reads and writes return 401 from the site origin and requests from other origins fail.

For an existing database created before the branded editor, inspect `PRAGMA table_info(newsletter_drafts)` and apply only missing columns from [the upgrade](upgrade-newsletters.sql) before deploying the Worker. New installations use the full schema directly. Publish both halves of the same revision. Keep assets in [the public newsletter folder](../../public/newsletter/) available at their original URLs for past recipients.

## Composing and sending

Open Newsletter and choose Write update. Campaign names stay internal. The subject and optional preview text appear in the inbox. The headline defaults to the subject. Choose an existing gameplay capture, an update type and an optional action button. The editor supports `**bold**`, `## Heading`, `- list items` and `[label](https://example.com/)`. Blank lines separate paragraphs. The desktop, phone and plain text views update as you type. Preview links are inert. The scriptless frame allows same-origin access so the editor can restore the scroll position.

Save a draft to keep it. Tests and reviews also save the latest edits first. Send test requires confirmation and always uses the authenticated owner's configured address. The test has a subject prefix and a disabled unsubscribe notice. Use it to check the receiving mail client's font, color and image handling. New campaigns reuse the latest complete sender and postal address. Both fields are required for broadcasts.

Review shows the server-rendered HTML and plain text. Sending requires typing SEND. A change to the reviewed message, revision or eligible membership before submission requires a new review. Resend decides final membership at delivery time. The Worker records the reviewed email and eligible count when claiming the revision. History shows that saved version and can fetch the current provider status and up to 100 bounced addresses. No recipient list is copied into the snapshot. A duplicate starts a fresh draft. Only unchanged, unsent drafts can be deleted.

## Operating the list

The dashboard shows the latest 100 saved updates and up to 2,000 contacts and 2,000 completed checkouts. Resend manages membership and unsubscribes. Removal affects only the game's segment. Broadcasts go to the entire eligible segment, independent of search filters. Sender and mailing address are visible in each broadcast and are stored with that draft. Review the subject, body, footer and audience before confirming.

Submitted means Resend accepted the request. Use its delivery reports for actual delivery. If a draft remains in sending or check Resend, inspect the matching broadcast in Resend before making another attempt. The API locks uncertain sends to prevent duplicate mail. Tip amounts are shown after refunds and before fees, with disputes flagged separately. Stripe is authoritative for settlement and disputes.

## Reviewing playtests

Open Bug reports or Telemetry to load both streams on demand. The default period is 24 hours. Select up to 30 days and use Load older records until coverage is complete. Reads are bounded to eight pages per stream per batch, with up to 36 diagnostics or 250 performance windows per page. Partial results and exports cover only loaded records. Refresh the active view to pick up new submissions.

Search by the eight-character visit ID in Settings → Performance, a build, system, map, error code or report text. Inspect shows the full record and links the visit’s uploaded diagnostics and performance samples in order of receipt, even when a filter excludes related events. A retry can arrive late. Closing a tab can cause an interruption. Counts describe reporting visits, and public submissions may be inaccurate. Local-only diagnostics and disabled reporting do not appear here.

In Telemetry, filter by **Unfinished starts** to see the last checkpoint from each game that went silent for three minutes during loading. These are possible interruptions. Missing uploads can also explain them. Search for a loading stage, shader ID or compiler message. In Bug reports, inspect a shader error for compile and link status, driver messages, recent game events and stack frames. The private [diagnostics tool](../performance/README.md) can translate stack frames with matching source maps.

The bug inbox groups repeat uploads by visit and diagnostic event ID. Status changes apply to that incident. The D1 table stores only a digest of those IDs, a status and an expiry. Reopening clears the status. Entries expire with the 30-day reporting window and expired entries are purged when opening a fresh diagnostics list. No changes are made to the original event during triage.

Telemetry includes each raw upload. Comparisons use matching records, with FPS weighted by sampled time. A visit can appear in several groups. JSON exports include matching notes and identifiers. Treat them as private. Images are excluded from lists and exports and are requested individually when the owner opens one. To remove an upload, inspect it and type DELETE to confirm. Deletion removes that one object and its attached screenshot permanently. Check Telemetry for other uploads including retries.
