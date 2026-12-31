// Minimal MCP stdio server: hands a local audio clip to the model as real audio content.
import { readFileSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
createInterface({ input: process.stdin }).on('line', l => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'ear', version: '1' } } });
  else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'listen', description: 'Hear a local audio clip (wav or mp3). Returns the audio itself.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }, annotations: { readOnlyHint: true } }] } });
  else if (m.method === 'tools/call') {
    try {
      const p = m.params.arguments.path; if (statSync(p).size > 12e6) throw new Error('over 12 MB');
      send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'audio', data: readFileSync(p).toString('base64'), mimeType: p.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav' }] } });
    } catch (e) { send({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: String(e) }] } }); }
  } else if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} });
});
