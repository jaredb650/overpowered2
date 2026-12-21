/**
 * The gunner's overlay. It takes the place of the on-foot widgets while the player is in a seat, and it runs after the
 * camera, so the brackets are on this frame's picture and not the last one. Everything here is a transform or a guarded
 * write, as in the rest of the HUD.
 */
import * as THREE from 'three';
import type { Action, Ctx } from '../core/contracts';
import type { MissileTarget, SeatPanel } from '../core/gameplay';
import { Flag, Label, Meter, Num, Shown, div, markup, span } from '../ui/dom';
import type { DriveVehicleId, HudViewMode } from './drive/types';
import { getMountHud, type EmplacementKind } from './emplacements/types';
import type { GunnerSeat, SeatRig } from './seat';
import { EnemyBracketPool, MAX_ENEMY_BRACKETS, VehicleVision } from './vision';
import { FrameConsole } from './frameConsole';
import './gunner.css';
import './frameConsole.css';

export type GunnerTone = 'thermal' | 'door' | 'mount' | 'gunship' | 'frame' | 'vehicle';

export interface GunnerWeapon {
  name: string;
  ammo: number;
  max: number;
  /** 0..1 through a reload, or -1 with none running. Left out for a gun that never reloads. */
  reload?: number;
  /** The gun the trigger fires, where there is a choice. */
  selected?: boolean;
}

const MAX_MARKS = 8;
const MAX_WEAPONS = 8;
const MAX_LEADS = 6;
const EDGE = 0.92;

const RETICLES: Readonly<Record<GunnerTone, string>> = {
  thermal: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-62-62h20M-62-62v20M62-62h-20M62-62v20M-62 62h20M-62 62v-20M62 62h-20M62 62v-20M-30 0h-16M30 0h16M0-30v-16M0 30v16"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  gunship: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-90 0h-40M90 0h40M0-90v-40M0 90v40M-14 0h-40M14 0h40M0-14v-40M0 14v40M-62-62h16M-62-62v16M62-62h-16M62-62v16M-62 62h16M-62 62v-16M62 62h-16M62 62v-16"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  door: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="34"/><path d="M-46 0h-14M46 0h14M0-46v-14M0 46v14"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  mount: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-30 0h-18M30 0h18M0 30v18"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  frame: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-44-20v-12h12M44-20v-12h-12M-44 20v12h12M44 20v12h-12M-22 0h-10M22 0h10M0 14v10"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  vehicle: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="24" stroke-dasharray="10 8"/><path d="M-42 0h-14M42 0h14M0-42v-14M0 42v14"/><rect x="-1.8" y="-1.8" width="3.6" height="3.6"/></svg>`,
};

/** Calibrated per-seat reticles for driveable vehicles (Fighter HUD, MBT mil-dot, AA radar, Mortar, FLIR, Mount). */
const VEHICLE_RETICLES: Readonly<Record<HudViewMode, string>> = {
  standard: RETICLES.vehicle,
  emplacement: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="18"/><path d="M-34 0h-10M34 0h10M0 24v12"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  thermal: RETICLES.thermal,
  chopper: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-76-52v-16h16M76-52v-16h-16M-76 52v16h16M76 52v16h-16M-54 0h34M20 0h34M0-46v28M0 18v32M-12 24h24M-8 38h16"/><circle r="10"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  tank: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-86 0h66M20 0h66M0-60v44M0 14v72M-16 28h32M-11 46h22M-7 64h14M-62-44v-16h16M62-44v-16h-16M-62 44v16h16M62 44v16h-16"/><polygon points="0,-6 6,6 -6,6"/></svg>`,
  aa: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="48" stroke-dasharray="8 6"/><circle r="20"/><path d="M-68 0h16M52 0h16M0-68v16M0 52v16"/><rect x="-1.8" y="-1.8" width="3.6" height="3.6"/></svg>`,
  mortar: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-64 0h44M20 0h44M0-72v52M0 20v56M-26-36a44 44 0 0 1 52 0M-38-18h14M24-18h14M-20 34h40M-12 52h24"/><circle r="6"/></svg>`,
  fighter: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"><circle r="14"/><path d="M-34 0h16M18 0h16M0-32v14M0 18v14M-44-6l10 6-10 6M44-6l-10 6 10 6"/><rect x="-1.6" y="-1.6" width="3.2" height="3.2"/></svg>`,
  passenger: `<svg class="gn-ret" viewBox="-100 -100 200 200" aria-hidden="true"></svg>`,
};

const PITCH_LADDER_SVG = `<svg class="gn-jet-svg" viewBox="-140 -140 280 280" aria-hidden="true">
  <path d="M-110 0h72M38 0h72"/>
  <path d="M-64-32h32v8M32-32h32v8M-64-64h32v8M32-64h32v8M-64-96h32v8M32-96h32v8"/>
  <path stroke-dasharray="6 5" d="M-64 32h32v-8M32 32h32v-8M-64 64h32v-8M32 64h32v-8M-64 96h32v-8M32 96h32v-8"/>
</svg>`;

/**
 * Bespoke 1P inside-cockpit canopy, glare shield, HUD combiner glass & MFD silhouette overlays per aircraft.
 * Keeps the central sightline completely unobstructed while giving every airframe an authentic cockpit interior!
 */
