import { describe, expect, it, vi } from 'vitest';
import pkg from '../../package.json' with { type: 'json' };
import { changeList, publicReleases, releaseHistory } from './releases';

const commit = (subject: string, notes = '', parents = 'parent') => [parents, subject, notes, ''].join('\0');
const run = (number: number) => ({
  number, sha: number.toString(16).padStart(40, '0'), date: '2026-12-' + number,
});

describe('public changelog', () => {
  it('uses public notes in place of commit subjects and drops duplicates, merges and housekeeping', () => {
    const log = commit('feat(menu): add larger captions (#41)') + commit('Add larger captions')
      + commit('Merge remote branch', '', 'a b') + commit('docs: developer notes') + commit('fixup! Remove a typo')
      + commit('Internal details', 'More readable text\nBetter contrast\n') + commit('Hidden change', 'skip\n')
      + commit('Email dev@example.org') + commit('Publish https://example.org/private');
    expect(changeList(log)).toEqual(['Add larger captions', 'More readable text', 'Better contrast']);
  });

  it('assigns one version per successful Pages run and carries changes across failed or canceled runs', () => {
    const current = run(16), last = run(13), baseline = run(12);
    const git = vi.fn((...args: string[]) => {
      if (args[0] === 'ls-tree') return args[2] === baseline.sha ? '' : 'tools/build/releases.ts';
      if (args[0] === 'show' && args[1] === last.sha + ':package.json') return '{"version":"0.0.5"}';
      if (args.at(-1) === last.sha + '..' + current.sha) return commit('New menu') + commit('Earlier fix');
      if (args.at(-1) === baseline.sha + '..' + last.sha) return commit('Previous update');
      throw new Error('Wrong history range');
    });
    const history = releaseHistory(current, [baseline, run(17), current, last], run(15).sha, git);
    expect(history).toEqual([
      { version: 'v' + pkg.version.replace(/\.\d+$/, '.16'), date: current.date, changes: ['New menu', 'Earlier fix'] },
      { version: 'v0.0.13', date: last.date, changes: ['Previous update'] },
    ]);
  });

  it('stops before publishing subjects from pre-versioning builds', () => {
    const git = vi.fn((...args: string[]) => args[0] === 'ls-tree' ? '' : commit('First versioned build'));
    const history = releaseHistory(run(14), [run(13), run(12)], undefined, git);
    expect(history).toHaveLength(1);
    expect(git.mock.calls.filter(args => args[0] === 'log')).toHaveLength(1);
  });

  it('uses the push range when there are no successful runs, with a short fallback for a new branch', () => {
    const git = vi.fn((..._args: string[]) => commit('chore: update build'));
    const first = releaseHistory(run(12), [], run(11).sha, git);
    expect(git.mock.calls[0].at(-1)).toBe(run(11).sha + '..' + run(12).sha);
    expect(first[0].changes).toHaveLength(1);
    releaseHistory(run(12), [], '0'.repeat(40), git);
    expect(git.mock.calls[1].slice(-2)).toEqual(['-1', run(12).sha]);
  });

  it('keeps local previews usable without Git or the Pages API', () => {
    vi.stubEnv('OP2_PAGES_RUNS', undefined);
    try {
      const [preview] = publicReleases('/no-checkout');
      expect(preview.version).toMatch(/^v\d+\.\d+\.\d+$/);
      expect(preview.changes).toHaveLength(1);
    } finally { vi.unstubAllEnvs(); }
  });
});
