/** The dev/cheat panel: plain DOM on top of the game, in the HUD's colours. Every section folds in by default. */
import { DevFlags } from '../core/devflags';
import { EXEC_LAB } from '../enemies/outpost/executions';
import { EXEC_IDS, type ExecId } from '../enemies/outpost/executions/scene';
import { MISSIONS } from '../campaign/missions';
import type { VehicleKind } from '../campaign/types';
import { CONTRACTS, type ContractId } from '../contracts/data';
import { ON_RANGE, type ReactSwitch, type Recovery } from '../core/devflags';
import type { CallInId, EnemyId, ModId, PerkId, PowerupId, WeaponId } from '../core/gameplay';
import { ENEMIES } from '../enemies/data';
import { ADAPTATIONS, ELITE_ADAPTATIONS, ELITE_IDS, ELITE_TEAM_IDS, ELITE_TEAMS, ELITES, type EliteAdaptationId, type EliteId, type EliteTeamId } from '../enemies/outpost/elite/plan';
import { SURVIVAL_TESTS, type SurvivalTest } from '../enemies/outpost/elite/survivalLab';
import { ADAPTATIONS as ANSWERS, type AdaptationId } from '../enemies/commander/adaptations';
import { SPECIAL_IDS, VARIANT_SHEETS } from '../enemies/outpost/variants/plan';
import type { RankLook, VariantId } from '../characters/variants/looks';
import { ELITE_SPECIALISTS, ELITE_SPECIALTY_IDS, type EliteSpecialtyId } from '../enemies/outpost/elite/specialistPlan';
import { ADVISOR_TESTS, type AdvisorTest } from '../enemies/outpost/elite/adv/lab';
import { CALLIN_ORDER, CALLINS, EFFECTS, POWERUPS, implantLabel } from '../progression/data';
import { WEAPONS, WEAPON_ORDER } from '../weapons/data';
import { inPlay } from '../weapons/families';
import { MODS, MOD_ORDER } from '../weapons/mods';
import type { ModCheat } from './mods';
import { HARDWARE_ORDER, IMPLANTS, STREAK_ORDER, type ImplantId, type StreakTier } from '../progression/implants';
import type { ImplantCheat } from './implants';
import { CHIPS, CHIP_ORDER, CHIP_SLOTS, type ChipId } from '../contracts/chips';
import { byLabel, groupRuns, matchesFilter } from './order';
import { AlwaysOnTuning, PHYSICAL_BODY_COUNTS } from '../enemies/alwaysOn';
import { FLURRY_SPEED_MAX, FLURRY_SPEED_MIN, KNEE_FLURRY_BLINK_DIST_MAX, KNEE_FLURRY_BLINK_DIST_MIN } from '../weapons/melee/kneeFlurry';
import type { AiMode, LabSettings } from './settings';
import { setNextEmplacementKind } from './spawn';
import { LabTip, TIP_CSS } from './tip';
import { CHIP_FIT_TIP, COMBO_TIP, FIT_TIP, IMPLANT_FIT_TIP, MK_TIP, PHYSICAL_TIP, SPEED_TIP, callInTip, chipTip, vehicleTip, enemyTip, fixedTip, implantTip, missionBeatTip, modTip, perkTip, weaponTip } from './tips';

/** Body animation for moves, its camera part, first-person legs, and vaulting cover with no key. */
export type MoveSwitch = 'anim' | 'camera' | 'tumble' | 'legs' | 'autoVault';
const MOVE_SWITCHES: readonly (readonly [MoveSwitch, string])[] = [
  ['anim', 'Move animations'], ['camera', 'Camera roll and settle on moves'], ['tumble', 'Head goes right over in a landing roll'],
  ['legs', 'Your own legs on moves'], ['autoVault', 'Vault cover without a key, from a run'],
];

/** How a body on its feet gets over a hit, `DevFlags.recovery`. */
const RECOVERY_ROW: readonly (readonly [Recovery, string])[] = [['today', 'Today'], ['between', 'In-between'], ['old', 'Old self-balancing']];

const VEHICLE_ORDER: readonly VehicleKind[] = ['humvee', 'truck', 'tank', 'chopper'];
const DRIVEABLE_ORDER = ['jackal', 'quad', 'moto', 'viper', 'aegis', 'bastion', 'kestrel', 'valkyrie', 'harrier', 'warthog'] as const;

const ENEMY_LIST: readonly EnemyId[] = [
  'husk', 'trooper', 'gunner', 'brute', 'stalker', 'rocketeer', 'sniper', 'riot',
  'leaper', 'bomber', 'burner', 'warden', 'skitter', 'drone', 'juggernaut', 'titan',
  // Tallow zombies (the Crucible's since 2026-12-04). Never the Sump's bosses.
  'turned_bailiff', 'hound', 'spitter', 'bloater', 'lurker', 'howler', 'butcher',
];
const AI_MODES: readonly (readonly [AiMode, string])[] = [['off', 'AI off'], ['patrol', 'Walking'], ['on', 'AI on']];
const SPEEDS = [1, 0.5, 0.25, 0.1, 0.05] as const;
const PERKS = (Object.keys(EFFECTS) as (PerkId | PowerupId)[]).filter(id => !POWERUPS.includes(id as PowerupId));
/** Where the ladder pays out, so a tester can stand on any rung. */
const COMBOS = [5, 15, 20, 30, 50] as const;

// Every list of named things in alphabetical order of its buttons (order.ts). A weapon's button starts with its key, so they
// stay in key order with a family side by side; a mod sorts by gun and then by name, so one gun's mods sit together.
const ORDER = byLabel(ENEMY_LIST, id => ENEMIES[id].name);
const WEAPON_LIST = (): WeaponId[] => byLabel(WEAPON_ORDER.filter(inPlay), id => [String(WEAPONS[id].slot), WEAPONS[id].name]);
const MOD_LIST = byLabel(MOD_ORDER, id => [WEAPONS[MODS[id].weapon].name, MODS[id].weapon, MODS[id].name]);
const MOD_GROUPS = groupRuns(MOD_LIST, id => MODS[id].weapon);
const CALLIN_LIST = byLabel(CALLIN_ORDER, id => CALLINS[id].name);
const STREAK_LIST = byLabel(STREAK_ORDER, id => implantLabel(id));
const HARDWARE_LIST = byLabel(HARDWARE_ORDER, id => [IMPLANTS[id].offLabel ? '1' : '0', implantLabel(id)]);
const CHIP_LIST = byLabel(CHIP_ORDER, id => CHIPS[id].name);
const PERK_LIST = byLabel(PERKS, id => EFFECTS[id].label);
const POWERUP_LIST = byLabel(POWERUPS, id => EFFECTS[id].label);

