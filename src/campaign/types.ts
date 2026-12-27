/**
 * What a mission is made of. All of it is plain data: no three.js, no DOM, nothing that needs a running game, so a mission can be
 * read, checked and played by a test. docs/campaign/MISSION.md is the plan these rows carry out.
 *
 * Coordinates are the map's: x east, y up, z south. A yaw of 0 looks north, along -z, as `player.teleport` takes it.
 */
import type { AllyType } from '../allies/data';
import type { LegacyChipId } from '../contracts/chips';
import type { GameEvents, MusicState, WorldMaterialName } from '../core/contracts';
import type { CallInId, EnemyId, ModId, PickupKind, WeaponId } from '../core/gameplay';
import type { AdaptationId } from '../enemies/commander/adaptations';
import type { Line } from '../enemies/commander/lines';
import type { ActionId } from '../enemies/outpost/planner';
import type { Rank } from '../enemies/outpost/rank';

export type Vec3 = readonly [x: number, y: number, z: number];

export interface Mark {
  at: Vec3;
  yaw?: number;
  /** On a route: seconds to hover or wait here. */
  hold?: number;
  /** Fixed flight time into this mark, in seconds. */
  travel?: number;
  /** On a ride: the aircraft takes a hit here, and flies the rest of the way on fire. */
  hit?: boolean;
  /**
   * Other places the same squad may arrive. As its first man comes on, the squad takes the first of `at` and these that no player can see
   * into and none is near; failing all of them, `at`. For a mark that is hidden from the way in and not from everywhere.
   */
  or?: readonly Vec3[];
}

/** A box the player can be in. */
export interface Zone {
  min: Vec3;
  max: Vec3;
}

export type DoorKind = 'shutter' | 'slide' | 'split';

/** Something that shuts. `open` is always a share: 1 is fully open, 0 shut, and anything between is a leaf stopped part way. */
export interface DoorDef {
  /** Middle of the opening, on the floor. */
  at: Vec3;
  /** Direction of travel through it, in radians. */
  yaw: number;
  width: number;
  height: number;
  /** A shutter drops from the lintel, a slide runs sideways, a split parts in the middle. */
  kind: DoorKind;
  /** Seconds from fully open to fully shut, unless a step says otherwise. */
  seconds: number;
  /** How open it stands when the mission starts. */
  start: number;
  /** What the leaf is made of. Hazard paint unless it says otherwise. */
  look?: WorldMaterialName;
  /**
   * Shuts behind the player for good: it waits, and rises again, while they are back on the side they came from, and calls in any of
   * their squad left on a post. A door meant to be slipped under as it shuts (the Outpost's blast door) must not have this.
   */
  seals?: boolean;
}

/** How a squad behaves when it arrives. Everyone drops what they were told the moment they are shot at. */
export type SquadOrders =
  /** Goes to find the player. */
  | 'hunt'
  /** Stays on its mark until `release`, or until it is shot at or the player gets close. */
  | 'hold'
  /** A held breath: holds through being seen and walked past, and only a bullet or a man at arm's length breaks it before `release`. */
  | 'ambush';

export type VehicleKind = 'humvee' | 'truck' | 'tank' | 'chopper' | 'transport' | 'doorGunner';

export type FrameAct = 'kneel' | 'board' | 'eject';

/** Everything a mission must have on the player at a checkpoint, however they got there, so a restart can never strand them without the gun the next fight needs. */
export interface Loadout {
  /** In hand order. The first is drawn. */
  weapons: readonly WeaponId[];
  grenades: number;
  /** Mods granted and fitted on deploy. */
  mods?: readonly ModId[];
  /** When true, clear default ISSUED mods before fitting `mods`. */
  exclusiveMods?: boolean;
  /** Brain chip fitted and selected on deploy (e.g. 'thermal'). */
  chip?: LegacyChipId;
}

export interface Checkpoint {
  /** A mark. */
  at: string;
  loadout: Loadout;
}

