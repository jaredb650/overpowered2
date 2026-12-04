// The chatter-talk probe's numbers, run by run and side by side: before | after, for every talk-*.json in two folders.
// The analysis is redone here from each run's saved lines and events with chatter-talk.mjs's own `analyse`, so runs made
// with an older probe are counted the same way as new ones (the same-voice count, the third turns).
//
//   node tools/scripts/chatter-talk-table.mjs tools/out/chatter-talk-2/before tools/out/chatter-talk-2/after > table.md
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyse } from './chatter-talk.mjs';

const dirs = process.argv.slice(2);
const ROWS = [
  ['heard lines in a two-voice exchange, %', s => s.heardShareInExchange * 100],
  ['exchanges a minute', s => s.exchangesPerMinute],
  ['exchanges a minute of fighting', s => s.exchangesPerEngagedMinute],
  ['seconds of fighting per exchange', s => s.engagedSecondsPerExchange],
  ['longest fighting stretch with no exchange, s', s => s.longestEngagedNoExchange.seconds],
  ['three-turn exchanges a run', s => s.threeTurnExchanges],
  ['answers heard in the voice of their call', s => s.sameVoiceAnswersHeard],
  ['lines heard a minute', s => s.heardPerMinute],
  ['heard lines that are old one-off barks, %', s => 100 * ((s.heardBySystem.find(x => x[0] === 'bark') ?? [0, 0])[1]) / Math.max(1, s.linesHeard)],
  ['fixed answers said a run', s => s.answers.said],
];

const runs = {};
for (const dir of dirs) {
  for (const f of readdirSync(dir).filter(f => /^talk-.*\.json$/.test(f)).sort()) {
    const data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    for (const l of data.lines) delete l.reply;
    const { summary } = analyse({ lines: data.lines, events: data.events, engaged: data.engaged, wave: data.summary?.wave, bot: data.summary?.bot, convo: data.summary?.convo, comms: {} });
    const mode = f.includes('beat') ? 'The Outpost' : 'Endless Humans';
    ((runs[mode] ??= {})[dir] ??= []).push({ f, s: summary });
  }
}

const fmt = n => (Math.round(n * 10) / 10).toString();
const cell = list => {
  if (!list?.length) return '-';
  const v = list.map(x => x.v);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return `${fmt(Math.min(...v))}-${fmt(Math.max(...v))} (${fmt(mean)})`;
};
for (const [mode, byDir] of Object.entries(runs)) {
  console.log(`\n### ${mode}\n`);
  console.log(`| per run: range (mean) | ${dirs.map(d => `${d.split('/').pop()} (${byDir[d]?.length ?? 0} runs)`).join(' | ')} |`);
  console.log(`|---|${dirs.map(() => '---').join('|')}|`);
  for (const [name, get] of ROWS) console.log(`| ${name} | ${dirs.map(d => cell(byDir[d]?.map(r => ({ v: get(r.s) })))).join(' | ')} |`);
  for (const d of dirs) for (const r of byDir[d] ?? []) {
    console.log(`\n${d.split('/').pop()} ${r.f}: ${r.s.seconds} s, wave ${r.s.wave}, ${r.s.linesHeard} heard, exchanges ${r.s.exchanges}, same-voice answers heard ${r.s.sameVoiceAnswersHeard}`);
    if (r.s.sameVoiceExamples.length) for (const x of r.s.sameVoiceExamples) console.log(`  same voice ${x.voice} ${x.sameMan ? '(same man)' : ''} [${x.what}] "${x.call}" / "${x.answer}"`);
  }
}