const COCKPIT_OVERLAYS: Readonly<Partial<Record<DriveVehicleId, string>>> = {
  // F-22 Raptor: Frameless stealth gold-tinted bubble canopy, faceted stealth glare shield, sleek HUD glass & twin cyan MFDs.
  raptor: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="rap-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e5b84b" stop-opacity="0.16"/>
        <stop offset="22%" stop-color="#e5b84b" stop-opacity="0.03"/>
        <stop offset="100%" stop-color="#0b151e" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="rap-dash" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#19232d"/>
        <stop offset="100%" stop-color="#080c11"/>
      </linearGradient>
    </defs>
    <rect width="1600" height="900" fill="url(#rap-gold)"/>
    <path d="M0 0 H1600 V16 Q800 44 0 16 Z" fill="#0d131a" opacity="0.88"/>
    <path d="M0 900 V690 L130 756 L475 756 L615 724 L985 724 L1125 756 L1470 756 L1600 690 V900 Z" fill="url(#rap-dash)" stroke="#2b3c4d" stroke-width="3"/>
    <path d="M635 724 L670 546 L930 546 L965 724" fill="rgba(56,232,255,0.035)" stroke="rgba(82,255,168,0.42)" stroke-width="2.2"/>
    <path d="M625 724 L658 552 M975 724 L942 552" stroke="#22303c" stroke-width="7" stroke-linecap="round"/>
    <polygon points="390,774 590,774 580,876 376,876" fill="#06141a" stroke="#38e8ff" stroke-opacity="0.45" stroke-width="2"/>
    <polygon points="1010,774 1210,774 1224,876 1020,876" fill="#06141a" stroke="#52ff88" stroke-opacity="0.45" stroke-width="2"/>
    <rect x="650" y="756" width="300" height="84" rx="4" fill="#071318" stroke="#2e4454" stroke-width="2"/>
    <path d="M404 824 H574 M412 802 H520 M1030 806 H1196 M1038 834 H1148" stroke="#38e8ff" stroke-opacity="0.26" stroke-width="2"/>
    <circle cx="678" cy="778" r="5" class="gn-ck-lamp"/>
    <circle cx="922" cy="778" r="5" class="gn-ck-lamp"/>
    <path d="M18 0 L68 725 M1582 0 L1532 725" stroke="#18222c" stroke-width="14" opacity="0.55"/>
  </svg>`,

  // F/A-18E Super Hornet: Classic carrier fighter arched canopy bow + twin canopy mirrors + rugged glare shield & green DDIs.
  hornet: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <path d="M-20 190 Q800 -55 1620 190 L1620 150 Q800 -95 -20 150 Z" fill="#13181e" stroke="#2f3b48" stroke-width="2.5"/>
    <path d="M62 152 L132 764 M1538 152 L1468 764" stroke="#151b22" stroke-width="24"/>
    <rect x="520" y="54" width="68" height="24" rx="6" fill="#1b222b" stroke="#3d4d5e" stroke-width="2"/>
    <rect x="1012" y="54" width="68" height="24" rx="6" fill="#1b222b" stroke="#3d4d5e" stroke-width="2"/>
    <rect x="766" y="42" width="68" height="22" rx="5" fill="#1b222b" stroke="#3d4d5e" stroke-width="2"/>
    <path d="M0 900 V712 L135 762 L580 762 L630 718 L970 718 L1020 762 L1465 762 L1600 712 V900 Z" fill="#11161c" stroke="#2d3844" stroke-width="3"/>
    <path d="M645 718 L672 548 L928 548 L955 718" fill="rgba(82,255,136,0.03)" stroke="rgba(82,255,136,0.44)" stroke-width="2.2"/>
    <path d="M636 718 L660 554 M964 718 L940 554" stroke="#202933" stroke-width="8" stroke-linecap="round"/>
    <rect x="408" y="780" width="184" height="96" rx="4" fill="#07160d" stroke="#52ff88" stroke-opacity="0.45" stroke-width="2"/>
    <rect x="1008" y="780" width="184" height="96" rx="4" fill="#07160d" stroke="#52ff88" stroke-opacity="0.45" stroke-width="2"/>
    <rect x="660" y="746" width="280" height="92" rx="4" fill="#09130f" stroke="#2c3d35" stroke-width="2"/>
    <circle cx="620" cy="610" r="4" fill="#ff9f1c" opacity="0.72"/>
    <circle cx="620" cy="628" r="4" fill="#52ff88" opacity="0.82"/>
  </svg>`,

  // AV-8B Harrier: Tight curved VTOL canopy hoop, raised boxy HUD combiner, compact jump-jet console.
  harrier: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <path d="M84 900 Q112 150 800 34 Q1488 150 1516 900" fill="none" stroke="#161b1f" stroke-width="28"/>
    <path d="M98 900 Q126 164 800 48 Q1474 164 1502 900" fill="none" stroke="#313c44" stroke-width="3"/>
    <path d="M0 900 V738 L120 770 L610 770 L650 726 L950 726 L990 770 L1480 770 L1600 738 V900 Z" fill="#12171b" stroke="#2c363e" stroke-width="3"/>
    <path d="M664 726 L682 554 L918 554 L936 726" fill="rgba(82,255,136,0.035)" stroke="rgba(82,255,136,0.45)" stroke-width="2.2"/>
    <rect x="444" y="786" width="156" height="86" rx="3" fill="#08140d" stroke="#52ff88" stroke-opacity="0.42" stroke-width="2"/>
    <rect x="1000" y="786" width="156" height="86" rx="3" fill="#08140d" stroke="#ffb84d" stroke-opacity="0.42" stroke-width="2"/>
    <rect x="674" y="752" width="252" height="84" rx="3" fill="#0b1114" stroke="#2d3b44" stroke-width="2"/>
  </svg>`,

  // A-10 Warthog: Heavy armored titanium-bathtub squared windshield pillars, thick upper brow & analog CAS dashboard.
  warthog: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 0 H1600 V72 L1340 108 H260 L0 72 Z" fill="#171b18" stroke="#333c34" stroke-width="3"/>
    <path d="M192 900 L254 96 L286 96 L228 900 Z" fill="#151916" stroke="#333c34" stroke-width="2.5"/>
    <path d="M1408 900 L1346 96 L1314 96 L1372 900 Z" fill="#151916" stroke="#333c34" stroke-width="2.5"/>
    <path d="M0 900 V716 L220 756 L600 756 L638 712 L962 712 L1000 756 L1380 756 L1600 716 V900 Z" fill="#141815" stroke="#364037" stroke-width="3"/>
    <path d="M654 712 L674 550 L926 550 L946 712" fill="rgba(82,255,136,0.035)" stroke="rgba(82,255,136,0.46)" stroke-width="2.4"/>
    <circle cx="465" cy="818" r="32" fill="#0a100c" stroke="#52ff88" stroke-opacity="0.4" stroke-width="2"/>
    <circle cx="545" cy="818" r="28" fill="#0a100c" stroke="#ffb84d" stroke-opacity="0.4" stroke-width="2"/>
    <rect x="1028" y="778" width="166" height="92" rx="3" fill="#09140b" stroke="#52ff88" stroke-opacity="0.45" stroke-width="2"/>
    <rect x="668" y="742" width="264" height="86" rx="3" fill="#0d120e" stroke="#313d33" stroke-width="2"/>
  </svg>`,

  // B-1B Lancer: Strategic supersonic bomber flight deck with overhead panel, twin-pane mullion & panoramic dash.
  lancer: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 0 H1600 V116 L1280 144 H320 L0 116 Z" fill="#13171d" stroke="#2c3542" stroke-width="3"/>
    <path d="M786 132 H814 L808 265 H792 Z" fill="#151a21" stroke="#303a47" stroke-width="2"/>
    <path d="M0 116 L124 762 L84 768 L0 260 Z" fill="#13171d"/>
    <path d="M1600 116 L1476 762 L1516 768 L1600 260 Z" fill="#13171d"/>
    <path d="M0 900 V734 L160 756 H1440 L1600 734 V900 Z" fill="#11151b" stroke="#2f3a48" stroke-width="3"/>
    <rect x="290" y="778" width="240" height="88" rx="4" fill="#081218" stroke="#52ff88" stroke-opacity="0.4" stroke-width="2"/>
    <rect x="1070" y="778" width="240" height="88" rx="4" fill="#081218" stroke="#ff9f1c" stroke-opacity="0.4" stroke-width="2"/>
    <rect x="590" y="774" width="420" height="92" rx="4" fill="#091016" stroke="#304052" stroke-width="2"/>
    <path d="M480 42 H1120 M520 74 H1080" stroke="#39495c" stroke-width="2" stroke-dasharray="16 14" opacity="0.55"/>
  </svg>`,

  // Kestrel Attack Gunship: Faceted Apache-style armored flat-glass canopy struts & warm amber gunship MFDs.
  kestrel: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 0 H1600 V88 L1380 124 H220 L0 88 Z" fill="#161512" stroke="#3d372c" stroke-width="3"/>
    <path d="M148 900 L226 112 L258 112 L184 900 Z" fill="#171612" stroke="#3d372c" stroke-width="2.5"/>
    <path d="M1452 900 L1374 112 L1342 112 L1416 900 Z" fill="#171612" stroke="#3d372c" stroke-width="2.5"/>
    <path d="M0 900 V730 L205 760 H1395 L1600 730 V900 Z" fill="#13120f" stroke="#3d362a" stroke-width="3"/>
    <rect x="380" y="782" width="190" height="90" rx="4" fill="#161006" stroke="#ffb84d" stroke-opacity="0.48" stroke-width="2"/>
    <rect x="1030" y="782" width="190" height="90" rx="4" fill="#161006" stroke="#ffb84d" stroke-opacity="0.48" stroke-width="2"/>
    <rect x="640" y="774" width="320" height="94" rx="4" fill="#120e08" stroke="#3f3626" stroke-width="2"/>
  </svg>`,

  // Valkyrie Transport: Wide tactical utility helicopter cockpit with overhead switch console & center brow brace.
  valkyrie: `<svg class="gn-cockpit-svg" viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 0 H1600 V106 L1390 132 H210 L0 106 Z" fill="#151713" stroke="#343b2e" stroke-width="3"/>
    <path d="M110 900 L185 118 L215 118 L145 900 Z" fill="#151713" stroke="#343b2e" stroke-width="2.5"/>
    <path d="M1490 900 L1415 118 L1385 118 L1455 900 Z" fill="#151713" stroke="#343b2e" stroke-width="2.5"/>
    <path d="M0 900 V738 L160 764 H1440 L1600 738 V900 Z" fill="#131512" stroke="#343b2e" stroke-width="3"/>
    <rect x="420" y="784" width="180" height="84" rx="4" fill="#131109" stroke="#ffb84d" stroke-opacity="0.44" stroke-width="2"/>
    <rect x="1000" y="784" width="180" height="84" rx="4" fill="#131109" stroke="#ffb84d" stroke-opacity="0.44" stroke-width="2"/>
    <rect x="650" y="778" width="300" height="88" rx="4" fill="#10120e" stroke="#353d30" stroke-width="2"/>
    <path d="M540 44 H1060 M580 74 H1020" stroke="#535e4a" stroke-width="2" stroke-dasharray="14 12" opacity="0.5"/>
  </svg>`,
};

