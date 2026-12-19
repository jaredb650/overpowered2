import { buttons, categories, covers, defaults, draftFromRow, renderNewsletter } from '../../admin/newsletter.js';

const now = () => Math.floor(Date.now() / 1000);
const fields = 'id,subject,body,sender,address,design,revision,updated,state,broadcast,tested';
const limits = { subject: 140, body: 12000, sender: 120, address: 360, name: 120, preheader: 150, headline: 140 };
function fail(status, publicMessage) {
  throw Object.assign(new Error(publicMessage), { status, publicMessage });
}
// These headers are server configuration, never fields supplied by a draft.
function mailHeaders(env) {
  if (!env.FROM || !env.REPLY_TO) fail(503, 'The newsletter sender or reply address is missing.');
  return { from: env.FROM, reply_to: [env.REPLY_TO] };
}
function validate(input) {
  const data = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > limit || value.includes('{{{') || value.includes('\0') ||
      (!['body', 'address'].includes(key) && /[\r\n]/.test(value))) fail(400, 'Check the ' + key + ' field.');
    data[key] = value.trim();
  }
  if (!data.subject || !data.body) fail(400, 'Add a subject and a message.');
  const { category = defaults.category, cover = defaults.cover, action = defaults.action } = input;
  if (!categories.includes(category) || typeof cover !== 'string' || !Object.hasOwn(covers, cover) ||
    typeof action !== 'string' || !Object.hasOwn(buttons, action)) fail(400, 'Choose a valid email design.');
  const { name, preheader, headline, subject, body, sender, address } = data;
  return [subject, body, sender, address, JSON.stringify({ name, preheader, headline, category, cover, action })];
}

async function saveDraft(db, input) {
  const values = validate(input);
  const row = await db.prepare(input.id
    ? `UPDATE newsletter_drafts SET subject=?,body=?,sender=?,address=?,design=?,updated=?,revision=revision+1,tested=NULL
       WHERE id=? AND revision=? AND state='draft' RETURNING ${fields}`
    : `INSERT INTO newsletter_drafts (subject,body,sender,address,design,updated,id) VALUES (?,?,?,?,?,?,?) RETURNING ${fields}`)
    .bind(...values, now(), input.id || crypto.randomUUID(), ...(input.id ? [input.revision] : [])).first();
  if (!row) fail(409, 'Draft changed. Refresh and review the latest version.');
  return draftFromRow(row);
}

