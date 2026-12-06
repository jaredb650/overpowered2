#!/usr/bin/env node
/**
 * Prints one ready-to-send brief from docs/proposals/kick-parkour.md: the builder's own block, the rules, and every
 * section of the plan that builder needs, tables included. So a brief is never copied by hand and never out of step.
 *
 *   node tools/kick-brief.mjs K1          a code piece: P0, K1, K2, K3 or R1
 *   node tools/kick-brief.mjs ground      an animation job: ground, air or parkour
 *   node tools/kick-brief.mjs --list      the names it knows
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAN = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'proposals', 'kick-parkour.md');

/** Each code piece: its own block in section 11, then the sections of the plan it works from. */
const CODE = {
  P0: ['11.1', '11.0', '1.3', '3.15', '4.1', '4.2', '4.6', '4.8', '5.2', '6.1', '6.2', '10'],
  K1: ['11.2', '11.0', '1', '2', '3', '4.1', '4.3', '4.6', '4.7', '4.8', '10'],
  K2: ['11.3', '11.0', '1', '2', '3', '4.1', '4.4', '4.6', '4.7', '4.8', '10'],
  K3: ['11.4', '11.0', '1.2', '2', '3.10', '3.11', '3.12', '4.1', '4.5', '4.6', '4.7', '4.8', '10'],
  R1: ['11.5', '11.0', '1', '8.3', '9.3', '10'],
};
/** Each animation job: the family's tables. */
const ANIM = { ground: '7.A', air: '7.B', parkour: '7.C' };

const lines = readFileSync(PLAN, 'utf8').split('\n');

/** Every heading outside a code fence: its line, level and title. */
const heads = [];
let fenced = false;
lines.forEach((text, line) => {
  if (text.startsWith('```')) fenced = !fenced;
  const m = fenced ? null : /^(#{2,4}) (.+)$/.exec(text);
  if (m) heads.push({ line, level: m[1].length, title: m[2] });
});

/** The section whose heading passes `test`: from its heading to the next heading of the same level or higher. */
function section(test, what) {
  const i = heads.findIndex(h => test(h.title));
  if (i < 0) throw new Error(`kick-brief: no section ${what}`);
  const next = heads.slice(i + 1).find(h => h.level <= heads[i].level);
  return lines.slice(heads[i].line, next ? next.line : lines.length).join('\n').trimEnd();
}
const numbered = n => section(t => t.startsWith(`${n} `) || t.startsWith(`${n}. `), n);

const name = process.argv[2];
if (!name || name === '--list') {
  console.log([...Object.keys(CODE), ...Object.keys(ANIM)].join('\n'));
  process.exit(name ? 0 : 1);
}

let parts;
if (CODE[name]) {
  parts = [`# Brief: ${name} (kicks and parkour)`, ...CODE[name].map(numbered)];
} else if (ANIM[name]) {
  parts = [
    `# Brief: the ${name} kicks (kicks and parkour, animation)`,
    section(t => t.startsWith(`\`${name}\` (`), `11.7, ${name}`),
    numbered('11.6'),
    numbered('11.0'),
    numbered('5'),
    numbered('6'),
    numbered('7'),
    numbered(ANIM[name]),
    numbered('3.15'),
    numbered('8'),
    numbered('10'),
  ];
} else {
  console.error(`kick-brief: unknown name ${name}. Try --list.`);
  process.exit(1);
}

console.log(parts.join('\n\n---\n\n'));