const CSS = `
.lab-panel { position: fixed; top: 12px; right: 12px; bottom: 12px; width: 360px; box-sizing: border-box; overflow-y: auto;
  padding: 0 12px 12px; background: var(--plate-solid, #0b1118); color: var(--ink, #eef4f7); border: 1px solid #24303a;
  font: 12px/1.4 var(--mono, ui-monospace, Menlo, monospace); pointer-events: auto; z-index: 9000; display: none; }
.lab-panel.open { display: block; }
.lab-top { position: sticky; top: 0; z-index: 4; margin: 0 -12px 8px; padding: 12px 12px 8px;
  background: var(--plate-solid, #0b1118); border-bottom: 1px solid #1d2832; }
.lab-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 3px; }
.lab-panel h1 { margin: 0; font: 400 18px/1.1 var(--display, Impact, sans-serif); letter-spacing: 0.02em; }
.lab-fold-all { padding: 3px 8px; font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase;
  color: var(--steel, #9db0bd); flex: 0 0 auto; }
.lab-fold-all:disabled { opacity: 0.4; cursor: default; }
.lab-status { color: var(--steel, #9db0bd); font-size: 11px; min-height: 2.7em; white-space: pre-wrap; margin-bottom: 6px; }
.lab-search { position: relative; display: flex; align-items: center; }
.lab-search input { width: 100%; box-sizing: border-box; padding: 5px 24px 5px 8px; background: #101820; color: var(--ink, #eef4f7);
  border: 1px solid #253340; font: 11px/1.3 var(--mono, ui-monospace, Menlo, monospace); }
.lab-search input::placeholder { color: var(--dim, #5b6b77); }
.lab-search-clear { position: absolute; right: 2px; top: 50%; transform: translateY(-50%); width: 20px; height: 20px;
  padding: 0; background: transparent !important; border: none !important; color: var(--steel, #9db0bd); font-size: 14px; line-height: 1; }
.lab-search-clear:hover { color: var(--ink, #eef4f7); }
.lab-sec { margin: 4px 0; border: 1px solid #1e2a34; background: #0e151d; scroll-margin-top: 120px; }
.lab-sec[open] { border-color: #293a47; border-left: 2px solid var(--cold, #39e0ff); }
.lab-sec > summary, .lab-sub > summary { list-style: none; cursor: pointer; user-select: none;
  display: flex; align-items: center; gap: 6px; }
.lab-sec > summary::-webkit-details-marker, .lab-sub > summary::-webkit-details-marker { display: none; }
.lab-sec-head { padding: 7px 9px; font-size: 11px; font-weight: 600; letter-spacing: 0.05em; color: var(--steel, #9db0bd);
  background: #121b24; }
.lab-sec-head:hover { background: #17232f; color: var(--ink, #eef4f7); }
.lab-sec[open] > .lab-sec-head { background: #14212c; color: var(--ink, #eef4f7); border-bottom: 1px solid #1f2e3a; }
.lab-sec-body { padding: 7px 8px 8px; }
.lab-sub { margin: 4px 0; border: 1px solid #1b2630; background: #0b1118; scroll-margin-top: 120px; }
.lab-sub[open] { border-color: #263643; }
.lab-sub-head { padding: 5px 7px; font-size: 11px; font-weight: 600; color: var(--steel, #9db0bd); background: #111922; }
.lab-sub-head:hover { background: #16212c; color: var(--ink, #eef4f7); }
.lab-sub[open] > .lab-sub-head { color: var(--ink, #eef4f7); border-bottom: 1px solid #1c2833; }
.lab-sub.held > .lab-sub-head { border-left: 2px solid var(--cold, #39e0ff); }
.lab-sub-body { padding: 6px 6px 7px; }
.lab-chev { display: inline-block; width: 10px; text-align: center; font-size: 10px; color: var(--dim, #5b6b77);
  transition: transform 0.1s ease; flex: 0 0 auto; }
details[open] > summary > .lab-chev { transform: rotate(90deg); color: var(--cold, #39e0ff); }
.lab-sec-title, .lab-sub-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab-badge { font-size: 10px; font-weight: 400; color: var(--dim, #6b7d8a); flex: 0 0 auto; }
.lab-badge.lit { color: var(--cold, #39e0ff); }
.lab-pill { font-size: 9px; font-weight: 600; letter-spacing: 0.05em; padding: 1px 4px; flex: 0 0 auto;
  background: rgba(57, 224, 255, 0.14); color: var(--cold, #39e0ff); border: 1px solid rgba(57, 224, 255, 0.45); }
.lab-subhead { margin: 8px 0 4px; font-size: 10px; font-weight: 600; letter-spacing: 0.05em; color: var(--steel, #9db0bd);
  text-transform: uppercase; }
.lab-subhead:first-child { margin-top: 0; }
.lab-selected { font-size: 11px; color: var(--steel, #9db0bd); margin-bottom: 4px; }
.lab-selected b { color: var(--cold, #39e0ff); font-weight: 600; }
.lab-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; }
.lab-grid button { font-size: 10px; } /* JUGGERNAUT fits a quarter of the panel at 10px, not at 11 */
.lab-grid.cols3 { grid-template-columns: repeat(3, 1fr); }
.lab-grid.wide { grid-template-columns: repeat(2, 1fr); }
.lab-grid.wide button, .lab-grid.cols3 button { font-size: 11px; }
.lab-row { display: flex; gap: 3px; margin-top: 3px; }
.lab-row:first-child { margin-top: 0; }
.lab-row > * { flex: 1; min-width: 0; }
.lab-row > .lab-name { text-align: left; padding: 5px 7px; }
.lab-row > .lab-act { flex: 0 0 56px; }
.lab-row > .lab-mk { flex: 0 0 44px; }
.lab-panel button { padding: 5px 4px; background: #161f27; color: inherit; border: 1px solid #2b3945; font: inherit; cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lab-panel button:hover { background: #20303b; }
.lab-panel button:focus-visible, .lab-panel input:focus-visible, .lab-panel summary:focus-visible {
  outline: 1px solid var(--cold, #39e0ff); outline-offset: -1px; }
.lab-panel button.on { background: var(--cold, #39e0ff); border-color: var(--cold, #39e0ff); color: #06222b; }
.lab-panel button.owned:not(.on) { border-color: #3f586b; }
.lab-held-jump { width: 100%; margin-bottom: 5px; text-align: left; padding: 5px 8px !important;
  border-color: rgba(57, 224, 255, 0.45) !important; color: var(--cold, #39e0ff) !important; background: #10202b !important; }
.lab-held-jump:hover:not(:disabled) { background: #152b3a !important; }
.lab-held-jump:disabled { opacity: 0.45; cursor: default; border-color: #24303a !important; color: var(--steel, #9db0bd) !important; background: #121a22 !important; }
.lab-check { display: flex; align-items: center; gap: 7px; padding: 2px 0; cursor: pointer; font-size: 11px; }
.lab-check input { margin: 0; accent-color: var(--cold, #39e0ff); }
.lab-check select { margin-left: auto; background: #161f27; color: inherit; border: 1px solid #2b3945; font: inherit; padding: 2px 4px; }
.lab-slider { display: grid; grid-template-columns: 1fr auto; column-gap: 8px; margin-top: 6px; font-size: 11px; }
.lab-slider input { grid-column: 1 / -1; width: 100%; margin: 2px 0 0; accent-color: var(--cold, #39e0ff); }
.lab-filter-empty { padding: 12px 6px; text-align: center; color: var(--dim, #6b7d8a); font-size: 11px; }
.lab-filter-hidden { display: none !important; }
.lab-keys { margin-top: 12px; padding-top: 8px; border-top: 1px solid #1b252e; font-size: 11px;
  color: var(--dim, #5b6b77); white-space: pre-wrap; }
.lab-aim { position: fixed; right: calc(50% + 44px); top: calc(50% + 44px); margin: 0; padding: 6px 8px; max-width: 42vw;
  background: rgba(7, 10, 14, 0.74); color: var(--ink, #eef4f7); font: 11px/1.4 var(--mono, ui-monospace, Menlo, monospace);
  white-space: pre-wrap; pointer-events: none; z-index: 8000; display: none; }
.lab-aim:empty { visibility: hidden; }
.lab-hint { position: fixed; left: 50%; bottom: 22%; transform: translateX(-50%); padding: 6px 12px; background: rgba(7, 10, 14, 0.74);
  color: var(--ink, #eef4f7); font: 12px/1.4 var(--mono, ui-monospace, Menlo, monospace); pointer-events: none; z-index: 8000; }
${TIP_CSS}`;

