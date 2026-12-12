import { expect, it, vi } from 'vitest';
import { BUILD } from '../../src/net/build';
import { commitId } from '../buildId';
import { readBuildId } from '../index';

it('uses the same commit prefix for Vite, Pages and a local server', () => {
  expect(commitId()).toBe(BUILD);
  try {
    vi.stubEnv('GITHUB_SHA', '123456789abcdef');
    vi.stubEnv('PVP_BUILD', '');
    expect(readBuildId()).toBe('1234567');
    vi.stubEnv('PVP_BUILD', 'staging');
    expect(readBuildId()).toBe('staging');
  } finally {
    vi.unstubAllEnvs();
  }
});
