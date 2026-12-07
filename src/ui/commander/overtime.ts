/**
 * Endless Humans Overtime, the handover and the extension form (piece 1A of docs/proposals/endless-humans-overtime.md).
 *
 * The Commander dies on round 10 and the contract is fulfilled as before. Then Theatre Command (General Whitcombe) comes on the
 * radio, the Council lodges the objection, and the Council's form offers Overtime: accept, or clock out with the win. Once
 * accepted, death is the only way out. No DOM here, so the rules can be tested; the form is ui/screens/overtime.ts and the box
 * is ./index.ts.
 *
 * The words are the approved script's (docs/proposals/overtime-script.md, sections 1 and 6). The spoken ones are in the lines
 * table, `enemies/commander/overtimeLines.ts`, with their recordings; the form's printed words are here. In the lines Whitcombe is
 * "Theatre" or "the General"; his name is only on the name plate (`THEATRE`), so a rename is one word here.
 */
import type { ContractId } from '../../contracts/data';
import { ACCEPT_BREAK_SECONDS, FIRST_OT_ROUND, isBossRound, type OvertimeWaves } from '../../enemies/outpost/overtime/plan';
import { DOUBLE_TIME_ROUND, isOvertimeRound as otRound } from '../../progression/overtime';
import type { Ctx } from '../../core/contracts';
import type { WavePhase } from '../../core/gameplay';
import type { BoxSpeaker, Page, Spoken } from './pick';
import { HANDOVER_LINES, OBJECTION_LINES, otLine, type OtLine } from '../../enemies/commander/overtimeLines';

/** The box's name plate for Theatre Command. */
export const THEATRE = { name: 'Gen. Whitcombe', tag: 'Theatre Command' } as const;

/**
 * Every word of the handover, the form and the three endings. The spoken lines live in the lines table
 * (`enemies/commander/overtimeLines.ts`) with their recordings; the form's printed text lives here.
 */
const said = (id: string): string => otLine(id).text;
export const OVERTIME_TEXT = {
  /** Section 1, step 2: Theatre Command, after the Commander's last words and the Council's two closing lines. */
  handover: HANDOVER_LINES.map(l => l.text),
  /** Section 1, step 4: the Council, unbothered. */
  objection: OBJECTION_LINES.map(l => l.text),
  /** Section 1, step 5. */
  form: {
    title: 'Notice of Extension',
    ref: 'Form 7742-C/OT',
    body: [
      'Contract 7742-C is fulfilled. The human military has objected, in force.',
      'Overtime is available at time and a half. It is not compulsory. It is expected.',
      'Overtime, once accepted, ends only on the death of the contractor.',
    ],
    accept: 'Accept overtime',
    clockOut: 'Clock out',
    foot: 'Hours past fulfilment are paid at the Council\'s discretion. The Council has no discretion.',
  },
  /** Section 1, step 6: what follows each answer. */
  accepted: { council: said('ot.council.answer.accepted'), theatre: said('ot.theatre.answer.accepted') },
  clockedOut: { council: said('ot.council.answer.clockedOut'), theatre: said('ot.theatre.answer.clockedOut') },
  /** Co-op only: nobody answered in 30 s, so the team clocks out (the co-op piece raises it). */
  noAnswer: said('ot.council.answer.noAnswer'),
  died: { council: said('ot.council.answer.died'), theatre: said('ot.theatre.answer.died') },
} as const;

/** The level, unhurried voice. The box's tones are the Commander's; Whitcombe has one, and it is the calm one. */
const TONE = 'smug';

/** A page of lines from the table. A line with no recording (the Council's, for now) is timed by its reading length. */
export const linesPage = (speaker: BoxSpeaker, lines: readonly OtLine[], stamp?: string): Page => ({
  speaker,
  tone: TONE,
  parts: lines.map((l): Spoken => ({ id: l.id, text: l.text, clip: l.voiced ? l.id : null })),
  ...(stamp ? { stamp } : {}),
});
const page = (speaker: BoxSpeaker, ids: readonly string[]): Page => linesPage(speaker, ids.map(otLine));