export interface PanelActions {
  changed(): void;
  spawn(count: number): void;
  /** Spawns a Linked Pair (two paired troopers sharing one nerve link) at the crosshair. */
  linkedPair(): void;
  vehicle(kind: VehicleKind): void;
  /** Drops a main battle tank by parachute (Stage 7A) onto the map's tank pad (or crosshair on Test Range). */
  tankDrop(): void;
  driveable(id: import('../vehicles/drive').DriveVehicleId): void;
  /** Deploys (or redeploys) the autonomous TIAMAT boss ally at the crosshair on any map. */
  tiamat(): void;
  /** Places an Overtime Optic spotter at the crosshair (with visuals, eye glow, and Outpost enlistment when active). */
  optic(): void;
  /** Sends up a spotter drone from a radio man on the field (a humans map only). */
  spotterDrone(): void;
  /** One of the Commander's answers now, the last-ditch men, or himself in the suit (Endless Humans maps). */
  commander(what: AdaptationId | 'exo' | 'runner' | 'fake'): void;
  /** Spawns a whole Elite team at the crosshair. */
  eliteTeam(type: EliteTeamId): void;
  /** Spawns one of the regular troops' subtypes, or an ordinary trooper of a rank, at the crosshair. */
  variant(id: VariantId, rank?: RankLook, lead?: 'cap' | 'helmet'): void;
  /** Spawns one Elite specialist (or both men of a crew or pair) at the crosshair. */
  eliteSpecialist(kind: EliteSpecialtyId): void;
  /** Switches one of the Elites' learned habits on or off; returns whether it is now on. */
  eliteAdapt(id: EliteAdaptationId): boolean;
  /** One Elite survival behaviour set up on demand (enemies/outpost/elite/survivalLab.ts). */
  eliteSurvival(test: SurvivalTest): void;
  /** Spawns an Overtime Flame Trooper at the crosshair. */
  flameTrooper(): void;
  /** Spawns an Overtime Morale Officer at the crosshair. */
  moraleOfficer(): void;
  /** Places an Overtime two-man Weapons Team (Gunner + Loader) at the crosshair. */
  weaponsTeam(): void;
  /** Spawns an Overtime Air Liaison observer at the crosshair. */
  airLiaison(): void;
  /** Spawns Item 9, the Overtime cyborg (Stage 3F), at the crosshair. */
  item9(): void;
  /** Spawns an Overtime Captured Frame boss (Warrant Officer Rook) at the crosshair. */
  capturedFrame(): void;
  /** Spawns Overtime Boss 2: The Provost Marshal (+ MP shield detail) at the crosshair. */
  provostMarshal(): void;
  /** The two swordsmen of Overtime. */
  retainer(): void;
  incumbent(): void;
  /** One Advisor move, or a hunting team, set up on demand (enemies/outpost/elite/adv/lab.ts). */
  advisorTest(test: AdvisorTest): void;
  /** A mounted gun at the crosshair, or the next level for the one already there. */
  emplacement(): void;
  /** A destructible wall segment across the crosshair. */
  wall(): void;
  killAll(): void;
  /** Endless Humans: every man's morale to nothing, so they break on the next morale tick and run (outpost/flight.ts). */
  breakNerve(): void;
  clearBodies(): void;
  /** Puts the map back under the run. Only where there is something to put back, and never in co-op. */
  resetDestruction?: (() => void) | undefined;
  grant(id: PerkId | PowerupId): void;
  grantCallIn(id: CallInId): void;
  setCombo(combo: number): void;
  togglePause(): void;
  step(frames: number): void;
  setSpeed(speed: number): void;
  /** Hands the player this weapon and draws it. */
  weapon(id: WeaponId): void;
  /** Every weapon in play, as the arsenal box hands out, with no bottomless mag. */
  giveAll(): void;
  /** Every reserve to its max. Magazines are left as they are. */
  refillReserves(): void;
  /** Grenades to the carry limit: the arsenal box's floor is the only other way in. */
  maxGrenades(): void;
  /** Adds credits to the active shop/defense wallet for testing purchases. */
  addCredits(amount: number): void;
  /** Lifts every wave lock in the shop (weapons, mods, implants, brain chips, slots, upgrades). */
  unlockShopWaves(): void;
  /** A weapon mod: hand it over, or fit it (granting it first) or take it off. */
  mod(id: ModId, act: ModCheat): void;
  /** An implant: hand it over, or fit it (granting it, opening every slot, and replacing its class) or take it off. */
  implant(id: ImplantId, act: ImplantCheat): void;
  /** A brain chip: hand it over, or fit it (into a free slot, else in place of the last) or take it out; or open chip slot 2. */
  chip(id: ChipId | 'slot', act: ImplantCheat): void;
  /** Draws the Quiver and stands five of the selected enemy in a loose arc ahead, to paint. */
  swarm(): void;
  /** Stands the selected enemy at 1.5, 2.5, 3.5, 5 and 8 m ahead, for a melee weapon's reach; `backs` turns them away. */
  melee(backs: boolean): void;
  /** Draws the Lance with a full cell and stands `count` of the selected enemy in a column down the crosshair. */
  lance(count: number): void;
  /** Stands the selected enemy in every bay of the range's piercing gallery, and the player at its near end. */
  gallery(): void;
  /** Draws a gun of key 8 with a full belt and stands nine of the selected enemy in three ranks ahead of it. */
  heavy(id: 'buzzsaw' | 'piledriver'): void;
  /** Straight into the Packmule's door, at its gun. */
  doorGun(): void;
  /** Stands the player at the start of the range's parkour strip. */
  parkour(): void;
  /** Reads and writes one of the movement switches, which live with the player and not in the lab's settings. */
  move(key: MoveSwitch, on?: boolean): boolean;
  /** Loads the page again on this contract's mission, from this beat. */
  jump(contract: ContractId, beat: string): void;
}

interface SectionHandle {
  details: HTMLDetailsElement;
  body: HTMLDivElement;
  badge: HTMLSpanElement;
  pill?: HTMLSpanElement;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function enemyName(id: EnemyId): string {
  return ENEMIES[id]?.name ?? ELITES[id as EliteId]?.name ?? id;
}

export class LabPanel {
  readonly el = el('aside', 'lab-panel');
  private readonly status = el('div', 'lab-status');
  private readonly foldAllButton = el('button', 'lab-fold-all', 'Fold all');
  private readonly searchInput = el('input');
  private readonly searchClear = el('button', 'lab-search-clear', '×');
  private readonly filterEmpty = el('div', 'lab-filter-empty lab-filter-hidden', 'No matching controls.');
  private readonly pauseButton = el('button', '', 'Pause');
  private readonly speedLabel = el('span');
  private readonly speedSlider = el('input');
  private readonly flurrySpeedLabel = el('span');
  private readonly flurrySpeedSlider = el('input');
  private readonly flurryBlinkLabel = el('span');
  private readonly flurryBlinkSlider = el('input');
  private readonly speedButtons: HTMLButtonElement[] = [];
  private readonly typeButtons = new Map<EnemyId, HTMLButtonElement>();
  private readonly aiButtons = new Map<AiMode, HTMLButtonElement>();
  private readonly weaponButtons = new Map<WeaponId, HTMLButtonElement>();
  private readonly modButtons = new Map<ModId, { grant: HTMLButtonElement; fit: HTMLButtonElement }>();
  private readonly modGroups = new Map<WeaponId, { details: HTMLDetailsElement; badge: HTMLSpanElement; pill: HTMLSpanElement; total: number }>();
  private readonly implantButtons = new Map<ImplantId, { grant: HTMLButtonElement; fit: HTMLButtonElement; mk?: HTMLButtonElement }>();
  private readonly chipButtons = new Map<ChipId, { grant: HTMLButtonElement; fit: HTMLButtonElement }>();
  private readonly selectedEnemyName = el('b', '', '');
  private playerBadge!: HTMLSpanElement;
  private modsBadge!: HTMLSpanElement;
  private implantsBadge!: HTMLSpanElement;
  private streakBadge!: HTMLSpanElement;
  private hardwareBadge!: HTMLSpanElement;
  private chipsBadge!: HTMLSpanElement;
  private spawnBadge!: HTMLSpanElement;
  private timeBadge!: HTMLSpanElement;
  private heldJumpButton: HTMLButtonElement | null = null;
  private currentWeapon: WeaponId | null = null;
  private chipSlotButton: HTMLButtonElement | null = null;
  private shopWavesButton: HTMLButtonElement | null = null;
  private shopWavesUnlocked = false;
  private tip: LabTip | null = null;
  private filterSavedOpen: WeakMap<HTMLDetailsElement, boolean> | null = null;

  /** `vehicles`: this map runs them. The Crucible does not, and a row of buttons that do nothing is a trap. */
  constructor(private readonly s: LabSettings, private readonly on: PanelActions, private readonly vehicles = true) {
    const style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.el.setAttribute('aria-label', 'Dev panel');

    const top = el('div', 'lab-top');
    const header = el('div', 'lab-header');
    this.foldAllButton.type = 'button';
    this.foldAllButton.dataset.tip = fixedTip('Fold all');
    this.foldAllButton.disabled = true;
    this.foldAllButton.addEventListener('click', () => this.foldAll());
    header.append(el('h1', '', ON_RANGE ? 'TEST RANGE' : 'DEV PANEL'), this.foldAllButton);

    const search = el('div', 'lab-search');
    this.searchInput.type = 'text';
    this.searchInput.placeholder = 'Filter controls...';
    this.searchInput.setAttribute('aria-label', 'Filter cheat controls');
    this.searchInput.addEventListener('input', () => this.applyFilter());
    this.searchClear.type = 'button';
    this.searchClear.hidden = true;
    this.searchClear.dataset.label = 'Clear filter';
    this.searchClear.dataset.tip = 'Clears the search text and restores folded sections.';
    this.searchClear.addEventListener('click', () => {
      this.searchInput.value = '';
      this.applyFilter();
      this.searchInput.focus();
    });
    search.append(this.searchInput, this.searchClear);
    top.append(header, this.status, search);
    this.el.appendChild(top);

    this.playerSection();
    this.weaponsSection();
    this.modsSection();
    this.implantsSection();
    this.chipsSection();
    this.grantsSection();
    this.spawnSection();
    this.vehiclesSection();
    this.timeSection();
    this.moveSection();
    this.bodySection();
    this.missionSection();
    this.el.append(
      this.filterEmpty,
      el('div', 'lab-keys', 'F1 or ` panel   P pause   . step\n[ ] slower, faster   O spawn\nK kill all   L clear bodies'),
    );
    // Keep Fold all in sync whenever any section (including injected Allies / Defense) opens or closes.
    this.el.addEventListener('toggle', () => this.syncFoldButton(), true);
    // The game listens on window. What happens on the panel stays on the panel, or a click would also fire the gun.
    for (const type of ['mousedown', 'wheel', 'keydown'] as const) this.el.addEventListener(type, e => e.stopPropagation());
    document.body.appendChild(this.el);
    this.tip = new LabTip(this.el);
    this.syncSpawn();
    this.syncPlayerBadge();
  }

  /** Creates a top-level collapsible section (folded in by default). */
  private section(title: string, badgeText = '', id?: string): SectionHandle {
    const details = el('details', 'lab-sec');
    if (id) details.dataset.section = id;
    const summary = el('summary', 'lab-sec-head');
    const chev = el('span', 'lab-chev', '▸');
    chev.setAttribute('aria-hidden', 'true');
    const titleEl = el('span', 'lab-sec-title', title);
    const badge = el('span', 'lab-badge', badgeText);
    summary.append(chev, titleEl, badge);
    const body = el('div', 'lab-sec-body');
    details.append(summary, body);
    this.el.appendChild(details);
    return { details, body, badge };
  }

