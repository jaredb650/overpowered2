/**
 * ARBITRATION (PVP): the in-match HUD (docs/proposals/pvp.md section 9.3). Plain DOM over the game's canvas, styled by
 * `.pvp-hud-*` in src/ui/css/pvp.css.
 *
 *   top centre     the two scores (or your rank and the leader in a free-for-all), the clock, the phase, and the mode's own
 *                  strip: a chain of control points, ticket bars, a hill's clocks, two flags, bomb sites and who is alive
 *   top right      the kill feed, five lines at most
 *   left           power weapon timers, the Tier 3 drop's banner, what powerups are running
 *   bottom right   the brain chip and the three streaks
 *   centre         the hitmarker and where damage came from
 *   Tab            the scoreboard
 *   dead           the killer card and the wait to respawn
 *   after          the ruling, the names worth reading out, and the vote for what is next
 *
 * It keeps no game state of its own beyond what it was last told, and draws nothing until it is told something. It never
 * reads a clock: `update(dt)` runs every timer on it (killfeed lines, the hitmarker, the respawn bar, the vote).
 *
 * The page's stylesheet may be missing (a sandbox, a proof page): a small copy of the rules is added in a cascade layer
 * (`@layer pvp-hud-fallback`), which any rule outside a layer beats, so pvp.css wins wherever it is loaded and the HUD is
 * laid out and readable wherever it is not.
 *
 * Words: the T key's hardware is always a "brain chip", never a "chip" alone. Focus is not a PVP brain chip (it is slow
 * motion, and PVP has none), so this file has no word for it and will not print one.
 */
import type { ModId } from '../core/gameplay';
import type { S2CMatchState, S2CVoteState } from '../net/pvpWire';
import { WEAPONS } from '../weapons/data';
import { MODS } from '../weapons/mods';
import { PVP_BRAIN_CHIPS, PVP_STREAKS } from './balance';
import { weaponShapeOf } from './hitboxes';
import { PVP_MAP_CATALOG } from './mapLayouts';
import type { PvpPickupHudRow } from './pickups';
import {
  PVP_KILL_FLAG, PVP_NO_SLOT, type PvpBrainChipId, type PvpDamageSourceId, type PvpDeathCamInfo, type PvpKillEvent, type PvpMapLayout,
  type PvpMatchPhase, type PvpModeId, type PvpObjectiveState, type PvpScoreboardRow, type PvpStreakId, type PvpTeam,
} from './types';

// ---------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------

export const PVP_TEAM_NAME: Readonly<Record<PvpTeam, string>> = { 0: 'OPEN CONTRACT', 1: 'SYNDICATE', 2: 'DIRECTORATE' };
/** The Council's name for each mode (pvp.md section 6). */
export const PVP_MODE_NAME: Readonly<Record<PvpModeId, string>> = {
  tdm: 'Dispute Resolution', ffa: 'Open Contract', cp5: 'Hostile Takeover', attack_defend: 'Foreclosure', conquest: 'Total Liquidation',
  koth: 'Priority Claim', ctf: 'Asset Recovery', demolish: 'Summary Judgment',
};
/** What the brain chip cell prints. Four names, all of them PVP's. */
export const PVP_BRAIN_CHIP_NAME: Readonly<Record<PvpBrainChipId, string>> = { sonar: 'SONAR', thermal: 'THERMAL', kata: 'GUN KATA', jammer: 'SIGNAL JAMMER' };
export const PVP_BRAIN_CHIP_LABEL = 'BRAIN CHIP';
/** A streak's name cut to what its cell holds. */
export const PVP_STREAK_SHORT: Readonly<Record<PvpStreakId, string>> = {
  recon_drone: 'RECON', procurement_pod: 'POD', sentry: 'SENTRY', airstrike: 'AIRSTRIKE', warthog: 'WARTHOG', distraint_drop: 'FRAME DROP',
  orbital_lance: 'LANCE', ac130: 'AC-130', tactical_nuke: 'NUKE',
};

const PHASE_TEXT: Readonly<Record<PvpMatchPhase, string>> = { warmup: 'WARMUP', live: 'LIVE', round_end: 'ROUND OVER', halftime: 'HALFTIME', postmatch: 'FINAL' };
const TEAM_CLASS: Readonly<Record<PvpTeam, string>> = { 0: 'pvp-hud-ffa', 1: 'pvp-hud-a', 2: 'pvp-hud-b' };

const SOURCE_NAME: Readonly<Partial<Record<PvpDamageSourceId, string>>> = {
  grenade: 'FRAG', vehicle_mg: 'VEHICLE MG', vehicle_hmg: 'VEHICLE HMG', vehicle_cannon: 'VEHICLE CANNON', vehicle_agl: 'GRENADE LAUNCHER',
  vehicle_rocket: 'VEHICLE ROCKETS', vehicle_atgm: 'GUIDED MISSILE', vehicle_mortar: 'MORTAR', vehicle_plasma: 'PLASMA', vehicle_lance: 'PARTICLE LANCE',
  vehicle_bomb: 'BOMB', frame_light: 'FRAME GUN', frame_heavy: 'FRAME CANNON', frame_missile: 'FRAME MISSILES', frame_melee: 'FRAME FIST',
  kick: 'KICK', implant: 'IMPLANT', roadkill: 'ROADKILL', fall: 'THE FLOOR', world: 'THE SITE', suicide: 'OWN HAND',
};

/** What killed, as the feed and the killer card print it. */
export function pvpSourceName(source: PvpDamageSourceId): string {
  const weapon = (WEAPONS as Partial<Record<string, { name: string }>>)[source];
  if (weapon) return weapon.name;
  const streak = (PVP_STREAKS as Partial<Record<string, { name: string }>>)[source];
  if (streak) return streak.name.toUpperCase();
  return SOURCE_NAME[source] ?? String(source).toUpperCase();
}

type IconKind = 'rifle' | 'shotgun' | 'pistol' | 'heavy' | 'blade' | 'blast' | 'vehicle' | 'skull';
/** Side-on outlines, 36 by 12. */
const ICONS: Readonly<Record<IconKind, string>> = {
  rifle: 'M1 5h6l1-1h13v1h12v2H22l-1 2h-5l-1 4h-3l1-4H9L8 9H6L5 7H1z',
  shotgun: 'M1 5l7-1h26v2H20v2h-7V7h-3l-1 4H6l1-4H1z',
  pistol: 'M10 3h16v4H16l-1 6h-4l1-6h-2z',
  heavy: 'M1 3h28l3-1h3v8h-3l-3-1H18l-1 3h-3l1-3H9l-1 3H5l1-3H1z',
  blade: 'M2 6h6V4h1v2l22-1 4 1-4 1-22 1v2H8V8H2z',
  blast: 'M18 0l2 4 5-3-2 4 6 1-6 1 2 4-5-3-2 4-2-4-5 3 2-4-6-1 6-1-2-4 5 3z',
  vehicle: 'M3 8l2-4h14l1-2h9v2h-6l1 2h8l1 2v2H3z',
  skull: 'M18 1c-4 0-6 2-6 5 0 2 1 3 2 4v1h8v-1c1-1 2-2 2-4 0-3-2-5-6-5zm-2 4a1 1 0 110 2 1 1 0 010-2zm4 0a1 1 0 110 2 1 1 0 010-2z',
};

function iconOf(source: PvpDamageSourceId): IconKind {
  if (Object.hasOwn(WEAPONS, source)) return weaponShapeOf(source);
  if (source === 'grenade' || Object.hasOwn(PVP_STREAKS, source)) return 'blast';
  if (source.startsWith('vehicle_') || source.startsWith('frame_') || source === 'roadkill') return 'vehicle';
  if (source === 'kick') return 'blade';
  return 'skull';
}

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

// ---------------------------------------------------------------------------------------------
// The rules the HUD needs when pvp.css is not on the page
// ---------------------------------------------------------------------------------------------