/** One camera move. The camera eases from the first pair to the second over `seconds`, and cuts to the next shot unless it fades. */
export interface Shot {
  from: Vec3;
  /** Optional control point for a moving camera that carries speed through a cut. */
  via?: Vec3;
  to: Vec3;
  lookFrom: Vec3;
  lookTo: Vec3;
  seconds: number;
  /** Staged action on the Outpost set, driven by this shot's clock. */
  outpost?: 'inbound' | 'scramble' | 'point' | 'boarding' | 'crash' | 'leaving';
  /** Vertical field of view. A long lens flattens a compound; a wide one sells a drop. */
  fov?: number;
  /** Share of a nearby shake the camera takes. Default 0.4: a film is steadier than a man on his feet. */
  shake?: number;
  /** Stays on the end of this shot until the line on the air is over, however long its recording is. */
  untilSpoken?: boolean;
  /** Seconds up from black at the start of the shot, and down to it at the end. */
  fadeIn?: number;
  fadeOut?: number;
  /** Words on the film, low on the left: a place, a form number. */
  caption?: string;
}

export interface Cutscene {
  shots: readonly Shot[];
  /** Track live action (e.g. a falling aircraft) on simulation time. */
  simulationTime?: boolean;
  /** Somebody to look at, standing here for as long as the film runs. */
  figure?: Mark;
  /** The picture stays down when it ends, for a film the mission does not come back from. */
  endsBlack?: boolean;
}

// -------------------------------------------------------------------------------------------------
// Triggers: what the mission is waiting for. Every clock and count starts when the trigger is armed.
// -------------------------------------------------------------------------------------------------

export type Trigger =
  /** The player is in this zone, or with `outside`, is not. */
  | { zone: string; outside?: boolean }
  /** Seconds of mission time. */
  | { after: number }
  /** Kills by anyone. `tag` narrows to men and vehicles spawned under it, `by` to damage sources starting with this. */
  | { kills: number; tag?: string; by?: string }
  /** Everything spawned under this tag is gone: dead, fled or given up, with nobody still on their way in. */
  | { cleared: string | readonly string[] }
  /** At most this many left under the tag, with something spawned. */
  | { left: number; tag: string }
  /** The tag's first living body has this share of its health or less. For bosses. */
  | { below: number; tag: string }
  /** True until the trigger inside has come true once: for a fallback that must not fire after the thing it stands in for. */
  | { not: Trigger }
  /** A signal: from a `signal` step, or `campaign.signal(name)` from any system. */
  | { signal: string }
  /** A game event. `where` compares fields of the payload. */
  | { event: keyof GameEvents; where?: Readonly<Record<string, string | number | boolean>> }
  /** The player owns this weapon and has fewer than this many rounds for it. What stops an armour fight running out of rockets. */
  | { ammo: WeaponId; under: number }
  | { all: readonly Trigger[] }
  | { any: readonly Trigger[] };

/** What a spoken line is about: squad tags, any of them still in the fight, or a trigger that has to hold (a zone, most often). */
export type Subject = string | readonly string[] | Trigger;

// -------------------------------------------------------------------------------------------------
// Steps: what the mission does. A script runs its steps in order, and only a waiting step holds it up.
// -------------------------------------------------------------------------------------------------

/** Alternate lines keyed by the line actually being interrupted. Queued lines have not been heard yet. */
export type RadioReplies = Readonly<Record<string, string>>;