  /** Creates a nested collapsible sub-section (folded in by default). */
  private subSection(parent: HTMLElement, title: string, badgeText = '', withPill = false): SectionHandle {
    const details = el('details', 'lab-sub');
    const summary = el('summary', 'lab-sub-head');
    const chev = el('span', 'lab-chev', '▸');
    chev.setAttribute('aria-hidden', 'true');
    const titleEl = el('span', 'lab-sub-title', title);
    const badge = el('span', 'lab-badge', badgeText);
    let pill: HTMLSpanElement | undefined;
    if (withPill) {
      pill = el('span', 'lab-pill', 'HELD');
      pill.hidden = true;
      summary.append(chev, titleEl, pill, badge);
    } else {
      summary.append(chev, titleEl, badge);
    }
    const body = el('div', 'lab-sub-body');
    details.append(summary, body);
    parent.appendChild(details);
    return { details, body, badge, pill };
  }

  /** Folds every open section and sub-section in the panel. */
  foldAll(): void {
    if (this.searchInput.value) {
      this.searchInput.value = '';
      this.filterSavedOpen = null;
      this.clearFilterClasses();
      this.searchClear.hidden = true;
      this.filterEmpty.classList.add('lab-filter-hidden');
    }
    for (const d of this.el.querySelectorAll('details[open]')) (d as HTMLDetailsElement).open = false;
    this.syncFoldButton();
  }

  private syncFoldButton(): void {
    const anyOpen = this.el.querySelector('details[open]') !== null;
    this.foldAllButton.disabled = !anyOpen;
  }

  /** `tip`: what the button does, for the hover box. Without one, a fixed control's written line is looked up by its label. */
  private button(parent: HTMLElement, label: string, onClick: () => void, tip?: string, className = ''): HTMLButtonElement {
    const b = el('button', className, label);
    b.type = 'button';
    const text = tip ?? fixedTip(label);
    if (text) b.dataset.tip = text;
    b.addEventListener('click', onClick);
    parent.appendChild(b);
    return b;
  }

  /** Executions (enemies/outpost/executions): off, picked as in play, or every one forced to one kind. */
  private executionsRow(parent: HTMLElement): void {
    const row = el('label', 'lab-check');
    row.dataset.label = 'Executions';
    const pick = el('select');
    for (const [value, text] of [['on', 'on'], ['off', 'off'], ...EXEC_IDS.map(id => [id, id] as const)] as const) {
      const o = el('option', '', text);
      o.value = value;
      pick.appendChild(o);
    }
    pick.value = !DevFlags.executions ? 'off' : EXEC_LAB.force ?? 'on';
    pick.addEventListener('change', () => {
      DevFlags.executions = pick.value !== 'off';
      EXEC_LAB.force = pick.value === 'on' || pick.value === 'off' ? null : (pick.value as ExecId);
    });
    row.append('Executions ', pick);
    parent.appendChild(row);
  }

  private check(parent: HTMLElement, label: string, key: 'god' | 'arsenal' | 'reserves' | 'overlay' | 'gibbing' | 'explosiveDeaths' | 'progression' | 'muscles' | 'messPush' | 'messRest' | 'messFar' | 'gibThrow' | 'vmBlood' | 'fire' | 'wear' | 'dryFlesh' | 'oneStep' | 'bigBlood' | 'hitBlood' | 'bloodMap' | ReactSwitch): void {
    const row = el('label', 'lab-check');
    row.dataset.label = label;
    const tip = fixedTip(label);
    if (tip) row.dataset.tip = tip;
    const box = el('input');
    box.type = 'checkbox';
    box.checked = this.s[key];
    box.addEventListener('change', () => {
      this.s[key] = box.checked;
      this.on.changed();
      this.syncPlayerBadge();
    });
    row.append(box, label);
    parent.appendChild(row);
  }

  private slider(parent: HTMLElement, label: string, input: HTMLInputElement, value: HTMLElement, min: number, max: number, step: number): void {
    const row = el('label', 'lab-slider');
    row.dataset.label = label;
    const tip = fixedTip(label);
    if (tip) row.dataset.tip = tip;
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    row.append(label, value, input);
    parent.appendChild(row);
  }

  private playerSection(): void {
    const { body, badge } = this.section('PLAYER & SHOP', '', 'player');
    this.playerBadge = badge;
    this.check(body, 'God mode', 'god');
    this.check(body, 'Every weapon, infinite ammo', 'arsenal');
    this.check(body, 'Infinite reserves, mags still reload', 'reserves');
    this.check(body, 'Combos and perks', 'progression');
    const kit = el('div', 'lab-grid wide');
    kit.style.marginTop = '6px';
    this.button(kit, 'Give all weapons', () => this.on.giveAll());
    this.button(kit, 'Refill reserves', () => this.on.refillReserves());
    this.button(kit, 'Max grenades', () => this.on.maxGrenades());
    this.button(kit, '+1000 credits', () => this.on.addCredits(1000));
    body.appendChild(kit);
    const shop = el('div', 'lab-row');
    this.shopWavesButton = this.button(shop, 'Unlock shop wave locks', () => this.on.unlockShopWaves());
    body.appendChild(shop);
  }

  private weaponsSection(): void {
    const list = WEAPON_LIST();
    const { body } = this.section('WEAPONS', String(list.length), 'weapons');
    const guns = el('div', 'lab-grid');
    for (const id of list) {
      const b = this.button(guns, `${WEAPONS[id].slot} ${WEAPONS[id].name}`, () => this.on.weapon(id), weaponTip(id));
      this.weaponButtons.set(id, b);
    }
    body.appendChild(guns);

    const setups = this.subSection(body, 'Test setups', ON_RANGE ? '9' : '8');
    setups.details.style.marginTop = '7px';
    const swarm = el('div', 'lab-row');
    this.button(swarm, 'Quiver: draw it, five targets ahead to paint', () => this.on.swarm());
    const melee = el('div', 'lab-row');
    this.button(melee, 'Melee reach: five at 1.5 to 8 m', () => this.on.melee(false));
    this.button(melee, 'Backs turned', () => this.on.melee(true));
    const lance = el('div', 'lab-row');
    this.button(lance, 'Lance: draw it, a column of 8 to shoot through', () => this.on.lance(8));
    this.button(lance, 'Column of 20', () => this.on.lance(20));
    const heavy = el('div', 'lab-row');
    this.button(heavy, `${WEAPONS.buzzsaw.name}: draw it, nine in three ranks ahead`, () => this.on.heavy('buzzsaw'));
    this.button(heavy, `${WEAPONS.piledriver.name}: the same`, () => this.on.heavy('piledriver'));
    const door = el('div', 'lab-row');
    this.button(door, 'Door gun: board it now', () => this.on.doorGun());
    setups.body.append(swarm, melee, lance, heavy, door);
    if (ON_RANGE) {
      const row = el('div', 'lab-row');
      this.button(row, 'Piercing gallery: stand me there, fill the bays', () => this.on.gallery());
      setups.body.appendChild(row);
    }
  }

  private modsSection(): void {
    const { body, badge } = this.section('WEAPON MODS', String(MOD_LIST.length), 'mods');
    this.modsBadge = badge;

    const jump = el('button', 'lab-held-jump', 'Open held weapon mods');
    jump.type = 'button';
    jump.disabled = true;
    jump.dataset.label = 'Open held weapon mods';
    jump.dataset.tip = 'Unfolds the mod list for the weapon currently in your hands.';
    jump.addEventListener('click', () => {
      if (!this.currentWeapon) return;
      const group = this.modGroups.get(this.currentWeapon);
      if (!group) return;
      group.details.open = true;
      group.details.scrollIntoView({ block: 'nearest' });
      this.syncFoldButton();
    });
    this.heldJumpButton = jump;
    body.appendChild(jump);

    for (const group of MOD_GROUPS) {
      const gunName = WEAPONS[group.key].name;
      const sub = this.subSection(body, gunName, String(group.items.length), true);
      sub.details.dataset.weapon = group.key;
      this.modGroups.set(group.key, { details: sub.details, badge: sub.badge, pill: sub.pill!, total: group.items.length });
      for (const id of group.items) {
        const modName = MODS[id].name;
        const row = el('div', 'lab-row lab-unit');
        row.dataset.search = `${gunName} ${modName}`;
        const grant = this.button(row, modName, () => this.on.mod(id, 'grant'), modTip(id), 'lab-name');
        grant.dataset.label = `${gunName}: ${modName}`;
        const fit = this.button(row, 'Fit', () => this.on.mod(id, 'fit'), FIT_TIP, 'lab-act');
        fit.dataset.label = `${gunName}: ${modName}, fit or remove`;
        this.modButtons.set(id, { grant, fit });
        sub.body.appendChild(row);
      }
    }
  }