export const PVP_HUD_FALLBACK_ID = 'pvp-hud-fallback';
const R = '.pvp-hud';
/** A cut of pvp.css's HUD rules, and the rules for what this file adds to it. In a layer: any rule outside one beats it. */
export const PVP_HUD_FALLBACK_CSS = `@layer pvp-hud-fallback {
${R}{position:absolute;inset:0;pointer-events:none;user-select:none;--pvp-panel:#121720;--pvp-raise:#1b2230;--pvp-line:#2a3444;--pvp-line-2:#3a475c;--pvp-ink:#eef4f7;--pvp-steel:#9db0bd;--pvp-dim:#5f6f7d;--pvp-ember:#ff5a26;--pvp-amber:#ff922b;--pvp-team-a:#38bdf8;--pvp-team-b:#f43f5e;--pvp-plate:rgba(8,11,16,.78);--pvp-display:'Anton',Impact,'Arial Narrow',sans-serif;--pvp-mono:'JetBrains Mono Variable','JetBrains Mono',ui-monospace,Menlo,monospace;font:600 13px/1.25 var(--pvp-mono);color:var(--pvp-ink);-webkit-font-smoothing:antialiased}
${R} *{box-sizing:border-box}
${R} .pvp-hud-a{--pvp-team:var(--pvp-team-a)}${R} .pvp-hud-b{--pvp-team:var(--pvp-team-b)}${R} .pvp-hud-ffa{--pvp-team:var(--pvp-ember)}
${R}-top{position:absolute;left:50%;top:1em;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:.35em}
${R}-scores{display:flex;align-items:stretch;gap:.25em}
${R}-score{display:flex;align-items:center;gap:.6em;min-width:8.5em;padding:.25em .8em .3em;background:var(--pvp-plate);border-bottom:.2em solid var(--pvp-team,var(--pvp-line-2))}
${R}-score.pvp-hud-b{flex-direction:row-reverse}
${R}-score-n{font:2.4em/1 var(--pvp-display);font-variant-numeric:tabular-nums}
${R}-score-k{color:var(--pvp-team,var(--pvp-steel));font-size:.76em;font-weight:800;letter-spacing:.1em;text-transform:uppercase}
${R}-score.lead .pvp-hud-score-n{color:var(--pvp-team)}
${R}-clock{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:7em;padding:.2em .8em;background:var(--pvp-plate)}
${R}-timer{font:1.9em/1 var(--pvp-display);font-variant-numeric:tabular-nums}${R}-timer.low{color:var(--pvp-ember)}
${R}-mode{color:var(--pvp-steel);font-size:.7em;font-weight:700;letter-spacing:.1em;text-transform:uppercase;white-space:nowrap}
${R}-phase{padding:.15em .7em;background:var(--pvp-ember);color:#0a0d12;font:1.1em/1.2 var(--pvp-display);letter-spacing:.05em;text-transform:uppercase}
${R}-objectives{display:flex;align-items:center;gap:.3em}
${R}-obj{position:relative;display:flex;align-items:center;justify-content:center;width:2.6em;height:2.6em;background:var(--pvp-plate);border:1px solid var(--pvp-team,var(--pvp-line-2));font:1.5em/1 var(--pvp-display);color:var(--pvp-team,var(--pvp-steel));overflow:hidden}
${R}-obj.owned{background:var(--pvp-team);color:#0a0d12}${R}-obj.locked{opacity:.45;border-style:dashed}
${R}-obj.contested{animation:pvp-hud-blink .5s steps(2) infinite}
${R}-obj-fill{position:absolute;inset:0;background:var(--pvp-cap,var(--pvp-ink));opacity:.55;transform-origin:0 50%;transform:scaleX(0)}
${R}-obj-t{position:relative}
${R}-link{width:1em;height:.15em;background:var(--pvp-line-2)}
${R}-tickets{display:flex;align-items:center;gap:.5em;width:26em}
${R}-ticket{flex:1 1 0;height:.45em;background:var(--pvp-plate);overflow:hidden}
${R}-ticket-fill{height:100%;background:var(--pvp-team);transform-origin:0 50%}
${R}-ticket.pvp-hud-b .pvp-hud-ticket-fill{transform-origin:100% 50%}
${R}-objective{padding:.15em .7em;background:var(--pvp-plate);font-size:.82em;white-space:nowrap}
@keyframes pvp-hud-blink{50%{border-color:var(--pvp-ink)}}
${R}-feed{position:absolute;right:1.6em;top:1em;display:flex;flex-direction:column;align-items:flex-end;gap:.18em}
${R}-kill{display:flex;align-items:center;gap:.55em;padding:.14em .6em;background:var(--pvp-plate);font-size:.86em;white-space:nowrap}
${R}-kill.me{box-shadow:inset 0 0 0 1px var(--pvp-ember)}
${R}-kill-who{color:var(--pvp-team,var(--pvp-ink));font:1.05em/1.15 var(--pvp-display)}
${R}-kill-how{display:flex;align-items:center;gap:.3em;color:var(--pvp-steel);font-size:.78em}
${R}-kill-how svg{width:3.6em;height:1.2em;fill:var(--pvp-ink)}
${R}-kill-flag{padding:0 .3em;background:var(--pvp-ember);color:#0a0d12;font-size:.68em;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
${R}-pickups{position:absolute;left:1.6em;top:38%;display:flex;flex-direction:column;gap:.2em}
${R}-pickup{display:grid;grid-template-columns:1.6em minmax(0,9em) 3em;align-items:center;gap:.5em;padding:.14em .5em;background:var(--pvp-plate);font-size:.78em}
${R}-pickup-tier{color:var(--pvp-steel);font-weight:800}${R}-pickup.t2 .pvp-hud-pickup-tier{color:var(--pvp-amber)}${R}-pickup.t3 .pvp-hud-pickup-tier{color:var(--pvp-ember)}
${R}-pickup-n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-transform:uppercase}
${R}-pickup-t{color:var(--pvp-steel);font-variant-numeric:tabular-nums;text-align:right}${R}-pickup.ready .pvp-hud-pickup-t{color:var(--pvp-ink)}
${R}-drop{position:absolute;left:50%;top:9.5em;transform:translateX(-50%);display:flex;align-items:baseline;gap:.8em;padding:.3em 1.2em .35em;background:var(--pvp-plate);border-top:.2em solid var(--pvp-ember);white-space:nowrap}
${R}-drop-k{color:var(--pvp-ember);font:1.5em/1.1 var(--pvp-display);letter-spacing:.05em;text-transform:uppercase}${R}-drop-v{font-size:.95em}${R}-drop-t{font:1.5em/1.1 var(--pvp-display);font-variant-numeric:tabular-nums}
${R}-notice{position:absolute;left:50%;top:24%;transform:translateX(-50%);padding:.25em 1em;background:var(--pvp-plate);border-left:.25em solid var(--pvp-amber);font:1.4em/1.2 var(--pvp-display);letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
${R}-notice.hot{border-left-color:var(--pvp-ember);color:var(--pvp-ember)}
${R}-streaks{position:absolute;right:1.6em;bottom:13em;display:flex;gap:.3em}
${R}-streak{width:7.2em;padding:.25em .5em .3em;background:var(--pvp-plate)}
${R}-streak-n{font-size:.72em;font-weight:700;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--pvp-steel)}
${R}-streak-bar{height:.3em;margin-top:.25em;background:var(--pvp-raise);overflow:hidden}
${R}-streak-fill{height:100%;background:var(--pvp-steel);transform-origin:0 50%}
${R}-streak.ready{box-shadow:inset 0 -.2em 0 var(--pvp-ember)}${R}-streak.ready .pvp-hud-streak-n{color:var(--pvp-ink)}${R}-streak.ready .pvp-hud-streak-fill{background:var(--pvp-ember)}
${R}-board{position:absolute;left:50%;top:7em;width:96em;max-width:calc(100% - 4em);transform:translateX(-50%);padding:1em 1.2em 1.1em;background:rgba(8,11,16,.93);border:1px solid var(--pvp-line);pointer-events:auto}
${R}-board-h{display:flex;align-items:baseline;justify-content:space-between;gap:1em;margin-bottom:.7em}
${R}-board-t{font:1.8em/1 var(--pvp-display);text-transform:uppercase}${R}-board-s{color:var(--pvp-steel);font-size:.8em}
${R}-teams{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.2em}${R}-teams.ffa{grid-template-columns:minmax(0,1fr)}
${R}-team{border-top:.2em solid var(--pvp-team,var(--pvp-line-2))}
${R}-team-h{display:flex;align-items:baseline;justify-content:space-between;padding:.35em .5em;background:var(--pvp-panel)}
${R}-team-n{color:var(--pvp-team,var(--pvp-ink));font:1.4em/1 var(--pvp-display);text-transform:uppercase}${R}-team-v{font:1.6em/1 var(--pvp-display);font-variant-numeric:tabular-nums}
${R}-brow{display:grid;grid-template-columns:minmax(0,1fr) repeat(6,3.4em);align-items:baseline;gap:.3em;padding:.18em .5em;border-bottom:1px solid rgba(42,52,68,.6);font-size:.86em;font-variant-numeric:tabular-nums;text-align:right}
${R}-brow>:first-child{text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${R}-brow.head{color:var(--pvp-steel);font-size:.7em;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
${R}-brow.me{background:var(--pvp-raise);box-shadow:inset .2em 0 0 var(--pvp-ember)}
${R}-brow.dead>:first-child{color:var(--pvp-dim);text-decoration:line-through}
${R}-brow.bot>:first-child::after{content:' BOT';color:var(--pvp-dim);font-size:.68em;letter-spacing:.1em}
${R}-deathcam{position:absolute;left:50%;bottom:5em;width:46em;transform:translateX(-50%);padding:.9em 1.2em 1em;background:rgba(8,11,16,.92);border-top:.25em solid var(--pvp-team,var(--pvp-ember))}
${R}-dc-k{color:var(--pvp-steel);font-size:.74em;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
${R}-dc-who{color:var(--pvp-team,var(--pvp-ink));font:2.4em/1.05 var(--pvp-display)}
${R}-dc-with{display:flex;align-items:center;flex-wrap:wrap;gap:.4em;margin:.35em 0 .5em;font-size:.9em}${R}-dc-with svg{width:5.4em;height:1.8em;fill:var(--pvp-ink)}
${R}-dc-vitals{display:flex;gap:1.2em;font-size:.86em;font-variant-numeric:tabular-nums}
${R}-dc-rows{display:flex;flex-direction:column;margin-top:.5em}
${R}-dc-row{display:grid;grid-template-columns:minmax(0,1fr) 4em 4em;gap:.5em;padding:.12em 0;border-bottom:1px solid rgba(42,52,68,.6);font-size:.8em;font-variant-numeric:tabular-nums;text-align:right}
${R}-dc-row>:first-child{text-align:left;text-transform:uppercase}
${R}-respawn{display:flex;align-items:center;gap:.8em;margin-top:.7em}
${R}-respawn-bar{flex:1 1 0;height:.35em;background:var(--pvp-raise);overflow:hidden}${R}-respawn-fill{height:100%;background:var(--pvp-ember);transform-origin:0 50%}
${R}-respawn-t{font:1.4em/1 var(--pvp-display);font-variant-numeric:tabular-nums}
${R}-hint{color:var(--pvp-steel);font-size:.78em;white-space:nowrap}${R}-hint b{padding:0 .3em;background:var(--pvp-ink);color:#0a0d12;font-weight:800}
${R}-post{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.2em;background:rgba(6,8,12,.86);pointer-events:auto}
${R}-ruling-k{color:var(--pvp-steel);font-size:.8em;font-weight:700;letter-spacing:.12em;text-transform:uppercase}
${R}-ruling{color:var(--pvp-team,var(--pvp-ink));font:5.4em/1 var(--pvp-display);text-transform:uppercase;text-align:center}
${R}-mvps{display:grid;grid-template-columns:repeat(4,15em);gap:.7em}
${R}-mvp{padding:.6em .8em .7em;background:var(--pvp-panel);border:1px solid var(--pvp-line)}
${R}-mvp-k{color:var(--pvp-steel);font-size:.72em;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
${R}-mvp-who{color:var(--pvp-team,var(--pvp-ink));font:1.5em/1.1 var(--pvp-display);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}${R}-mvp-v{font-size:.86em}
${R}-vote{display:grid;grid-template-columns:repeat(3,20em);gap:.8em}
${R}-vote-card{appearance:none;display:flex;flex-direction:column;gap:.25em;padding:.8em 1em .9em;border:1px solid var(--pvp-line-2);border-radius:0;background:var(--pvp-panel);color:var(--pvp-ink);font:inherit;text-align:left;cursor:pointer}
${R}-vote-card.on{border-color:var(--pvp-ember);box-shadow:inset 0 -.25em 0 var(--pvp-ember);background:var(--pvp-raise)}
${R}-vote-map{font:1.9em/1.05 var(--pvp-display);text-transform:uppercase}${R}-vote-mode{color:var(--pvp-steel);font-size:.8em}
${R}-vote-n{color:var(--pvp-amber);font:1.3em/1 var(--pvp-display)}${R}-vote-t{color:var(--pvp-steel);font-size:.86em}
${R}-obj{cursor:pointer;pointer-events:auto}
${R}-obj-ring{position:absolute;inset:.12em;border-radius:50%;-webkit-mask:radial-gradient(closest-side,transparent 72%,#000 74%);mask:radial-gradient(closest-side,transparent 72%,#000 74%)}
${R}-obj-lock{position:absolute;right:.12em;bottom:.12em;width:.42em;height:.32em;background:var(--pvp-steel)}
${R}-obj-lock::before{content:'';position:absolute;left:.06em;right:.06em;bottom:100%;height:.26em;border:.07em solid var(--pvp-steel);border-bottom:0;border-radius:.2em .2em 0 0}
${R}-ticket.bleed{box-shadow:0 0 0 1px var(--pvp-ember)}
${R}-bleed{color:var(--pvp-ember);font-size:.7em;font-weight:800;letter-spacing:.1em;white-space:nowrap}
${R}-badge{padding:.1em .5em;background:var(--pvp-team,var(--pvp-raise));color:#0a0d12;font:1.1em/1.2 var(--pvp-display);letter-spacing:.05em;text-transform:uppercase;white-space:nowrap}
${R}-badge.plain{background:var(--pvp-plate);color:var(--pvp-ink)}${R}-badge.count{text-transform:none}
${R}-strip{display:flex;flex-direction:column;align-items:center;gap:.35em}
${R}-flag{display:flex;align-items:center;gap:.4em}
${R}-flag-s{padding:.1em .5em;background:var(--pvp-plate);font-size:.8em;white-space:nowrap}
${R}-flag-s.away{color:var(--pvp-ember)}
${R}-bomb{position:relative;width:14em;height:.5em;background:var(--pvp-plate);overflow:hidden}
${R}-bomb-fill{height:100%;background:var(--pvp-ember);transform-origin:0 50%}
${R}-streak.flash{animation:pvp-hud-ready .25s steps(2) 4}
@keyframes pvp-hud-ready{50%{background:var(--pvp-ember)}}
${R}-chip-k{color:var(--pvp-amber);font-size:.64em;font-weight:800;letter-spacing:.12em}
${R}-streak.active{box-shadow:inset 0 -.2em 0 var(--pvp-amber)}
${R}-pickup.power .pvp-hud-pickup-tier{color:var(--pvp-ember)}
${R}-hit{position:absolute;left:50%;top:50%;width:2.2em;height:2.2em;margin:-1.1em 0 0 -1.1em;color:#fff;opacity:0}
${R}-hit i{position:absolute;left:50%;top:50%;width:.16em;height:.7em;margin:-.35em 0 0 -.08em;background:currentColor;box-shadow:0 0 0 1px rgba(0,0,0,.7)}
${R}-hit i:nth-child(1){transform:rotate(45deg) translateY(-.8em)}${R}-hit i:nth-child(2){transform:rotate(135deg) translateY(-.8em)}
${R}-hit i:nth-child(3){transform:rotate(225deg) translateY(-.8em)}${R}-hit i:nth-child(4){transform:rotate(315deg) translateY(-.8em)}
${R}-hit.head{color:#ff3b30}${R}-hit.kill{color:#ffc93c}${R}-hit.armor{color:#9fdcff}
${R}-dmg{position:absolute;left:50%;top:50%;width:0;height:0}
${R}-dmg i{position:absolute;left:-3em;top:-11em;width:6em;height:1.1em;border-top:.35em solid #ff3b30;border-radius:50%/100% 100% 0 0;transform-origin:3em 11em;opacity:0}
${R}-thermal{position:absolute;inset:0;-webkit-backdrop-filter:grayscale(1) contrast(1.7) brightness(1.15);backdrop-filter:grayscale(1) contrast(1.7) brightness(1.15);background:rgba(255,120,30,.08);mix-blend-mode:normal}
${R}-flash{position:absolute;inset:0;background:#fff;opacity:0}
${R}-prompt{position:absolute;left:50%;top:62%;transform:translateX(-50%);padding:.2em .8em;background:var(--pvp-plate);font-size:.95em;white-space:nowrap}
${R}-prompt b{padding:0 .3em;background:var(--pvp-ink);color:#0a0d12;font-weight:800}
}`;