const _p = new THREE.Vector3();
class Mark {
  readonly el = div('gn-mark');
  private readonly shown = new Shown(this.el, 'block');

  place(x: number, y: number): void {
    this.shown.set(true);
    this.el.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0) rotate(45deg)`;
  }

  hide(): void {
    this.shown.set(false);
  }
}

class LeadPip {
  readonly el = div('gn-lead');
  private readonly shown = new Shown(this.el, 'block');

  place(x: number, y: number): void {
    this.shown.set(true);
    this.el.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  }

  hide(): void {
    this.shown.set(false);
  }
}

class WeaponRow {
  readonly el: HTMLElement;
  private name: Label;
  private ammo: Num;
  private readonly capacity = new Label(span('fc-capacity'));
  private lastMax = -1;
  private bar: Meter;
  private dry: Flag;
  private selected: Flag;
  private loading: Flag;
  private shown: Shown;

  constructor() {
    const name = span('gn-wname');
    const ammo = span('gn-wammo');
    const fill = div('gn-wfill');
    this.el = div('gn-weapon', name, ammo, this.capacity.el, div('gn-wbar', fill));
    this.name = new Label(name);
    this.ammo = new Num(ammo);
    this.bar = new Meter(fill);
    this.dry = new Flag(this.el, 'dry');
    this.selected = new Flag(this.el, 'sel');
    this.loading = new Flag(this.el, 'loading');
    this.shown = new Shown(this.el, 'grid');
  }

  update(w: GunnerWeapon | undefined, frame: boolean): void {
    this.shown.set(!!w);
    if (!w) return;
    const loading = (w.reload ?? -1) >= 0;
    this.name.set(w.name);
    this.ammo.set(w.ammo);
    if (frame && this.lastMax !== w.max) {
      this.lastMax = w.max;
      this.capacity.set(w.max === 100 ? '%' : '/' + w.max);
    }
    this.bar.set(loading ? w.reload! : w.ammo / w.max);
    this.dry.set(w.ammo <= 0 && !loading);
    this.loading.set(loading);
    this.selected.set(w.selected === true);
  }
}

export class GunnerHud implements SeatPanel {
  readonly el: HTMLElement;
  private readonly brackets: EnemyBracketPool;
  private readonly marks: Mark[] = [];
  private readonly leads: LeadPip[] = [];
  private readonly body: HTMLElement;
  private readonly legs: HTMLElement;
  private readonly legsShown: Shown;
  private readonly hullShown: Shown;
  private readonly hullBar: Meter;
  private readonly hullText: Label;
  private readonly hullLow: Flag;
  private readonly hullCrit: Flag;
  private readonly fDrive: Label;
  private readonly fSpeed: Label;
  private readonly fBoost: Label;
  private readonly fReserve: Meter;
  private readonly fBoosting: Flag;
  private readonly fFocus: Label;
  private readonly duelShown: Shown;
  private readonly rivalName: Label;
  private readonly rivalCue: Label;
  private readonly rivalBar: Meter;
  private readonly rivalOpen: Flag;
  private readonly strainShown: Shown;
  private readonly strainLabel: Label;
  private readonly strainBar: Meter;
  private readonly fLocked: Flag;
  private readonly fHullBox: Shown;
  private readonly fHullHp: Num;
  private readonly fHullMax = new Num(span('fc-max'));
  private readonly fHullBar: Meter;
  private readonly fHullLow: Flag;
  private readonly partTorso: SVGElement;
  private legProfile = '';
  private readonly partLeftLeg: SVGElement;
  private readonly partRightLeg: SVGElement;
  private readonly partPod: SVGElement;
  private readonly hullWarn: Label;
  private readonly hullWarnShown: Shown;
  private readonly console: FrameConsole;
  private readonly vehBox: Shown;
  private readonly vehSpd: Num;
  private readonly vehBoost: Meter;
  private readonly vehBoosting: Flag;
  private readonly vehSeat: Label;
  private readonly vehSpecial: Label;
  private readonly vehSpecialActive: Flag;
  private readonly vehSpecialCool: Flag;
  private readonly vehCam: Label;
  private readonly vehVision: Label;
  private readonly vehVisionActive: Flag;
  private readonly vehVisionOff: Flag;
  private readonly chargeBox: Shown;
  private readonly chargeBar: Meter;
  private readonly mslWarn: Shown;
  private readonly mslWarnText: Label;
  private readonly mslWarnLock: Flag;
  private readonly jetBox: Shown;
  private readonly jetLadder: HTMLElement;
  private readonly jetSpdVal: Num;
  private readonly jetAltVal: Num;
  private readonly jetModeBadge: Label;
  private readonly jetModeManeuver: Flag;
  private readonly vehManeuver: Label;
  private readonly vehManeuverShown: Shown;
  private readonly vehManeuverActive: Flag;
  private readonly cockpitEl: HTMLElement;
  private readonly cockpitShown: Shown;
  private readonly cockpitManeuver: Flag;
  private cockpitId: DriveVehicleId | null = null;
  private readonly ccipEl: HTMLElement;
  private readonly ccipShown: Shown;
  private readonly ccipLabel: Label;
  private readonly ccipNapalm: Flag;
  private readonly gunPipEl: HTMLElement;
  private readonly gunPipShown: Shown;
  private readonly lockEl: HTMLElement;
  private readonly lockShown: Shown;
  private readonly lockLabel: Label;
  private readonly rows: WeaponRow[] = [];
  private readonly reticleHost: HTMLElement;
  private readonly label: Label;
  private readonly seconds: Num;
  private readonly range: Num;
  private readonly altitude: Num;
  private readonly heading: Num;
  private readonly zoom: Label;
  private readonly hint: Label;
  private readonly timeBar: Meter;
  private readonly spin: Meter;
  private readonly spinShown: Shown;
  private readonly boarding: Flag;
  private readonly warning: Flag;
  private readonly hot: Flag;
  private readonly inverted: Flag;
  private readonly visionOff: Flag;
  private readonly mortarBox: Shown;
  private readonly mortarRange: Label;
  private readonly mortarTof: Label;
  private width = 1;
  private height = 1;
  private tone: GunnerTone | null = null;
  private mountKind: EmplacementKind | null = null;
  private vMode: HudViewMode | null = null;
  private baseHint = '';
  private lastHintBase = '';
  private lastHintVision: boolean | null = null;
  private lastHintKey = '';
  private visionKeyQueued = false;

  constructor(private readonly ctx: Ctx, private readonly rig: SeatRig) {
    const tags = div('gn-tags');
    this.brackets = new EnemyBracketPool(tags, MAX_ENEMY_BRACKETS);
    this.body = div('gn-body', span('', 'YOU'));
    tags.append(this.body);
    for (let i = 0; i < MAX_MARKS; i++) {
      const mark = new Mark();
      this.marks.push(mark);
      tags.append(mark.el);
    }
    for (let i = 0; i < MAX_LEADS; i++) {
      const pip = new LeadPip();
      this.leads.push(pip);
      tags.append(pip.el);
    }

    // Fighter Jet CCIP Bomb Impact Reticle, Boresight Gun-Tracking Pipper & Lock-On Target Diamond (projected in screen space).
    const ccipLbl = span('gn-ccip-lbl', 'CCIP HE');
    this.ccipEl = div('gn-ccip', ccipLbl);
    this.gunPipEl = div('gn-gunpip', span('gn-gunpip-lbl', 'GUN'));
    const lockLbl = span('gn-lock-lbl');
    this.lockEl = div('gn-lock', lockLbl);
    tags.append(this.ccipEl, this.gunPipEl, this.lockEl);

    for (let i = 0; i < MAX_WEAPONS; i++) this.rows.push(new WeaponRow());

    const label = span('gn-label');
    const seconds = span('gn-sec');
    const timeFill = div('gn-tfill');
    const hullFill = div('gn-hfill');
    const hullVal = span('gn-hval');
    const hull = div('gn-hull', span('gn-hkey', 'HULL'), div('gn-hbar', hullFill), hullVal);
    const range = span('gn-val');
    const altitude = span('gn-val');
    const heading = span('gn-val');
    const zoom = span('gn-val');
    const hint = div('gn-hint');
    const spinFill = div('gn-sfill');
    const spin = div('gn-spin', spinFill);
    this.reticleHost = div('gn-reticle');
    this.legs = div('gn-legtick');
    const legs = div('gn-legs', this.legs);

    // Distraint Frame hull integrity + schematic diagram + warnings + boot sequence.
    const drive = span('gn-drive-name');
    const speed = span('gn-drive-speed');
    const boost = span('gn-drive-boost');
    const reserve = div('gn-drive-fill');
    const focus = div('gn-focus');
    const name = span('gn-rival-name'), cue = span('gn-rival-cue'), impact = div('gn-impact-fill');
    const duel = div('gn-duel', name, cue, div('gn-impact-track', impact));
    this.duelShown = new Shown(duel, 'grid');
    this.rivalName = new Label(name);
    this.rivalCue = new Label(cue);
    this.rivalBar = new Meter(impact);
    this.rivalOpen = new Flag(duel, 'open');
    const strainLabel = span('gn-key'), strainFill = div('gn-impact-fill');
    const strain = div('gn-strain', strainLabel, div('gn-impact-track', strainFill));
    this.strainShown = new Shown(strain, 'block');
    this.strainBar = new Meter(strainFill);
    this.strainLabel = new Label(strainLabel);
    const driveEl = div('gn-drive', drive, speed, boost, div('gn-drive-track', reserve));
    this.fDrive = new Label(drive);
    this.fSpeed = new Label(speed);
    this.fBoost = new Label(boost);
    this.fFocus = new Label(focus);
    this.fReserve = new Meter(reserve);
    this.fBoosting = new Flag(driveEl, 'active');
    this.fLocked = new Flag(this.reticleHost, 'tracking');
    const fHullHp = span('gn-hull-num');
    const fHullFill = div('gn-hull-fill');
    const hullWarn = div('gn-hull-warn');
    const mechSvg = markup(
      `<svg class="gn-mech" viewBox="0 0 80 96" aria-hidden="true">`
      + `<polygon class="gn-p-pod" points="54,8 72,8 72,22 54,22"/>`
      + `<polygon class="gn-p-torso" points="22,16 58,16 64,28 56,50 24,50 16,28"/>`
      + `<rect class="gn-p-visor" x="28" y="26" width="24" height="4"/>`
      + `<polygon class="gn-p-lleg" />`
      + `<polygon class="gn-p-rleg" transform="translate(80 0) scale(-1 1)"/>`
      + `</svg>`,
    );
    const hullEl = div('gn-fhull',
      mechSvg,
      div('gn-hull-meta',
        div('gn-hull-head', span('gn-key', 'HULL'), fHullHp, this.fHullMax.el),
        div('gn-hull-bar', fHullFill), strain,
      ),
    );

    // Viper Particle Lance Charge Bar & Incoming Missile Lock Warning!
    const chargeFill = div('gn-charge-fill');
    const chargeEl = div('gn-charge', span('gn-charge-lbl', 'LANCE CHARGE'), div('gn-charge-bar', chargeFill));
    const mslWarnEl = div('gn-msl-warn', '⚠ MISSILE LOCK // POP [Q] FLARES');

    // 1P inside-cockpit interior overlay (mounted behind HUD reticles & telemetry so instruments stay crisp!).
    this.cockpitEl = div('gn-cockpit');

    // Green Military Fighter Jet HUD (pitch ladder, left airspeed tape, right altitude tape, VTOL/JET/MANEUVER badge).
    this.jetLadder = div('gn-jet-ladder', markup(PITCH_LADDER_SVG));
    const jetSpdNum = span('gn-jet-num');
    const jetAltNum = span('gn-jet-num');
    const jetModeEl = div('gn-jet-mode');
    const jetEl = div('gn-jet',
      div('gn-jet-clip', this.jetLadder),
      div('gn-jet-tape gn-jet-spd', span('gn-jet-tag', 'IAS'), jetSpdNum, span('gn-jet-tag', 'KMH')),
      div('gn-jet-tape gn-jet-alt', span('gn-jet-tag', 'ALT'), jetAltNum, span('gn-jet-tag', 'M')),
      jetModeEl,
    );

    // Driveable vehicle telemetry strip.
    const vehSpdNum = span('gn-veh-num');
    const vehBoostFill = div('gn-veh-bfill');
    const vehSeatEl = span('gn-veh-pill');
    const vehSpecialEl = span('gn-veh-pill');
    const vehManeuverEl = span('gn-veh-pill gn-veh-maneuver');
    const vehCamEl = span('gn-veh-pill');
    const vehVisionEl = span('gn-veh-pill');
    const vehEl = div('gn-veh',
      div('gn-veh-spd', vehSpdNum, span('gn-veh-unit', 'KM/H')),
      div('gn-veh-boost', span('gn-key', 'BOOST'), div('gn-veh-bbar', vehBoostFill)),
      div('gn-veh-meta', vehSeatEl, vehSpecialEl, vehManeuverEl, vehCamEl, vehVisionEl),
    );

    const mortarRangeVal = span('gn-mortar-val');
    const mortarTofVal = span('gn-mortar-val');
    const mortarEl = div('gn-mortar',
      span('gn-mortar-key', 'RANGE'), mortarRangeVal,
      span('gn-mortar-sep', '//'),
      span('gn-mortar-key', 'TOF'), mortarTofVal,
    );

    this.console = new FrameConsole(spin,
      div('gn-arms', ...this.rows.map(r => r.el)),
      hullEl, driveEl, div('gn-read',
        div('gn-row', span('gn-key', 'RNG'), range),
        div('gn-row', span('gn-key', 'ALT'), altitude),
        div('gn-row', span('gn-key', 'HDG'), heading),
        div('gn-row', span('gn-key', 'MAG'), zoom),
      ),
    );
    this.el = div('gn',
      this.cockpitEl,
      div('gn-corner gn-tl'), div('gn-corner gn-tr'), div('gn-corner gn-bl'), div('gn-corner gn-br'),
      tags,
      jetEl,
      this.reticleHost,
      mortarEl,
      chargeEl,
      mslWarnEl,
      div('gn-top', label, div('gn-time', div('gn-tbar', timeFill), seconds), hull, legs),
      focus, duel,
      hullWarn,
      vehEl,
      this.console.weapons,
      this.console.systems,
      this.console.deck,
      hint,
      div('gn-uplink', 'UPLINK'),
    );

    this.label = new Label(label);
    this.seconds = new Num(seconds);
    this.range = new Num(range);
    this.altitude = new Num(altitude);
    this.heading = new Num(heading);
    this.zoom = new Label(zoom);
    this.hint = new Label(hint);
    this.timeBar = new Meter(timeFill);
    this.hullBar = new Meter(hullFill);
    this.hullText = new Label(hullVal);
    this.hullShown = new Shown(hull, 'grid');
    this.hullLow = new Flag(this.el, 'hull-low');
    this.hullCrit = new Flag(this.el, 'hull-crit');
    this.spin = new Meter(spinFill);
    this.spinShown = new Shown(spin, 'block');
    this.boarding = new Flag(this.el, 'boarding');
    this.warning = new Flag(this.el, 'warning');
    this.hot = new Flag(this.el, 'hot');
    this.inverted = new Flag(this.el, 'inverted');
    this.visionOff = new Flag(this.el, 'vision-off');
    this.mortarBox = new Shown(mortarEl, 'flex');
    this.mortarRange = new Label(mortarRangeVal);
    this.mortarTof = new Label(mortarTofVal);
    this.legsShown = new Shown(legs, 'block');
    this.fHullBox = new Shown(hullEl, 'flex');
    this.fHullHp = new Num(fHullHp);
    this.fHullBar = new Meter(fHullFill);
    this.fHullLow = new Flag(hullEl, 'low');
    this.partTorso = hullEl.querySelector('.gn-p-torso') as SVGElement;
    this.partLeftLeg = hullEl.querySelector('.gn-p-lleg') as SVGElement;
    this.partRightLeg = hullEl.querySelector('.gn-p-rleg') as SVGElement;
    this.partPod = hullEl.querySelector('.gn-p-pod') as SVGElement;
    this.hullWarn = new Label(hullWarn);
    this.hullWarnShown = new Shown(hullWarn, 'block');
    this.vehBox = new Shown(vehEl, 'flex');
    this.vehSpd = new Num(vehSpdNum);
    this.vehBoost = new Meter(vehBoostFill);
    this.vehBoosting = new Flag(vehEl, 'boosting');
    this.vehSeat = new Label(vehSeatEl);
    this.vehSpecial = new Label(vehSpecialEl);
    this.vehSpecialActive = new Flag(vehSpecialEl, 'active');
    this.vehSpecialCool = new Flag(vehSpecialEl, 'cool');
    this.vehManeuver = new Label(vehManeuverEl);
    this.vehManeuverShown = new Shown(vehManeuverEl, 'inline-flex');
    this.vehManeuverActive = new Flag(vehManeuverEl, 'active');
    this.vehCam = new Label(vehCamEl);
    this.vehVision = new Label(vehVisionEl);
    this.vehVisionActive = new Flag(vehVisionEl, 'active');
    this.vehVisionOff = new Flag(vehVisionEl, 'off');
    this.chargeBox = new Shown(chargeEl, 'flex');
    this.chargeBar = new Meter(chargeFill);
    this.mslWarn = new Shown(mslWarnEl, 'block');
    this.mslWarnText = new Label(mslWarnEl);
    this.mslWarnLock = new Flag(mslWarnEl, 'lock');
    this.jetBox = new Shown(jetEl, 'block');
    this.jetSpdVal = new Num(jetSpdNum);
    this.jetAltVal = new Num(jetAltNum);
    this.jetModeBadge = new Label(jetModeEl);
    this.jetModeManeuver = new Flag(jetModeEl, 'maneuver');
    this.cockpitShown = new Shown(this.cockpitEl, 'block');
    this.cockpitManeuver = new Flag(this.cockpitEl, 'maneuver');
    this.ccipShown = new Shown(this.ccipEl, 'block');
    this.ccipLabel = new Label(ccipLbl);
    this.ccipNapalm = new Flag(this.ccipEl, 'napalm');
    this.gunPipShown = new Shown(this.gunPipEl, 'block');
    this.lockShown = new Shown(this.lockEl, 'block');
    this.lockLabel = new Label(lockLbl);

    this.mortarBox.set(false);
    this.fHullBox.set(false);
    this.hullWarnShown.set(false);
    this.vehBox.set(false);
    this.vehManeuverShown.set(false);
    this.cockpitShown.set(false);
    this.chargeBox.set(false);
    this.mslWarn.set(false);
    this.jetBox.set(false);
    this.ccipShown.set(false);
    this.gunPipShown.set(false);
    this.lockShown.set(false);
    addEventListener('resize', this.measure);
    addEventListener('keydown', this.onKeyDown);
  }

  private measure = (): void => {
    this.width = this.el.clientWidth || innerWidth;
    this.height = this.el.clientHeight || innerHeight;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const seat = this.rig.seat;
    if (!seat || seat.stage !== 'seated' || seat.plan.tone === 'mount') return;
    if (this.ctx.time?.paused) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    const custom = this.ctx.input?.bindingsFor?.('vehicleVision');
    if (custom && custom.length > 0) return;
    const fallbackCode = seat.plan.tone === 'frame' ? 'KeyI' : 'KeyV';
    if (e.code === fallbackCode) this.visionKeyQueued = true;
  };

  private visionKeyLabel(seat: GunnerSeat): string {
    const custom = this.ctx.input?.bindingsFor?.('vehicleVision');
    if (custom && custom.length > 0) {
      const lbl = this.ctx.input.labelFor?.('vehicleVision');
      if (lbl && lbl !== 'vehicleVision') return lbl;
    }
    return seat.plan.tone === 'frame' ? 'I' : 'V';
  }

  private refreshHint(seat: GunnerSeat, visionOn: boolean): void {
    const base = seat.hintText || this.baseHint;
    const key = this.visionKeyLabel(seat);
    const hideSuffix = seat.plan.tone === 'mount' || seat.plan.tone === 'vehicle' || seat.vehicleHud !== null;
    const effectiveKey = hideSuffix ? '' : key;
    if (base === this.lastHintBase && visionOn === this.lastHintVision && effectiveKey === this.lastHintKey) return;
    this.lastHintBase = base;
    this.lastHintVision = visionOn;
    this.lastHintKey = effectiveKey;
    if (hideSuffix) {
      this.hint.set(base);
    } else {
      const tag = `${key} VISION ${visionOn ? 'ON' : 'OFF'}`;
      const text = base ? `${base} // ${tag}` : tag;
      if (seat.plan.tone === 'frame') this.console.controls(text, this.ctx.input);
      else this.hint.set(text);
    }
  }

  private key(action: Action): string {
    return this.ctx.input.labelFor(action);
  }

  open(seat: GunnerSeat): void {
    const { plan } = seat;
    const mh = getMountHud(seat);
    const nextMount: EmplacementKind | null = plan.tone === 'mount' ? (mh?.kind ?? 'mg') : null;
    if (this.tone !== plan.tone || this.mountKind !== nextMount) {
      if (this.tone && this.tone !== plan.tone) this.el.classList.remove(`tone-${this.tone}`);
      this.tone = plan.tone;
      this.mountKind = nextMount;
      this.el.classList.add(`tone-${plan.tone}`);
      if (nextMount) this.el.setAttribute('data-mount', nextMount);
      else this.el.removeAttribute('data-mount');
      this.vMode = null;
      this.el.removeAttribute('data-vmode');
      const retSvg = nextMount === 'mortar'
        ? VEHICLE_RETICLES.mortar
        : nextMount === 'aa'
          ? VEHICLE_RETICLES.aa
          : nextMount === 'gl'
            ? VEHICLE_RETICLES.emplacement
            : RETICLES[plan.tone];
      this.reticleHost.replaceChildren(markup(retSvg));
    }
    this.el.classList.toggle('mission-door', seat.noWayOut && plan.tone === 'door');
    this.label.set(plan.label);
    const out = seat.noWayOut ? '' : ` // ${this.key('interact')} ${plan.tone === 'mount' ? 'LEAVE' : plan.tone === 'frame' || plan.tone === 'vehicle' ? 'EXIT' : 'HAND TO AI'}`;
    const flares = plan.tone === 'gunship' || plan.tone === 'thermal' ? ` // ${this.key('jump')} FLARES` : '';
    this.baseHint = seat.hintText
      ? seat.hintText
      : plan.tone === 'gunship'
        ? `${this.key('fire')} FIRE // 1-4 GUN, AGAIN FOR ROUND // ${this.key('aim')} ZOOM // ${this.key('reload')} VIEW${flares}${out}`
        : plan.tone === 'frame'
          ? `${this.key('jump')} JETS // ${this.key('slide')} STOMP // ${this.key('dash')} CHARGE // ${this.key('melee')} MELEE // X VIEW // WHEEL ZOOM${out}`
          : plan.tone === 'vehicle'
            ? `WASD DRIVE // SHIFT BOOST // F SEAT // C VIEW // Q SPECIAL${out}`
            : plan.aimZooms
              ? `${this.key('fire')} FIRE // ${this.key('aim')} ZOOM${out}`
              : `${this.key('fire')} CANNON // ${this.key('aim')} ROCKETS // WHEEL ZOOM${flares}${out}`;
    this.lastHintBase = '';
    this.lastHintVision = null;
    this.lastHintKey = '';
    this.visionKeyQueued = false;
    this.refreshHint(seat, VehicleVision.enabled && this.rig.enemyVision !== false);
    this.el.style.setProperty('--gn-hot', plan.enemyColor);
    this.spinShown.set(plan.tone !== 'thermal' && plan.tone !== 'gunship' && !(mh?.hideHeat));
  }

  update(): void {
    const seat = this.rig.seat;
    if (!seat) {
      this.visionKeyQueued = false;
      return;
    }
    if (this.width <= 1) this.measure();
    if (seat.stage === 'seated' && seat.plan.tone !== 'mount' && !this.ctx.time?.paused) {
      const actionPressed = this.ctx.input?.pressed?.('vehicleVision') === true;
      if (this.visionKeyQueued || actionPressed) {
        this.visionKeyQueued = false;
        this.rig.toggleEnemyVision?.();
      }
    } else {
      this.visionKeyQueued = false;
    }
    const visionOn = VehicleVision.enabled && this.rig.enemyVision !== false;
    this.visionOff.set(!visionOn);
    this.boarding.set(seat.stage !== 'seated');
    this.tagEnemies();
    this.tagBody();
    if (seat.stage !== 'seated') return;
    const { plan } = seat;
    this.el.classList.toggle('bracing', plan.tone === 'door' && seat.noWayOut && !seat.boxes);
    this.label.set(seat.frameHud ? seat.frameHud.action ?? '' : seat.status ? `${plan.label} // ${seat.status}` : plan.label);
    this.refreshHint(seat, visionOn);
    this.seconds.set(Math.ceil(seat.left));
    this.timeBar.set(seat.left / plan.seconds);
    this.warning.set(seat.left <= 10);
    const hasHull = Number.isFinite(seat.hull);
    this.hullShown.set(hasHull && !seat.frameHud);
    if (hasHull && !seat.frameHud) {
      this.hullBar.set(seat.hull);
      this.hullText.set(seat.hullText);
      this.hullLow.set(seat.hull <= 0.35 && seat.hull > 0.2);
      this.hullCrit.set(seat.hull <= 0.2);
    } else {
      this.hullLow.set(false);
      this.hullCrit.set(false);
    }
    this.range.set(Math.round(seat.range));
    this.altitude.set(Math.round(seat.altitude));
    this.heading.set(Math.round((((-seat.yaw * 180) / Math.PI) % 360 + 360) % 360));
    this.zoom.set(seat.zoomed ? `x${(plan.fov / plan.zoomFov).toFixed(1)}` : 'x1.0');
    this.spin.set(plan.tone === 'mount' || plan.tone === 'frame' || plan.tone === 'vehicle' ? seat.heat : seat.spin);
    this.hot.set(seat.overheated);
    this.inverted.set(seat.inverted);
    for (let i = 0; i < MAX_WEAPONS; i++) this.rows[i]!.update(seat.weapons[i], !!seat.frameHud);
    this.legsShown.set(Number.isFinite(seat.legs));
    if (Number.isFinite(seat.legs)) this.legs.style.transform = `translateX(${(-seat.legs / plan.arcHalf) * 8}rem)`;
    this.updateHull(seat);
    this.updateVehicle(seat);
    this.updateMount(seat);
    this.markTargets(seat.marks);
  }

  private updateMount(seat: GunnerSeat): void {
    const mh = getMountHud(seat);
    if (seat.plan.tone !== 'mount' || !mh) {
      this.mortarBox.set(false);
      return;
    }
    this.spinShown.set(!mh.hideHeat);
    if (mh.kind === 'mortar' && Number.isFinite(mh.mortarRangeM)) {
      this.mortarBox.set(true);
      this.mortarRange.set(`${Math.round(mh.mortarRangeM)} M`);
      this.mortarTof.set(`${mh.mortarTofS.toFixed(1)} S`);
    } else {
      this.mortarBox.set(false);
    }
    if (mh.leadPips.length > 0) {
      const camera = this.ctx.render.camera;
      let usedLeads = 0;
      for (let i = 0; i < mh.leadPips.length && usedLeads < MAX_LEADS; i++) {
        const lp = mh.leadPips[i]!;
        _p.set(lp[0], lp[1], lp[2]).project(camera);
        if (_p.z > 1 || Math.abs(_p.x) > 1.05 || Math.abs(_p.y) > 1.05) continue;
        this.leads[usedLeads++]!.place((_p.x * 0.5 + 0.5) * this.width, (0.5 - _p.y * 0.5) * this.height);
      }
      for (let i = usedLeads; i < MAX_LEADS; i++) this.leads[i]!.hide();
    }
  }

  private updateVehicle(seat: GunnerSeat): void {
    const v = seat.vehicleHud;
    this.vehBox.set(v !== null);
    if (!v) {
      this.vehManeuverShown.set(false);
      this.cockpitShown.set(false);
      this.cockpitManeuver.set(false);
      this.chargeBox.set(false);
      this.mslWarn.set(false);
      this.jetBox.set(false);
      this.ccipShown.set(false);
      this.gunPipShown.set(false);
      this.lockShown.set(false);
      for (const pip of this.leads) pip.hide();
      if (this.vMode !== null) {
        this.vMode = null;
        this.el.removeAttribute('data-vmode');
      }
      return;
    }

    // Switch dedicated calibrated 1P optic/reticle dynamically per seat!
    if (this.vMode !== v.hudMode) {
      this.vMode = v.hudMode;
      this.el.setAttribute('data-vmode', v.hudMode);
      this.reticleHost.replaceChildren(markup(VEHICLE_RETICLES[v.hudMode]));
    }
    this.spinShown.set(v.hudMode !== 'passenger' && v.hudMode !== 'thermal');

    // Inside-cockpit 1P interior overlay for every playable aircraft (zero exterior fuselage clipping!).
    const cockpitSvg = COCKPIT_OVERLAYS[v.id];
    const showCockpit = Boolean(
      cockpitSvg
      && v.cameraLabel === '1P'
      && (v.hudMode === 'fighter' || v.hudMode === 'chopper'),
    );
    this.cockpitShown.set(showCockpit);
    this.cockpitManeuver.set(showCockpit && Boolean(v.maneuverMode || (v.id === 'raptor' && v.specialActive)));
    if (showCockpit) {
      if (this.cockpitId !== v.id) {
        this.cockpitId = v.id;
        this.cockpitEl.setAttribute('data-aircraft', v.id);
        this.cockpitEl.replaceChildren(markup(cockpitSvg!));
      }
      const gShiftX = Math.max(-10, Math.min(10, -(v.rollRateRad ?? 0) * 1.4));
      const gShiftY = Math.max(-8, Math.min(8, v.pitchRad * 6));
      this.cockpitEl.style.transform = `translate3d(${gShiftX.toFixed(1)}px,${gShiftY.toFixed(1)}px,0)`;
    }

    this.vehSpd.set(Math.round(v.speedKmh));
    this.vehBoost.set(v.boost);
    this.vehBoosting.set(v.boosting);
    this.vehSeat.set(`SEAT ${v.seatIndex + 1}/${v.seatCount} ${v.seatName}`);
    this.vehSpecial.set(v.specialActive ? `[Q] ${v.specialLabel} ON` : v.specialReady ? `[Q] ${v.specialLabel}` : `[Q] ${Math.ceil(v.specialFraction * 100)}%`);
    this.vehSpecialActive.set(v.specialActive);
    this.vehSpecialCool.set(!v.specialReady && !v.specialActive);
    const isRaptor = v.id === 'raptor';
    this.vehManeuverShown.set(isRaptor);
    if (isRaptor) {
      this.vehManeuver.set(v.maneuverMode ? '[G] MANEUVER ON' : '[G] MANEUVER OFF');
      this.vehManeuverActive.set(Boolean(v.maneuverMode));
    }
    this.vehCam.set(v.ammoMode ? `${v.ammoMode} // ${v.cameraLabel}` : `CAM ${v.cameraLabel}`);
    const visionOn = VehicleVision.enabled && this.rig.enemyVision !== false;
    this.vehVision.set(`[${this.visionKeyLabel(seat)}] VISION ${visionOn ? 'ON' : 'OFF'}`);
    this.vehVisionActive.set(visionOn);
    this.vehVisionOff.set(!visionOn);

    // Viper Particle Lance Charge Bar & Incoming Missile Lock Warning.
    const charging = v.chargeFraction > 0.02;
    this.chargeBox.set(charging);
    if (charging) this.chargeBar.set(v.chargeFraction);
    const showMsl = v.missileWarning;
    const showLock = !showMsl && Boolean(v.radarLockWarning);
    this.mslWarn.set(showMsl || showLock);
    this.mslWarnLock.set(showLock);
    if (showMsl) {
      this.mslWarnText.set('⚠ MISSILE INBOUND // POP [Q] FLARES!');
    } else if (showLock) {
      this.mslWarnText.set(v.rwrLabel ? `⚠ ${v.rwrLabel}` : '⚠ RADAR LOCK — BREAK OR [Q] FLARES');
    }

    // Green Military Fighter Jet HUD (Harrier, Warthog, Raptor, Hornet, Lancer)!
    const isFighter = v.hudMode === 'fighter';
    this.jetBox.set(isFighter);
    if (isFighter) {
      const pitchPx = Math.round(v.pitchRad * 180);
      const rollDeg = ((-v.rollRad * 180) / Math.PI).toFixed(1);
      // Rotate before vertical pitch offset so the artificial horizon stays locked to world horizon across 360° rolls!
      this.jetLadder.style.transform = `rotate(${rollDeg}deg) translate3d(0,${pitchPx}px,0)`;
      this.jetSpdVal.set(Math.round(v.speedKmh));
      this.jetAltVal.set(Math.round(v.altitudeM));
      const maneuverOn = isRaptor && Boolean(v.maneuverMode);
      const modeText = isRaptor && v.specialActive
        ? 'COBRA POST-STALL'
        : maneuverOn
          ? 'MANEUVER UNLOCKED'
          : v.id === 'lancer' && v.specialActive
            ? 'DUMP & BURN'
            : v.vtolMode
              ? (v.id === 'harrier' || v.id === 'warthog' ? 'VTOL HOVER' : 'STOL LAUNCH')
              : isRaptor
                ? 'STEALTH MACH'
                : 'MACH JET';
      this.jetModeBadge.set(modeText);
      this.jetModeManeuver.set(maneuverOn || (isRaptor && v.specialActive));
    }

    // Projected 3D tactical reticles (CCIP Bomb Ground Impact Point, Gun-Tracking Pipper, Missile Lock Diamond, AA Lead Pips).
    const camera = this.ctx.render.camera;
    if (v.ccipWorld) {
      _p.set(v.ccipWorld[0], v.ccipWorld[1], v.ccipWorld[2]).project(camera);
      if (_p.z <= 1 && Math.abs(_p.x) <= 1.05 && Math.abs(_p.y) <= 1.05) {
        this.ccipShown.set(true);
        const lbl = v.ccipLabel || 'CCIP HE';
        this.ccipLabel.set(lbl);
        this.ccipNapalm.set(lbl.includes('NAPALM') || lbl.includes('CLUSTER') || lbl.includes('SNAKE'));
        this.ccipEl.style.transform = `translate3d(${Math.round((_p.x * 0.5 + 0.5) * this.width)}px,${Math.round((0.5 - _p.y * 0.5) * this.height)}px,0)`;
      } else {
        this.ccipShown.set(false);
      }
    } else {
      this.ccipShown.set(false);
    }

    if (v.gunPipWorld) {
      _p.set(v.gunPipWorld[0], v.gunPipWorld[1], v.gunPipWorld[2]).project(camera);
      if (_p.z <= 1 && Math.abs(_p.x) <= 1.05 && Math.abs(_p.y) <= 1.05) {
        this.gunPipShown.set(true);
        this.gunPipEl.style.transform = `translate3d(${Math.round((_p.x * 0.5 + 0.5) * this.width)}px,${Math.round((0.5 - _p.y * 0.5) * this.height)}px,0)`;
      } else {
        this.gunPipShown.set(false);
      }
    } else {
      this.gunPipShown.set(false);
    }

    if (v.lockWorld) {
      _p.set(v.lockWorld[0], v.lockWorld[1], v.lockWorld[2]).project(camera);
      if (_p.z <= 1 && Math.abs(_p.x) <= 1.05 && Math.abs(_p.y) <= 1.05) {
        this.lockShown.set(true);
        this.lockLabel.set(v.lockLabel || 'LOCK');
        this.lockEl.style.transform = `translate3d(${Math.round((_p.x * 0.5 + 0.5) * this.width)}px,${Math.round((0.5 - _p.y * 0.5) * this.height)}px,0)`;
      } else {
        this.lockShown.set(false);
      }
    } else {
      this.lockShown.set(false);
    }

    let usedLeads = 0;
    for (let i = 0; i < v.leadPips.length && usedLeads < MAX_LEADS; i++) {
      const lp = v.leadPips[i]!;
      _p.set(lp[0], lp[1], lp[2]).project(camera);
      if (_p.z > 1 || Math.abs(_p.x) > 1.05 || Math.abs(_p.y) > 1.05) continue;
      this.leads[usedLeads++]!.place((_p.x * 0.5 + 0.5) * this.width, (0.5 - _p.y * 0.5) * this.height);
    }
    for (let i = usedLeads; i < MAX_LEADS; i++) this.leads[i]!.hide();
  }

  private updateHull(seat: GunnerSeat): void {
    const h = seat.frameHud;
    this.fHullBox.set(h !== null);
    this.fLocked.set(!!h?.focus?.startsWith('LOCK'));
    this.fFocus.set(h?.focus ?? '');
    const rival = h?.duel;
    this.duelShown.set(!!rival);
    if (rival) {
      this.rivalName.set(rival.name);
      this.rivalCue.set(rival.cue);
      this.rivalBar.set(rival.open || rival.strain);
      this.rivalOpen.set(rival.open > 0);
    }
    this.strainShown.set(!!(rival || h?.strain || h?.stagger));
    this.strainBar.set(h?.stagger || h?.strain || 0);
    this.strainLabel.set(h?.stagger ? 'STAGGERED' : 'STRAIN');
    this.fDrive.set(h?.drive ?? '');
    this.fSpeed.set(h ? `${h.speed ?? 0} M/S` : '');
    this.fBoost.set(h?.boost ?? '');
    this.fReserve.set(h?.reserve ?? 0);
    this.fBoosting.set(!!h?.boosting);
    if (!h) {
      this.hullWarnShown.set(false);
      return;
    }
    const frac = h.hp / h.max;
    this.fHullHp.set(h.hp);
    this.fHullMax.set(h.max);
    this.fHullBar.set(frac);
    this.fHullLow.set(frac < 0.3);
    const state = (v: number) => (v <= 0 ? 'dead' : v < 0.55 ? 'dmg' : 'ok');
    this.partTorso.setAttribute('data-s', h.rearFlash > 0.1 ? 'dead' : state(frac));
    const profile = h.gait ?? 'walker';
    if (profile !== this.legProfile) {
      this.legProfile = profile;
      const points = profile === 'spider' || profile === 'aeroQuad'
        ? '36,54 34,66 27,74 30,91 16,91 18,72 23,64 14,68 12,81 1,81 5,63 19,54'
        : profile === 'wheels' || profile === 'treads' ? '13,54 35,54 35,85 29,90 8,90 4,84 4,64'
        : profile === 'hover' ? '19,54 36,54 33,73 4,73 8,63'
        : profile === 'hound' ? '19,54 34,54 29,64 36,76 25,91 10,91 23,74 14,65'
        : '20,54 34,54 30,74 34,90 16,90 18,72';
      this.partLeftLeg.setAttribute('points', points);
      this.partRightLeg.setAttribute('points', points);
    }
    this.partLeftLeg.setAttribute('data-s', state(h.leftLeg));
    this.partRightLeg.setAttribute('data-s', state(h.rightLeg));
    this.partPod.setAttribute('data-s', state(h.pod));

    const warn = h.breach ? 'HULL BREACH // EJECT SEQUENCE ARMED'
      : h.sapper ? 'CHARGE ON LEG // STOMP OR BACKHAND TO CLEAR'
      : h.rearFlash > 0.15 ? 'REAR REACTOR HIT // CRITICAL EXPOSURE'
      : h.leftLeg <= 0 && h.rightLeg <= 0 ? 'BOTH LEGS CRIPPLED // PACE REDUCED'
      : h.leftLeg <= 0 ? 'LEFT LEG CRIPPLED'
      : h.rightLeg <= 0 ? 'RIGHT LEG CRIPPLED'
      : '';
    this.hullWarnShown.set(warn.length > 0);
    if (warn) this.hullWarn.set(warn);

    this.console.update(h, seat.weapons.length, this.ctx.input);
  }

  private markTargets(marks: readonly MissileTarget[]): void {
    const camera = this.ctx.render.camera;
    let used = 0;
    for (let i = 0; i < marks.length && used < MAX_MARKS; i++) {
      const t = marks[i]!;
      let before = 0;
      for (let j = 0; j < i; j++) if (marks[j] === t) before++;
      _p.copy(t.center);
      _p.y += (t.aimLift ?? 0) + before * 0.7;
      _p.project(camera);
      if (_p.z > 1) continue;
      this.marks[used++]!.place((_p.x * 0.5 + 0.5) * this.width, (0.5 - _p.y * 0.5) * this.height);
    }
    for (let i = used; i < MAX_MARKS; i++) this.marks[i]!.hide();
  }

  private tagEnemies(): void {
    const show = VehicleVision.enabled && this.rig.enemyVision !== false && this.rig.seat?.boxes !== false;
    this.brackets.update(this.ctx, {
      show,
      width: this.width,
      height: this.height,
      prisoners: this.rig.prisoners,
    });
  }

  private tagBody(): void {
    const { player, render } = this.ctx;
    _p.copy(player.position).project(render.camera);
    const flip = _p.z > 1 ? -1 : 1;
    const x = THREE.MathUtils.clamp(_p.x * flip, -EDGE, EDGE);
    const y = THREE.MathUtils.clamp(_p.y * flip, -EDGE, EDGE);
    this.body.style.transform = `translate3d(${Math.round((x * 0.5 + 0.5) * this.width)}px,${Math.round((0.5 - y * 0.5) * this.height)}px,0)`;
  }
}