/** After the Council's closing lines: Theatre Command in two pages, then the Council's objection. About 20 s, skippable. */
export function handoverPages(): Page[] {
  const t = HANDOVER_LINES;
  return [linesPage('theatre', [t[0]!, t[1]!]), linesPage('theatre', [t[2]!, t[3]!]), linesPage('council', OBJECTION_LINES)];
}

export function acceptedPages(): Page[] {
  return [page('council', ['ot.council.answer.accepted']), page('theatre', ['ot.theatre.answer.accepted'])];
}

export function clockedOutPages(): Page[] {
  return [page('council', ['ot.council.answer.clockedOut']), page('theatre', ['ot.theatre.answer.clockedOut'])];
}

export function diedPages(): Page[] {
  return [page('council', ['ot.council.answer.died']), page('theatre', ['ot.theatre.answer.died'])];
}

/**
 * Whether the Commander's death offers Overtime here: Endless Humans only, never a mission (it has an ending of its own) and,
 * for now, never co-op, which keeps today's team ending until the co-op piece puts the form up for the host.
 */
export function offersOvertime(contract: ContractId, mission: string | null, coop: boolean): boolean {
  return contract === 'outpost' && mission === null && !coop;
}

export { isOvertimeRound, overtimeRate } from '../../progression/overtime';

/**
 * The round banner's lines. The band is a fixed width with its words centred, sized for "WAVE 10", so the title stays that short
 * and Overtime and the rate go on the line under it. A boss round (18, 24, 30…) takes the boss band, as a Crucible boss wave
 * does; its boss bar is the HUD's ordinary one, raised by the boss itself when the boss stage builds it.
 */
export function overtimeBanner(round: number, hostile: number): { title: string; sub: string; boss: boolean } {
  return { title: `ROUND ${round}`, sub: `overtime · ${hostile} hostile · ${round >= DOUBLE_TIME_ROUND ? '×2' : '×1.5'}`, boss: isBossRound(round) };
}

/** The ending when the contractor dies in Overtime. The contract was already fulfilled, so it is still a win. */
export const overtimeEndedBand = (round: number): { title: string; sub: string } => ({ title: 'OVERTIME ENDED', sub: `round ${round} · contract fulfilled` });
/** The end screen's line under "Run over". */
export const overtimeEndedLine = (round: number): string => `Contract fulfilled · Overtime ended, round ${round}`;

/**
 * How a death ends an Endless Humans run alone. `won`: the Commander is dead. `accepted`: Overtime was accepted (or a dev jump
 * began in it). A death after his, before or after the form, keeps the win. A death in Overtime names its round, and the 60 s
 * break after accepting is already Overtime: a death there ended round 11, not round 10. `overtimeRound` is 0 outside Overtime.
 */
export function deathEnding(won: boolean, accepted: boolean, contract: ContractId, wave: number): { contractDone: boolean; overtimeRound: number } {
  const overtime = accepted || otRound(contract, wave);
  return { contractDone: won || overtime, overtimeRound: overtime ? Math.max(wave, FIRST_OT_ROUND) : 0 };
}

/** What the choice needs of the wave loop. The break's length is written as the shop and the cheats write it. */
export type OvertimeLoop = { readonly phase: WavePhase; nextWaveIn: number } & Partial<OvertimeWaves>;
interface Host {
  readonly events: Ctx['events'];
  readonly waves: OvertimeLoop;
}

/**
 * The form's "Accept". Raises the choice, starts Overtime on the wave loop (the wave piece provides `enterOvertime`; without it
 * the ordinary loop simply goes on to round 11), and makes the break 60 s. The break's supply pod is the one round 10's clear
 * brought: a supply pod lasts the break it came in. If round 10 is not clear yet, the Commander's last break is 60 s already.
 */
export function acceptOvertime(host: Host, by: string | null): void {
  host.events.emit('overtime:choice', { answer: 'accept', by });
  host.waves.enterOvertime?.();
  if (host.waves.phase === 'intermission') host.waves.nextWaveIn = ACCEPT_BREAK_SECONDS;
}

/**
 * The form's "Clock out": the win, as the run ended before Overtime existed. The waves are left alone. Overtime never began, so
 * no `overtime:ended` is raised: the only Overtime ending is a death.
 */
export function clockOut(host: Host, by: string | null): void {
  host.events.emit('overtime:choice', { answer: 'clockOut', by });
}