// ---------------------------------------------------------------------------------------------
// What the HUD is told
// ---------------------------------------------------------------------------------------------

export type PvpHitMarkerKind = 'body' | 'head' | 'kill' | 'armor';

export interface PvpHudStreak {
  id: PvpStreakId;
  /** 0..1 of the way to earning it. */
  progress: number;
  ready: boolean;
  /** The call-in key's label: '5', or 'Z'. */
  key: string;
  /** It is in the air or on the ground now. */
  active?: boolean;
}

export interface PvpHudBrainChip {
  id: PvpBrainChipId;
  /** 0 ready .. 1 just used. */
  cooldown: number;
  active: boolean;
  /** 0..1 while T is held (Gun Kata). */
  charge?: number;
}

export interface PvpHudOptions {
  /** Where the HUD is put. Default: the page's body. Null: built, and left for the caller to place (`root`). */
  parent?: HTMLElement | null;
  /** Default: the page's own. A test hands in a stand-in. */
  document?: Document;
  /** A vote card was clicked. */
  onVote?: (vote: number, choice: number) => void;
  /** A control point's node was clicked (a ping, a spawn pick: the session decides). */
  onObjectiveClick?: (objective: PvpObjectiveState) => void;
  /** A hitmarker showed: the place to play its tick, the kill's ring, the armor's break. */
  onHitMarker?: (kind: PvpHitMarkerKind) => void;
  /** What a map is called. Default: the catalog's name. */
  mapName?: (mapId: string) => string;
  /** The three call-in keys as printed. Default 5, 6, 7. */
  streakKeys?: readonly [string, string, string];
}

interface FeedRow { el: HTMLElement; left: number }
interface DamageMark { el: HTMLElement; left: number }

const FEED_MAX = 5;
const FEED_SEC = 6.5;
const DAMAGE_SEC = 1.2;
const DAMAGE_MARKS = 4;
const BOMB_FUSE_MS = 35_000;

