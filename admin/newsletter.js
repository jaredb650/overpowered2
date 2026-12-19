// Shared by the editor and the Worker. The Worker always builds the outgoing
// message itself, using the stored draft and its own sender configuration.
export const categories = ['Development update', 'Patch notes', 'Playtest', 'Announcement'];
export const covers = {
  survival: 'Survival', mech: 'Vehicle and mech combat', melee: 'Melee combat', none: 'No screenshot',
};
export const buttons = {
  play: ['Play the demo', 'https://overpowered2.com/play/'],
  home: ['Visit Overpowered 2', 'https://overpowered2.com/'],
  support: ['Support development', 'https://overpowered2.com/#support'],
  none: ['No button', ''],
};
export const defaults = {
  name: '', preheader: '', headline: '', category: categories[0], cover: 'survival', action: 'play',
};
const site = 'https://overpowered2.com';
const unsubscribe = '{{{RESEND_UNSUBSCRIBE_URL}}}';
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const linkStyle = 'color:#ff894e;text-decoration:underline;';
const lines = text => escape(text).replace(/\r?\n/g, '<br>');

export function draftFromRow(row) {
  const { design, ...fields } = row;
  return { ...defaults, ...(design ? JSON.parse(design) : {}), ...fields };
}

// A small formatting vocabulary keeps arbitrary HTML, tracking pixels and
// template variables out of subscriber mail. Invalid links remain literal text.
function inline(value, plain) {
  let output = '', start = 0;
  const literal = plain ? text => text : escape;
  for (const match of value.matchAll(/\*\*([^*\n]+)\*\*|\[([^\]\n]{1,160})\]\((https:\/\/[^\s<>"()]{1,1024})\)/g)) {
    const [token, bold, label, href] = match;
    output += literal(value.slice(start, match.index));
    start = match.index + token.length;
    if (bold) {
      output += plain ? bold : '<strong>' + escape(bold) + '</strong>';
      continue;
    }
    let url;
    try { url = new URL(href); } catch { /* Malformed link. */ }
    if (!url || url.username || url.password || url.protocol !== 'https:') output += literal(token);
    else if (plain) output += label + ' (' + url.href + ')';
    else output += `<a style="${linkStyle}" href="${escape(url.href)}">${escape(label)}</a>`;
  }
  return output + literal(value.slice(start));
}

function bodyParts(body) {
  const html = [], text = [];
  let type, block = [];
  function flush() {
    if (!block.length) return;
    const plain = block.map(line => inline(line, true));
    const rich = block.map(line => inline(line, false));
    if (type === 'heading') {
      html.push(`<h2 style="margin:24px 0 10px;font:bold 20px/1.3 Arial,sans-serif;color:#f8f5ee">${rich[0]}</h2>`);
    } else if (type === 'list') {
      html.push('<ul style="padding-left:21px;margin:0 0 18px">' + rich.map(s => '<li style="margin-bottom:6px">' + s + '</li>').join('') + '</ul>');
    } else html.push('<p style="margin:0 0 18px">' + rich.join('<br>') + '</p>');
    text.push(plain.map(line => (type === 'list' ? '- ' : '') + line).join('\n'));
    block = [];
  }
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) { flush(); continue; }
    const next = line.startsWith('## ') ? 'heading' : line.startsWith('- ') ? 'list' : 'paragraph';
    if (next !== type || next === 'heading') flush();
    type = next;
    block.push(line.slice(type === 'paragraph' ? 0 : type === 'heading' ? 3 : 2));
  }
  flush();
  return { html: html.join(''), text: text.join('\n\n') };
}

export function renderNewsletter(input, test = false) {
  const d = { ...defaults, ...input };
  const { subject, body, category, cover, action, sender, address } = d;
  const headline = d.headline || subject;
  const content = bodyParts(body);
  const preheader = d.preheader || content.text.replace(/\s+/g, ' ').slice(0, 110);
  const [button, url] = buttons[action];
  const art = cover === 'none' ? '' : `<tr><td style="line-height:0"><img src="${site}/newsletter/${cover}.jpg" width="620" alt="Overpowered 2 gameplay — ${covers[cover]}" style="display:block;border:0;width:100%;height:auto"></td></tr>`;
  const cta = !url ? '' : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:26px"><tr><td bgcolor="#ff651f" style="border-radius:3px;mso-padding-alt:15px 25px">
    <a href="${url}" style="display:inline-block;padding:15px 25px;color:#100e0b;font:bold 16px/20px Arial,sans-serif;text-transform:uppercase;letter-spacing:.4px;text-decoration:none">${button} &#8599;</a>
  </td></tr></table>`;
  const reason = 'You signed up for Overpowered 2 updates.';
  const optOut = test ? 'Test email only. Unsubscribe is disabled.' : `${reason} <a href="${unsubscribe}" style="${linkStyle}">Unsubscribe</a>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting"><title>${escape(subject)}</title>
<style>@media(max-width:500px){.pad{padding-left:21px!important;padding-right:21px!important}.title{font-size:29px!important;letter-spacing:-.8px!important}.mark{width:190px!important}.outer{padding:0!important}}</style>
</head><body style="margin:0;padding:0;background-color:#080a0d;color:#f8f5ee">
<div style="display:none;overflow:hidden;max-height:0;max-width:0;opacity:0;color:transparent;mso-hide:all">${escape(preheader)}${'&#847;&zwnj;&nbsp;'.repeat(44)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080a0d"><tr><td class="outer" align="center" style="padding:20px 8px">
<!--[if mso]><table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#101316" style="width:100%;max-width:620px;table-layout:fixed;border-top:4px solid #ff601c;text-align:left">
<tr><td class="pad" style="padding:23px 34px 21px"><a href="${site}/" style="color:#f8f5ee;text-decoration:none"><img class="mark" src="${site}/newsletter/wordmark.png" width="225" alt="OVERPOWERED 2" style="display:block;width:225px;max-width:100%;height:auto;color:#f8f5ee;font:bold 20px Arial,sans-serif;border:0"></a></td></tr>
${art}
<tr><td class="pad" style="padding:30px 34px 34px;word-break:break-word;overflow-wrap:anywhere;font:16px/1.6 Arial,sans-serif;color:#dfe2e5">
<p style="margin:0 0 12px;color:#ff8140;font:bold 12px/16px 'Courier New',monospace;letter-spacing:1.7px;text-transform:uppercase">&#47;&#47;&#47; &nbsp;${escape(category)}</p>
<h1 class="title" style="margin:0 0 20px;color:#f8f5ee;font:900 36px/1.09 Arial,sans-serif;letter-spacing:-1.2px">${escape(headline)}</h1>
${content.html}${cta}
</td></tr>
<tr><td class="pad" style="padding:21px 34px 25px;border-top:1px solid #32363a;font:13px/1.6 Arial,sans-serif;color:#b0b7bf;overflow-wrap:anywhere;word-break:break-word">
<p style="margin:0 0 9px">${optOut}</p>
${escape(sender)}<br>${lines(address)}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  const text = ['OVERPOWERED 2', category, headline, content.text, url && button + '\n' + url,
    test ? optOut : reason + '\nUnsubscribe\n' + unsubscribe, sender + '\n' + address].filter(Boolean).join('\n\n');
  return { subject: test ? '[Test] ' + subject : subject, html, text, preheader };
}
