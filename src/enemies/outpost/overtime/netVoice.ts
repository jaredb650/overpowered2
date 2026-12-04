/**
 * The Overtime net's voice in the game (netTalk.ts `NetVoice`): a trooper's row through `Comms.say`, said by the man asked for or
 * the nearest who can say it; the General's rows on the net in his own voice (`gwhit`), picked from the same rule table by the
 * same memory and sent to co-op guests by row index like any chatter row. Host only: a guest hears the host's lines.
 */
import type { Ctx } from '../../../core/contracts';
import { isGuest } from '../../../core/coop';
import type { CommsKind, CommsLine } from '../events';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import { RULES } from '../chatter/lines';
import { FACTION } from '../chatter/names';
import { airtime, lineText, rowsFor, TIER_OF, type ChatterFacts, type ChatterRule } from '../chatter/rules';
import { personalityOf } from '../chatter/personality';
import { clipFor, VOICE_INDEX } from '../chatter/voices';
import type { NetVoice, OtConcept, Said, Where, Who } from './netTalk';

/** The two fields the Overtime rows add to a row: who says it, and the flag its answer needs. */
type OtRow = ChatterRule & { voice?: string; follow?: string };

/** Scripted Overtime answers: bypass radio/floor/line gaps so they answer the General or a squadmate on cue. */
const OT_REPLIES: ReadonlySet<OtConcept> = new Set([
  'otHandoverHush', 'otAuthReply', 'otAuthReply2', 'otOrderAck', 'otNetAnswer',
  'otFearAnswer', 'otSendingAnswer', 'otTroopRumourAnswer', 'otTroopNearAnswer',
  'otTroopDownAnswer', 'otTroopTakenAnswer',
]);

export class OutpostNetVoice implements NetVoice {
  private readonly facts: ChatterFacts = { faction: FACTION, tier: 'high', role: null, flags: {}, channel: 'radio' };
  private readonly slots: Record<string, string> = {};
  private readonly line: CommsLine;

  constructor(private readonly ctx: Ctx, private readonly o: Outpost) {
    this.line = {
      kind: 'order', text: '', squad: 'Theatre', speaker: 'Theatre Command', enemy: null, position: o.w.player.position.clone(), row: -1,
      name: -1, dead: -1, slots: null, why: '', voice: VOICE_INDEX.gwhit, clip: null, radio: true, ally: false,
    };
  }

  trooper(concept: OtConcept, who: Who, flags: Record<string, boolean>, slots?: Record<string, string>): Said | null {
    if (isGuest(this.ctx)) return null;
    const kind = concept as CommsKind;
    const reply = OT_REPLIES.has(concept);
    if (!reply && this.o.comms.hasPending(kind)) return null;
    const s = this.find(who, concept, flags);
    if (!s) return null;
    // Scripted replies bypass radio/floor/line gaps and retry via netTalk.ts (holding the squad floor if mid-sentence);
    // single-shot Overtime calls queue behind a busy squad turn so they are not starved out in a heavy fight.
    const until = this.o.comms.say(kind, s, null, { flags: { ...flags }, ...(reply ? { noQueue: true } : {}), ...(slots ? { slots } : {}) }, null, reply);
    if (until < 0) {
      if (reply && this.o.comms.refusal === 'squadTurn') this.o.comms.holdFloor(s.squad, this.o.w.now + 2.5);
      return null;
    }
    if (reply) this.o.comms.releaseFloor(s.squad);
    const row = RULES[this.o.comms.lastRow] as OtRow | undefined;
    return { speaker: s.e.uid, criteria: row?.criteria ?? {}, follow: row?.follow, seconds: until - this.o.w.now };
  }

  theatre(concept: OtConcept, flags: Record<string, boolean>, slots?: Record<string, string>): number {
    if (isGuest(this.ctx)) return -1;
    const now = this.o.w.now;
    const f = this.facts;
    for (const k in f.flags) delete f.flags[k];
    Object.assign(f.flags, flags);
    const row = this.o.comms.memory.pick(concept as CommsKind, f, now);
    if (row < 0) return -1;
    const rule = RULES[row] as OtRow;
    if (rule.voice !== 'gwhit') return -1;
    for (const k in this.slots) delete this.slots[k];
    if (slots) Object.assign(this.slots, slots);
    const text = lineText(row, this.slots);
    const sent: Record<string, string> = {};
    for (const k in this.slots) if (rule.text.includes(`{${k}}`)) sent[k] = this.slots[k]!;
    const line = this.line;
    line.kind = concept as CommsKind;
    line.row = row;
    line.text = text;
    line.slots = Object.keys(sent).length > 0 ? sent : null;
    line.clip = clipFor(row, this.slots, VOICE_INDEX.gwhit);
    line.why = `${rule.id}  theatre`;
    line.position.copy(this.o.w.player.position);
    const seconds = airtime(text);
    this.o.comms.noteRadio(now + seconds);
    this.ctx.events.emit('comms:line', line);
    return seconds;
  }

  body(id: number): Where | null {
    const s = this.byUid(id);
    return s && s.e.alive ? s.e.center : null;
  }

  roll(): number {
    return Math.random();
  }

  private byUid(id: number): Soldier | null {
    for (const s of this.o.soldiers) if (s.e.uid === id) return s;
    return null;
  }

  /** The man asked for, the nearest who can say it, or any man on the net who can. */
  private find(who: Who, concept: OtConcept, flags: Record<string, boolean>): Soldier | null {
    const kind = concept as CommsKind;
    const able = (s: Soldier): boolean => s.fighting && this.o.comms.canSay(kind, s) && hasRow(kind, flags, s);
    if ('id' in who) {
      const s = this.byUid(who.id);
      return s && able(s) ? s : null;
    }
    let best: Soldier | null = null;
    let bestD = Infinity;
    const r2 = 'near' in who ? who.radius * who.radius : Infinity;
    for (const s of this.o.soldiers) {
      if (s.e.uid === who.not || !able(s)) continue;
      const c = s.e.center;
      const d = 'near' in who ? (c.x - who.near.x) ** 2 + (c.y - who.near.y) ** 2 + (c.z - who.near.z) ** 2 : Math.random();
      if (d <= r2 && d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }
}

/** Whether this man has a trooper row of the concept for these facts in his own personality (or a shared one) and his morale. */
export function hasRow(kind: CommsKind, flags: Readonly<Record<string, boolean>>, s: Soldier): boolean {
  const p = personalityOf(s.voice);
  const tier = TIER_OF[s.state];
  for (const i of rowsFor(kind, FACTION)) {
    const r = RULES[i] as OtRow;
    if (r.voice || (r.personality && r.personality !== p) || !r.morale_tier.includes(tier)) continue;
    let ok = true;
    for (const k in r.criteria) if (r.criteria[k] && !flags[k]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}
