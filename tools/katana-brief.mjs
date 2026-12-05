#!/usr/bin/env node
/**
 * Prints one ready-to-send brief from docs/proposals/katana-executions.md: the builder's own block, the rules, and every
 * section of the plan that builder needs, tables included. So a brief is never copied by hand and never out of step.
 *
 *   node tools/katana-brief.mjs E1            an engine piece: E1, E2, E3 or E4
 *   node tools/katana-brief.mjs katanaRise    a scene, by its id
 *   node tools/katana-brief.mjs --list        the names it knows
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAN = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'proposals', 'katana-executions.md');
const ENGINE = { E1: '11.1', E2: '11.2', E3: '11.3', E4: '11.4' };
const SCENES = {
  katanaStab: '7.1', katanaDraw: '7.2', katanaBehead: '7.3', katanaSkewer: '7.4',
  katanaCuts: '7.5', katanaRise: '7.6', katanaDisarm: '7.7', katanaSpin: '7.8',
};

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
  if (i < 0) throw new Error(`katana-brief: no section ${what}`);
  const next = heads.slice(i + 1).find(h => h.level <= heads[i].level);
  return lines.slice(heads[i].line, next ? next.line : lines.length).join('\n').trimEnd();
}
const numbered = n => section(t => t.startsWith(`${n} `) || t.startsWith(`${n}. `), n);

const name = process.argv[2];
if (!name || name === '--list') {
  console.log([...Object.keys(ENGINE), ...Object.keys(SCENES)].join('\n'));
  process.exit(name ? 0 : 1);
}

let parts;
if (ENGINE[name]) {
  parts = [
    `# Brief: ${name} (katana executions)`,
    numbered(ENGINE[name]),
    numbered('11.0'),
    section(t => t.startsWith(`${name}. `), `4, ${name}`),
    numbered('5'),
    numbered('9.1'),
    numbered('9.2'),
    numbered('9.5'),
    numbered('10'),
  ];
} else if (SCENES[name]) {
  parts = [
    `# Brief: ${name} (katana executions)`,
    section(t => t.startsWith(`\`${name}\` (`), `11.6, ${name}`),
    numbered('11.5'),
    numbered('11.0'),
    numbered('6'),
    numbered('7.0'),
    numbered(SCENES[name]),
    numbered('5'),
    numbered('9.1'),
    numbered('9.2'),
    numbered('9.3'),
    numbered('9.4'),
    numbered('9.6'),
    numbered('9.7'),
    numbered('10'),
  ];
} else {
  console.error(`katana-brief: unknown name ${name}. Try --list.`);
  process.exit(1);
}
console.log(parts.join('\n\n---\n\n'));