export class PvpHud {
  /** The HUD's one element: `.pvp-hud`. */
  readonly root: HTMLElement;
  localSlot = -1;
  localTeam: PvpTeam = 0;
  match: S2CMatchState | null = null;
  rows: PvpScoreboardRow[] = [];
  objectives: PvpObjectiveState[] = [];
  layout: PvpMapLayout | null = null;
  boardShown = false;
  /** The vote this player cast: [vote id, choice], or null. */
  voted: [number, number] | null = null;

  private readonly doc: Document;
  private readonly options: PvpHudOptions;
  private readonly names = new Map<number, PvpScoreboardRow>();
  private readonly el: Record<string, HTMLElement> = {};
  private readonly feed: FeedRow[] = [];
  private readonly marks: DamageMark[] = [];
  private readonly streakEls: { cell: HTMLElement; name: HTMLElement; fill: HTMLElement; ready: boolean; flash: number }[] = [];
  private objectiveSig = '';
  private boardSig = '';
  private pickupSig = '';
  private postSig = '';
  private voteState: S2CVoteState | null = null;
  private voteLeftMs = 0;
  private phaseLeft = 0;
  private hitLeft = 0;
  private hitFor = 0;
  private noticeLeft = 0;
  private respawnMs = 0;
  private respawnTotal = 0;
  private deathShown = false;
  private dropSeconds = 0;
  private dropText = '';
  private unbind: (() => void) | null = null;

  constructor(options: PvpHudOptions = {}) {
    this.options = options;
    this.doc = options.document ?? document;
    this.root = this.h('div', 'pvp-hud');
    this.build();
    this.installFallback();
    const parent = options.parent === undefined ? this.doc.body : options.parent;
    parent?.append(this.root);
  }

  // ---- building ----

  private h(tag: string, className = '', text = '', ...kids: (HTMLElement | null)[]): HTMLElement {
    const el = this.doc.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    for (const kid of kids) if (kid) el.append(kid);
    return el;
  }

  private show(el: HTMLElement, on: boolean): void {
    el.style.display = on ? '' : 'none';
  }

  private scale(el: HTMLElement, x: number): void {
    el.style.transform = `scaleX(${clamp01(x).toFixed(3)})`;
  }

  /** A weapon's outline, where the page can draw one. */
  private icon(source: PvpDamageSourceId): HTMLElement | null {
    const doc = this.doc as Document & { createElementNS?: Document['createElementNS'] };
    if (typeof doc.createElementNS !== 'function') return null;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 36 14');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[iconOf(source)]);
    svg.append(path);
    return svg as unknown as HTMLElement;
  }

  private installFallback(): void {
    const head = this.doc.head as HTMLElement | null | undefined;
    if (!head || typeof this.doc.getElementById !== 'function' || this.doc.getElementById(PVP_HUD_FALLBACK_ID)) return;
    const style = this.doc.createElement('style');
    style.id = PVP_HUD_FALLBACK_ID;
    style.textContent = PVP_HUD_FALLBACK_CSS;
    head.append(style);
  }

  private build(): void {
    const e = this.el;
    const side = (team: 1 | 2): HTMLElement => {
      e[`scoreN${team}`] = this.h('span', 'pvp-hud-score-n', '0');
      e[`scoreK${team}`] = this.h('span', 'pvp-hud-score-k', PVP_TEAM_NAME[team]);
      return (e[`score${team}`] = this.h('div', `pvp-hud-score ${TEAM_CLASS[team]}`, '', e[`scoreK${team}`], e[`scoreN${team}`]));
    };
    e.dropK = this.h('span', 'pvp-hud-drop-k', 'ORBITAL DROP');
    e.dropV = this.h('span', 'pvp-hud-drop-v');
    e.dropT = this.h('span', 'pvp-hud-drop-t');
    e.drop = this.h('div', 'pvp-hud-drop', '', e.dropK, e.dropV, e.dropT);
    e.timer = this.h('span', 'pvp-hud-timer', '0:00');
    e.mode = this.h('span', 'pvp-hud-mode');
    e.scores = this.h('div', 'pvp-hud-scores', '', side(1), this.h('div', 'pvp-hud-clock', '', e.timer, e.mode), side(2));
    e.phase = this.h('div', 'pvp-hud-phase');
    e.objectives = this.h('div', 'pvp-hud-objectives');
    e.objective = this.h('div', 'pvp-hud-objective');
    // The mode's strip, and under it the Tier 3 drop's banner: in the column, so neither is ever drawn over the other.
    e.drop.style.position = 'static';
    e.drop.style.transform = 'none';
    e.strip = this.h('div', 'pvp-hud-strip', '', e.phase, e.objectives, e.objective, e.drop);
    e.top = this.h('div', 'pvp-hud-top', '', e.scores, e.strip);
    e.feed = this.h('div', 'pvp-hud-feed');
    e.pickups = this.h('div', 'pvp-hud-pickups');
    e.notice = this.h('div', 'pvp-hud-notice');
    e.prompt = this.h('div', 'pvp-hud-prompt');

    // The brain chip, then the three streaks.
    e.chipK = this.h('div', 'pvp-hud-chip-k', `${PVP_BRAIN_CHIP_LABEL} [T]`);
    e.chipN = this.h('div', 'pvp-hud-streak-n');
    e.chipFill = this.h('div', 'pvp-hud-streak-fill');
    e.chip = this.h('div', 'pvp-hud-streak pvp-hud-chip', '', e.chipK, e.chipN, this.h('div', 'pvp-hud-streak-bar', '', e.chipFill));
    // Wide enough for its label on one line, whatever width the sheet gives a streak's cell.
    e.chip.style.width = 'auto';
    e.chip.style.minWidth = '9.6em';
    e.chipK.style.whiteSpace = 'nowrap';
    e.streaks = this.h('div', 'pvp-hud-streaks', '', e.chip);
    for (let i = 0; i < 3; i++) {
      const name = this.h('div', 'pvp-hud-streak-n');
      const fill = this.h('div', 'pvp-hud-streak-fill');
      const cell = this.h('div', 'pvp-hud-streak', '', name, this.h('div', 'pvp-hud-streak-bar', '', fill));
      this.streakEls.push({ cell, name, fill, ready: false, flash: 0 });
      this.show(cell, false);
      e.streaks.append(cell);
    }
    this.show(e.chip, false);

    e.hit = this.h('div', 'pvp-hud-hit', '', this.h('i'), this.h('i'), this.h('i'), this.h('i'));
    e.dmg = this.h('div', 'pvp-hud-dmg');
    for (let i = 0; i < DAMAGE_MARKS; i++) {
      const el = this.h('i');
      this.marks.push({ el, left: 0 });
      e.dmg.append(el);
    }
    e.thermal = this.h('div', 'pvp-hud-thermal');
    e.flash = this.h('div', 'pvp-hud-flash');
    e.board = this.h('div', 'pvp-hud-board');
    e.deathcam = this.h('div', 'pvp-hud-deathcam');
    e.post = this.h('div', 'pvp-hud-post');
    for (const k of ['phase', 'objective', 'drop', 'notice', 'prompt', 'thermal', 'board', 'deathcam', 'post']) this.show(e[k], false);
    this.root.append(e.thermal, e.top, e.feed, e.pickups, e.notice, e.prompt, e.streaks, e.dmg, e.hit, e.board, e.deathcam, e.post, e.flash);
  }

  // ---- who and where ----

  setLocal(slot: number, team: PvpTeam): void {
    this.localSlot = slot;
    this.localTeam = team;
    this.objectiveSig = this.boardSig = '';
    this.renderTop();
  }

  setLayout(layout: PvpMapLayout | null): void {
    this.layout = layout;
    this.objectiveSig = '';
  }

  nameOf(slot: number): string {
    if (slot === PVP_NO_SLOT) return 'THE SITE';
    return this.names.get(slot)?.name ?? `CONTRACTOR ${slot + 1}`;
  }

  teamOf(slot: number): PvpTeam {
    return this.names.get(slot)?.team ?? 0;
  }

  private get ffa(): boolean {
    return this.match?.mode === 'ffa';
  }

  private teamClass(team: PvpTeam): string {
    return TEAM_CLASS[this.ffa ? 0 : team];
  }

  // ---- the top bar ----

  /** `S2C_MATCH_STATE`: scores, clock, phase. At 'postmatch' the ruling takes the screen. */
  setMatch(match: S2CMatchState): void {
    const was = this.match;
    this.match = match;
    if (!was || was.phase !== match.phase) {
      // LIVE is shown for a moment as the match starts; the other phases stay up for as long as they last.
      this.phaseLeft = match.phase === 'live' ? 3 : Infinity;
      if (match.phase !== 'postmatch') {
        this.postSig = '';
        this.voted = null;
        this.voteState = null;
        this.show(this.el.post, false);
      }
    }
    if (!was || was.mode !== match.mode || was.mapId !== match.mapId) this.objectiveSig = this.boardSig = '';
    this.renderTop();
    this.renderObjectives();
    if (match.phase === 'postmatch') this.renderPost();
  }

