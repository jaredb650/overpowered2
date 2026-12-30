/**
 * Plays a mission. It knows beats, triggers, scripts, objectives, the radio queue and checkpoints, and reaches the game only through
 * MissionHost, so a test can drive it with no game at all.
 *
 * A beat opens by saving its checkpoint, if it has one, and starting its script. Cues fire once each while it lasts, and `until`
 * moves on to the next row. Scripts stop with their beat. Speech carries over unless the incoming beat cuts the radio.
 * Mission completion waits for the final line.
 *
 * A death holds everything until `redeploy`. The game then rebuilds the run from nothing, as it does for any new run, and the runner
 * replays the saved beat from its top with the doors and objectives it was saved with. Restarting from a clean run is the point:
 * every system already knows how to clear itself, and nothing has to be undone by hand.
 */
import type { ModId, WeaponId } from '../core/gameplay';
import type { Line } from '../enemies/commander/lines';
import { withSpotters } from '../enemies/outpost/variants/roster';
import { arm, type Watch, type WatchFacts } from './watch';
import type { Beat, Cue, Loadout, Mark, Mission, MissionHost, ObjectiveState, RadioReplies, Script, Step, Subject, Zone } from './types';

export type RunnerState = 'idle' | 'running' | 'down' | 'won';

class Latch {
  open = false;
}

class ScriptRun {
  pc = 0;
  seconds = 0;
  latch: Latch | null = null;
  watch: Watch | null = null;
  constructor(readonly steps: Script) {}
}

interface LiveCue {
  watch: Watch;
  cue: Cue;
}

interface TagBook {
  spawned: number;
  left: number;
}

interface Save {
  index: number;
  doors: Map<string, number>;
  objectives: ObjectiveState[];
  /** Tags already dealt with. They stay dealt with. Anything still alive at the save comes back through `ensure`. */
  gone: Map<string, number>;
}

interface Spoken {
  line: Line;
  latch: Latch | null;
  /** Mission seconds when it was asked for, and how long after that it may still start. */
  asked: number;
  within: number;
  /** Signals that supersede this line if they fire before it goes on air. */
  unless: readonly string[];
  /** Whether what it talks of is there now. Null for a line about nothing in the scene. */
  about: Watch | null;
  /** Squads it talks of. It waits for the first of them to be on the field: a man still on his way in is not there to be pointed at. */
  tags: readonly string[];
}

function tagsOf(subject: Subject | undefined): readonly string[] {
  return typeof subject === 'string' ? [subject] : Array.isArray(subject) ? subject as readonly string[] : [];
}

/** Tags that are in the fight now: put there, and somebody left. */
function present(facts: WatchFacts, subject: Subject): Watch {
  const tags = tagsOf(subject);
  if (tags.length === 0) return arm(subject as Exclude<Subject, string | readonly string[]>, facts);
  return { test: () => tags.some(tag => facts.left(tag) > 0), close: noop };
}

const HINT_SECONDS = 7;
const noop = (): void => {};

export class MissionRunner implements WatchFacts {
  state: RunnerState = 'idle';
  /** Seconds of mission time, across restarts. */
  elapsed = 0;
  deaths = 0;
  readonly feet = { x: 0, y: 0, z: 0 };