async function review(env, row, contacts) {
  if (!row.sender || !row.address) fail(409, 'Add a sender and business mailing address before sending.');
  const message = { ...mailHeaders(env), ...renderNewsletter(row) };
  const audience = await contacts(env, true);
  const eligible = audience.contacts.filter(c => !c.optedOut).map(c => [c.id, c.email]).sort(([a], [b]) => a.localeCompare(b));
  // No recipient data is saved with the draft. Recheck the rendered message,
  // segment and membership immediately before claiming this exact revision.
  const value = JSON.stringify([row.id, row.revision, env.SEGMENT_ID, message, eligible]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return { ...message, count: eligible.length, tag: btoa(String.fromCharCode(...new Uint8Array(digest))) };
}

async function send(env, row, input, { resend, contacts, uuid }) {
  if (input.confirm !== 'SEND') fail(400, 'Confirmation required.');
  if (!input.tag) fail(409, 'Review the latest message and audience before sending.');
  const snapshot = await review(env, row, contacts);
  if (!snapshot.count || snapshot.tag !== input.tag) fail(409, 'The audience or message changed. Review again before sending.');
  const claimed = await env.DB.prepare(`UPDATE newsletter_drafts SET state='sending',updated=?,snapshot=?
    WHERE id=? AND revision=? AND state='draft' RETURNING id`)
    .bind(now(), JSON.stringify(snapshot), row.id, row.revision).first();
  if (!claimed) fail(409, 'Draft changed or already submitted. Refresh the list.');
  const update = (state, id = null) => env.DB.prepare('UPDATE newsletter_drafts SET state=?,broadcast=?,updated=? WHERE id=?')
    .bind(state, id, now(), row.id).run();
  let created;
  try {
    const { from, reply_to, subject, html, text } = snapshot;
    // Pace the two writes after the segment read. Creating a broadcast only creates a draft.
    await new Promise(resolve => setTimeout(resolve, 550));
    created = await resend(env, '/broadcasts', 'POST', {
      segment_id: env.SEGMENT_ID, from, reply_to, subject, html, text, name: row.name || subject,
    });
    if (!uuid(created.id)) throw Error('Missing draft ID');
  } catch {
    await update('draft');
    fail(502, 'Could not create the broadcast. Your draft is saved.');
  }
  await update('sending', created.id);
  try {
    await resend(env, '/broadcasts/' + created.id + '/send', 'POST', {});
    await update('submitted', created.id);
  } catch {
    // A timeout may follow a successful send. Never retry it automatically.
    await update('check Resend', created.id);
    fail(502, 'Delivery status uncertain. Check Resend before sending anything else.');
  }
  return { submitted: true };
}

export async function campaign(path, env, input, helpers) {
  const { DB, ADMIN_EMAIL } = env;
  const { resend, uuid } = helpers;
  if (path === '/drafts') {
    return (await DB.prepare(`SELECT ${fields} FROM newsletter_drafts ORDER BY updated DESC LIMIT 100`).all()).results.map(draftFromRow);
  }
  if (path === '/mail-settings') {
    const footer = await DB.prepare("SELECT sender,address FROM newsletter_drafts WHERE sender<>'' AND address<>'' ORDER BY updated DESC LIMIT 1").first();
    return { ...mailHeaders(env), testTo: ADMIN_EMAIL, ...footer };
  }
  if (path === '/save' && !input.id) return saveDraft(DB, input);
  if (!uuid(input.id) || !Number.isInteger(input.revision)) fail(400, 'Invalid draft reference.');
  if (path === '/save') return saveDraft(DB, input);
  if (path === '/delete-draft') {
    if (input.confirm !== 'DELETE') fail(400, 'Confirmation required.');
    const deleted = await DB.prepare("DELETE FROM newsletter_drafts WHERE id=? AND revision=? AND state='draft' RETURNING id")
      .bind(input.id, input.revision).first();
    if (!deleted) fail(409, 'Only an unchanged draft can be deleted.');
    return { deleted: true };
  }
  const saved = await DB.prepare('SELECT * FROM newsletter_drafts WHERE id=? AND revision=?').bind(input.id, input.revision).first();
  if (!saved) fail(409, 'Draft changed. Refresh before continuing.');
  const row = draftFromRow(saved);
  if (path === '/history') {
    if (row.state === 'draft' || !row.snapshot) fail(404, 'No saved email for this campaign.');
    return JSON.parse(row.snapshot);
  }
  if (path === '/delivery') {
    if (!uuid(row.broadcast)) fail(404, 'This campaign has no broadcast yet.');
    const route = '/broadcasts/' + row.broadcast;
    const status = await resend(env, route);
    const bounces = await resend(env, route + '/recipients?type=bounced&limit=100').catch(() => null);
    return { status: status.status, sentAt: status.sent_at, more: !!bounces?.has_more,
      bounced: bounces?.data?.map(r => ({ email: r.email, type: r.bounce_type })) ?? null };
  }
  if (row.state !== 'draft') fail(409, 'This campaign has already been submitted.');
  if (path === '/review') return review(env, row, helpers.contacts);
  if (path === '/send') return send(env, row, input, helpers);
  if (path === '/test') {
    if (input.confirm !== 'TEST') fail(400, 'Confirm the test email.');
    const { subject, html, text } = renderNewsletter(row, true);
    // The authenticated owner is the only possible destination, even for a forged body.
    const result = await resend(env, '/emails', 'POST', { ...mailHeaders(env), to: [ADMIN_EMAIL], subject, html, text });
    if (!result?.id) fail(502, 'Check the test email in Resend before trying again.');
    const tested = now();
    await DB.prepare("UPDATE newsletter_drafts SET tested=? WHERE id=? AND revision=? AND state='draft'")
      .bind(tested, row.id, row.revision).run();
    return { tested };
  }
  fail(404, 'Not found.');
}