  private renderTop(): void {
    const m = this.match;
    const e = this.el;
    if (!m) return;
    const ffa = m.mode === 'ffa';
    if (ffa) {
      // No sides: your own count on the left, the leader's on the right.
      const sorted = [...this.rows].sort((a, b) => b.score - a.score || b.kills - a.kills);
      const me = this.names.get(this.localSlot);
      const lead = sorted[0];
      e.scoreK1.textContent = 'YOU';
      e.scoreN1.textContent = String(me?.kills ?? 0);
      e.scoreK2.textContent = lead && lead.slot !== this.localSlot ? lead.name : 'LEADER';
      e.scoreN2.textContent = String(lead?.kills ?? m.scoreA);
      e.score1.className = 'pvp-hud-score pvp-hud-ffa';
      e.score2.className = 'pvp-hud-score pvp-hud-b pvp-hud-ffa';
    } else {
      e.scoreK1.textContent = PVP_TEAM_NAME[1];
      e.scoreK2.textContent = PVP_TEAM_NAME[2];
      e.scoreN1.textContent = String(m.scoreA);
      e.scoreN2.textContent = String(m.scoreB);
      e.score1.className = `pvp-hud-score pvp-hud-a${m.scoreA > m.scoreB ? ' lead' : ''}`;
      e.score2.className = `pvp-hud-score pvp-hud-b${m.scoreB > m.scoreA ? ' lead' : ''}`;
    }
    e.timer.textContent = clock(m.timeLeftMs);
    e.timer.classList.toggle('low', m.phase === 'live' && m.timeLeftMs <= 30_000);
    e.mode.textContent = `${PVP_MODE_NAME[m.mode]}${m.round > 1 || m.mode === 'demolish' || m.mode === 'cp5' ? ` · ROUND ${Math.max(1, m.round)}` : ''}`;
    // Time is up and nobody has it yet: the match runs on until somebody does.
    const overtime = m.phase === 'live' && m.timeLeftMs <= 0;
    e.phase.textContent = overtime ? 'OVERTIME' : PHASE_TEXT[m.phase];
    this.show(e.phase, overtime || this.phaseLeft > 0);
  }

  // ---- the mode's own strip ----

  /** `S2C_OBJECTIVE_STATE`: the whole list. */
  setObjectives(objectives: readonly PvpObjectiveState[]): void {
    this.objectives = objectives.map(o => ({ ...o }));
    this.renderObjectives();
  }

  private pointLabel(o: PvpObjectiveState): string {
    const cp = this.layout?.controlPoints?.[o.id];
    const id = cp?.id ?? String.fromCharCode(65 + (o.id % 26));
    // 'a' is A; a facility's long id is its initials.
    return id.length <= 2 ? id.toUpperCase() : (cp?.name ?? id).split(/[\s_-]+/).map(w => w[0]).join('').slice(0, 3).toUpperCase();
  }

  /** One control point as a square: whose it is, who is taking it and how far, whether it is locked or fought over. */
  private node(o: PvpObjectiveState, label: string): HTMLElement {
    const fill = this.h('div', 'pvp-hud-obj-fill');
    const ring = this.h('div', 'pvp-hud-obj-ring');
    const el = this.h('div', `pvp-hud-obj ${o.owner ? TEAM_CLASS[o.owner] : ''}${o.owner ? ' owned' : ''}${o.locked ? ' locked' : ''}${o.contested ? ' contested' : ''}`, '',
      fill, ring, this.h('span', 'pvp-hud-obj-t', label), o.locked ? this.h('span', 'pvp-hud-obj-lock') : null);
    const cap = o.capturer === 1 ? 'var(--pvp-team-a)' : o.capturer === 2 ? 'var(--pvp-team-b)' : 'var(--pvp-ink)';
    const p = o.progress > 0 && o.progress < 1 ? o.progress : 0;
    el.style.setProperty('--pvp-cap', cap);
    this.scale(fill, p);
    ring.style.background = p > 0 ? `conic-gradient(${cap} ${(p * 360).toFixed(0)}deg, transparent 0)` : 'none';
    el.setAttribute('data-objective', String(o.id));
    el.setAttribute('title', `${this.layout?.controlPoints?.[o.id]?.name ?? label}${o.locked ? ' (locked)' : ''}`);
    el.addEventListener('click', () => this.options.onObjectiveClick?.(o));
    return el;
  }

  private chain(points: PvpObjectiveState[]): HTMLElement[] {
    const order = (o: PvpObjectiveState): number => this.layout?.controlPoints?.[o.id]?.order ?? o.id;
    const out: HTMLElement[] = [];
    [...points].sort((a, b) => order(a) - order(b)).forEach((o, i) => {
      if (i) out.push(this.h('div', 'pvp-hud-link'));
      out.push(this.node(o, this.pointLabel(o)));
    });
    return out;
  }

  private renderObjectives(): void {
    const m = this.match;
    if (!m) return;
    const objs = this.objectives;
    const alive = (team: PvpTeam): number => this.rows.reduce((n, r) => n + (r.team === team && r.alive ? 1 : 0), 0);
    // Rebuilt only when what it shows has changed: the server repeats itself many times a second.
    const sig = `${m.mode}|${m.scoreA}|${m.scoreB}|${m.scoreLimit}|${m.round}|${this.localTeam}|${this.localSlot}|${m.mode === 'demolish' || m.mode === 'ffa' ? `${alive(1)}v${alive(2)}|${this.rows.map(r => `${r.slot}:${r.kills}`).join(',')}` : ''}|`
      + objs.map(o => `${o.kind}${o.id}:${o.owner}${o.capturer}${Math.round(o.progress * 50)}${o.contested ? 'c' : ''}${o.locked ? 'l' : ''}${o.carrier}:${Math.ceil(o.timerMs / 1000)}`).join(',');
    if (sig === this.objectiveSig) return;
    this.objectiveSig = sig;
    const e = this.el;
    const strip: HTMLElement[] = [];
    let line = '';
    const points = objs.filter(o => o.kind === 'control_point');
    switch (m.mode) {
      case 'tdm':
        line = `FIRST TO ${m.scoreLimit}`;
        break;
      case 'ffa': {
        const sorted = [...this.rows].sort((a, b) => b.score - a.score || b.kills - a.kills);
        const rank = sorted.findIndex(r => r.slot === this.localSlot) + 1;
        const lead = sorted[0];
        line = `RANK ${rank || '-'}/${sorted.length || '-'}${lead ? ` · LEADER ${lead.name} ${lead.kills}` : ''} · FIRST TO ${m.scoreLimit}`;
        break;
      }
      case 'cp5':
        strip.push(...this.chain(points));
        line = points.some(p => p.contested) ? 'CONTESTED' : `TAKE ALL ${points.length || 5} · BEST OF ${Math.max(1, m.scoreLimit * 2 - 1)}`;
        break;
      case 'conquest': {
        strip.push(...this.chain(points));
        const held = (team: PvpTeam): number => points.reduce((n, p) => n + (p.owner === team ? 1 : 0), 0);
        const a = held(1), b = held(2);
        // The side that holds fewer facilities loses tickets every second.
        const bleeding: PvpTeam = a > b ? 2 : b > a ? 1 : 0;
        const bar = (team: 1 | 2, score: number): HTMLElement => {
          const fill = this.h('div', 'pvp-hud-ticket-fill');
          this.scale(fill, m.scoreLimit > 0 ? score / m.scoreLimit : 0);
          return this.h('div', `pvp-hud-ticket ${TEAM_CLASS[team]}${bleeding === team ? ' bleed' : ''}`, '', fill);
        };
        const tickets = this.h('div', 'pvp-hud-tickets', '', bar(1, m.scoreA), this.h('span', 'pvp-hud-bleed', bleeding ? `${PVP_TEAM_NAME[bleeding]} BLEEDING` : 'HELD EVEN'), bar(2, m.scoreB));
        e.objective.replaceChildren(tickets);
        this.show(e.objective, true);
        e.objectives.replaceChildren(...strip);
        return;
      }
      case 'attack_defend': {
        const stageOf = (o: PvpObjectiveState): number => this.layout?.controlPoints?.[o.id]?.stage ?? 1;
        const open = points.filter(p => !p.locked);
        const stage = open.length ? Math.min(...open.map(stageOf)) : points.length ? Math.max(...points.map(stageOf)) : 1;
        const stages = points.length ? Math.max(...points.map(stageOf)) : 3;
        // Whoever holds the point that is open is defending it.
        const defender = open[0]?.owner ?? 0;
        const role = defender === 0 ? '' : defender === this.localTeam ? 'DEFEND' : 'ATTACK';
        strip.push(this.h('div', 'pvp-hud-badge plain', `STAGE ${stage}/${stages}`));
        strip.push(...this.chain(points));
        if (role) strip.push(this.h('div', `pvp-hud-badge ${TEAM_CLASS[this.localTeam]}`, role));
        line = role === 'ATTACK' ? 'TAKE THE SECTOR BEFORE THE CLOCK RUNS OUT' : role === 'DEFEND' ? 'HOLD THE SECTOR UNTIL THE CLOCK RUNS OUT' : '';
        break;
      }
      case 'koth': {
        const hill = objs.find(o => o.kind === 'hill') ?? points[0];
        if (hill) strip.push(this.node(hill, 'H'));
        const who = hill?.contested ? 'CONTESTED' : hill?.owner ? `${PVP_TEAM_NAME[hill.owner]} HOLDS` : 'UNCLAIMED';
        line = `HILL · ${who} · ${clock(m.scoreA * 1000)} / ${clock(m.scoreB * 1000)} OF ${clock(m.scoreLimit * 1000)}${hill && hill.timerMs > 0 ? ` · MOVES IN ${clock(hill.timerMs)}` : ''}`;
        break;
      }
      case 'ctf':
        for (const flag of objs.filter(o => o.kind === 'flag').sort((a, b) => a.id - b.id)) {
          const team: PvpTeam = flag.owner || (flag.id === 0 ? 1 : 2);
          const state = flag.carrier !== PVP_NO_SLOT ? 'CARRIED' : flag.timerMs > 0 ? 'DROPPED' : 'HOME';
          const detail = state === 'CARRIED' ? ` · ${this.nameOf(flag.carrier)}` : state === 'DROPPED' ? ` · ${clock(flag.timerMs)}` : '';
          strip.push(this.h('div', `pvp-hud-flag ${TEAM_CLASS[team]}`, '',
            this.h('div', `pvp-hud-obj ${TEAM_CLASS[team]}${state === 'HOME' ? ' owned' : ''}`, '', this.h('span', 'pvp-hud-obj-t', 'F')),
            this.h('span', `pvp-hud-flag-s${state === 'HOME' ? '' : ' away'}`, `${state}${detail}`)));
        }
        line = `FIRST TO ${m.scoreLimit} CAPTURES`;
        break;
      case 'demolish': {
        strip.push(this.h('div', 'pvp-hud-badge plain count', `${alive(1)}v${alive(2)}`));
        const sites = objs.filter(o => o.kind === 'bomb_site').sort((a, b) => a.id - b.id);
        const planted = sites.find(s => s.owner !== 0 && s.timerMs > 0);
        if (planted) {
          const fill = this.h('div', 'pvp-hud-bomb-fill');
          this.scale(fill, planted.timerMs / BOMB_FUSE_MS);
          strip.push(this.h('div', `pvp-hud-badge ${TEAM_CLASS[planted.owner]}`, `SITE ${planted.id === 0 ? 'A' : 'B'}`), this.h('div', 'pvp-hud-bomb', '', fill));
          line = `BOMB PLANTED · ${Math.ceil(planted.timerMs / 1000)}${planted.contested ? ' · DEFUSING' : ''}`;
        } else {
          for (const s of sites) strip.push(this.node(s, s.id === 0 ? 'A' : 'B'));
          line = `ROUND ${Math.max(1, m.round)} · ${m.scoreA}-${m.scoreB} · FIRST TO ${m.scoreLimit}`;
        }
        break;
      }
    }
    e.objectives.replaceChildren(...strip);
    e.objective.textContent = line;
    this.show(e.objective, line !== '');
  }

