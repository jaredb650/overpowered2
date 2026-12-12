import { execFileSync } from 'node:child_process';

/** Shared by Vite and the dedicated server. Git's --short grows with repository size and varies across clones. */
export function commitId(): string {
  try {
    const sha = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: new URL('../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    });
    return sha.trim().slice(0, 7) || 'dev';
  } catch {
    return 'dev';
  }
}
