/** Meridian. Each exercise can be entered directly, including the second half of an interaction. */
import { CHAPTERS, COURSE } from '../meridian/course';
import type { Mission, Step } from '../types';
import { RETRAINING_LINES } from './retraining.lines';

export const RETRAINING: Mission = {
  id: 'retraining', title: 'Meridian • Contractor qualification',
  loadout: COURSE[0].kit,
  zones: {}, routes: {}, doors: {}, cutscenes: {},
  marks: Object.fromEntries(COURSE.map(d => [d.id, { at: d.start, yaw: d.id === 'after' ? Math.PI : d.id === 'wallrun' ? .35 : 0 }])),
  lines: RETRAINING_LINES,
  redeployLines: [],
  beats: COURSE.map(d => {
    const line = RETRAINING_LINES.find(l => l.id === `mission.council.meridian.${d.id}`);
    const start: Step[] = [
      { do: 'callins', held: d.chapter !== 13 },
      { do: 'threat', level: 1, grade: 'conscript' },
      { do: 'objective', id: 'exercise', text: d.title },
      { do: 'call', name: 'tut.enter', arg: d.id },
    ];
    if (line) start.push({ do: 'say', line: line.id, within: 2.5, again: true, unless: 'free-practice' });
    return {
      id: d.id, title: CHAPTERS[d.chapter]!,
      checkpoint: { at: d.id, loadout: d.kit },
      start, until: { signal: 'qualified' },
    };
  }),
};
