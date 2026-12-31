/** Meridian. Each exercise observes game outcomes, keeps its prerequisites available and can be started on its own. */
import { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';
import type { Chips } from '../contracts/chips';
import type { Loadout } from '../progression/implants';
import type { DropPods } from '../progression/pickups/pods';
import type { Hud } from '../ui/Hud';
import type { Weapons } from '../weapons/Weapons';
import { isKickKill } from '../weapons/melee/kickKill';
import type { CampaignHud } from './hud';
import { lesson, type Drill, type DrillId } from './meridian/course';
import { Fleet } from './meridian/fleet';
import { trialSite } from './meridian/manual';
import { TrainingPanel } from './meridian/panel';
import { Subjects } from './meridian/subjects';
import { RETRAINING_LINES } from './missions/retraining.lines';
import type { MissionRunner } from './runner';

const walking: readonly DrillId[] = ['crouch', 'vault', 'slide', 'mantle', 'dash', 'chimney', 'jet',
  'parry', 'fire', 'reload', 'shop', 'thermal', 'question', 'release', 'unmount'];
const aerial = new Set(['diveKick', 'sideKick', 'flyingKnee', 'kneeSolo', 'tornado']);
const cyan = '#75edff';

export class Retraining {
  readonly training: TrainingPanel;
  private readonly subjects: Subjects;
  private readonly fleet: Fleet;
  private row?: Drill;
  private age = 0;
  private leaving = -1;
  private passed = -1;
  private delay = 0;
  private cooldown = 0;
  private climbed = false;
  private doubled = false;
  private dashed = false;
  private ran = false;
  private cooked = false;
  private requested = false;
  private readonly pin = new Vector3();
  private unmark?: () => void;
  private label = '';

  constructor(private readonly ctx: Ctx, private readonly runner: MissionRunner, private readonly ui: CampaignHud) {
    this.training = new TrainingPanel(ctx, ui);
    this.subjects = new Subjects(ctx, () => {
      this.training.reveal();
      if (this.row?.chapter === 8) {
        this.ctx.hud.feed('NEW SUBJECT  /  Continue this drill', cyan);
        if (this.cooldown <= 0 && this.id !== 'execution') this.speak('replacement');
      }
    });
    this.fleet = new Fleet(ctx);
    const { events } = ctx;
    events.on('player:jumped', e => {
      if (e.spring && this.id === 'spring') this.pass();
      if (e.wall && this.id === 'chimney' && this.climbed) this.pass();
      if (e.double) this.doubled = true;
    });
    events.on('player:dashed', () => { this.dashed = true; });
    events.on('player:wallrun', e => { if (e.active && this.id === 'wallrun') this.ran = true; });
    events.on('player:slide', e => { if (e.active && this.id === 'slide') this.ran = true; });
    events.on('player:vault', () => { if (this.id === 'vault') this.pass(.35); });
    events.on('player:slam', e => { if (this.id === 'slam' && e.big) this.pass(.7); });
    events.on('player:dropkill', e => { if (this.id === 'plunge' && this.subjects.owns(e.targetUid)) this.pass(1.1); });
    events.on('enemy:hit', ({ enemy, damage: { source }, result }) => {
      if (!this.subjects.owns(enemy.uid)) return;
      switch (this.id) {
        case 'kick': if (isKickKill(source)) this.pass(.85); break;
        case 'roundhouse': if (source === 'roundhouse') this.pass(.85); break;
        case 'sweep': if (source === 'legSweep') this.pass(.85); break;
        case 'knee': if (source === 'kickKnee') this.pass(1.2); break;
        case 'switch': if (source === 'shotgun') this.pass(.7); break;
        case 'tackle': if (source === 'slideTackle') this.pass(.85); break;
        case 'airkick': if (aerial.has(source)) this.pass(.85); break;
        case 'dashkick': if (source === 'kickDash') this.pass(.85); break;
        case 'energy': if (source.startsWith('sword')) this.pass(.9); break;
        case 'armour': if (source === 'smg' && result.armour === 'stopped') this.pass(.8); break;
        case 'ap': if (source === 'smg' && (result.armour === 'through' || result.armour === 'broken')) this.pass(.8); break;
        case 'fire': if (source === 'smg') this.pass(); break;
        case 'focus': if (this.chips.focus) this.pass(.8); break;
      }
    });
    events.on('weapon:fired', e => {
      if (this.id === 'quad' && e.weapon === 'rivet' && this.ctx.player.parked) this.pass(.9);
      if ((this.id === 'blade' && e.weapon === 'sword') || (this.id === 'claymore' && e.weapon === 'greatsword')) this.pass(.85);
    });
    events.on('weapon:reload', e => { if (this.id === 'reload' && e.phase === 'end' && e.weapon === 'smg') this.pass(); });
    events.on('stim:inject', () => { if (this.id === 'stim') this.pass(1.2); });
    events.on('pickup:collected', e => { if (this.id === 'pickup' && e.kind === 'armor') this.pass(); });
    events.on('sonar:ping', () => { if (this.id === 'sonar') this.pass(1.6); });
    events.on('thermal:tap', e => { if (this.id === 'thermal' && e.on) this.pass(2.2); });
    events.on('chip:used', e => { if (this.id === 'blink' && e.id === 'blink') this.pass(.9); });
    events.on('chip:kata', () => { if (this.id === 'kata') this.pass(3); });
    events.on('prisoner:freed', e => { if (this.id === 'release' && this.subjects.owns(e.enemy.uid)) this.pass(1.4); });
    events.on('execution:kill', e => { if (this.id === 'execution' && this.subjects.owns(e.enemy.uid)) this.pass(.9); });
    events.on('vehicle:ordnance', e => {
      if (this.id === 'stomp' && e.vehicleId === 'frame' && e.kind === 'stomp') this.pass(.6);
      if (this.id === 'aegis' && e.vehicleId === 'aegis' && e.kind === 'cannon') this.pass(1.6);
    });
    events.on('callin:used', e => {
      if (e.id === 'airstrike' && this.id === 'airstrike') this.pass(6);
      if (e.id === 'nuke' && this.id === 'nuke') this.requested = true;
    });
    events.on('nuke:detonated', ({ position }) => {
      if (this.id !== 'nuke') return;
      const objects = this.ctx.world.objects;
      objects?.damageExplosivesInRadius(position, 180, 1e5, 'nuke');
      const dressing = this.dressing;
      if (dressing) dressing.visible = false;
      this.pass(7);
    });
  }

  private get id() { return this.row?.id; }
  private get weapons() { return this.ctx.weapons as Weapons; }
  private get chips() { return (this.ctx.contracts as unknown as { chips: Chips }).chips; }
  private get equipment() { return this.ctx.progression as unknown as { loadout: Loadout; pods: DropPods }; }
  private get dressing() { return this.ctx.render.scene?.getObjectByName('fragile-dressing'); }

  private speak(id: 'exit' | 'replacement'): void {
    const line = RETRAINING_LINES.find(l => l.id === 'mission.council.meridian.' + id);
    if (!line) return;
    this.cooldown = 7;
    this.runner.hush();
    this.ui.speak(line, () => {});
  }

  private pass(delay = .38): void {
    if (this.training.trial || !this.row || this.passed >= 0 || this.leaving >= 0 || this.runner.state !== 'running') return;
    this.passed = delay;
    if (delay >= .35) this.training.confirm();
    this.mark('');
    this.ctx.audio.play('ui_toggle', { volume: .42, pitch: 1.2 });
  }

  private resetAttempt(): void {
    this.climbed = this.doubled = this.dashed = this.ran = this.cooked = this.requested = false;
    this.passed = -1;
    this.age = this.delay = 0;
  }

  call(name: string, arg = ''): void {
    if (name !== 'tut.enter') return;
    const trial = this.training.trial;
    const d = trial ? trialSite(trial) : lesson(arg);
    if (!d) throw new Error('Unknown Meridian drill ' + arg);
    const previous = this.row;
    const { id } = d;
    this.mark('');
    this.row = d;
    this.resetAttempt();
    const { player, progression, events } = this.ctx;
    if (trial) {
      this.runner.signal('free-practice');
      this.runner.host.deploy(this.runner.mission.marks[id]!, d.kit);
      if (trial.implant) this.equipment.loadout.fit(trial.implant, true);
      if (trial.support) {
        this.runner.host.callins(false);
        progression.grantCallIn(trial.support);
      }
    }
    if (previous) {
      const seated = (d.ride && previous.ride === d.ride) || (d.chapter === 12 && previous.chapter === 12);
      const transfer = !seated && !walking.includes(id);
      if (transfer) {
        this.fleet.leave();
        this.ui.curtain(.78);
        this.ui.lift(.38);
      }
      if (transfer || previous.kit !== d.kit) this.runner.host.deploy(transfer ? this.runner.mission.marks[id]! : null, d.kit);
      if (previous.id === 'shop') this.equipment.pods.clear();
      if (previous.id === 'jet') this.equipment.loadout.fit('jumpJet', false);
      if (previous.id === 'thermal') this.chips.setThermal(false);
      if (previous.id === 'focus') this.chips.setFocus(false);
    }
    if (id === 'slam' || id === 'plunge') player.pitch = -.55;
    if (id === 'grapple') player.pitch = .2;
    if (id === 'armour' || id === 'ap') player.pitch = -.035;
    if (id === 'nuke') player.pitch = -.19;
    if (id === 'jet') {
      const { loadout } = this.equipment;
      if (!loadout.fit('jumpJet', true) && loadout.openSlot('hardware')) loadout.fit('jumpJet', true);
    }
    if (id === 'reload') {
      const a = this.weapons.ammo('smg');
      a.mag = Math.min(a.mag, Math.ceil(a.magSize * .55));
    }
    if (id === 'shop' && this.ctx.contracts.shop) {
      this.ctx.contracts.shop.earn(1000);
      this.equipment.pods.call(new Vector3(...d.goal!));
    }
    if (id === 'stim') {
      player.health = 35;
      events.emit('player:damaged', { amount: 1, type: 'shock' });
    }
    if (id === 'pickup') {
      player.armor = 0;
      progression.placePickup('armor', new Vector3(...d.goal!));
    }
    if (d.chapter === 7 || id === 'field') {
      const chips = this.chips;
      for (const was of [...chips.rack.fitted]) chips.rack.fit(was, false);
      const chip = trial?.chip ?? (id === 'kata' || id === 'focus' || id === 'blink' ? id : 'sonar');
      chips.rack.fit(chip, true);
      if (id === 'thermal') chips.rack.fit('thermal', true);
      chips.select(chip);
      chips.chargeChip(chip, 90, 1);
    }
    if (id === 'airstrike' || id === 'nuke') progression.grantCallIn(id);
    if (id !== 'stim' && id !== 'pickup' && player.alive) player.health = player.maxHealth;
    this.fleet.enter(d, this.training.trial?.frame);
    this.subjects.enter(trial?.frame ? 'arms' : id);
    if (trial?.power && d.goal) progression.placePickup(trial.power, new Vector3(...d.goal));
    if (trial?.perk) progression.grant(trial.perk);
    this.training.enter(d);
    this.guide(d);
  }

  private retry(d: Drill): void {
    this.fleet.leave();
    this.runner.host.deploy(this.runner.mission.marks[d.id]!, d.kit);
    if (d.id === 'grapple') this.ctx.player.pitch = .2;
    if (d.id === 'slam' || d.id === 'plunge') this.ctx.player.pitch = -.55;
    this.resetAttempt();
    this.fleet.enter(d, this.training.trial?.frame);
    this.training.coach();
    this.training.reveal();
    this.ctx.hud.feed('RESET  /  ' + d.title, cyan);
  }

  private mark(text: string): void {
    if (text === this.label) return;
    this.unmark?.();
    this.label = text;
    this.unmark = text ? this.ctx.hud.follow(this.pin, text, cyan, false, true) : undefined;
  }

  private guide(d: Drill): void {
    const vehicle = this.fleet.marker;
    const target = this.subjects.target;
    const { player } = this.ctx;
    if (vehicle) {
      this.pin.copy(vehicle).y += d.ride ? 3.4 : 6;
      this.mark('BOARD');
    } else if (this.training.trial?.power) {
      const power = this.training.trial.power;
      const capsule = this.ctx.progression.pickups.find(p => p.kind === power && p.active);
      if (capsule) this.pin.copy(capsule.position).y += .9;
      this.mark(capsule ? 'CAPSULE' : '');
    } else if (d.id === 'shop' && (this.equipment.pods.supplyNear || !this.ctx.contracts.shop)) {
      // The pod has its own interaction marker once the doors open.
      this.mark('');
    } else if (d.goal && !player.parked) {
      this.pin.set(...d.goal).y += .7;
      this.mark(d.id === 'after' ? 'EXIT' : d.id === 'shop' ? 'SUPPLY' : d.id === 'pickup' ? 'ARMOUR' : '◆');
    } else if (target && !player.parked && d.id !== 'sonar' && d.id !== 'thermal' && d.id !== 'kata' && d.id !== 'nuke' &&
      player.position.distanceToSquared(target.position) > 10) {
      this.pin.copy(target.position).y += 2.45;
      this.mark(d.chapter === 8 && d.id !== 'surrender' ? 'WITNESS' : 'SUBJECT');
    } else this.mark('');
    if (this.training.trial) return;
    if (d.id === 'wallrun' && this.ran) this.training.coach('Look down the strip. {jump} off, then {dash} toward the blue deck.');
    else if (d.id === 'dash' && this.doubled) this.training.coach(this.dashed ? 'Land on the blue deck. You can use a second {dash}.' : 'Now use {dash} toward the blue deck.');
    else if (d.id === 'chimney' && this.climbed) this.training.coach('Tap {jump} on the wall to kick off.');
    else if (d.id === 'unmount') this.training.coach(this.fleet.needsBoard ? 'Board the tripod with {interact}, then tap again to leave.' : '');
    else if (d.ride || d.chapter === 12) {
      const reboard = vehicle && !this.fleet.needsBoard;
      this.training.coach(reboard ? 'Return to the marked machine. Press {interact} to board again.' : '');
    }
  }

  private mobility(d: Drill): void {
    const p = this.ctx.player;
    const { y, z } = p.position;
    switch (d.id) {
      case 'intake': if (z <= -.7) this.pass(.05); break;
      case 'crouch': if (z <= -9.35) this.pass(.05); break;
      case 'vault': if (z < -19 && p.grounded) this.retry(d); break;
      case 'slide':
        if (z < -34.25) {
          if (this.ran) this.pass(.05);
          else this.retry(d);
        }
        break;
      case 'mantle': if (y >= 2.7 && z < -43 && p.grounded) this.pass(.05); break;
      case 'dash':
        if (z < -67 && p.grounded) {
          if (this.doubled && this.dashed) this.pass(.05);
          else this.retry(d);
        }
        break;
      case 'wallrun':
        if (z < -96 && p.grounded) {
          if (this.ran) this.pass(.05);
          else this.retry(d);
        }
        break;
      case 'chimney':
        if (p.clinging || p.climbing) this.climbed = true;
        if (y >= 8.9 && p.grounded) this.pass();
        break;
      case 'plunge': case 'slam': if (y < .5 && p.grounded && !p.parked && this.age > .4) this.retry(d); break;
      case 'rocket': if (y >= 5.9 && z < -134 && p.grounded) this.pass(.05); break;
      case 'jet': if (y >= 11.9 && z < -144 && p.grounded) this.pass(.6); break;
      case 'hang':
        if (p.hanging) this.pass(1.4);
        else if (z < -70 && p.grounded) this.retry(d);
        break;
      case 'pipe': if (p.pipeClimbing && y > 2.7) this.pass(.9); break;
      case 'spring': if (z < -164 && p.grounded) this.retry(d); break;
    }
  }

  private supply(d: Drill): void {
    const { player, progression } = this.ctx;
    const w = this.weapons;
    // Issue the second blade as a pickup so the checkpoint starts with one weapon per slot.
    if (d.id === 'claymore' && !w.owned.has('greatsword')) w.give('greatsword');
    for (const weapon of d.kit.weapons) {
      if (!w.owned.has(weapon)) w.give(weapon);
      const a = w.ammo(weapon);
      if (!a.reserve && a.maxReserve > 0) a.reserve = a.maxReserve;
    }
    // A dropped weapon can lose the fitted upgrade along with the gun.
    if (d.id !== 'shop') for (const mod of d.kit.mods ?? []) {
      if (!w.fitted.has(mod)) { w.grantMod(mod); w.fitMod(mod, true); }
    }
    switch (d.id) {
      case 'grapple': if (w.harpoon.reeling && this.ctx.player.position.z < -85) this.pass(.55); break;
      case 'guard': if (w.guarding) this.pass(.45); break;
      case 'parry': if (w.parrying) this.pass(.65); break;
      case 'iaido': if (w.dashSlashing) this.pass(.85); break;
      case 'lane': if (w.current === 'smg' && w.aim > .66 && this.ctx.input.isDown('dash')) this.pass(); break;
      case 'shop': {
        const shop = this.ctx.contracts.shop;
        if (!shop) {
          this.training.coach('Procurement is disabled for this run. The next drill supplies AP rounds automatically.');
          if (this.age > 3) this.pass();
        } else if (w.fitted.has('smgAp')) this.pass();
        break;
      }
      case 'grenade':
        if (w.grenadeCooking) this.cooked = true;
        else if (this.cooked && !this.ctx.input.isDown('grenade')) this.pass(3);
        else if (this.cooked) this.cooked = false;
        else if (!w.grenades) w.addGrenades(2);
        break;
      case 'stim':
        if (!progression.stims.count) progression.stims.give(1);
        player.health = Math.min(player.health, 45);
        break;
      case 'pickup':
        if (!progression.pickups.some(p => p.kind === 'armor' && p.active)) {
          player.armor = 0;
          progression.placePickup('armor', new Vector3(...d.goal!));
        }
        break;
      case 'focus': if (!this.chips.focus) this.chips.chargeChip('focus', .2, .04); break;
      case 'kata': this.chips.chargeChip('kata', 1); break;
      case 'airstrike': case 'nuke':
        if (!this.requested && !progression.targeting && !progression.callIns.has(d.id)) progression.grantCallIn(d.id);
        break;
    }
  }

  update(dt: number): void {
    const d = this.row;
    if (!d || this.runner.state !== 'running') return;
    const { player, time } = this.ctx;
    const { x, y, z } = player.position;
    const elapsed = time.realDt;
    this.cooldown -= elapsed;
    if (this.leaving >= 0 || (!player.parked && z > 16 && Math.abs(x) < 2)) {
      if (this.leaving < 0) {
        this.leaving = 0;
        if (d.id === 'after') this.training.finish();
        this.training.hide();
        this.mark('');
        this.speak('exit');
      }
      this.leaving += elapsed;
      this.ui.curtain(Math.min(1, this.leaving / 1.4));
      if (this.leaving > 4) (this.ctx.hud as Hud).quitToMenu();
      return;
    }
    if (this.passed >= 0) {
      this.passed = Math.max(0, this.passed - elapsed);
      if (!this.passed && !(player.parked && (d.id === 'execution' || d.id === 'plunge'))) {
        this.training.pass();
        this.runner.signal('qualified');
      }
      return;
    }
    this.age += elapsed;
    if (this.age > 12 && !this.training.trial) this.training.reveal();
    const trial = this.training.trial;
    if (this.subjects.tick(dt)) {
      if (trial) this.subjects.enter('field');
      else this.pass(d.id === 'capture' ? 1.7 : .45);
    }
    if (trial) {
      const { progression } = this.ctx;
      if (trial.power && d.goal && this.age > 3) {
        const available = progression.pickups.some(p => p.kind === trial.power && p.active);
        if (!available && !progression.isActive(trial.power)) {
          progression.placePickup(trial.power, new Vector3(...d.goal));
          this.age = 0;
        }
      }
      if (trial.perk && !progression.isActive(trial.perk) && this.age > 12) {
        progression.grant(trial.perk);
        this.age = 0;
      }
      if (this.weapons.grenades < 1 && !this.weapons.grenadeCooking) this.weapons.addGrenades(2);
      if (trial.support && !this.ctx.progression.targeting && !this.ctx.progression.callIns.has(trial.support)
        && !player.parked && this.age > 12) {
        this.ctx.progression.grantCallIn(trial.support);
        this.age = 0;
      }
    }
    if (this.fleet.tick(d)) this.pass(d.id === 'pod' ? 2.4 : ['lancer', 'raptor', 'warthog', 'hornet', 'bastion', 'moto'].includes(d.id) ? 1.5 : .45);
    if (this.passed >= 0) return;
    if (this.fleet.lost(d)) { this.retry(d); return; }
    if (!player.parked && !d.ride && d.chapter !== 12) {
      const lost = y < -1.3 || Math.abs(x - d.start[0]) > 30 || Math.abs(z - d.start[2]) > 55 ||
        (d.id === 'jet' && y < 4.5) || (d.id === 'nuke' && y < 5.5 && !this.requested);
      this.delay = lost ? this.delay + elapsed : 0;
      if (this.delay > .15) { this.retry(d); return; }
      this.mobility(d);
      this.supply(d);
    }
    if (this.passed < 0) this.guide(d);
  }

  clear(): void {
    this.row = undefined;
    this.leaving = -1;
    this.mark('');
    this.training.hide();
    this.fleet.clear();
    this.subjects.clear();
    const dressing = this.dressing;
    if (dressing) dressing.visible = true;
  }
}