  private index = -1;
  private readonly scripts: ScriptRun[] = [];
  private readonly cues: LiveCue[] = [];
  private until: Watch | null = null;
  private readonly live = new Set<Watch>();
  private readonly tags = new Map<string, TagBook>();
  private readonly doors = new Map<string, number>();
  private objectiveList: ObjectiveState[] = [];
  private readonly heard = new Set<string>();
  /** Signals fired in the current attempt (cleared on start/redeploy) for sidestepping superseded radio chatter. */
  private readonly seenSignals = new Set<string>();
  /** Signals fired during the currently open beat (cleared on beat close) so synchronous start-step signals never race a later `until`. */
  private readonly beatSignals = new Set<string>();
  /** Taken from racks, kept through every restart, so a gun found off the path is not lost to a checkpoint that never promised it. */
  private readonly taken = new Set<WeaponId>();
  /** Mods carried on racks already taken, kept alongside `taken` across checkpoint restarts. */
  private readonly takenMods = new Set<ModId>();
  private readonly lines = new Map<string, Line>();
  /** Lines waiting their turn, and the one being said. */
  private readonly radio: Spoken[] = [];
  private onAir: Spoken | null = null;
  /** Bumped by a hush, so a line that was cut off cannot finish anything. */
  private radioEpoch = 0;
  /** The mission is over but for the radio. */
  private finishing = false;
  private save: Save | null = null;
  private redeploys = 0;
  /** Seconds since anything moved on, and the objective the player has been reminded of. */
  private idleFor = 0;
  private nudged = '';
  /** Where to go once the frame's scripts have finished. A step cannot pull its own beat out from under the loop running it. */
  private pending: number | 'finish' | null = null;

  constructor(readonly mission: Mission, readonly host: MissionHost) {
    for (const line of mission.lines) this.lines.set(line.id, line);
  }

  get beat(): Beat | null {
    return this.mission.beats[this.index] ?? null;
  }

  get objectives(): readonly ObjectiveState[] {
    return this.objectiveList;
  }

  // ---------------------------------------------------------------------------------------------
  // What triggers read
  // ---------------------------------------------------------------------------------------------

  zone(id: string): Zone {
    const zone = this.mission.zones[id];
    if (!zone) throw new Error(`mission ${this.mission.id}: no zone ${id}`);
    return zone;
  }

  spawned(tag: string): number {
    return this.tags.get(tag)?.spawned ?? 0;
  }

  left(tag: string): number {
    return this.tags.get(tag)?.left ?? 0;
  }

  join(watch: Watch): void {
    this.live.add(watch);
  }

  leave(watch: Watch): void {
    this.live.delete(watch);
  }

  heardSignal(name: string): boolean {
    return this.beatSignals.has(name);
  }

  // ---------------------------------------------------------------------------------------------
  // Driving it
  // ---------------------------------------------------------------------------------------------

  /** From the top, or from a beat as if the mission had got there, which is how `?beat=` tests one fight. */
  start(beatId?: string): void {
    const { mission } = this;
    this.closeBeat();
    this.index = -1;
    this.tags.clear();
    this.heard.clear();
    this.seenSignals.clear();
    this.taken.clear();
    this.takenMods.clear();
    this.hush();
    this.objectiveList = [];
    this.elapsed = 0;
    this.deaths = 0;
    this.redeploys = 0;
    this.save = null;
    const index = beatId === undefined ? 0 : mission.beats.findIndex(b => b.id === beatId);
    if (index < 0) throw new Error(`mission ${mission.id}: no beat ${beatId}`);
    this.state = 'running';
    this.doors.clear();
    for (const id in mission.doors) this.setDoor(id, this.doorAt(id, index), 0, noop);
    this.host.objectives(this.objectiveList);
    this.deploy(index);
    this.pending = index;
    this.flush();
  }

  /** The player is dead. Everything waits for `redeploy`. */
  down(): void {
    if (this.state !== 'running') return;
    this.state = 'down';
    this.deaths++;
    this.hush();
  }

  /** The run has been rebuilt: back to the last checkpoint. */
  redeploy(): void {
    if (this.state !== 'down' || !this.save) return;
    const { save, mission } = this;
    this.closeBeat();
    this.tags.clear();
    this.seenSignals.clear();
    for (const [tag, spawned] of save.gone) this.tags.set(tag, { spawned, left: 0 });
    this.state = 'running';
    this.doors.clear();
    for (const [id, open] of save.doors) this.setDoor(id, open, 0, noop);
    this.objectiveList = save.objectives.map(o => ({ ...o }));
    this.host.objectives(this.objectiveList);
    this.deploy(save.index);
    this.pending = save.index;
    this.flush();
    const lines = mission.beats[save.index]!.redeployLines ?? mission.redeployLines;
    if (lines.length > 0) this.say(lines[this.redeploys++ % lines.length]!, true, null);
  }