export type Step =
  /**
   * Queues a line on the radio, where lines are said one at a time, in turn. Heard once per mission, so a restart does not repeat a
   * speech, unless `again` is set. A line counts as heard once it starts: one still waiting when the player dies is said after the
   * restart. `wait` holds the script until it has been said.
   *
   * `now` is an order that cannot wait, given as a door shuts: the line on the radio is cut off, anything still waiting is dropped, and
   * this is said at once. A reply map in place of `true` can override the order's wording.
   * `within` drops the line unsaid if it has not started this many seconds after it was asked for, for a reaction
   * that would rather not be heard than be heard late. `unless` drops the line unsaid if any listed signal has already fired before it
   * goes on air (e.g. an enemy wave or target was already cleared while earlier radio lines were still playing).
   * `about` is what the line talks of, and is looked at as it would go on air: said only if that is there now, dropped if it is over or
   * has not turned up. A line on the air whose subject has gone gives way to the next one that is still true.
   */
  | { do: 'say'; line: string; wait?: boolean; again?: boolean; now?: boolean | RadioReplies; within?: number; unless?: string | readonly string[]; about?: Subject }
  /** Puts an objective on the HUD. `at` is a mark for a world marker. */
  | { do: 'objective'; id: string; text: string; at?: string }
  /** Ticks one off. */
  | { do: 'done'; id: string }
  /** A teaching prompt. `{jump}` and the like become the player's own key. Empty text clears it. */
  | { do: 'hint'; text: string; seconds?: number }
  | { do: 'banner'; text: string; sub?: string }
  /** `open` is a share of fully open. `wait` holds the script until it stops moving. */
  | { do: 'door'; door: string; open: number; seconds?: number; wait?: boolean }
  /** `light` men go without carrier or helmet, so a shaped charge's splash takes them as written: what the armour lesson needs behind the plate. */
  | { do: 'squad'; tag: string; men: readonly EnemyId[]; at: string; orders?: SquadOrders; ensure?: boolean; light?: boolean }
  /** Lets a holding squad go. */
  | { do: 'release'; tag: string }
  /** Takes everyone still on the map off it, or everyone under a tag, unseen and unscored: the fight has moved on and they cannot follow. */
  | { do: 'sweep'; tag?: string; unseen?: boolean }
  /**
   * What the Commander said he would do, done: his men under this tag are told to run the drill, and `line` is said only if one of their
   * squads really can. He must not be heard ordering something that does not then happen.
   */
  | { do: 'drill'; tag: string; drill: ActionId; line?: string; within?: number }
  /** Puts the player on a mark. For the rare player fast enough to get somewhere the story says they cannot be. */
  | { do: 'place'; at: string }
  /**
   * With `followGrade`, the road surface is the line between route marks, including the approach to the first ramp.
   * `route` is what it drives or flies. `crew` get out at the end of it, under `crewTag`, or the vehicle's tag if unset. `holds` is a
   * mark it stays on once there. On this and `squad`, `ensure` only spawns if the tag has nothing on the books, which is how a beat
   * says "these should be here by now" and still has them after a restart. `state` is scenery and goes on nobody's books: `parked` has
   * nobody in it, and `wrecked` is one that died before this beat, which a restart has to put back.
   */
  | { do: 'vehicle'; tag: string; kind: VehicleKind; at: string; route?: string; crew?: readonly EnemyId[]; crewTag?: string; followGrade?: boolean; holds?: string; ensure?: boolean; state?: 'parked' | 'wrecked' }
  /** The Commander, in person. */
  | { do: 'boss'; tag: string; at: string }
  /** Hands over a weapon on the spot. */
  | { do: 'give'; weapon: WeaponId }
  | { do: 'grenades'; count: number }
  /** A weapon lying on the map, to be walked over. Raises `took:<weapon>`. `optional` is off the path: no checkpoint has to promise it. `ifMissing` lays it only for a player without one. `hidden` suppresses the HUD beacon for secret caches. */
  | { do: 'rack'; weapon: WeaponId; at: string; optional?: boolean; ifMissing?: boolean; mods?: readonly ModId[]; label?: string; hidden?: boolean }
  | { do: 'drop'; item: PickupKind; at: string }
  | { do: 'wait'; seconds: number }
  | { do: 'until'; when: Trigger }
  | { do: 'signal'; name: string }
  /** Holds the script until the shots run out or the player skips. A skip clears the radio queue. */
  | { do: 'cutscene'; id: string }
  /**
   * Into a gunner's seat, holding the script until the player is back in their body. `route` is a flight path, and a ride raises
   * `ride:<mark>` as it reaches each one. `circle` flies the call-in's own circle over the fight first, until a `comeAbout` call (its
   * `arg` the launcher's mark), then the route from wherever it is: the leg into its `hit` mark raises `ride:lock` as the missile
   * locks on, `ride:launch` as it comes off the rail, and `ride:<hit mark>` as it lands.
   */
  | { do: 'ride'; seat: CallInId; route?: string; circle?: boolean }
  /**
   * The AC-130 circling the mark, flown by the player from the first second: no crew on the guns, nothing earned, its usual lease.
   * Holds the script until the lease runs out and the player is back in their body.
   */
  | { do: 'sortie'; over: string }
  /**
   * The Distraint Frame (docs/proposals/mission-2-plan.md, section 3). Holds the script until it is done. `kneel` stands one on the mark
   * with its hatch open, done once the player has climbed in. `board` puts the player straight into one on the mark, done at once: how
   * a beat in the Frame starts, so a restart gets a fresh one. `eject` throws the player out of it, done when they land on the mark.
   */
  | { do: 'frame'; act: FrameAct; at: string }
  /**
   * The player's own squad of Bailiffs, the ones E orders. The men still standing stay where they are, up to this many; anyone missing
   * joins at the mark, and anyone over is taken off unseen. A run rebuilt for a restart has nobody, so every checkpoint's beat says it.
   */
  | { do: 'roster'; men: readonly AllyType[]; at?: string }
  /** `held`: the sky is shut. A call-in key is refused, and what was earned is kept for when it opens. A restart opens it, so every checkpoint's beat says it. */
  | { do: 'callins'; held: boolean }
  /**
   * Another squad's fight, beside the player's: `bailiffs` posted at `at` facing `from`, and `militia` holding at `from` until the first
   * shot. The militia are booked under `id`, so `cleared` waits on the Bureau winning it. `ensure` as on `squad`.
   */
  | { do: 'battle'; id: string; bailiffs: readonly AllyType[]; at: string; militia: readonly EnemyId[]; from: string; ensure?: boolean }
  /** Ends a battle the fight has moved on from: both sides taken off unseen and unscored. */
  | { do: 'stop'; battle: string }
  /** The Commander answers the way the player has been fighting: the box between rounds, with the next answer fielded. */
  | { do: 'adapt' }
  /** One particular answer, for a fight built round it. */
  | { do: 'field'; answer: AdaptationId }
  /** How hard the humans hit, as the wave number they would have on the endless contract. `grade` fixes the rank of squads formed from here on. */
  | { do: 'threat'; level: number; grade?: Rank }
  | { do: 'music'; state: MusicState }
  /** Anything else: a system registers `name` with `campaign.provide({ call })`. */
  | { do: 'call'; name: string; arg?: string }
  | { do: 'goto'; beat: string }
  /** The mission is won, once the radio has finished what it is saying. */
  | { do: 'finish' };