  // ---- the scoreboard ----

  /** `S2C_SCOREBOARD`. Also where names come from, for everything else on the HUD. */
  setScoreboard(rows: readonly PvpScoreboardRow[]): void {
    this.rows = rows.map(r => ({ ...r }));
    this.names.clear();
    for (const r of this.rows) this.names.set(r.slot, r);
    this.renderTop();
    this.renderObjectives();
    if (this.boardShown) this.renderBoard();
    if (this.match?.phase === 'postmatch') this.renderPost();
  }

  /** Tab held: the board is up. */
  showScoreboard(on: boolean): void {
    if (this.boardShown === on) return;
    this.boardShown = on;
    if (on) {
      this.boardSig = '';
      this.renderBoard();
    }
    this.show(this.el.board, on);
    // The board stands where the mode's strip is: one or the other.
    this.show(this.el.strip, !on);
  }

  private renderBoard(): void {
    const m = this.match;
    const sig = `${m?.mode}|${m?.scoreA}|${m?.scoreB}|` + this.rows.map(r => `${r.slot}${r.team}${r.name}${r.kills}.${r.deaths}.${r.assists}.${r.objective}.${r.score}.${r.streak}.${Math.round(r.pingMs / 5)}${r.alive ? 'a' : 'd'}`).join('|');
    if (sig === this.boardSig) return;
    this.boardSig = sig;
    const ffa = this.ffa;
    const cell = (text: string | number): HTMLElement => this.h('span', '', String(text));
    const head = (): HTMLElement => this.h('div', 'pvp-hud-brow head', '', cell('CALLSIGN'), cell('K'), cell('D'), cell('A'), cell('OBJ'), cell('STREAK'), cell('PING'));
    const line = (r: PvpScoreboardRow): HTMLElement => {
      const el = this.h('div', `pvp-hud-brow${r.slot === this.localSlot ? ' me' : ''}${r.alive ? '' : ' dead'}${r.bot ? ' bot' : ''}`, '',
        cell(r.name), cell(r.kills), cell(r.deaths), cell(r.assists), cell(r.objective), cell(r.streak), cell(r.bot ? '-' : `${Math.round(r.pingMs)}`));
      el.setAttribute('data-slot', String(r.slot));
      el.setAttribute('data-team', String(r.team));
      return el;
    };
    const byScore = (a: PvpScoreboardRow, b: PvpScoreboardRow): number => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.slot - b.slot;
    const column = (team: PvpTeam, title: string, value: number | string, rows: PvpScoreboardRow[]): HTMLElement =>
      this.h('div', `pvp-hud-team ${TEAM_CLASS[team]}`, '',
        this.h('div', 'pvp-hud-team-h', '', this.h('span', 'pvp-hud-team-n', title), this.h('span', 'pvp-hud-team-v', String(value))),
        head(), ...rows.sort(byScore).map(line));
    const teams = this.h('div', `pvp-hud-teams${ffa ? ' ffa' : ''}`);
    if (ffa) teams.append(column(0, PVP_TEAM_NAME[0], `${this.rows.length}`, [...this.rows]));
    else {
      teams.append(column(1, PVP_TEAM_NAME[1], m?.scoreA ?? 0, this.rows.filter(r => r.team === 1)));
      teams.append(column(2, PVP_TEAM_NAME[2], m?.scoreB ?? 0, this.rows.filter(r => r.team === 2)));
    }
    const title = m ? `${PVP_MODE_NAME[m.mode]} · ${this.mapName(m.mapId)}` : 'ARBITRATION';
    this.el.board.replaceChildren(
      this.h('div', 'pvp-hud-board-h', '', this.h('span', 'pvp-hud-board-t', title), this.h('span', 'pvp-hud-board-s', 'SORTED BY SCORE · PING IN MS')),
      teams,
    );
  }

  private mapName(mapId: string): string {
    return this.options.mapName?.(mapId) ?? PVP_MAP_CATALOG.find(m => m.mapId === mapId)?.name ?? mapId;
  }

  // ---- the kill feed ----

  /** `S2C_KILL_FEED`: one line, newest at the bottom, five at most. */
  addKill(kill: PvpKillEvent): void {
    const mine = kill.killer === this.localSlot || kill.victim === this.localSlot || kill.assist === this.localSlot;
    const how = this.h('span', 'pvp-hud-kill-how', '', this.icon(kill.source), this.h('span', 'pvp-hud-kill-weapon', pvpSourceName(kill.source)));
    if (kill.flags & PVP_KILL_FLAG.headshot) how.append(this.h('span', 'pvp-hud-kill-flag', 'HEADSHOT'));
    if (kill.flags & PVP_KILL_FLAG.wallbang) how.append(this.h('span', 'pvp-hud-kill-flag', 'WALLBANG'));
    if (kill.flags & PVP_KILL_FLAG.firstBlood) how.append(this.h('span', 'pvp-hud-kill-flag', 'FIRST'));
    const row = this.h('div', `pvp-hud-kill${mine ? ' me' : ''}`);
    // The world kills without a name on the left.
    if (kill.killer !== PVP_NO_SLOT && kill.killer !== kill.victim) {
      row.append(this.h('span', `pvp-hud-kill-who ${this.teamClass(this.teamOf(kill.killer))}`, this.nameOf(kill.killer)));
    }
    row.append(how, this.h('span', `pvp-hud-kill-who ${this.teamClass(this.teamOf(kill.victim))}`, this.nameOf(kill.victim)));
    this.el.feed.append(row);
    this.feed.push({ el: row, left: FEED_SEC });
    while (this.feed.length > FEED_MAX) this.feed.shift()!.el.remove();
  }

  // ---- pickups, powerups, the drop ----