  private implantsSection(): void {
    const total = STREAK_LIST.length + HARDWARE_LIST.length;
    const { body, badge } = this.section('IMPLANTS', String(total), 'implants');
    this.implantsBadge = badge;

    const streak = this.subSection(body, 'Streak implants', String(STREAK_LIST.length));
    this.streakBadge = streak.badge;
    for (const id of STREAK_LIST) {
      const label = implantLabel(id);
      const row = el('div', 'lab-row lab-unit');
      row.dataset.search = `streak implant ${label}`;
      const grant = this.button(row, label, () => this.on.implant(id, 'grant'), implantTip(id, false), 'lab-name');
      const fit = this.button(row, 'Fit', () => this.on.implant(id, 'fit'), IMPLANT_FIT_TIP, 'lab-act');
      const mk = this.button(row, 'Mk I', () => this.on.implant(id, 'upgrade'), MK_TIP, 'lab-mk');
      fit.dataset.label = `${label}, fit or remove`;
      mk.dataset.label = `${label}, upgrade step`;
      this.implantButtons.set(id, { grant, fit, mk });
      streak.body.appendChild(row);
    }

    const hw = this.subSection(body, 'Hardware & off-label', String(HARDWARE_LIST.length));
    this.hardwareBadge = hw.badge;
    for (const id of HARDWARE_LIST) {
      const label = implantLabel(id);
      const prefix = IMPLANTS[id].offLabel ? '[OFF] ' : '';
      const row = el('div', 'lab-row lab-unit');
      row.dataset.search = `hardware implant ${IMPLANTS[id].offLabel ? 'off-label ' : ''}${label}`;
      const grant = this.button(row, `${prefix}${label}`, () => this.on.implant(id, 'grant'), implantTip(id, !!IMPLANTS[id].offLabel), 'lab-name');
      const fit = this.button(row, 'Fit', () => this.on.implant(id, 'fit'), IMPLANT_FIT_TIP, 'lab-act');
      fit.dataset.label = `${label}, fit or remove`;
      this.implantButtons.set(id, { grant, fit });
      hw.body.appendChild(row);
    }
  }

  private chipsSection(): void {
    const { body, badge } = this.section('BRAIN CHIPS (T)', String(CHIP_LIST.length), 'chips');
    this.chipsBadge = badge;
    for (const id of CHIP_LIST) {
      const name = CHIPS[id].name;
      const row = el('div', 'lab-row lab-unit');
      row.dataset.search = `brain chip ${name}`;
      const grant = this.button(row, name, () => this.on.chip(id, 'grant'), chipTip(id), 'lab-name');
      const fit = this.button(row, 'Fit', () => this.on.chip(id, 'fit'), CHIP_FIT_TIP, 'lab-act');
      fit.dataset.label = `${name}, fit or remove`;
      this.chipButtons.set(id, { grant, fit });
      body.appendChild(row);
    }
    const slotRow = el('div', 'lab-row');
    slotRow.style.marginTop = '6px';
    this.chipSlotButton = this.button(slotRow, `Open chip slot (2/${CHIP_SLOTS})`, () => this.on.chip('slot', 'fit'));
    body.appendChild(slotRow);
  }

  private grantsSection(): void {
    const { body } = this.section('CALL-INS & PERKS', '', 'grants');

    const callsSub = this.subSection(body, 'Call-ins to inventory', String(CALLIN_LIST.length));
    const calls = el('div', 'lab-grid wide');
    for (const id of CALLIN_LIST) this.button(calls, CALLINS[id].name, () => this.on.grantCallIn(id), callInTip(CALLINS[id].name, CALLINS[id].combo, CALLINS[id].key));
    callsSub.body.appendChild(calls);

    const perksSub = this.subSection(body, 'Perks', String(PERK_LIST.length));
    const perks = el('div', 'lab-grid wide');
    for (const id of PERK_LIST) this.button(perks, EFFECTS[id].label, () => this.on.grant(id), perkTip(id));
    perksSub.body.appendChild(perks);

    const powerupsSub = this.subSection(body, 'Powerups', String(POWERUP_LIST.length));
    const powerups = el('div', 'lab-grid wide');
    for (const id of POWERUP_LIST) this.button(powerups, EFFECTS[id].label, () => this.on.grant(id), perkTip(id));
    powerupsSub.body.appendChild(powerups);

    const comboSub = this.subSection(body, 'Combo', '');
    const combo = el('div', 'lab-row');
    for (const value of COMBOS) this.button(combo, String(value), () => this.on.setCombo(value), COMBO_TIP);
    this.button(combo, 'Clear', () => this.on.setCombo(0), 'Sets your kill combo back to zero.');
    comboSub.body.appendChild(combo);
  }

