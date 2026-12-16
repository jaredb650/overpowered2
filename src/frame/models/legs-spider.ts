import type { LegsVisualBuilder } from './shared';
import { buildStruts } from './struts';

export const buildSpiderLegs: LegsVisualBuilder = (m, y, p) => buildStruts(m, y, p, 'spider');