  /**
   * The power weapon timers (pickups.ts `hudRows`), what powerups this player has running, and the Tier 3 pod that is on
   * its way, if one is: its banner counts the 15 seconds down between calls.
   */
  setPickups(rows: readonly PvpPickupHudRow[], powerups: { overchargeSec: number; speedSec: number } = { overchargeSec: 0, speedSec: 0 },
    inbound: { name: string; seconds: number; where?: string } | null = null): void {
    const sig = rows.map(r => `${r.tier}${r.name}${Math.ceil(r.seconds)}${r.ready ? 'r' : ''}${r.inbound ? 'i' : ''}`).join('|') + `|${Math.ceil(powerups.overchargeSec * 10)}|${Math.ceil(powerups.speedSec * 10)}`;
    if (sig !== this.pickupSig) {
      this.pickupSig = sig;
      const out: HTMLElement[] = [];
      const power = (name: string, sec: number): void => {
        if (sec > 0) out.push(this.h('div', 'pvp-hud-pickup power ready', '', this.h('span', 'pvp-hud-pickup-tier', 'ON'), this.h('span', 'pvp-hud-pickup-n', name), this.h('span', 'pvp-hud-pickup-t', sec.toFixed(1))));
      };
      power('OVERCHARGE', powerups.overchargeSec);
      power('SPEED', powerups.speedSec);
      for (const r of rows.slice(0, 6)) {
        out.push(this.h('div', `pvp-hud-pickup t${r.tier}${r.ready ? ' ready' : ''}${r.inbound ? ' inbound' : ''}`, '',
          this.h('span', 'pvp-hud-pickup-tier', `T${r.tier}`), this.h('span', 'pvp-hud-pickup-n', r.name), this.h('span', 'pvp-hud-pickup-t', r.ready ? 'UP' : clock(r.seconds * 1000))));
      }
      this.el.pickups.replaceChildren(...out);
    }
    if (inbound && inbound.seconds > 0) {
      this.dropSeconds = inbound.seconds;
      this.dropText = `${inbound.name.toUpperCase()} INBOUND${inbound.where ? ` · ${inbound.where.toUpperCase()}` : ''}`;
      this.el.dropV.textContent = this.dropText;
      this.el.dropT.textContent = `${Math.ceil(this.dropSeconds)}s`;
      this.show(this.el.drop, true);
    } else if (this.dropSeconds > 0) {
      this.dropSeconds = 0;
      this.show(this.el.drop, false);
    }
  }

  // ---- brain chip and streaks ----

  /** The brain chip in the T slot. Null: none fitted. Only the four PVP brain chips have a name here. */
  setBrainChip(chip: PvpHudBrainChip | null): void {
    const e = this.el;
    const name = chip ? (PVP_BRAIN_CHIP_NAME as Partial<Record<string, string>>)[chip.id] : undefined;
    // Anything else (a save from the campaign, a stray id on the wire) is not a PVP brain chip and is not shown.
    if (!chip || !name || !Object.hasOwn(PVP_BRAIN_CHIPS, chip.id)) {
      this.show(e.chip, false);
      return;
    }
    this.show(e.chip, true);
    e.chipK.textContent = `${PVP_BRAIN_CHIP_LABEL} [T]`;
    e.chipN.textContent = name;
    const ready = chip.cooldown <= 0;
    e.chip.className = `pvp-hud-streak pvp-hud-chip${ready ? ' ready' : ''}${chip.active ? ' active' : ''}`;
    // Charging fills it; cooling down refills it.
    this.scale(e.chipFill, chip.charge !== undefined && chip.charge > 0 ? chip.charge : 1 - chip.cooldown);
  }

  /** The loadout's three streaks, low to high: how far along each is and whether it can be called. */
  setStreaks(streaks: readonly PvpHudStreak[]): void {
    for (let i = 0; i < this.streakEls.length; i++) {
      const cell = this.streakEls[i];
      const s = streaks[i];
      this.show(cell.cell, !!s);
      if (!s) continue;
      cell.name.textContent = `[${s.key || this.options.streakKeys?.[i] || String(5 + i)}] ${PVP_STREAK_SHORT[s.id]}`;
      cell.cell.setAttribute('title', PVP_STREAKS[s.id].name);
      this.scale(cell.fill, s.ready ? 1 : s.progress);
      // The moment it is earned it flashes; after that it is steady until it is called.
      if (s.ready && !cell.ready) cell.flash = 1;
      cell.ready = s.ready;
      cell.cell.className = `pvp-hud-streak${s.ready ? ' ready' : ''}${s.active ? ' active' : ''}${cell.flash > 0 ? ' flash' : ''}`;
    }
  }

  // ---- hits ----

  /** A shot of this player's landed: white for a body, red for a head, gold for the kill, pale blue when armor broke. */
  hitmarker(kind: PvpHitMarkerKind): void {
    const el = this.el.hit;
    el.className = `pvp-hud-hit ${kind}`;
    this.hitFor = this.hitLeft = kind === 'kill' ? 0.4 : 0.16;
    el.style.opacity = '1';
    this.options.onHitMarker?.(kind);
  }

  /** This player was hit from `angle`: radians clockwise from straight ahead (0 in front, pi behind). */
  damageFrom(angle: number, weight = 1): void {
    // The oldest mark is the one to reuse.
    let mark = this.marks[0];
    for (const m of this.marks) if (m.left < mark.left) mark = m;
    mark.left = DAMAGE_SEC;
    mark.el.style.transform = `rotate(${((angle * 180) / Math.PI).toFixed(1)}deg)`;
    mark.el.style.opacity = String(Math.min(1, 0.55 + weight * 0.45));
  }

  // ---- dead ----

  /**
   * `S2C_DEATH_CAM`: who did it, with what and how fitted, what they had left, how far off they were, everything that hit
   * this player this life, and the wait. `distanceM` is from the body to the killer.
   */
  showDeathCam(info: PvpDeathCamInfo, distanceM: number): void {
    const e = this.el;
    const world = info.killer === PVP_NO_SLOT;
    const team = world ? 0 : this.teamOf(info.killer);
    e.deathcam.className = `pvp-hud-deathcam ${this.teamClass(team)}`;
    const mods = info.mods.map(m => (MODS as Partial<Record<ModId, { name: string }>>)[m]?.name ?? m);
    const withRow = this.h('div', 'pvp-hud-dc-with', '', this.icon(info.source), this.h('span', 'pvp-hud-dc-weapon', pvpSourceName(info.source)));
    if (mods.length) withRow.append(this.h('span', 'pvp-hud-dc-mods', mods.join(' · ')));
    const vitals = this.h('div', 'pvp-hud-dc-vitals');
    if (!world) {
      vitals.append(this.h('span', 'pvp-hud-dc-hp', `${Math.round(info.killerHp)} HP LEFT`));
      if (info.killerArmor > 0) vitals.append(this.h('span', 'pvp-hud-dc-armor', `${Math.round(info.killerArmor)} ARMOR`));
      vitals.append(this.h('span', 'pvp-hud-dc-dist', `${Math.round(distanceM)} M`));
      if (info.implants.length) vitals.append(this.h('span', 'pvp-hud-dc-implants', info.implants.map(i => i.replace(/([a-z])([A-Z])/g, '$1 $2')).join(' · ').toUpperCase()));
      if (info.brainChip) vitals.append(this.h('span', 'pvp-hud-dc-chip', `${PVP_BRAIN_CHIP_NAME[info.brainChip]} ${PVP_BRAIN_CHIP_LABEL}`));
    }
    const rows = this.h('div', 'pvp-hud-dc-rows');
    for (const d of info.damage.slice(0, 6)) {
      rows.append(this.h('div', 'pvp-hud-dc-row', '', this.h('span', '', pvpSourceName(d.source)), this.h('span', '', `${Math.round(d.amount)}`), this.h('span', '', `${d.hits} ${d.hits === 1 ? 'HIT' : 'HITS'}`)));
    }
    e.respawnFill = this.h('div', 'pvp-hud-respawn-fill');
    e.respawnT = this.h('span', 'pvp-hud-respawn-t');
    const hint = this.h('span', 'pvp-hud-hint');
    hint.append(this.h('b', '', 'L'), ' CHANGE LOADOUT');
    e.deathcam.replaceChildren(
      this.h('div', 'pvp-hud-dc-k', world ? 'TERMINATED BY' : 'TERMINATED BY CONTRACTOR'),
      this.h('div', 'pvp-hud-dc-who', this.nameOf(info.killer)),
      withRow, vitals, rows,
      this.h('div', 'pvp-hud-respawn', '', this.h('span', 'pvp-hud-dc-k', 'RESPAWN'), this.h('div', 'pvp-hud-respawn-bar', '', e.respawnFill), e.respawnT, hint),
    );
    this.respawnMs = this.respawnTotal = Math.max(0, info.respawnMs);
    this.deathShown = true;
    this.tickRespawn();
    this.show(e.deathcam, true);
  }

  hideDeathCam(): void {
    if (!this.deathShown) return;
    this.deathShown = false;
    this.show(this.el.deathcam, false);
  }

  private tickRespawn(): void {
    const e = this.el;
    if (!e.respawnT) return;
    e.respawnT.textContent = this.respawnMs > 0 ? (this.respawnMs / 1000).toFixed(1) : 'READY';
    this.scale(e.respawnFill, this.respawnTotal > 0 ? 1 - this.respawnMs / this.respawnTotal : 1);
  }

  // ---- after the match ----

  /** `S2C_VOTE_STATE`: the three cards for what is next, their tallies and the time left. */
  setVote(vote: S2CVoteState): void {
    if (this.voteState && this.voteState.vote !== vote.vote) this.voted = null;
    this.voteState = vote;
    this.voteLeftMs = vote.timeLeftMs;
    this.postSig = '';
    this.renderPost();
  }