  private spawnSection(): void {
    const { body, badge } = this.section('SPAWN ENEMIES', '', 'spawn');
    this.spawnBadge = badge;

    const selected = el('div', 'lab-selected');
    selected.append('Selected: ', this.selectedEnemyName);
    const modes = el('div', 'lab-row');
    for (const [mode, label] of AI_MODES) {
      this.aiButtons.set(mode, this.button(modes, label, () => {
        this.s.ai = mode;
        this.syncSpawn();
        this.on.changed();
      }));
    }
    const go = el('div', 'lab-row');
    this.button(go, 'Spawn one', () => this.on.spawn(1));
    const rowButton = this.button(go, '', () => this.on.spawn(this.s.row));
    const count = el('input');
    const countLabel = el('span');
    const sync = () => {
      rowButton.textContent = `Spawn row of ${this.s.row}`;
      rowButton.dataset.tip = fixedTip(rowButton.textContent);
      countLabel.textContent = String(this.s.row);
      count.value = String(this.s.row);
    };
    body.append(selected, modes, go);
    this.slider(body, 'Row size', count, countLabel, 2, 12, 1);
    count.addEventListener('input', () => {
      this.s.row = Number(count.value);
      sync();
      this.on.changed();
    });
    sync();

    const clear = el('div', 'lab-row');
    clear.style.marginTop = '6px';
    clear.style.marginBottom = '6px';
    this.button(clear, 'Kill all', () => this.on.killAll());
    this.button(clear, 'Break nerve', () => this.on.breakNerve());
    this.button(clear, 'Clear bodies', () => this.on.clearBodies());
    body.appendChild(clear);
    const { resetDestruction } = this.on;
    if (resetDestruction) {
      const rebuild = el('div', 'lab-row');
      rebuild.style.marginBottom = '6px';
      this.button(rebuild, 'Reset destruction', resetDestruction);
      body.appendChild(rebuild);
    }

    // Standard & Crucible enemies
    const std = this.subSection(body, 'Standard & Crucible', String(ORDER.length));
    const grid = el('div', 'lab-grid');
    for (const id of ORDER) {
      this.typeButtons.set(id, this.button(grid, ENEMIES[id].name, () => {
        this.s.spawn = id;
        this.syncSpawn();
        this.on.changed();
      }, enemyTip(ENEMIES[id].name)));
    }
    std.body.appendChild(grid);

    // The regular troops' subtypes, and what a trooper of each rank looks like
    const kinds = this.subSection(body, 'Troop Variants', String(SPECIAL_IDS.length));
    for (const [family, base] of [['Troopers', 'trooper'], ['Shotgunners', 'gunner'], ['Brutes', 'brute'], ['Rocketeers', 'rocketeer'], ['Snipers', 'sniper']] as const) {
      kinds.body.appendChild(el('div', 'lab-subhead', family));
      const row = el('div', 'lab-grid wide');
      for (const id of SPECIAL_IDS) {
        const sheet = VARIANT_SHEETS[id];
        if (sheet.base === base) this.button(row, sheet.lab, () => this.on.variant(id), `${sheet.does}. ${sheet.counter}. From round ${sheet.from}.`);
      }
      kinds.body.appendChild(row);
    }
    kinds.body.appendChild(el('div', 'lab-subhead', 'Trooper by rank'));
    const ranks = el('div', 'lab-grid wide');
    this.button(ranks, 'Conscript', () => this.on.variant('rifleman', 'conscript'), 'Short of plate, in a field cap or bareheaded.');
    this.button(ranks, 'Regular', () => this.on.variant('rifleman', 'regular'), 'As issued, in one of three helmets.');
    this.button(ranks, 'Team Lead (cap)', () => this.on.variant('rifleman', 'regular', 'cap'), 'The man the squad follows, without armour.');
    this.button(ranks, 'Team Lead (helmet)', () => this.on.variant('rifleman', 'veteran', 'helmet'), 'The man the squad follows, in armour.');
    this.button(ranks, 'Veteran', () => this.on.variant('rifleman', 'veteran'), 'Pouches over his plate. The beret only when he has no helmet.');
    kinds.body.appendChild(ranks);

    // The Commander's own (Endless Humans, the Kill House and the Office)
    const his = this.subSection(body, 'The Commander', String(ANSWERS.length + 3));
    const HIS: Readonly<Record<AdaptationId, string>> = {
      mortars: 'Mortars', snipers: 'Snipers', jammers: 'Sonar Jammer', sappers: 'Sappers', spread: 'Spread Out', shotguns: 'Shotgun Pairs', cloakers: 'Cloakers', smoke: 'Smoke High Ground',
      manpads: 'Anti-Air', radioJammer: 'Call-in Jammer', helmets: 'Heavy Helmets', noSurrender: 'No Surrender', radioSilence: 'Radio Silence',
    };
    const answers = el('div', 'lab-grid wide');
    for (const a of ANSWERS) this.button(answers, HIS[a.id], () => this.on.commander(a.id), `${a.tell}. ${a.counterplay}. ${a.team ? 'They come in by the gate now.' : 'In force from now.'}`);
    this.button(answers, 'Suicide Runner', () => this.on.commander('runner'), 'The nearest soldier pulls a pin and runs at you. Stop him before it is out.');
    this.button(answers, 'Fake Surrender', () => this.on.commander('fake'), 'The nearest soldier gives up and does not mean it.');
    this.button(answers, 'Commander (exosuit)', () => this.on.commander('exo'), 'He comes down himself in the green suit, as on round 10.');
    his.body.appendChild(answers);

    // Overtime, special units & bosses (clean 2-col grid instead of cramped 8-button row)
    const specials: readonly (readonly [string, () => void])[] = byLabel([
      ['Air Liaison', () => this.on.airLiaison()],
      ['Captured Frame', () => this.on.capturedFrame()],
      ['Flame Trooper', () => this.on.flameTrooper()],
      ['Item 9', () => this.on.item9()],
      ['Linked Pair', () => this.on.linkedPair()],
      ['Morale Officer', () => this.on.moraleOfficer()],
      ['Provost Marshal', () => this.on.provostMarshal()],
      ['The Retainer (samurai)', () => this.on.retainer()],
      ['The Incumbent (knight)', () => this.on.incumbent()],
      ['Spawn Optic', () => this.on.optic()],
      ['Spawn TIAMAT', () => this.on.tiamat()],
      ['Spawn Weapons Team', () => this.on.weaponsTeam()],
      ['Spotter drone', () => this.on.spotterDrone()],
    ] as const, x => x[0]);
    const overtime = this.subSection(body, 'Overtime & Bosses', String(specials.length));
    const overtimeGrid = el('div', 'lab-grid wide');
    for (const [label, run] of specials) this.button(overtimeGrid, label, run);
    overtime.body.appendChild(overtimeGrid);

    // Elite Troops
    const elite = this.subSection(body, 'Elite Troops', `${ELITE_IDS.length} + ${ELITE_TEAM_IDS.length}`);
    elite.body.appendChild(el('div', 'lab-subhead', 'Units (picks spawn type)'));
    const units = el('div', 'lab-grid');
    for (const id of ELITE_IDS) {
      this.typeButtons.set(id, this.button(units, ELITES[id].lab, () => {
        this.s.spawn = id;
        this.syncSpawn();
        this.on.changed();
      }, enemyTip(ELITES[id].name)));
    }
    elite.body.appendChild(units);
    elite.body.appendChild(el('div', 'lab-subhead', 'Teams'));
    const teams = el('div', 'lab-grid wide');
    for (const id of ELITE_TEAM_IDS) this.button(teams, ELITE_TEAMS[id].lab, () => this.on.eliteTeam(id), `${ELITE_TEAMS[id].name}: ${ELITE_TEAMS[id].does}.`);
    elite.body.appendChild(teams);

    // Elite Specialists
    const specSub = this.subSection(body, 'Elite Specialists', String(ELITE_SPECIALTY_IDS.length));
    const special = el('div', 'lab-grid wide');
    for (const id of ELITE_SPECIALTY_IDS) {
      const sheet = ELITE_SPECIALISTS[id];
      this.button(special, sheet.lab, () => this.on.eliteSpecialist(id), `${sheet.name}: ${sheet.does}. ${sheet.counter}.`);
    }
    specSub.body.appendChild(special);

    // Elite Adaptations & Survival Tests
    const adaptSub = this.subSection(body, 'Elite Adaptations & Survival', String(ELITE_ADAPTATIONS.length + SURVIVAL_TESTS.length));
    adaptSub.body.appendChild(el('div', 'lab-subhead', 'Learnt habits'));
    const learnt = el('div', 'lab-grid wide');
    for (const id of ELITE_ADAPTATIONS) {
      const b: HTMLButtonElement = this.button(learnt, `Learnt: ${id}`, () => b.classList.toggle('on', this.on.eliteAdapt(id) === true), `${ADAPTATIONS[id].answer}.`);
    }
    adaptSub.body.appendChild(learnt);
    adaptSub.body.appendChild(el('div', 'lab-subhead', 'Survival tests'));
    const survival = el('div', 'lab-grid wide');
    for (const t of SURVIVAL_TESTS) this.button(survival, t.label, () => this.on.eliteSurvival(t.id), t.tip);
    adaptSub.body.appendChild(survival);

    // Advisor Moves
    const advSub = this.subSection(body, 'Advisor Moves', String(ADVISOR_TESTS.length));
    const advGrid = el('div', 'lab-grid wide');
    for (const t of ADVISOR_TESTS) this.button(advGrid, t.label, () => this.on.advisorTest(t.id), t.tip);
    advSub.body.appendChild(advGrid);
  }

  private vehiclesSection(): void {
    const count = (this.vehicles ? VEHICLE_ORDER.length + 1 : 0) + DRIVEABLE_ORDER.length + 5;
    const { body } = this.section('VEHICLES & EMPLACEMENTS', String(count), 'vehicles');

    if (this.vehicles) {
      body.appendChild(el('div', 'lab-subhead', 'Enemy vehicles'));
      const vehicles = el('div', 'lab-grid cols3');
      for (const kind of VEHICLE_ORDER) this.button(vehicles, kind.toUpperCase(), () => this.on.vehicle(kind));
      this.button(vehicles, 'TANK DROP', () => this.on.tankDrop(), 'Drops a main battle tank by parachute under three shootable canopies.');
      body.appendChild(vehicles);
    }

    body.appendChild(el('div', 'lab-subhead', 'Driveable'));
    const drive = el('div', 'lab-grid cols3');
    for (const id of DRIVEABLE_ORDER) {
      this.button(drive, id.toUpperCase(), () => this.on.driveable(id), vehicleTip(id));
    }
    body.appendChild(drive);

    body.appendChild(el('div', 'lab-subhead', 'Emplacements & cover'));
    const emp = el('div', 'lab-grid wide');
    this.button(emp, 'Mounted gun', () => {
      setNextEmplacementKind('mg');
      this.on.emplacement();
    });
    this.button(emp, 'Mortar', () => {
      setNextEmplacementKind('mortar');
      this.on.emplacement();
    }, 'Place an 81 mm mortar (40–350 m ballistic arc, landing ring, 8 m blast). Press E to man.');
    this.button(emp, 'AA gun', () => {
      setNextEmplacementKind('aa');
      this.on.emplacement();
    }, 'Place a twin 30 mm anti-aircraft cannon (6 rps, proximity airburst, lead markers). Press E to man.');
    this.button(emp, 'GL mount', () => {
      setNextEmplacementKind('gl');
      this.on.emplacement();
    }, 'Place a belt-fed 40 mm automatic grenade launcher (5 rps, 48-rd belt, 4 s can swap). Press E to man.');
    this.button(emp, 'Wall segment', () => this.on.wall());
    body.appendChild(emp);
  }

  private timeSection(): void {
    const { body, badge } = this.section('TIME', '1.00x', 'time');
    this.timeBadge = badge;

    const speeds = el('div', 'lab-row');
    for (const speed of SPEEDS) this.speedButtons.push(this.button(speeds, `${speed}x`, () => this.on.setSpeed(speed), SPEED_TIP));
    body.appendChild(speeds);

    this.slider(body, 'World speed', this.speedSlider, this.speedLabel, 0.05, 1, 0.01);
    this.speedSlider.addEventListener('input', () => this.on.setSpeed(Number(this.speedSlider.value)));

    const stepping = el('div', 'lab-row');
    stepping.style.marginTop = '6px';
    this.pauseButton.type = 'button';
    this.pauseButton.dataset.tip = fixedTip('Pause');
    this.pauseButton.addEventListener('click', () => this.on.togglePause());
    stepping.appendChild(this.pauseButton);
    this.button(stepping, 'Step 1', () => this.on.step(1));
    this.button(stepping, 'Step 10', () => this.on.step(10));
    body.appendChild(stepping);

    const flurry = this.subSection(body, 'Knee Flurry tuning', '');
    flurry.details.style.marginTop = '7px';
    this.slider(flurry.body, 'Flurry speed', this.flurrySpeedSlider, this.flurrySpeedLabel, FLURRY_SPEED_MIN, FLURRY_SPEED_MAX, 0.1);
    this.flurrySpeedSlider.addEventListener('input', () => {
      this.s.flurrySpeed = Number(this.flurrySpeedSlider.value);
      this.flurrySpeedLabel.textContent = `${this.s.flurrySpeed.toFixed(1)}x`;
      this.on.changed();
    });
    this.slider(flurry.body, 'Flurry blink', this.flurryBlinkSlider, this.flurryBlinkLabel, KNEE_FLURRY_BLINK_DIST_MIN, KNEE_FLURRY_BLINK_DIST_MAX, 0.1);
    this.flurryBlinkSlider.addEventListener('input', () => {
      this.s.flurryBlinkDist = Number(this.flurryBlinkSlider.value);
      this.flurryBlinkLabel.textContent = `${this.s.flurryBlinkDist.toFixed(1)}m`;
      this.on.changed();
    });

    this.syncTime(false);
  }

