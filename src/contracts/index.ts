/** The active contract as a system, and the kit every contract shares. Game.ts finds `createContracts` by convention. */
import type { Ctx } from '../core/contracts';
import type { ContractSystem } from '../core/gameplay';
import type { ContractDef } from './data';
import { createDefense, type Defense } from './defense';
import { DefenseRadio } from './defense/radio';
import { BackShots } from './rewards';
import { createShop, type CrucibleShop } from './shop';
import { ACTIVE } from './select';
import { Sonar } from './sonar';
import { Chips } from './chips';
import { HeadlampChip } from './headlamp';
import { TagChip } from './tag';
import { ScrambleChip } from './scramble';
import { applyConcordatSonar, BlinkChip, BulwarkChip, DecoyChip, PhaseChip, UplinkChip } from './chipsTactical';
import { BloodhoundChip, CookOffChip, DreadChip, StrafingRunChip } from './chipsCombat';

class Contracts implements ContractSystem {
  readonly def: ContractDef = ACTIVE.def;
  readonly sonar: Sonar;
  /** Key T's brain chips (chips.ts): Sonar and 15 purchasable v2 Brain Chips. */
  readonly chips: Chips;
  readonly headlamp: HeadlampChip;
  readonly tag: TagChip;
  readonly scramble: ScrambleChip;
  readonly decoy: DecoyChip;
  readonly phase: PhaseChip;
  readonly bulwark: BulwarkChip;
  readonly blink: BlinkChip;
  readonly uplink: UplinkChip;
  readonly bloodhound: BloodhoundChip;
  readonly cookOff: CookOffChip;
  readonly dread: DreadChip;
  readonly strafingRun: StrafingRunChip;
  readonly defense: Defense | null;
  /** Outpost Defense's radio: the Commander, the Council and the player's men. Only the fort has sides to name. */
  readonly radio: DefenseRadio | null;
  /** The Crucible's shop and its credits (shop/), where this page's Crucible sells its guns. */
  readonly shop: CrucibleShop | null;

  private setClock = 0;

  constructor(private readonly ctx: Ctx) {
    this.sonar = new Sonar(ctx);
    this.chips = new Chips(ctx, this.sonar);
    this.headlamp = new HeadlampChip(ctx, this.chips);
    this.tag = new TagChip(ctx, this.chips);
    this.scramble = new ScrambleChip(ctx, this.chips, this.tag);
    this.decoy = new DecoyChip(ctx, this.chips);
    this.phase = new PhaseChip(ctx, this.chips);
    this.bulwark = new BulwarkChip(ctx, this.chips);
    this.blink = new BlinkChip(ctx, this.chips);
    this.uplink = new UplinkChip(ctx, this.chips, this.sonar, this.tag);
    this.bloodhound = new BloodhoundChip(ctx, this.chips);
    this.cookOff = new CookOffChip(ctx, this.chips);
    this.dread = new DreadChip(ctx, this.chips);
    this.strafingRun = new StrafingRunChip(ctx, this.chips);
    // What other systems reach through the rack (progression/streaksV2.ts, net/world/implants.ts).
    this.chips.tag = this.tag;
    this.chips.scramble = this.scramble;
    this.chips.phase = this.phase;
    this.defense = createDefense(ctx);
    this.radio = this.defense && ACTIVE.map === 'fort' ? new DefenseRadio(ctx) : null;
    this.shop = createShop(ctx, this.chips.rack);
  }

  /** The purse a prisoner's bounty and any other credits go into on this page. */
  get wallet(): Defense | CrucibleShop | null {
    return this.defense ?? this.shop;
  }

  init(): void {
    const { backShot } = this.def.rewards;
    if (backShot > 1) new BackShots(this.ctx, backShot);
    this.defense?.init();
    this.radio?.init();
    this.shop?.init();
  }

  update(): void {
    // Maker-set bonuses on Sonar: re-read twice a second (resolving a set allocates), at once on the first frame.
    this.setClock -= this.ctx.time.realDt;
    if (this.setClock <= 0) {
      this.setClock = 0.5;
      applyConcordatSonar(this.ctx, this.chips, this.sonar);
    }
    this.chips.update();
    this.headlamp.update();
    // Tags and scrambles outlive the chip that made them, and show a teammate's on a screen without it: stepped fitted or not.
    this.tag.update(this.ctx.time.playerDt);
    this.scramble.update(this.ctx.time.dt);
    // A guest's hologram and wall stand in this world, fitted or not.
    this.decoy.stepRemote(this.ctx.time.dt);
    this.bulwark.stepRemote(this.ctx.time.dt);
    this.defense?.update();
    this.radio?.update();
    this.shop?.update();
  }

  reset(): void {
    this.chips.reset();
    this.headlamp.reset();
    this.defense?.reset();
    this.radio?.reset();
    this.shop?.reset();
  }
}

export function createContracts(ctx: Ctx): ContractSystem {
  return new Contracts(ctx);
}