export type Script = readonly Step[];

/** A reaction while its beat lasts. Fires once, or with `repeat` whenever its trigger comes true again. */
export interface Cue {
  when: Trigger;
  run: Script;
  repeat?: boolean;
}

export interface Beat {
  /** Cut the previous beat's speech and queue. Optionally open with a reply or the usual line if nothing matched. */
  cutRadio?: boolean | { replies: RadioReplies; otherwise?: string };
  id: string;
  title: string;
  /** Saves as the beat opens. A death comes back to the last one saved, with the beat played again from its top. */
  checkpoint?: Checkpoint;
  start?: Script;
  cues?: readonly Cue[];
  /** Ends the beat and opens the next row. Without one, only a `goto` or `finish` step leaves it. */
  until?: Trigger;
  /** Said after a restart here, in turn, in place of the mission's own: for a beat where some of those voices no longer fit. */
  redeployLines?: readonly string[];
}

/** Who calls out in a war (war.ts), and about what. */
export type CallSide = 'bureau' | 'militia';
export type CallKind = 'contact' | 'fire' | 'down' | 'up' | 'dead' | 'gun' | 'charge' | 'breach' | 'counter' | 'clear';

/** A call-out on the comms feed: text only, never spoken, with a stable id. `{place}` and `{label}` are filled, a capital slot capitalised. */
export interface Callout {
  id: string;
  side: CallSide;
  kind: CallKind;
  text: string;
}

export interface Mission {
  id: string;
  title: string;
  /** Beating it from the top opens what is shut until the campaign is beaten. */
  unlocks?: boolean;
  /** What the player holds at the start. */
  loadout: Loadout;
  zones: Readonly<Record<string, Zone>>;
  marks: Readonly<Record<string, Mark>>;
  /** Marks in order, for anything that drives or flies. */
  routes: Readonly<Record<string, readonly string[]>>;
  doors: Readonly<Record<string, DoorDef>>;
  cutscenes: Readonly<Record<string, Cutscene>>;
  lines: readonly Line[];
  /** Said after a restart, in turn. */
  redeployLines: readonly string[];
  /** Seconds with nothing killed and no new objective before the player is reminded, once, of the one they have. Unset: never. */
  nudge?: number;
  /** Metres. A hunting man whose place to turn up is nearer the player than this turns up clear of them, out of sight if he can. Unset: where the script says. */
  berth?: number;
  beats: readonly Beat[];
  /** At most this many corpses lie about (under the gore setting's cap): a war's dead are the draw budget's biggest share. */
  corpses?: number;
  /** The war's call-outs, both sides (war.ts). */
  calls?: readonly Callout[];
  /** Each battle's squad name on the feed and the word for where it is, by battle id. */
  fronts?: Readonly<Record<string, { name: string; place: string }>>;
  /** Stealth mission: skip automatic tag-wide squad release on a single `enemy:hit` so stealth AI handles local squad alerts. */
  stealth?: boolean;
  /** Defaults to true. Scripted rides and friendly seats are independent of enemy takeovers. */
  allowVehicleHijack?: boolean;
  /** Optional simultaneous hostile infantry cap for large-scale combined-arms assaults (defaults to Outpost MAX_HOSTILE). */
  maxHostile?: number;
}