  private moveSection(): void {
    const { body } = this.section('MOVEMENT', String(MOVE_SWITCHES.length), 'movement');
    for (const [key, label] of MOVE_SWITCHES) {
      const row = el('label', 'lab-check');
      row.dataset.label = label;
      row.dataset.tip = fixedTip(label);
      const box = el('input');
      box.type = 'checkbox';
      box.checked = this.on.move(key);
      box.addEventListener('change', () => { this.on.move(key, box.checked); });
      row.append(box, label);
      body.appendChild(row);
    }
    if (ON_RANGE) {
      const row = el('div', 'lab-row');
      row.style.marginTop = '6px';
      this.button(row, 'Parkour strip: stand me at the start', () => this.on.parkour());
      body.appendChild(row);
    }
  }

  private bodySection(): void {
    const { body } = this.section('BODIES & GORE', '', 'bodies');

    const general = this.subSection(body, 'General & executions', '');
    this.executionsRow(general.body);
    this.check(general.body, 'Gibbing', 'gibbing');
    this.check(general.body, 'Explosive deaths', 'explosiveDeaths');
    this.check(general.body, 'Gibs thrown out of the blast', 'gibThrow');
    this.check(general.body, 'Muscles', 'muscles');
    this.check(general.body, 'Aim readout', 'overlay');

    const hits = this.subSection(body, 'Hit reactions', '6');
    this.check(hits.body, 'Hits: every hit shows', 'flinch');
    this.check(hits.body, 'Hits: hand to the wound', 'clutch');
    this.check(hits.body, 'Hits: struck part physical', 'sway');
    this.check(hits.body, 'Hits: spoil his aim', 'aimspoil');
    this.check(hits.body, 'Hits: dying carries shots', 'carry');
    const after = el('div', 'lab-row lab-unit');
    after.style.cssText = 'margin-top:6px;flex-wrap:wrap';
    after.dataset.search = 'After a hit recovery balance ragdoll';
    const afterLabel = el('span', '', 'After a hit');
    afterLabel.style.cssText = 'flex:0 0 100%;font-size:11px';
    after.append(afterLabel);
    const ways = new Map<Recovery, HTMLButtonElement>();
    const markWay = () => { for (const [w, b] of ways) b.classList.toggle('on', w === DevFlags.recovery); };
    for (const [way, label] of RECOVERY_ROW) {
      const b = this.button(after, label, () => { DevFlags.recovery = way; markWay(); });
      b.style.flex = '1 1 auto';
      ways.set(way, b);
    }
    markWay();
    hits.body.appendChild(after);

    const blood = this.subSection(body, 'Blood, wear & fire', '7');
    this.check(blood.body, 'Blood on the weapon', 'vmBlood');
    this.check(blood.body, 'Wear on limbs', 'wear');
    this.check(blood.body, 'Flesh dries', 'dryFlesh');
    this.check(blood.body, 'Blood: big stains on a kill', 'bigBlood');
    this.check(blood.body, 'Blood: a mark from every round', 'hitBlood');
    this.check(blood.body, 'Blood: old stains kept on floors', 'bloodMap');
    this.check(blood.body, 'New fire', 'fire');

    const phys = this.subSection(body, 'Corpses & physics', '');
    this.check(phys.body, 'Corpses heap', 'messRest');
    this.check(phys.body, 'Corpses are pushed aside', 'messPush');
    this.check(phys.body, 'Far corpses baked', 'messFar');
    this.check(phys.body, 'Physics: one step a 60 Hz frame', 'oneStep');
    const physical = el('div', 'lab-row lab-unit');
    physical.style.marginTop = '6px';
    physical.dataset.search = 'Physical bodies ragdoll';
    const physLabel = el('span', '', 'Physical bodies');
    physLabel.style.flex = '0 0 auto';
    physLabel.style.alignSelf = 'center';
    physLabel.style.fontSize = '11px';
    physLabel.style.marginRight = '4px';
    physical.append(physLabel);
    const counts = new Map<number, HTMLButtonElement>();
    const mark = () => { for (const [n, b] of counts) b.classList.toggle('on', n === AlwaysOnTuning.count); };
    for (const n of PHYSICAL_BODY_COUNTS) counts.set(n, this.button(physical, n === 0 ? 'Off' : String(n), () => { AlwaysOnTuning.count = n; mark(); }, PHYSICAL_TIP));
    mark();
    phys.body.appendChild(physical);

    const force = el('input');
    const value = el('span');
    this.slider(phys.body, 'Ragdoll force', force, value, 0, 3, 0.05);
    const sync = () => {
      value.textContent = `${this.s.force.toFixed(2)}x`;
      force.value = String(this.s.force);
    };
    force.addEventListener('input', () => {
      this.s.force = Number(force.value);
      sync();
      this.on.changed();
    });
    sync();
    const reset = el('div', 'lab-row');
    reset.style.marginTop = '4px';
    this.button(reset, 'Force back to 1x', () => {
      this.s.force = 1;
      sync();
      this.on.changed();
    });
    phys.body.appendChild(reset);
  }

  /** Every beat of every mission a contract plays, as `?beat=` would start it. */
  private missionSection(): void {
    const missions = CONTRACTS.map(c => ({ c, mission: c.mission ? MISSIONS[c.mission] : undefined }))
      .filter((x): x is { c: (typeof CONTRACTS)[number]; mission: NonNullable<(typeof MISSIONS)[keyof typeof MISSIONS]> } => !!x.mission);
    if (!missions.length) return;
    const { body } = this.section('MISSIONS', String(missions.length), 'missions');
    for (const { c, mission } of missions) {
      const sub = this.subSection(body, mission.title, String(mission.beats.length));
      const beats = el('div', 'lab-grid wide');
      mission.beats.forEach((b, i) => this.button(beats, `${i + 1} ${b.title}`, () => this.on.jump(c.id, b.id), missionBeatTip(mission.title, b.title)));
      sub.body.appendChild(beats);
    }
  }

  private clearFilterClasses(): void {
    for (const node of this.el.querySelectorAll('.lab-filter-hidden')) node.classList.remove('lab-filter-hidden');
  }

  private applyFilter(): void {
    const query = this.searchInput.value.trim();
    this.searchClear.hidden = !query;
    const allDetails = [...this.el.querySelectorAll('details')] as HTMLDetailsElement[];

    if (!query) {
      this.clearFilterClasses();
      this.filterEmpty.classList.add('lab-filter-hidden');
      if (this.filterSavedOpen) {
        for (const d of allDetails) d.open = this.filterSavedOpen.get(d) ?? false;
        this.filterSavedOpen = null;
      }
      this.syncFoldButton();
      return;
    }

    if (!this.filterSavedOpen) {
      this.filterSavedOpen = new WeakMap();
      for (const d of allDetails) this.filterSavedOpen.set(d, d.open);
    }

    let anySection = false;
    for (const sec of this.el.querySelectorAll(':scope > details')) {
      const matched = this.filterDetails(sec as HTMLDetailsElement, query, false);
      if (matched) anySection = true;
    }
    this.filterEmpty.classList.toggle('lab-filter-hidden', anySection);
    this.syncFoldButton();
  }

