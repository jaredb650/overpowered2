import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import pkg from '../../package.json' with { type: 'json' };
import type { Release } from '../../src/ui/screens/changelog.ts';

interface PagesRun {
  number: number;
  sha: string;
  date: string;
}

const introduction = 'See the game version in menus and during play. Open Changelog from the version badge to read update notes.';

function publicSubject(subject: string): string | null {
  if (/^(?:merge |fixup!|squash!|wip\b|document |(?:ci|docs?|build|test|chore)(?:\([^)]*\))?!?:)/i.test(subject)) return null;
  const summary = subject
    .replace(/^(?:feat|fix|perf|refactor|style)(?:\([^)]*\))?!?:\s*/i, '')
    .replace(/\s*\((?:#\d+|[^()]*\b(?:working tree|worktree)\b[^()]*)\)\s*$/i, '').trim();
  if (!summary || /https?:\/\/|@|\b(?:token|secret|password)\b/i.test(summary)) return null;
  const text = summary.length > 200 ? summary.slice(0, 197).replace(/\s+\S*$/, '') + '…' : summary;
  return text[0].toUpperCase() + text.slice(1);
}

/** Git emits three NUL-separated fields per commit. Only explicitly marked trailers can replace the subject. */
export function changeList(log: string): string[] {
  const fields = log.split('\0');
  const changes = new Set<string>();
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const [parents, subject, notes] = fields.slice(i, i + 3);
    if (notes.trim()) {
      for (const note of notes.split('\n').map(line => line.trim())) {
        if (note && note.toLowerCase() !== 'skip') changes.add(note);
      }
    } else if (!parents.includes(' ')) {
      const summary = publicSubject(subject);
      if (summary) changes.add(summary);
    }
  }
  return [...changes];
}

/** A push can contain many commits. Compare with the last build that actually reached Pages, skipping failed runs. */
export function releaseHistory(current: PagesRun, previous: PagesRun[], before: string | undefined,
  git: (...args: string[]) => string): Release[] {
  const runs = [current, ...previous.filter(run => run.number < current.number).sort((a, b) => b.number - a.number)];
  const releases: Release[] = [];
  for (const [index, run] of runs.entries()) {
    const prior = runs[index + 1];
    // The 100th prior run is the comparison boundary. Never publish subjects from pre-versioning builds.
    if (index === 100 || (index > 0 && !git('ls-tree', '--name-only', run.sha, '--', 'tools/build/releases.ts').trim())) break;
    const base = prior?.sha ?? (index === 0 ? before : undefined);
    const range = base && /^[0-9a-f]{40}$/.test(base) && !/^0+$/.test(base)
      ? [`${base}..${run.sha}`] : ['-1', run.sha];
    const log = git('log', '-z', '--format=%P%x00%s%x00%(trailers:key=Changelog,valueonly)', ...range);
    const changes = changeList(log);
    if (!changes.length) changes.push(base === run.sha ? 'Rebuilt the public game.' : 'Game maintenance and build updates.');
    // A later major or minor bump must not relabel versions that players already saw.
    const version: string = index === 0 ? pkg.version : JSON.parse(git('show', `${run.sha}:package.json`)).version;
    const series = version.slice(0, version.lastIndexOf('.'));
    releases.push({ version: `v${series}.${run.number}`, date: run.date, changes });
  }
  return releases;
}

export function publicReleases(root: string): Release[] {
  const { GITHUB_RUN_NUMBER, GITHUB_SHA, OP2_PAGES_RUNS, OP2_PUSH_BEFORE } = process.env;
  if (!OP2_PAGES_RUNS) {
    // Local builds and ?demo=1 previews need neither a Git checkout nor GitHub credentials.
    return [{ version: 'v' + pkg.version, date: '', changes: [introduction] }];
  }
  if (!GITHUB_SHA || !GITHUB_RUN_NUMBER || !/^\d+$/.test(GITHUB_RUN_NUMBER)) throw new Error('Missing Pages run metadata');
  const current = { number: Number(GITHUB_RUN_NUMBER), sha: GITHUB_SHA, date: new Date().toISOString().slice(0, 10) };
  const previous: PagesRun[] = JSON.parse(readFileSync(OP2_PAGES_RUNS, 'utf8'));
  return releaseHistory(current, previous, OP2_PUSH_BEFORE, (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }));
}