  update(dt: number): void {
    if (this.state !== 'running') return;
    this.elapsed += dt;
    if (this.finishing) {
      if (!this.busy) this.win();
      return;
    }
    this.host.playerAt(this.feet);
    this.yieldAir();
    this.remind(dt);
    for (let i = 0; i < this.scripts.length; i++) {
      const run = this.scripts[i]!;
      this.tick(run, dt);
      if (this.pending !== null) break;
    }
    if (this.pending === null) {
      for (let i = this.scripts.length - 1; i >= 0; i--) if (this.finished(this.scripts[i]!)) this.scripts.splice(i, 1);
      for (let i = 0; i < this.cues.length && this.pending === null;) {
        const cue = this.cues[i]!;
        if (!cue.watch.test(dt)) {
          i++;
          continue;
        }
        cue.watch.close();
        if (cue.cue.repeat) cue.watch = arm(cue.cue.when, this, true);
        else this.cues.splice(i, 1);
        this.begin(cue.cue.run);
        if (cue.cue.repeat) i++;
      }
    }
    if (this.pending === null && this.until?.test(dt)) this.pending = this.index + 1;
    this.flush();
  }

  /** A body under a tag has left the fight: `killed` is false for one who gave up or got away. */
  unitGone(tag: string, killed: boolean, source: string): void {
    const book = this.tags.get(tag);
    if (book && book.left > 0) book.left--;
    if (killed) this.noteKill(tag, source);
  }

  /** Any kill, tagged or not. `unitGone` calls this itself for tagged bodies. */
  noteKill(tag: string | null, source: string): void {
    this.idleFor = 0;
    for (const watch of this.live) watch.kill?.(tag, source);
  }

  signal(name: string): void {
    this.seenSignals.add(name);
    this.beatSignals.add(name);
    this.pruneSupersededRadio(name);
    for (const watch of this.live) watch.signal?.(name);
  }

  /**
   * A line a set piece asks for, off its own clock and not a step's. It goes through the one queue every other line does, so two voices
   * never talk over each other. Said every time it is asked for: a scene played again after a death is not silent.
   */
  voice(id: string, now = false): void {
    if (this.state !== 'down') this.say(id, true, null, now);
  }