  /** Filters a `<details>` recursively; if its own heading matches, every descendant stays visible. */
  private filterDetails(details: HTMLDetailsElement, query: string, forceShow: boolean): boolean {
    const title = details.querySelector(':scope > summary')?.textContent ?? '';
    const selfMatch = forceShow || matchesFilter(title, query);
    const body = details.querySelector(':scope > div') as HTMLElement | null;
    if (!body) return false;

    let anyVisible = false;
    let pendingSubhead: HTMLElement | null = null;
    let subheadHasMatch = false;
    const flushSubhead = () => {
      if (pendingSubhead) {
        pendingSubhead.classList.toggle('lab-filter-hidden', !subheadHasMatch);
        pendingSubhead = null;
        subheadHasMatch = false;
      }
    };

    for (const child of [...body.children] as HTMLElement[]) {
      if (child.classList.contains('lab-held-jump')) {
        child.classList.add('lab-filter-hidden');
        continue;
      }
      if (child.classList.contains('lab-subhead')) {
        flushSubhead();
        pendingSubhead = child;
        continue;
      }
      if (child.classList.contains('lab-selected')) {
        child.classList.toggle('lab-filter-hidden', !selfMatch);
        continue;
      }
      let childMatch = false;
      if (child.tagName === 'DETAILS') {
        childMatch = this.filterDetails(child as HTMLDetailsElement, query, selfMatch);
      } else if (child.classList.contains('lab-unit')) {
        const hay = `${child.dataset.search ?? ''} ${child.textContent ?? ''}`;
        childMatch = selfMatch || matchesFilter(hay, query);
        child.classList.toggle('lab-filter-hidden', !childMatch);
      } else if (child.classList.contains('lab-grid') || child.classList.contains('lab-row')) {
        for (const btn of [...child.children] as HTMLElement[]) {
          const hay = `${btn.dataset.label ?? ''} ${btn.dataset.search ?? ''} ${btn.textContent ?? ''}`;
          const m = selfMatch || matchesFilter(hay, query);
          btn.classList.toggle('lab-filter-hidden', !m);
          if (m) childMatch = true;
        }
        child.classList.toggle('lab-filter-hidden', !childMatch);
      } else {
        const hay = `${child.dataset.label ?? ''} ${child.dataset.search ?? ''} ${child.textContent ?? ''}`;
        childMatch = selfMatch || matchesFilter(hay, query);
        child.classList.toggle('lab-filter-hidden', !childMatch);
      }
      if (childMatch) {
        anyVisible = true;
        subheadHasMatch = true;
      }
    }
    flushSubhead();

    details.classList.toggle('lab-filter-hidden', !anyVisible);
    if (anyVisible) details.open = true;
    return anyVisible;
  }

  private syncSpawn(): void {
    for (const [id, b] of this.typeButtons) b.classList.toggle('on', id === this.s.spawn);
    for (const [mode, b] of this.aiButtons) b.classList.toggle('on', mode === this.s.ai);
    const name = enemyName(this.s.spawn);
    this.selectedEnemyName.textContent = name;
    this.spawnBadge.textContent = name;
  }

  private syncPlayerBadge(): void {
    const flags: string[] = [];
    if (this.s.god) flags.push('GOD');
    if (this.s.arsenal) flags.push('INF');
    else if (this.s.reserves) flags.push('RES');
    if (this.shopWavesUnlocked) flags.push('SHOP');
    this.playerBadge.textContent = flags.join(' · ');
    this.playerBadge.classList.toggle('lit', flags.length > 0);
  }

  syncWeapons(current: WeaponId, owned: ReadonlySet<WeaponId>): void {
    this.currentWeapon = current;
    for (const [id, b] of this.weaponButtons) {
      b.classList.toggle('on', id === current);
      b.classList.toggle('owned', owned.has(id));
    }
    for (const [id, g] of this.modGroups) {
      const isHeld = id === current;
      g.details.classList.toggle('held', isHeld);
      g.pill.hidden = !isHeld;
    }
    if (this.heldJumpButton) {
      const name = WEAPONS[current]?.name ?? current;
      const hasMods = this.modGroups.has(current);
      this.heldJumpButton.disabled = !hasMods;
      this.heldJumpButton.textContent = hasMods ? `Held: ${name} — open mods` : `Held: ${name} (no mods)`;
    }
  }

  syncTime(paused: boolean): void {
    this.speedLabel.textContent = `${this.s.speed.toFixed(2)}x`;
    this.speedSlider.value = String(this.s.speed);
    this.flurrySpeedLabel.textContent = `${this.s.flurrySpeed.toFixed(1)}x`;
    this.flurrySpeedSlider.value = String(this.s.flurrySpeed);
    this.flurryBlinkLabel.textContent = `${this.s.flurryBlinkDist.toFixed(1)}m`;
    this.flurryBlinkSlider.value = String(this.s.flurryBlinkDist);
    this.pauseButton.textContent = paused ? 'Resume' : 'Pause';
    this.pauseButton.classList.toggle('on', paused);
    this.speedButtons.forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === this.s.speed));
    this.timeBadge.textContent = paused ? 'PAUSED' : `${this.s.speed.toFixed(2)}x`;
    this.timeBadge.classList.toggle('lit', paused || this.s.speed < 0.999);
  }

  /** Lit while held; the second button says what a press does now. */
  syncMods(held: ReadonlySet<ModId>, fitted: ReadonlySet<ModId>): void {
    const perGun = new Map<WeaponId, number>();
    let totalFitted = 0;
    for (const [id, b] of this.modButtons) {
      b.grant.classList.toggle('on', held.has(id));
      const isFitted = fitted.has(id);
      const label = isFitted ? 'Remove' : 'Fit';
      if (b.fit.textContent !== label) b.fit.textContent = label;
      b.fit.classList.toggle('on', isFitted);
      if (isFitted) {
        totalFitted++;
        const w = MODS[id].weapon;
        perGun.set(w, (perGun.get(w) ?? 0) + 1);
      }
    }
    for (const [w, g] of this.modGroups) {
      const n = perGun.get(w) ?? 0;
      g.badge.textContent = n > 0 ? `${n}/${g.total}` : String(g.total);
      g.badge.classList.toggle('lit', n > 0);
    }
    this.modsBadge.textContent = totalFitted > 0 ? `${totalFitted} fitted` : String(MOD_LIST.length);
    this.modsBadge.classList.toggle('lit', totalFitted > 0);
  }

  /** Lit while owned; the second button says what a press does now. */
  syncImplants(owned: ReadonlySet<ImplantId>, fitted: ReadonlySet<ImplantId>, tiers?: ReadonlyMap<ImplantId, StreakTier>): void {
    let streakFitted = 0;
    let hwFitted = 0;
    for (const [id, b] of this.implantButtons) {
      b.grant.classList.toggle('on', owned.has(id));
      const isFitted = fitted.has(id);
      const label = isFitted ? 'Remove' : 'Fit';
      if (b.fit.textContent !== label) b.fit.textContent = label;
      b.fit.classList.toggle('on', isFitted);
      if (b.mk) {
        if (isFitted) streakFitted++;
        const tier = tiers?.get(id) ?? 1;
        const tLabel = tier === 3 ? 'Mk III' : tier === 2 ? 'Mk II' : 'Mk I';
        if (b.mk.textContent !== tLabel) b.mk.textContent = tLabel;
        b.mk.classList.toggle('on', tier > 1);
      } else if (isFitted) {
        hwFitted++;
      }
    }
    this.streakBadge.textContent = streakFitted > 0 ? `${streakFitted}/${STREAK_LIST.length}` : String(STREAK_LIST.length);
    this.streakBadge.classList.toggle('lit', streakFitted > 0);
    this.hardwareBadge.textContent = hwFitted > 0 ? `${hwFitted}/${HARDWARE_LIST.length}` : String(HARDWARE_LIST.length);
    this.hardwareBadge.classList.toggle('lit', hwFitted > 0);
    const totalFitted = streakFitted + hwFitted;
    this.implantsBadge.textContent = totalFitted > 0 ? `${totalFitted} fitted` : String(STREAK_LIST.length + HARDWARE_LIST.length);
    this.implantsBadge.classList.toggle('lit', totalFitted > 0);
  }

  /** Lit while owned; the second button says what a press does now. */
  syncChips(owned: ReadonlySet<ChipId>, fitted: readonly ChipId[], slots: number): void {
    for (const [id, b] of this.chipButtons) {
      b.grant.classList.toggle('on', owned.has(id));
      const label = fitted.includes(id) ? 'Remove' : 'Fit';
      if (b.fit.textContent !== label) b.fit.textContent = label;
      b.fit.classList.toggle('on', fitted.includes(id));
    }
    if (this.chipSlotButton) {
      this.chipSlotButton.textContent = slots >= CHIP_SLOTS ? `Chip slots (${slots}/${CHIP_SLOTS})` : `Open chip slot (${slots}/${CHIP_SLOTS})`;
      this.chipSlotButton.classList.toggle('on', slots >= CHIP_SLOTS);
    }
    this.chipsBadge.textContent = fitted.length > 0 ? `${fitted.length}/${slots} fitted` : String(CHIP_LIST.length);
    this.chipsBadge.classList.toggle('lit', fitted.length > 0);
  }

  /** Lit while every shop wave lock is lifted. */
  syncShop(wavesUnlocked: boolean): void {
    this.shopWavesUnlocked = wavesUnlocked;
    this.shopWavesButton?.classList.toggle('on', wavesUnlocked);
    this.syncPlayerBadge();
  }

  /** The panel closed with the mouse on a control: no leave event comes, so the hover box goes here. */
  hideTip(): void {
    this.tip?.hide();
  }

  setStatus(text: string): void {
    if (this.status.textContent !== text) this.status.textContent = text;
  }
}