// -------------------------------------------------------------------------------------------------
// The runner's view of the game. MissionRunner touches nothing else, which is how a test can play a mission.
// -------------------------------------------------------------------------------------------------

export interface ObjectiveState {
  id: string;
  text: string;
  at: Mark | null;
  done: boolean;
}

export type SquadOrder = Extract<Step, { do: 'squad' }>;
export type VehicleOrder = Extract<Step, { do: 'vehicle' }>;
export type BattleOrder = Extract<Step, { do: 'battle' }>;

/** Every body that counts under a tag has to end with one `unitGone`, or `cleared` waits for ever. */
export interface MissionHost {
  /** Writes the player's feet into `out`. */
  playerAt(out: { x: number; y: number; z: number }): void;
  /** Co-op: every living player's feet, for zones that any of them can enter (net/mission.ts). Unset alone. */
  crowd?(): readonly { x: number; y: number; z: number }[];
  /** Calls `fn` for each `name` until the returned function runs. */
  listen(name: keyof GameEvents, fn: (payload: unknown) => void): () => void;

  /** Starts `line` and calls `done` when it has been said and the breath after it taken. The next line may be spoken from inside `done`. */
  speak(line: Line, done: () => void): void;
  /** Excludes the quiet gap after a line and any extra reading time after the recording. */
  isSpeaking?(): boolean;
  /** Stops what is being said. */
  hush(): void;
  objectives(list: readonly ObjectiveState[]): void;
  hint(text: string, seconds: number): void;
  banner(text: string, sub?: string): void;

  /** `seconds` of 0 puts it there at once. Calls `done` when it has stopped. */
  door(id: string, def: DoorDef, open: number, seconds: number, done: () => void): void;
  /** Sends these men to the map. The runner has already counted them. */
  squad(order: SquadOrder, at: Mark): void;
  release(tag: string): void;
  /** Each body taken off still ends in `unitGone`. */
  /** `unseen`: each goes once no player could see him go, and is counted gone only then. */
  sweep(tag?: string, unseen?: boolean): void;
  /** True if a squad under the tag took the order. */
  drill(tag: string, drill: ActionId): boolean;
  place(at: Mark): void;
  /** One body for the vehicle's tag, plus one per man of crew under the crew's. */
  vehicle(order: VehicleOrder, at: Mark, route: readonly Mark[]): void;
  boss(tag: string, at: Mark): void;
  /** Share of health of the tag's first living body, or 1 when none has arrived. */
  health(tag: string): number;
  /** Somebody of this tag is on the field, and not still on his way in. */
  arrived(tag: string): boolean;
  /** Rounds left for a weapon the player owns. Infinity for one they do not, so nothing is short of a gun nobody has found. */
  rounds(weapon: WeaponId): number;

  give(weapon: WeaponId): void;
  grenades(count: number): void;
  rack(weapon: WeaponId, at: Mark, took: () => void, mods?: readonly ModId[], label?: string, hidden?: boolean): void;
  drop(item: PickupKind, at: Mark): void;
  /** `skipped` says the player pressed through it. */
  cutscene(id: string, scene: Cutscene, done: (skipped: boolean) => void): void;
  ride(seat: CallInId, route: readonly Mark[], done: () => void, circle?: boolean): void;
  sortie(over: Mark, done: () => void): void;
  frame(act: FrameAct, at: Mark, done: () => void): void;
  /** `at` null: anyone missing joins where the player stands. */
  roster(men: readonly AllyType[], at: Mark | null): void;
  callins(held: boolean): void;
  /** The militia are already counted under the battle's id, as a squad's men are. */
  battle(order: BattleOrder, at: Mark, from: Mark): void;
  /** Each militiaman taken off still ends in `unitGone`. */
  stop(battle: string): void;
  adapt(): void;
  field(answer: AdaptationId): void;
  threat(level: number, grade?: Rank): void;
  music(state: MusicState): void;
  call(name: string, arg: string | undefined): void;

  /** The mission opened here, at the start or after a restart: place the player and hand over the kit. */
  deploy(at: Mark | null, loadout: Loadout): void;
  /** A checkpoint has just been saved in the course of play. */
  saved(beat: Beat): void;
  /** The mission is won. */
  finished(): void;
}