  /** One read of everything, for bots and the lab. */
  describe(): Record<string, unknown> {
    return {
      mission: this.mission.id,
      state: this.state,
      beat: this.beat?.id ?? null,
      elapsed: Math.round(this.elapsed),
      deaths: this.deaths,
      saved: this.save ? this.mission.beats[this.save.index]?.id : null,
      radio: this.onAir?.line.id ?? null,
      waiting: this.radio.map(s => s.line.id),
      objectives: this.objectiveList.map(o => `${o.done ? '[x]' : '[ ]'} ${o.text}`),
      tags: Object.fromEntries([...this.tags].map(([tag, b]) => [tag, `${b.left}/${b.spawned}`])),
      doors: Object.fromEntries(this.doors),
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Beats
  // ---------------------------------------------------------------------------------------------

  private flush(): void {
    // A beat can leave as it opens, so this loops. Mission data with a cycle in it would hang here: `validateMission` rejects that.
    while (this.pending !== null) {
      const to = this.pending;
      this.pending = null;
      if (to === 'finish' || to >= this.mission.beats.length) {
        this.closeBeat();
        // The complete screen would stop the last line mid-word, so the mission waits for it.
        if (this.busy) this.finishing = true;
        else this.win();
        return;
      }
      this.open(to);
    }
  }

  private win(): void {
    this.finishing = false;
    this.state = 'won';
    this.host.finished();
  }

  private closeBeat(): void {
    this.finishing = false;
    this.beatSignals.clear();
    for (const run of this.scripts) run.watch?.close();
    this.scripts.length = 0;
    for (const cue of this.cues) cue.watch.close();
    this.cues.length = 0;
    this.until?.close();
    this.until = null;
  }

  private open(index: number): void {
    this.closeBeat();
    const beat = this.mission.beats[index]!;
    // Decide before hush discards the speaker. A checkpoint retry isn't another crossing.
    const cut = beat.cutRadio;
    const opening = typeof cut === 'object' && this.index !== index
      ? this.reply(cut.replies) ?? cut.otherwise : undefined;
    if (this.index >= 0 && this.index !== index) {
      if (cut) this.hush();
      else this.flushStaleRadio();
    }
    this.index = index;
    if (beat.checkpoint || !this.save) {
      // Opening again after a restart saves nothing new, and neither does a mission's first row.
      if (beat.checkpoint && this.save && this.save.index !== index) this.host.saved(beat);
      this.saveHere(index);
    }
    for (const cue of beat.cues ?? []) this.cues.push({ watch: arm(cue.when, this), cue });
    this.until = beat.until ? arm(beat.until, this) : null;
    if (opening) this.say(opening, false, null);
    if (beat.start) this.begin(beat.start);
  }

  private saveHere(index: number): void {
    const gone = new Map<string, number>();
    for (const [tag, book] of this.tags) if (book.left === 0) gone.set(tag, book.spawned);
    this.save = { index, doors: new Map(this.doors), objectives: this.objectiveList.map(o => ({ ...o })), gone };
  }

  /** The last checkpoint at or before this beat, or the mission's opening kit before the first one, plus anything found on the way. */
  private deploy(index: number): void {
    const { beats, marks, loadout } = this.mission;
    let at: Mark | null = null;
    let kit = loadout;
    for (let i = index; i >= 0; i--) {
      const c = beats[i]!.checkpoint;
      if (!c) continue;
      at = marks[c.at] ?? null;
      kit = c.loadout;
      break;
    }
    const weapons = [...kit.weapons];
    for (const w of this.taken) if (!weapons.includes(w)) weapons.push(w);
    const baseMods = kit.mods ?? loadout.mods;
    const mods = this.takenMods.size > 0
      ? [...(baseMods ?? []), ...[...this.takenMods].filter(m => !baseMods?.includes(m))]
      : baseMods;
    const exclusiveMods = kit.exclusiveMods ?? loadout.exclusiveMods;
    const chip = kit.chip ?? loadout.chip;
    const deployed: Loadout = { weapons, grenades: kit.grenades };
    if (mods !== undefined) deployed.mods = mods;
    if (exclusiveMods !== undefined) deployed.exclusiveMods = exclusiveMods;
    if (chip !== undefined) deployed.chip = chip;
    this.host.deploy(at, deployed);
  }

  /** What a door would be doing by this beat, from every step that came before. */
  private doorAt(id: string, index: number): number {
    let open = this.mission.doors[id]!.start;
    const read = (steps: Script | undefined): void => {
      for (const s of steps ?? []) if (s.do === 'door' && s.door === id) open = s.open;
    };
    for (let i = 0; i < index; i++) {
      const beat = this.mission.beats[i]!;
      read(beat.start);
      for (const cue of beat.cues ?? []) read(cue.run);
    }
    return open;
  }

  // ---------------------------------------------------------------------------------------------
  // Scripts
  // ---------------------------------------------------------------------------------------------

  private begin(steps: Script): void {
    const run = new ScriptRun(steps);
    this.scripts.push(run);
    this.tick(run, 0);
  }

  private idle(run: ScriptRun): boolean {
    return run.seconds <= 0 && run.latch === null && run.watch === null;
  }

  private finished(run: ScriptRun): boolean {
    return run.pc >= run.steps.length && this.idle(run);
  }

  private tick(run: ScriptRun, dt: number): void {
    if (run.seconds > 0) {
      run.seconds -= dt;
      if (run.seconds > 0) return;
    }
    if (run.latch) {
      if (!run.latch.open) return;
      run.latch = null;
    }
    if (run.watch) {
      if (!run.watch.test(dt)) return;
      run.watch.close();
      run.watch = null;
    }
    while (run.pc < run.steps.length && this.idle(run) && this.pending === null) this.perform(run.steps[run.pc++]!, run);
  }

  private mark(id: string): Mark {
    const mark = this.mission.marks[id];
    if (!mark) throw new Error(`mission ${this.mission.id}: no mark ${id}`);
    return mark;
  }

  private route(id: string | undefined): Mark[] {
    if (id === undefined) return [];
    const route = this.mission.routes[id];
    if (!route) throw new Error(`mission ${this.mission.id}: no route ${id}`);
    return route.map(m => this.mark(m));
  }

  private book(tag: string, bodies: number): void {
    const book = this.tags.get(tag);
    if (book) {
      book.spawned += bodies;
      book.left += bodies;
    } else this.tags.set(tag, { spawned: bodies, left: bodies });
  }

  private hold(run: ScriptRun): Latch {
    return (run.latch = new Latch());
  }

  private perform(step: Step, run: ScriptRun): void {
    const { host } = this;
    switch (step.do) {
      case 'say': {
        const reply = typeof step.now === 'object' ? this.reply(step.now) : undefined;
        this.say(reply ?? step.line, step.again === true, step.wait ? this.hold(run) : null, !!step.now, step.within, step.unless, step.about);
        return;
      }
      case 'objective':
        this.objectiveList = this.objectiveList.filter(o => o.id !== step.id);
        this.objectiveList.push({ id: step.id, text: step.text, at: step.at ? this.mark(step.at) : null, done: false });
        this.idleFor = 0;
        host.objectives(this.objectiveList);
        return;
      case 'done':
        for (const o of this.objectiveList) if (o.id === step.id) o.done = true;
        host.objectives(this.objectiveList);
        this.objectiveList = this.objectiveList.filter(o => !o.done);
        return;
      case 'hint':
        host.hint(step.text, step.seconds ?? HINT_SECONDS);
        return;
      case 'banner':
        host.banner(step.text, step.sub);
        return;
      case 'door': {
        const def = this.mission.doors[step.door];
        if (!def) throw new Error(`mission ${this.mission.id}: no door ${step.door}`);
        const was = this.doors.get(step.door) ?? def.start;
        const seconds = step.seconds ?? def.seconds * Math.abs(step.open - was);
        const latch = step.wait ? this.hold(run) : null;
        this.setDoor(step.door, step.open, seconds, () => {
          if (latch) latch.open = true;
        });
        return;
      }
      case 'squad': {
        if (step.ensure && this.spawned(step.tag) > 0) return;
        // A sniper is never alone: whoever wrote the squad need not think of his Spotter.
        const men = withSpotters(step.men);
        this.book(step.tag, men.length);
        host.squad(men === step.men ? step : { ...step, men }, this.mark(step.at));
        return;
      }
      case 'release':
        host.release(step.tag);
        return;
      case 'sweep':
        host.sweep(step.tag, step.unseen);
        return;
      case 'drill':
        if (host.drill(step.tag, step.drill) && step.line) this.say(step.line, false, null, false, step.within);
        return;
      case 'place':
        host.place(this.mark(step.at));
        return;
      case 'vehicle':
        if (step.ensure && this.spawned(step.tag) > 0) return;
        if (!step.state) {
          this.book(step.tag, 1);
          if (step.crew && step.crew.length > 0) this.book(step.crewTag ?? step.tag, step.crew.length);
        }
        host.vehicle(step, this.mark(step.at), this.route(step.route));
        return;
      case 'boss':
        this.book(step.tag, 1);
        host.boss(step.tag, this.mark(step.at));
        return;
      case 'give':
        host.give(step.weapon);
        return;
      case 'grenades':
        host.grenades(step.count);
        return;
      case 'rack': {
        const { weapon, mods, label, hidden } = step;
        if (step.ifMissing && host.rounds(weapon) !== Infinity) return;
        const took = (): void => {
          this.taken.add(weapon);
          if (mods) for (const m of mods) this.takenMods.add(m);
          this.signal(`took:${weapon}`);
        };
        if (this.taken.has(weapon)) took();
        else host.rack(weapon, this.mark(step.at), took, mods, label, hidden);
        return;
      }
      case 'drop':
        host.drop(step.item, this.mark(step.at));
        return;
      case 'wait':
        run.seconds = step.seconds;
        return;
      case 'until':
        run.watch = arm(step.when, this);
        return;
      case 'signal':
        this.signal(step.name);
        return;
      case 'cutscene': {
        const scene = this.mission.cutscenes[step.id];
        if (!scene) throw new Error(`mission ${this.mission.id}: no cutscene ${step.id}`);
        const latch = this.hold(run);
        host.cutscene(step.id, scene, skipped => {
          if (skipped) this.hush();
          latch.open = true;
        });
        return;
      }
      case 'ride': {
        const latch = this.hold(run);
        host.ride(step.seat, this.route(step.route), () => {
          latch.open = true;
        }, step.circle === true);
        return;
      }
      case 'sortie': {
        const latch = this.hold(run);
        host.sortie(this.mark(step.over), () => {
          latch.open = true;
        });
        return;
      }
      case 'frame': {
        const latch = this.hold(run);
        host.frame(step.act, this.mark(step.at), () => {
          latch.open = true;
        });
        return;
      }
      case 'roster':
        host.roster(step.men, step.at === undefined ? null : this.mark(step.at));
        return;
      case 'callins':
        host.callins(step.held);
        return;
      case 'battle':
        if (step.ensure && this.spawned(step.id) > 0) return;
        this.book(step.id, step.militia.length);
        host.battle(step, this.mark(step.at), this.mark(step.from));
        return;
      case 'stop':
        host.stop(step.battle);
        return;
      case 'adapt':
        host.adapt();
        return;
      case 'field':
        host.field(step.answer);
        return;
      case 'threat':
        host.threat(step.level, step.grade);
        return;
      case 'music':
        host.music(step.state);
        return;
      case 'call':
        host.call(step.name, step.arg);
        return;
      case 'goto': {
        const to = this.mission.beats.findIndex(b => b.id === step.beat);
        if (to < 0) throw new Error(`mission ${this.mission.id}: no beat ${step.beat}`);
        this.pending = to;
        return;
      }
      case 'finish':
        this.pending = 'finish';
        return;
    }
  }

  private setDoor(id: string, open: number, seconds: number, done: () => void): void {
    this.doors.set(id, open);
    this.host.door(id, this.mission.doors[id]!, open, seconds, done);
  }

  // ---------------------------------------------------------------------------------------------
  // Radio
  // ---------------------------------------------------------------------------------------------

  /** Nothing is being said and nothing is waiting to be. */
  get quiet(): boolean {
    return !this.busy;
  }

  private get busy(): boolean {
    return this.onAir !== null || this.radio.length > 0;
  }

  private reply(replies: RadioReplies): string | undefined {
    if (!this.onAir || this.host.isSpeaking?.() === false) return;
    const id = this.onAir.line.id;
    return Object.hasOwn(replies, id) ? replies[id] : undefined;
  }

  private say(
    id: string,
    again: boolean,
    latch: Latch | null,
    now = false,
    within = Infinity,
    unless?: string | readonly string[],
    about?: Subject,
  ): void {
    const line = this.lines.get(id);
    if (!line) throw new Error(`mission ${this.mission.id}: no line ${id}`);
    const skipSignals = unless === undefined ? [] : (typeof unless === 'string' ? [unless] : unless);
    if (skipSignals.some(sig => this.seenSignals.has(sig))) {
      if (latch) latch.open = true;
      return;
    }
    if (!again && (this.heard.has(id) || this.radio.some(s => s.line.id === id))) {
      if (latch) latch.open = true;
      return;
    }
    const watch = about === undefined ? null : present(this, about);
    // An order that cuts the radio off has to be true itself.
    if (now && watch && !watch.test(0)) {
      watch.close();
      if (latch) latch.open = true;
      return;
    }
    if (now) this.hush();
    this.radio.push({ line, latch, asked: this.elapsed, within, unless: skipSignals, about: watch, tags: tagsOf(about) });
    this.nextLine();
  }

  private isSuperseded(spoken: Spoken): boolean {
    if (this.elapsed - spoken.asked > spoken.within) return true;
    for (let i = 0; i < spoken.unless.length; i++) {
      if (this.seenSignals.has(spoken.unless[i]!)) return true;
    }
    return spoken.about !== null && !spoken.about.test(0);
  }

  private arrived(spoken: Spoken): boolean {
    return spoken.tags.length === 0 || spoken.tags.some(tag => this.left(tag) > 0 && this.host.arrived(tag));
  }

  /** Lets go of a line that is not going to be said. */
  private drop(spoken: Spoken): void {
    spoken.about?.close();
    if (spoken.latch) spoken.latch.open = true;
  }

  /** What the line on the air talks of is over, and one that is still true is waiting: it has the radio now. */
  private yieldAir(): void {
    const { onAir } = this;
    if (!onAir) return this.nextLine();
    if (!onAir.about || onAir.about.test(0) || !this.radio.some(s => !this.isSuperseded(s) && this.arrived(s))) return;
    this.radioEpoch++;
    this.onAir = null;
    this.host.hush();
    this.drop(onAir);
    this.nextLine();
  }

  /** One quiet reminder of where to go, for a player who has stopped. Never twice for one objective. */
  private remind(dt: number): void {
    const { nudge } = this.mission;
    if (nudge === undefined || (this.idleFor += dt) < nudge) return;
    this.idleFor = 0;
    const next = this.objectiveList.find(o => !o.done);
    if (!next || next.text === this.nudged) return;
    this.nudged = next.text;
    this.host.hint(next.text, HINT_SECONDS);
  }

  /** Drops any queued radio line whose `unless` condition just fired (e.g. wave already cleared). */
  private pruneSupersededRadio(signalName: string): void {
    if (this.radio.length === 0) return;
    let write = 0;
    for (let i = 0; i < this.radio.length; i++) {
      const spoken = this.radio[i]!;
      if (spoken.unless.includes(signalName)) {
        this.drop(spoken);
      } else {
        this.radio[write++] = spoken;
      }
    }
    this.radio.length = write;
  }

  private nextLine(): void {
    if (this.onAir) return;
    let at = 0;
    for (let next = this.radio[at]; next && (this.isSuperseded(next) || !this.arrived(next)); next = this.radio[at]) {
      // A reaction that has waited past its moment or whose target was already cleared is dropped, not said late.
      if (this.isSuperseded(next)) this.drop(this.radio.splice(at, 1)[0]!);
      else at++;
    }
    const spoken = this.radio[at];
    if (!spoken) return;
    this.radio.splice(at, 1);
    this.onAir = spoken;
    this.heard.add(spoken.line.id);
    const epoch = this.radioEpoch;
    this.host.speak(spoken.line, () => {
      if (epoch !== this.radioEpoch) return;
      this.onAir = null;
      this.drop(spoken);
      this.nextLine();
    });
  }

  /** Drops stale unplayed lines queued earlier in a previous beat without interrupting the active speaker or same-tick handoff lines. */
  private flushStaleRadio(): void {
    const STALE_BEAT_QUEUE_SECONDS = 0.45;
    let write = 0;
    for (let i = 0; i < this.radio.length; i++) {
      const spoken = this.radio[i]!;
      if (this.elapsed - spoken.asked >= STALE_BEAT_QUEUE_SECONDS || this.isSuperseded(spoken)) {
        this.drop(spoken);
      } else {
        this.radio[write++] = spoken;
      }
    }
    this.radio.length = write;
  }

  /** Stops the radio, as a death or a skipped film does, or a run thrown away. Nothing that was waiting on a line is left waiting. */
  hush(): void {
    this.radioEpoch++;
    if (this.onAir) this.drop(this.onAir);
    this.onAir = null;
    for (const spoken of this.radio) this.drop(spoken);
    this.radio.length = 0;
    this.host.hush();
  }
}
