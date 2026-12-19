// All calls are behind the same owner check as the newsletter and payments.
const day = 86400000;
const keyPattern = /^(diagnostics|v1)\/\d{13}\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const incident = row => ['feedback', 'fatal', 'error', 'stall', 'interrupted'].includes(row.kind);
const screenshot = row => row.kind === 'feedback' && typeof row.image === 'string' &&
  row.image.length <= 160000 && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(row.image);
function fail(status, publicMessage) {
  throw Object.assign(new Error(publicMessage), { status, publicMessage });
}

// A retry can write the same event twice. Keep one triage state without copying
// the player's text, hardware data or visit ID into the newsletter database.
async function incidentKey(row) {
  const data = new TextEncoder().encode(row.session + '/' + row.id);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return btoa(String.fromCharCode(...digest));
}

async function addStates(db, rows, firstPage) {
  if (firstPage) await db.prepare('DELETE FROM report_triage WHERE expires_at <= ?').bind(Date.now()).run();
  const issues = rows.filter(incident);
  if (!issues.length) return;
  const ids = await Promise.all(issues.map(incidentKey));
  const query = 'SELECT incident, state FROM report_triage WHERE expires_at > ? AND incident IN (' +
    ids.map(() => '?').join(',') + ')';
  const { results } = await db.prepare(query).bind(Date.now(), ...ids).all();
  const states = new Map(results.map(r => [r.incident, r.state]));
  issues.forEach((row, i) => { row.state = states.get(ids[i]) || 'Open'; });
}

async function records(env, { stream, cursor, hours }) {
  const diagnostics = stream === 'diagnostics';
  if ((!diagnostics && stream !== 'performance') || ![1, 24, 168, 720].includes(hours) ||
      (cursor != null && (typeof cursor !== 'string' || !cursor || cursor.length > 4096))) {
    fail(400, 'Invalid report query.');
  }
  const prefix = diagnostics ? 'diagnostics/' : 'v1/';
  const cutoff = Date.now() - hours * 3600000;
  // The collector writes reverse timestamps. Performance windows live in metadata.
  // Leave room for Google key rotation and D1 lookups in the subrequest budget.
  const page = await env.REPORTS.list({ prefix, cursor: cursor ?? undefined,
    ...(diagnostics ? { limit: 36 } : { limit: 250, include: ['customMetadata'] }) });
  const recent = page.objects.filter(o => o.uploaded.getTime() > cutoff);
  const items = recent.filter(o => o.key.startsWith(prefix) && keyPattern.test(o.key));
  const rows = [];
  // Consume bodies before fetching the next batch, including any large JPEGs.
  for (let i = 0; i < items.length; i += 6) {
    const batch = await Promise.all(items.slice(i, i + 6).map(async object => {
      const meta = { key: object.key, at: object.uploaded.getTime(), stream };
      if (!diagnostics) return { ...JSON.parse(object.customMetadata.row), ...meta };
      const body = await env.REPORTS.get(object.key);
      if (!body) return null;
      const row = await body.json();
      const hasImage = screenshot(row);
      delete row.image;
      return { ...row, ...meta, hasImage };
    }));
    rows.push(...batch.filter(Boolean));
  }
  if (diagnostics) await addStates(env.DB, rows, !cursor);
  return { rows, cursor: page.truncated && recent.length === page.objects.length ? page.cursor : null };
}

export async function reports(path, env, input) {
  if (!env.REPORTS) fail(503, 'Report storage is unavailable.');
  if (path === '/records') return records(env, input);
  const { key, state, confirm } = input;
  const remove = path === '/delete-record';
  if (typeof key !== 'string' || !keyPattern.test(key) || (!remove && !key.startsWith('diagnostics/'))) {
    fail(400, 'Invalid report reference.');
  }
  if (remove && confirm !== 'DELETE') fail(400, 'Confirmation required.');
  const object = remove ? await env.REPORTS.head(key) : await env.REPORTS.get(key);
  if (!object || object.uploaded.getTime() <= Date.now() - 30 * day) fail(404, 'Record expired or removed. Refresh the list.');
  if (remove) {
    await env.REPORTS.delete(key);
    return { removed: true };
  }
  const row = await object.json();
  if (path === '/screenshot') {
    if (!screenshot(row)) fail(404, 'No screenshot is available.');
    return { image: row.image };
  }
  if (path !== '/triage' || !incident(row) || !['Open', 'Investigating', 'Resolved', 'Dismissed'].includes(state)) {
    fail(400, 'Invalid report status.');
  }
  const id = await incidentKey(row);
  if (state === 'Open') {
    await env.DB.prepare('DELETE FROM report_triage WHERE incident = ?').bind(id).run();
  } else {
    await env.DB.prepare('INSERT INTO report_triage (incident, state, expires_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(incident) DO UPDATE SET state=excluded.state, expires_at=excluded.expires_at')
      .bind(id, state, object.uploaded.getTime() + 30 * day).run();
  }
  return { state };
}