  private renderPost(): void {
    const m = this.match;
    if (!m || m.phase !== 'postmatch') return;
    const v = this.voteState;
    const sig = `${m.winner}|${m.winnerSlot}|${m.scoreA}|${m.scoreB}|${this.rows.length}|${v ? `${v.vote}${v.open}${v.options.map(o => `${o.mapId}${o.mode}${o.votes}`).join(',')}` : ''}|${this.voted?.join(':') ?? ''}`;
    if (sig === this.postSig) return;
    this.postSig = sig;
    const e = this.el;
    const ffa = m.mode === 'ffa';
    const winner: PvpTeam = ffa ? 0 : m.winner;
    const ruling = ffa
      ? m.winnerSlot !== PVP_NO_SLOT ? `CLAIM AWARDED TO ${this.nameOf(m.winnerSlot)}` : 'CLAIM DISMISSED'
      : m.winner ? `CLAIM AWARDED TO ${PVP_TEAM_NAME[m.winner]}` : 'CLAIM DISMISSED: NO AWARD';
    const best = (key: 'score' | 'kills' | 'objective' | 'streak'): PvpScoreboardRow | null => {
      let top: PvpScoreboardRow | null = null;
      for (const r of this.rows) if (!top || r[key] > top[key]) top = r;
      return top && top[key] > 0 ? top : null;
    };
    const card = (title: string, row: PvpScoreboardRow | null, value: string): HTMLElement =>
      this.h('div', `pvp-hud-mvp ${row ? this.teamClass(row.team) : ''}`, '',
        this.h('div', 'pvp-hud-mvp-k', title), this.h('div', 'pvp-hud-mvp-who', row?.name ?? '-'), this.h('div', 'pvp-hud-mvp-v', row ? value : 'NOT AWARDED'));
    const mvp = best('score'), kills = best('kills'), obj = best('objective'), streak = best('streak');
    const mvps = this.h('div', 'pvp-hud-mvps', '',
      card('MOST VALUABLE CONTRACTOR', mvp, `${mvp?.score ?? 0} SCORE`),
      card('MOST TERMINATIONS', kills, `${kills?.kills ?? 0} KILLS · ${kills?.deaths ?? 0} DEATHS`),
      card('TOP OBJECTIVE', obj, `${obj?.objective ?? 0} OBJECTIVE`),
      card('LONGEST STREAK', streak, `${streak?.streak ?? 0} IN A ROW`));
    const kids: HTMLElement[] = [
      this.h('div', 'pvp-hud-ruling-k', `COUNCIL ARBITRATION RULING · ${PVP_MODE_NAME[m.mode].toUpperCase()} · ${this.mapName(m.mapId).toUpperCase()}`),
      this.h('div', `pvp-hud-ruling ${TEAM_CLASS[winner]}`, ruling),
      mvps,
    ];
    if (v) {
      const cards = this.h('div', 'pvp-hud-vote');
      v.options.slice(0, 3).forEach((o, i) => {
        const on = this.voted?.[0] === v.vote && this.voted[1] === i;
        const btn = this.h('button', `pvp-hud-vote-card${on ? ' on' : ''}`, '',
          this.h('span', 'pvp-hud-vote-map', this.mapName(o.mapId)), this.h('span', 'pvp-hud-vote-mode', PVP_MODE_NAME[o.mode]),
          this.h('span', 'pvp-hud-vote-n', `${o.votes} ${o.votes === 1 ? 'VOTE' : 'VOTES'}`));
        btn.setAttribute('type', 'button');
        btn.setAttribute('data-choice', String(i));
        btn.addEventListener('click', () => this.castVote(i));
        cards.append(btn);
      });
      e.voteT = this.h('div', 'pvp-hud-vote-t');
      kids.push(cards, e.voteT);
      this.tickVote();
    }
    e.post.replaceChildren(...kids);
    this.show(e.post, true);
    this.hideDeathCam();
  }

  /** Casts this player's vote for card `choice` (0..2), as a click on it does. */
  castVote(choice: number): void {
    const v = this.voteState;
    if (!v || !v.open || choice < 0 || choice >= v.options.length) return;
    this.voted = [v.vote, choice];
    this.postSig = '';
    this.renderPost();
    this.options.onVote?.(v.vote, choice);
  }

  private tickVote(): void {
    const t = this.el.voteT;
    if (!t || !this.voteState) return;
    t.textContent = this.voteState.open ? `NEXT CONTRACT IN ${Math.ceil(this.voteLeftMs / 1000)}` : 'VOTE CLOSED';
  }

  // ---- one line, and the whole screen ----

  /** One line that must be read: pinged by Sonar, a streak earned, a flag taken. `hot` for what threatens the player. */
  notice(text: string, hot = false, seconds = 3): void {
    const el = this.el.notice;
    el.textContent = text;
    el.className = `pvp-hud-notice${hot ? ' hot' : ''}`;
    this.noticeLeft = seconds;
    this.show(el, true);
  }

  /** A prompt under the crosshair: "[E] BOARD". An empty key clears it. */
  prompt(key: string, text = ''): void {
    const el = this.el.prompt;
    if (!key) {
      this.show(el, false);
      return;
    }
    el.replaceChildren(this.h('b', '', key), ` ${text}`);
    this.show(el, true);
  }

  /** The Thermal brain chip's high-contrast heat tint over the picture. */
  setThermal(on: boolean): void {
    this.show(this.el.thermal, on);
  }

  /** Whites the screen out: 0 nothing, 1 all of it (the Tactical Nuke). */
  setFlash(alpha: number): void {
    this.el.flash.style.opacity = clamp01(alpha).toFixed(3);
  }

  /** Tab shows the board while it is held. Returns the function that lets go of the keys. */
  bindKeys(target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
    this.unbind?.();
    const down = (ev: KeyboardEvent): void => {
      if (ev.code !== 'Tab') return;
      ev.preventDefault();
      this.showScoreboard(true);
    };
    const up = (ev: KeyboardEvent): void => {
      if (ev.code === 'Tab') this.showScoreboard(false);
    };
    target.addEventListener('keydown', down as EventListener);
    target.addEventListener('keyup', up as EventListener);
    this.unbind = () => {
      target.removeEventListener('keydown', down as EventListener);
      target.removeEventListener('keyup', up as EventListener);
      this.unbind = null;
    };
    return this.unbind;
  }

  // ---- the frame ----

  /** Runs every timer the HUD has. `dt` is real seconds: the HUD never slows, and neither does anything else in PVP. */
  update(dt: number): void {
    const e = this.el;
    const m = this.match;
    if (m && (m.phase === 'live' || m.phase === 'warmup') && m.timeLeftMs > 0) {
      // Between the server's messages the clock runs on its own.
      m.timeLeftMs = Math.max(0, m.timeLeftMs - dt * 1000);
      e.timer.textContent = clock(m.timeLeftMs);
    }
    if (this.phaseLeft > 0 && this.phaseLeft !== Infinity) {
      this.phaseLeft -= dt;
      if (this.phaseLeft <= 0 && m && !(m.phase === 'live' && m.timeLeftMs <= 0)) this.show(e.phase, false);
    }
    for (let i = this.feed.length - 1; i >= 0; i--) {
      const row = this.feed[i];
      row.left -= dt;
      if (row.left <= 0) {
        row.el.remove();
        this.feed.splice(i, 1);
      } else if (row.left < 1) row.el.style.opacity = row.left.toFixed(2);
    }
    if (this.hitLeft > 0) {
      this.hitLeft -= dt;
      e.hit.style.opacity = this.hitLeft > 0 ? Math.min(1, (this.hitLeft / this.hitFor) * 1.6).toFixed(2) : '0';
    }
    for (const mark of this.marks) {
      if (mark.left <= 0) continue;
      mark.left -= dt;
      mark.el.style.opacity = mark.left > 0 ? Math.min(1, mark.left / (DAMAGE_SEC * 0.6)).toFixed(2) : '0';
    }
    if (this.noticeLeft > 0) {
      this.noticeLeft -= dt;
      if (this.noticeLeft <= 0) this.show(e.notice, false);
    }
    if (this.dropSeconds > 0) {
      this.dropSeconds = Math.max(0, this.dropSeconds - dt);
      e.dropT.textContent = `${Math.ceil(this.dropSeconds)}s`;
      if (this.dropSeconds <= 0) this.show(e.drop, false);
    }
    for (const cell of this.streakEls) {
      if (cell.flash <= 0) continue;
      cell.flash -= dt;
      if (cell.flash <= 0) cell.cell.classList.remove('flash');
    }
    if (this.deathShown && this.respawnMs > 0) {
      this.respawnMs = Math.max(0, this.respawnMs - dt * 1000);
      this.tickRespawn();
    }
    if (this.voteState?.open && this.voteLeftMs > 0) {
      this.voteLeftMs = Math.max(0, this.voteLeftMs - dt * 1000);
      this.tickVote();
    }
  }

  dispose(): void {
    this.unbind?.();
    this.root.remove();
  }
}
