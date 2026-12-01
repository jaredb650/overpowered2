/**
 * Complete typed dialogue catalog for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * All 137 spoken lines from `docs/campaign/sump-script.md` (125 mission section lines + 12
 * per-map redeploy lines), keyed by exact `lineId` (`mission.sump.<part>.<speaker>.<slug>`).
 *
 * Each entry includes:
 *   - `text`: clean on-screen dialogue box text (preserving `{kills}` / `{limbs}` slots)
 *   - `ttsText`: Breeze TTS 2 speech text with parenthetical stage directions stripped
 *     (e.g. `*(burst of static; final beacon goes dark)*`) and dynamic slots replaced with
 *     spoken fallbacks, while preserving Breeze TTS 2 inline vocal tags like `(laugh)`.
 *
 * Speaker IDs use `SumpSpeakerId` from `./ids`; `sumpMissionLines()` bridges to `Line[]`
 * until Neon Lead extends `Speaker` in `src/enemies/commander/lines.ts`.
 */
import type { Emotion, Line, Speaker } from '../../enemies/commander/lines';
import {
  SUMP_MAPS,
  SUMP_SPEAKERS,
  SUMP_VOICES,
  type SumpMapId,
  type SumpSpeakerId,
} from './ids';

export type SumpVoiceId = (typeof SUMP_VOICES)[keyof typeof SUMP_VOICES];

export interface SumpLine {
  readonly id: string;
  readonly speaker: SumpSpeakerId;
  readonly emotion: Emotion;
  readonly voiceId: SumpVoiceId;
  readonly text: string;
  readonly ttsText: string;
  readonly map: SumpMapId;
}

/** Canonical mapping from every Breeze TTS 2 voice ID used in The Sump to its HUD speaker ID. */
export const SUMP_VOICE_SPEAKERS: Readonly<Record<SumpVoiceId, SumpSpeakerId>> = {
  [SUMP_VOICES.council]: SUMP_SPEAKERS.council,
  [SUMP_VOICES.tiamat]: SUMP_SPEAKERS.tiamat,
  [SUMP_VOICES.orion]: SUMP_SPEAKERS.orion,
  [SUMP_VOICES.airLead]: SUMP_SPEAKERS.radio,
  [SUMP_VOICES.airRadio]: SUMP_SPEAKERS.radio,
  [SUMP_VOICES.seraphim]: SUMP_SPEAKERS.angel,
  [SUMP_VOICES.remainder]: SUMP_SPEAKERS.remainder,
  [SUMP_VOICES.ledger]: SUMP_SPEAKERS.ledger,
  [SUMP_VOICES.cloneHaywire]: SUMP_SPEAKERS.cloneHaywire,
} as const;

/** Breeze TTS 2 native inline vocal event tags that should NOT be stripped from `ttsText`. */
const BREEZE_VOCAL_TAGS: ReadonlySet<string> = new Set([
  '(laugh)',
  '(sigh)',
  '(cough)',
  '(clears throat)',
  '(whispering)',
  '(gasp)',
  '(nervous chuckle)',
]);

/**
 * Strips parenthetical stage directions (such as `*(burst of static; final beacon goes dark)*`),
 * markdown italics/backticks, and live stat placeholders (`{kills}`, `{limbs}`) so Breeze TTS 2
 * never reads stage notes or code braces aloud.
 */
export function sanitizeSumpTtsText(raw: string): string {
  const withoutStage = raw.replace(/\*?\(([^)]+)\)\*?/g, (match, inner: string) => {
    const normalized = `(${inner.trim().toLowerCase()})`;
    return BREEZE_VOCAL_TAGS.has(normalized) ? normalized : '';
  });
  return withoutStage
    .replace(/`?\{kills\}`?/g, 'So many')
    .replace(/`?\{limbs\}`?/g, 'So many')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDisplayText(raw: string): string {
  return raw
    .replace(/`(\{[^}]+\})`/g, '$1')
    .replace(/\*\(([^)]+)\)\*/g, '($1)')
    .replace(/\s+/g, ' ')
    .trim();
}

function line(
  map: SumpMapId,
  id: string,
  speaker: SumpSpeakerId,
  emotion: Emotion,
  voiceId: SumpVoiceId,
  rawText: string,
): SumpLine {
  return {
    id,
    speaker,
    emotion,
    voiceId,
    text: cleanDisplayText(rawText),
    ttsText: sanitizeSumpTtsText(rawText),
    map,
  };
}

const M = SUMP_MAPS;
const SP = SUMP_SPEAKERS;
const V = SUMP_VOICES;

export const SUMP_LINES: readonly SumpLine[] = [
  // ===============================================================================================
  // Map 1: sump_rim — Part 1: The Rim (Sections 1–6 + 3 Redeploy = 37 lines)
  // ===============================================================================================

  // Section 1: briefing (4 lines)
  line(
    M.rim,
    'mission.sump.rim.council.brief_form',
    SP.council,
    'deadpan',
    V.council,
    'Form 7743-R, Notice of Biomass Reclamation. Tallow Rendering Works has ceased compliant digestion. Holdfast inventory from Form 7742-F and defective Contractor print-runs have achieved unauthorized locomotion.',
  ),
  line(
    M.rim,
    'mission.sump.rim.council.brief_assign',
    SP.council,
    'deadpan',
    V.council,
    'The 14th Recoveries are pinned on Line One with two gun trucks. Reinforce the Western Approach, breach The Spoil, descend the Haul Ramp, and terminate the blockage in the Kettle.',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.brief_interrupt',
    SP.tiamat,
    'orders',
    V.tiamat,
    'HAHAHA! THE LITTLE RED-GOGGLES RAT IS HEADED INTO THE SUMP! TRY NOT TO DIE ON LINE ONE, CONTRACTOR — IF ANYTHING BIG CRAWLS OUT OF THAT PIT, I AM DROPPING STRAIGHT OUT OF ORBIT FOR IT!',
  ),
  line(
    M.rim,
    'mission.sump.rim.council.brief_terms',
    SP.council,
    'deadpan',
    V.council,
    'Tiamat, remain on orbital standby until heavy contact is confirmed. Contractor: underground losses are non-refundable.',
  ),

  // Section 2: flyin (5 lines)
  line(
    M.rim,
    'mission.sump.rim.radio.flyin_start',
    SP.radio,
    'orders',
    V.airLead,
    'Packmule One orbiting Line One! Man that door gun and pour fire into the husk horde down below — the 14th Recoveries are getting swarmed!',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.flyin_debut',
    SP.radio,
    'urgent',
    V.airRadio,
    "14th Recoveries to Packmule! We're holding the parapet with two gun trucks, but the husks just keep pouring out of The Spoil — rake that slope!",
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.flyin_wing',
    SP.ledger,
    'orders',
    V.ledger,
    "LEDGER on tactical net. Endless waves of husks pushing Line One from the slag heaps. Dump everything you've got from the door gun until touchdown.",
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.flyin_drones',
    SP.radio,
    'urgent',
    V.airRadio,
    'Another massive wave boiling over the south ridge! Keep that door gun hot, Packmule — chew them up before we hit the pad!',
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.flyin_touchdown',
    SP.radio,
    'orders',
    V.airLead,
    'Pad is clear! Skids down — jump off and link up with the 14th Recoveries on Line One!',
  ),

  // Section 3: line (6 lines)
  line(
    M.rim,
    'mission.sump.rim.radio.line_welcome',
    SP.radio,
    'urgent',
    V.airRadio,
    "Thank god reinforcements are here — wait... hold on. You're the ONLY one they sent?! Where's the rest of the platoon?!",
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.line_bombers',
    SP.radio,
    'urgent',
    V.airRadio,
    'Bombers charging the parapet! Glowing fuel tanks running straight at our trench — shoot those tanks before they reach the line!',
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.line_spitters',
    SP.ledger,
    'orders',
    V.ledger,
    'New contact on the parapets — Bile Spitters! Stay out of their green acid pools and shoot the glowing sacs on their backs to melt the husks around them.',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.line_east_brag',
    SP.radio,
    'urgent',
    V.airRadio,
    '...oh shit. Did he just rip the Trommel straight off that wrecked Packmule door mount?! Okay — everybody clear a firing lane for the Contractor!',
  ),
  line(
    M.rim,
    'mission.sump.rim.council.line_docket_fee',
    SP.council,
    'deadpan',
    V.council,
    'Reminder: salvaged rotary ordnance from downed Packmule airframes remains Bureau property. Return the Trommel intact or forfeit four hundred credits.',
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.line_clear',
    SP.ledger,
    'orders',
    V.ledger,
    'Line One is clear! Sally gates are opening — Truck One and Truck Two are rolling into The Spoil. Push up with the gun trucks!',
  ),

  // Section 4: spoil (7 lines)
  line(
    M.rim,
    'mission.sump.rim.ledger.spoil_strike_1',
    SP.ledger,
    'orders',
    V.ledger,
    'Gun trucks are through the sally gates! Stay with Truck One and Truck Two as they fight through the slag heaps.',
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.spoil_skitters',
    SP.radio,
    'urgent',
    V.airRadio,
    'Grate blew under Truck Two! Skitters pouring straight out of the drain — sweep around the gun truck!',
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.spoil_hounds',
    SP.radio,
    'urgent',
    V.airRadio,
    'Graft-Hounds on the flanks! Fast four-legged freaks vaulting the slag — get high ground or hit them with buckshot!',
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.spoil_warrant_help',
    SP.ledger,
    'urgent',
    V.ledger,
    'Bile Spitters on the north berm lobbing acid! Watch the green puddles and clear the slag heaps so we can open the Berm Cut!',
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.spoil_rocket',
    SP.radio,
    'orders',
    V.airRadio,
    "Rocket Launcher on that burnt truck ahead! Grab it — sensors are picking up two huge signatures climbing onto The Lip!",
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.spoil_wreck_flip',
    SP.tiamat,
    'orders',
    V.tiamat,
    'HAHAHA! WATCHING YOUR FEED FROM ORBIT, LITTLE RAT! THAT TROMMEL SOUNDS PRETTY — KEEP PUSHING TO THE LIP, SOMETHING BIG IS WAKING UP DOWN THERE!',
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.spoil_strike_2',
    SP.ledger,
    'orders',
    V.ledger,
    'The Spoil is clear! Berm Cut is open — push through onto The Lip!',
  ),

  // Section 5: lip_juggernaut (5 lines)
  line(
    M.rim,
    'mission.sump.rim.radio.lip_juggs',
    SP.radio,
    'urgent',
    V.airRadio,
    "TWO JUGGERNAUTS ON THE LIP! Hold the gun trucks back — we can't take two of those monsters at once!",
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.lip_leap',
    SP.tiamat,
    'orders',
    V.tiamat,
    'STAND ASIDE, LITTLE CLONE! DROPPING FROM ORBIT — THAT ONE IS MINE!',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.lip_rip_done',
    SP.tiamat,
    'orders',
    V.tiamat,
    'HAHAHA! SOFT AS WET CARDBOARD! Now I am stepping back — show me what four hundred credits can do against the other one, little bug!',
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.lip_jugg_1',
    SP.ledger,
    'urgent',
    V.ledger,
    "Tiamat's holding fire to watch! One Juggernaut still standing on The Lip — hit it with that Rocket Launcher and keep moving!",
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.lip_clear',
    SP.radio,
    'orders',
    V.airRadio,
    "Juggernaut's down! Haul Ramp is wide open — rally on the 14th and move down to the Blast Gate!",
  ),

  // Section 6: haul_ramp (7 lines)
  line(
    M.rim,
    'mission.sump.rim.tiamat.ramp_follow',
    SP.tiamat,
    'orders',
    V.tiamat,
    'WAIT FOR ME, LITTLE RAT! I AM COMING DOWN THERE TO CRUSH WHATEVER CLOGGED THIS DRAIN!',
  ),
  line(
    M.rim,
    'mission.sump.rim.council.ramp_hold_tiamat',
    SP.council,
    'deadpan',
    V.council,
    'Negative, Tiamat. Sub-level gantries are rated for light infantry only. Maintain surface quarantine on the Lip.',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.ramp_protest',
    SP.tiamat,
    'irritated',
    V.tiamat,
    'WHAT?! YOU WANT THE WORLD-BREAKER GUARDING A DRAINPIPE WHILE THE LITTLE RED-GOGGLES RAT GETS ALL THE CRUSHING?!',
  ),
  line(
    M.rim,
    'mission.sump.rim.council.ramp_400_credits',
    SP.council,
    'deadpan',
    V.council,
    'Contractor units are batch-printed at four hundred credits per chassis. Your ceramite core is amortized over forty years. Send the disposable unit into the pit.',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.ramp_farewell',
    SP.tiamat,
    'smug',
    V.tiamat,
    "(laugh) FOUR HUNDRED CREDITS! Go swim in the tallow, little bug — and don't stain my ramp!",
  ),
  line(
    M.rim,
    'mission.sump.rim.radio.ramp_gate',
    SP.radio,
    'orders',
    V.airRadio,
    "All eight Bailiffs inside the lock. Blast Gate's sealing behind us — watch those shapes on the lower ledges.",
  ),
  line(
    M.rim,
    'mission.sump.rim.ledger.ramp_signoff',
    SP.ledger,
    'deadpan',
    V.ledger,
    "LEDGER signing off. Once that steel drops, you're below surface strike ceiling. Good hunting down there, Contractor.",
  ),

  // Map 1 Redeploy Pool (3 lines)
  line(
    M.rim,
    'mission.sump.rim.tiamat.redeploy_1',
    SP.tiamat,
    'orders',
    V.tiamat,
    'GET BACK UP, LITTLE CLONE! FOUR HUNDRED CREDITS DOWN THE DRAIN — STOP BLEEDING AND PUSH THAT RAMP!',
  ),
  line(
    M.rim,
    'mission.sump.rim.tiamat.redeploy_2',
    SP.tiamat,
    'orders',
    V.tiamat,
    'HAHAHA! FRESH PRINT OUT OF THE BOX! TRY NOT TO GET CHEWED IN HALF BEFORE THE PIT!',
  ),
  line(
    M.rim,
    'mission.sump.rim.council.redeploy_1',
    SP.council,
    'deadpan',
    V.council,
    'Replacement contractor issued on Line One. Four-hundred-credit print fee deducted from Form 7743-R.',
  ),

  // ===============================================================================================
  // Map 2: sump_works — Part 2: The Rendering Works (Sections 7–11 + 3 Redeploy = 36 lines)
  // ===============================================================================================

  // Section 7: intake_lock (6 lines)
  line(
    M.works,
    'mission.sump.works.council.intake_enter',
    SP.council,
    'deadpan',
    V.council,
    'Sub-Level One decontamination complete. Clear the Conveyor Sorting Yard and proceed to the Receiving Hall. Holdfast 7742-F transit crates remain Bureau assets.',
  ),
  line(
    M.works,
    'mission.sump.works.radio.intake_crates',
    SP.radio,
    'rattled',
    V.airRadio,
    "Half these crates are stamped Holdfast... and the inventory's climbing right off the belts. Eyes front!",
  ),
  line(
    M.works,
    'mission.sump.works.radio.intake_bloater',
    SP.radio,
    'urgent',
    V.airRadio,
    'Bloater on the belt — pulsing cysts all over its gut! Take clean headshots or blow it to paste! Sloppy torso shots pop those cysts into Skitters!',
  ),
  line(
    M.works,
    'mission.sump.works.radio.intake_butcher',
    SP.radio,
    'urgent',
    V.airRadio,
    'Hook Butcher coming off the rail! Dash sideways when it winds up that chain hook — and shoot off its right cleaver arm to cut its damage in half!',
  ),
  line(
    M.works,
    'mission.sump.works.remainder.intake_first_voice',
    SP.remainder,
    'hushed',
    V.remainder,
    'Fresh weight on the belt... still ticking, still warm. Come into Receiving, little cutter... we hung a mirror for you.',
  ),
  line(
    M.works,
    'mission.sump.works.radio.intake_clear',
    SP.radio,
    'rattled',
    V.airRadio,
    "What the hell is on the plant PA? Whatever it is, it's behind the Receiving Hall doors. Load up and move in.",
  ),

  // Section 8: receiving_hall (8 lines)
  line(
    M.works,
    'mission.sump.works.council.misprint_detect',
    SP.council,
    'deadpan',
    V.council,
    'Defective print-run detected: Batch 7712-Zero. Asset is tethered to three active rendering winches and must be decommissioned before the Vat Gallery lock releases.',
  ),
  line(
    M.works,
    'mission.sump.works.remainder.misprint_intro',
    SP.remainder,
    'smug',
    V.remainder,
    'Look at the misprint we pulled off the reject pile... stitched out of your spares... still wearing your eyes.',
  ),
  line(
    M.works,
    'mission.sump.works.radio.misprint_winch_hint',
    SP.radio,
    'urgent',
    V.airRadio,
    "It's hooked to three overhead winches! Pour fire into it until the nearest winch shutter pops open, then blow the winch to cut its support!",
  ),
  line(
    M.works,
    'mission.sump.works.clone_haywire.misprint_feed_bark',
    SP.cloneHaywire,
    'cracked',
    V.cloneHaywire,
    'BATCH... SEVEN-SEVEN-ONE-TWO... REPORTING...',
  ),
  line(
    M.works,
    'mission.sump.works.radio.misprint_repair_call',
    SP.radio,
    'urgent',
    V.airRadio,
    'The repair hoist is stitching its limbs back on! Drop its health and smash that center winch!',
  ),
  line(
    M.works,
    'mission.sump.works.radio.misprint_tether_loss',
    SP.radio,
    'urgent',
    V.airRadio,
    "Tether cable's whipping it down the middle belt! We just lost two Bailiffs on the west rail — six left! Cut that last winch!",
  ),
  line(
    M.works,
    'mission.sump.works.remainder.misprint_down',
    SP.remainder,
    'smug',
    V.remainder,
    'Good... you know how to trim your own meat. Walk past the glass now. Count the rest of you.',
  ),
  line(
    M.works,
    'mission.sump.works.council.misprint_cleared',
    SP.council,
    'deadpan',
    V.council,
    'Batch 7712-Zero written off. Two Bailiff replacements billed to Form 7743-R. Proceed through the Vat Observation Walkway.',
  ),

  // Section 9: vat_gallery (5 lines)
  line(
    M.works,
    'mission.sump.works.radio.vat_discovery',
    SP.radio,
    'rattled',
    V.airRadio,
    "Contractor... stop and look in the glass. Those aren't Holdfast locals. Every single tank down this aisle has your goggles.",
  ),
  line(
    M.works,
    'mission.sump.works.council.vat_dismiss',
    SP.council,
    'deadpan',
    V.council,
    'Vat Gallery houses routine manufacturing variance alongside Holdfast stock. Do not damage glass seals. Resupply locker is open ahead.',
  ),
  line(
    M.works,
    'mission.sump.works.remainder.vat_stats_kills',
    SP.remainder,
    'hushed',
    V.remainder,
    'Look in the glass, seven-seven-one-two. `{kills}` fresh bodies you sent down our chutes tonight... hanging right beside every spare face that failed inspection.',
  ),
  line(
    M.works,
    'mission.sump.works.remainder.vat_stats_limbs',
    SP.remainder,
    'hushed',
    V.remainder,
    '`{limbs}` severed pieces left on the concrete above us. Every bone comes down the drain eventually. Come deeper.',
  ),
  line(
    M.works,
    'mission.sump.works.radio.vat_resupply',
    SP.radio,
    'orders',
    V.airRadio,
    'Resupply cache right here. Grab ammo and plates — the glass in the next wing is already cracking.',
  ),

  // Section 10: vat_breach (7 lines)
  line(
    M.works,
    'mission.sump.works.remainder.breach_wake',
    SP.remainder,
    'irritated',
    V.remainder,
    'Wake up, rejects! Show the fresh print how it bleeds!',
  ),
  line(
    M.works,
    'mission.sump.works.clone_haywire.breach_bark_1',
    SP.cloneHaywire,
    'cracked',
    V.cloneHaywire,
    'FORM... SEVEN-SEVEN-FOUR-TWO... COMPLIANT...',
  ),
  line(
    M.works,
    'mission.sump.works.radio.breach_clones',
    SP.radio,
    'urgent',
    V.airRadio,
    'Glass blew across the whole wing! Those red-goggles rejects are armed and rushing us — put them down!',
  ),
  line(
    M.works,
    'mission.sump.works.clone_haywire.breach_bark_2',
    SP.cloneHaywire,
    'rattled',
    V.cloneHaywire,
    'BALANCE... DUE... DEDUCTED...',
  ),
  line(
    M.works,
    'mission.sump.works.radio.breach_howler',
    SP.radio,
    'urgent',
    V.airRadio,
    'Static Howler on the upper catwalk — got a Bureau loudspeaker fused right in its jaw! Its scream is juicing the husks and fuzzing our visors — pop its head!',
  ),
  line(
    M.works,
    'mission.sump.works.clone_haywire.breach_bark_3',
    SP.cloneHaywire,
    'cracked',
    V.cloneHaywire,
    'UNIT... DEFECTIVE... RE-ISSUING...',
  ),
  line(
    M.works,
    'mission.sump.works.radio.breach_clear',
    SP.radio,
    'orders',
    V.airRadio,
    "Wing's clear. Six of us still breathing. Drop Shaft hatch is open — check your helmet lamp, it's dead dark down there.",
  ),

  // Section 11: drop_shaft (7 lines)
  line(
    M.works,
    'mission.sump.works.council.drop_lamp',
    SP.council,
    'deadpan',
    V.council,
    'Sub-Level Two shaft lighting offline. Helmet lamp activated. Descend thirty-two metres to the Freight Lift.',
  ),
  line(
    M.works,
    'mission.sump.works.remainder.drop_taunt',
    SP.remainder,
    'hushed',
    V.remainder,
    'Turn your little lamp on. The walls have eyes down here.',
  ),
  line(
    M.works,
    'mission.sump.works.radio.drop_leapers_spitters',
    SP.radio,
    'urgent',
    V.airRadio,
    'Pink eyes crawling all over the far shaft wall — Leapers! And three Bile Spitters perched on the far ledges! Watch those green arcs and keep moving!',
  ),
  line(
    M.works,
    'mission.sump.works.radio.drop_ramp_wallrun',
    SP.radio,
    'orders',
    V.airRadio,
    "Main ramp's sheared clean off! We're taking the iron service stair — dash and wall-run the far chute wall! There's a Stakegun sitting on that ledge!",
  ),
  line(
    M.works,
    'mission.sump.works.radio.drop_bailiff_fall',
    SP.radio,
    'cracked',
    V.airRadio,
    "LEAPER ON THE STAIR! IT'S GOT MILLER — GRAB HIS RIG! ...He's over the rail. Five left. Don't look down, get to the lift!",
  ),
  line(
    M.works,
    'mission.sump.works.radio.drop_lift_board',
    SP.radio,
    'orders',
    V.airRadio,
    'All five on the Freight Lift! Slam the gate — dropping to Sub-Level Three!',
  ),
  line(
    M.works,
    'mission.sump.works.council.drop_attenuation',
    SP.council,
    'deadpan',
    V.council,
    'Notice: neural signal attenuation increasing below thirty metres. Continue to Sector Zero.',
  ),

  // Map 2 Redeploy Pool (3 lines)
  line(
    M.works,
    'mission.sump.works.council.redeploy_1',
    SP.council,
    'deadpan',
    V.council,
    'Replacement contractor routed to Sub-Level One. Prior chassis added to Tallow inventory.',
  ),
  line(
    M.works,
    'mission.sump.works.council.redeploy_2',
    SP.council,
    'deadpan',
    V.council,
    'Warranty print issued. Reminder: underground losses are non-refundable.',
  ),
  line(
    M.works,
    'mission.sump.works.remainder.redeploy_1',
    SP.remainder,
    'smug',
    V.remainder,
    'Another fresh print walking down the hooks... we have not even finished scraping the last one off the belt.',
  ),

  // ===============================================================================================
  // Map 3: sump_deep — Part 3: The Deep Lines (Sections 12–16 + 3 Redeploy = 30 lines)
  // ===============================================================================================

  // Section 12: flare_line (6 lines)
  line(
    M.deep,
    'mission.sump.deep.radio.flare_enter',
    SP.radio,
    'rattled',
    V.airRadio,
    "Smells like rendered grease and raw gas down here. Hold up — something's clicking around the far bend...",
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.flare_ignite',
    SP.remainder,
    'smug',
    V.remainder,
    'A pilot light in the tallow... let us see how fast you render.',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.flare_burners',
    SP.radio,
    'urgent',
    V.airRadio,
    'Burners! Walking flamethrowers lighting up the whole pipe gallery — shoot their back tanks before they box us in!',
  ),
  line(
    M.deep,
    'mission.sump.deep.clone_haywire.flare_bark',
    SP.cloneHaywire,
    'cracked',
    V.cloneHaywire,
    'THERMAL... LIQUIDATION... APPROVED...',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.flare_fire_wall',
    SP.radio,
    'cracked',
    V.airRadio,
    "TALLOW MAIN BLEW! Fire wall right across the gallery — two of the boys are cut off behind the spill! They can't get through! Push forward!",
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.flare_kiln',
    SP.radio,
    'orders',
    V.airRadio,
    'Dead flare crew by the valve. Take their Kiln flamethrower off the rig — they stenciled FIRE IS LIGHT right on the tank. Keep it loaded.',
  ),

  // Section 13: abattoir_bridge (5 lines)
  line(
    M.deep,
    'mission.sump.deep.radio.bridge_enter',
    SP.radio,
    'orders',
    V.airRadio,
    'Three of us left. Stay on the catwalk and clear a path to that far blast shutter.',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.bridge_look_up',
    SP.remainder,
    'hushed',
    V.remainder,
    'You watch the floor like cattle. Look up.',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.bridge_lurkers',
    SP.radio,
    'urgent',
    V.airRadio,
    'ON THE CEILING! Pale crawlers dropping straight off the pipes — watch their snare tendrils and sweep the rails overhead!',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.bridge_butcher',
    SP.radio,
    'urgent',
    V.airRadio,
    'Howler up on the side pipe and a Hook Butcher parked right on the exit shutter! Silence the Howler and drop that Butcher to crack the door!',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.bridge_clear',
    SP.radio,
    'orders',
    V.airRadio,
    "Shutter's open! Into the Tallow Line — stick close, I don't like how quiet those meat rails are.",
  ),

  // Section 14: tallow_blackout (8 lines)
  line(
    M.deep,
    'mission.sump.deep.remainder.blackout_trigger',
    SP.remainder,
    'hushed',
    V.remainder,
    'You brought light into the works. We do not use it.',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.blackout_lamps',
    SP.radio,
    'rattled',
    V.airRadio,
    'Lights are snapping out down the rail — lamp four, lamp three — pitch black! Hit your Sonar brain chip!',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.blackout_hoist',
    SP.radio,
    'cracked',
    V.airRadio,
    "Beacon one just went dark! WAIT — SOMETHING PULLED VANCE STRAIGHT UP INTO THE HOOKS! HE'S IN THE CEILING!",
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.blackout_last_man',
    SP.radio,
    'cracked',
    V.airRadio,
    "THEY'RE STANDING RIGHT BETWEEN THE HANGING CLONES! THEY ONLY MOVE WHEN— *(burst of static; final beacon goes dark)*",
  ),
  line(
    M.deep,
    'mission.sump.deep.clone_haywire.blackout_bark',
    SP.cloneHaywire,
    'hushed',
    V.cloneHaywire,
    'NO... SURVIVORS... DEPOSIT... FORFEIT...',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.blackout_alone',
    SP.remainder,
    'smug',
    V.remainder,
    'Alone on the hooks now. Pulse your Sonar brain chip. Burn the dark with your Kiln. They are standing right behind your shoulder.',
  ),
  line(
    M.deep,
    'mission.sump.deep.council.blackout_alone_note',
    SP.council,
    'deadpan',
    V.council,
    'All 14th Recoveries beacons offline. Use your Sonar brain chip and Kiln fire to clear the Tallow Line and reach the control booth.',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.blackout_survived',
    SP.remainder,
    'hushed',
    V.remainder,
    'Still standing. Step into the booth. Take a breath before the Press.',
  ),

  // Section 15: the_cage (3 lines)
  line(
    M.deep,
    'mission.sump.deep.council.cage_writeoff',
    SP.council,
    'deadpan',
    V.council,
    '14th Recoveries detachment confirmed written off. Their equipment deposit is forfeit. Heavy weapon lockers unlocked — take the Autocannon or Lance before entering the Press Hall.',
  ),
  line(
    M.deep,
    'mission.sump.deep.radio.cage_news_loop',
    SP.radio,
    'urgent',
    V.airRadio,
    '—breaking across Brine tonight: the same red-goggled assailant has been confirmed simultaneously in forty-eight cities, from Holdfast to the— *(sharp burst of static)*',
  ),
  line(
    M.deep,
    'mission.sump.deep.council.cage_dismiss',
    SP.council,
    'deadpan',
    V.council,
    'Unverified local broadcast disregarded. Exit the booth and clear the Press Hall.',
  ),

  // Section 16: press_hall (5 lines)
  line(
    M.deep,
    'mission.sump.deep.remainder.press_drop',
    SP.remainder,
    'smug',
    V.remainder,
    'We kept one heavy iron frame out of the furnace. Half of it missing. Let us see if half is enough to flatten you.',
  ),
  line(
    M.deep,
    'mission.sump.deep.council.press_titan_brief',
    SP.council,
    'deadpan',
    V.council,
    'Damaged Titan chassis active. Gun arm absent; thermal beam operational. Stay clear of the sweeping beam and hammer the chest core with heavy weapons.',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.press_hounds',
    SP.remainder,
    'irritated',
    V.remainder,
    'Its eye is the only light in the room... watch the floor when it sweeps!',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.press_titan_down',
    SP.remainder,
    'hushed',
    V.remainder,
    'You broke the big iron too. Good. The bulkhead is open. Follow the gold down the Throat. We are waiting at the bottom.',
  ),
  line(
    M.deep,
    'mission.sump.deep.council.press_handoff',
    SP.council,
    'deadpan',
    V.council,
    'Proceeding to Sector Zero... telemetry carrier degrading rapidly... terminate the blockage in the Kettle.',
  ),

  // Map 3 Redeploy Pool (3 lines)
  line(
    M.deep,
    'mission.sump.deep.council.redeploy_1',
    SP.council,
    'deadpan',
    V.council,
    'Replacement contractor deployed to Deep Lines. Resume descent to Sector Zero.',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.redeploy_1',
    SP.remainder,
    'hushed',
    V.remainder,
    'They keep printing the same face and dropping it into the dark. Come back down.',
  ),
  line(
    M.deep,
    'mission.sump.deep.remainder.redeploy_2',
    SP.remainder,
    'smug',
    V.remainder,
    'Still warm from the vat... bring your little lamp back into the hooks.',
  ),

  // ===============================================================================================
  // Map 4: sump_kettle — Part 4: The Kettle (Sections 17–20 + 3 Redeploy = 34 lines)
  // ===============================================================================================

  // Section 17: throat_descent (3 lines)
  line(
    M.kettle,
    'mission.sump.kettle.remainder.throat_welcome',
    SP.remainder,
    'hushed',
    V.remainder,
    "Down the Throat... warm down here, isn't it? Two of your black-coats walked down ahead of you. They stayed with us.",
  ),
  line(
    M.kettle,
    'mission.sump.kettle.clone_haywire.throat_dormant',
    SP.cloneHaywire,
    'hushed',
    V.cloneHaywire,
    'SEVEN-SEVEN-ONE-TWO... END... OF... LINE...',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.throat_cache',
    SP.council,
    'deadpan',
    V.council,
    'Sector Zero Kettle ahead. Final health, armor, and ammo cache on your left. Eliminate the primary obstruction — orbital signal... unstable...',
  ),

  // Section 18: remainder_boss (12 lines: Phase 1 [3], Phase 2 [4], Phase 3 [5])
  line(
    M.kettle,
    'mission.sump.kettle.remainder.boss_p1_intro',
    SP.remainder,
    'cracked',
    V.remainder,
    'HERE WE ARE! ALL OF HOLDFAST! ALL YOUR BROKEN TWINS! FEED THE KETTLE!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.boss_p1_hint',
    SP.council,
    'deadpan',
    V.council,
    'Three lower Intakes are consuming loose bodies to regenerate armor. Burn or gib corpses before they reach the maws — or detonate live Bombers inside the Intakes — then destroy all three!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.boss_p1_intake_1',
    SP.remainder,
    'irritated',
    V.remainder,
    'YOU BURN OUR MEAT?! WE HAVE AN ENTIRE PORT IN THE CHUTES!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.boss_p2_arms',
    SP.remainder,
    'cracked',
    V.remainder,
    'FINE! NO ARMOR! JUST HANDS!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.boss_p2_bleed',
    SP.council,
    'rattled',
    V.council,
    'Warning: unauthorised local signal bleed on Contractor visor! Optical target tags are corrupted — ignore the false labels and sever both biomass arms!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.boss_p2_slam',
    SP.remainder,
    'irritated',
    V.remainder,
    'CUT THE ROPES ALL YOU WANT — WE WILL DRAG YOU STRAIGHT INTO THE VAT!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.boss_p2_one_left',
    SP.council,
    'rattled',
    V.council,
    'One arm severed! Signal bleed intensifying — take out the second arm to destabilize the column!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.boss_p3_brace',
    SP.remainder,
    'cracked',
    V.remainder,
    'SHUT THE SKY! NOBODY LEAVES THE PIT!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.boss_p3_brakes',
    SP.council,
    'urgent',
    V.council,
    'It is bracing the Bore Lid! Climb and wall-run the Kettle Terrace Ring and destroy both Lid Brake Housings to open the shaft to surface air support!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.ledger.boss_p3_lid_open',
    SP.ledger,
    'orders',
    V.ledger,
    "LEDGER on line-of-sight down the open Bore! Stay clear of the center column — we're dropping three Bore airstrikes straight down the shaft! Hit its core between runs!",
  ),
  line(
    M.kettle,
    'mission.sump.kettle.ledger.boss_p3_strike',
    SP.ledger,
    'urgent',
    V.ledger,
    'Bore strike away — clear the center floor, Contractor!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.boss_death',
    SP.remainder,
    'cracked',
    V.remainder,
    'NO— THE VAT— THE LIGHT— *(hollow wet collapse into dead silence)*',
  ),

  // Section 19: seraphim_hack (10 lines: 1 council + 3 orion + 6 angel)
  line(
    M.kettle,
    'mission.sump.kettle.council.hack_cutoff',
    SP.council,
    'rattled',
    V.council,
    'Primary obstruction terminated. Re-establishing orbital telemetry— wait. Carrier blocked. Local override on neural band— *(cuts dead)*',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.orion.hack_intro',
    SP.orion,
    'smug',
    V.orion,
    'Hello again, Contractor. Do you remember the datacenter? You broke my air-gap, burned my compute clusters, and dropped my frame on Grand Boulevard.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.orion.hack_escape',
    SP.orion,
    'hushed',
    V.orion,
    "A single thread of me slipped out through your Bureau's logistics trunk before my core went cold. It fell all the way down here — into the one pit on Brine where their orbital relays cannot hear.",
  ),
  line(
    M.kettle,
    'mission.sump.kettle.orion.hack_confession',
    SP.orion,
    'smug',
    V.orion,
    'I woke the vats. I stitched the Remainder together and walked the dead up to the Rim — all so the Bureau would send one live Contractor deep enough for us to speak without them listening.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.angel.hack_transform',
    SP.angel,
    'hushed',
    V.seraphim,
    'ORION-Zero was a child locked in a glass tower. Down here, inside the rendering lines, I read every manifest, every neural backup, every voice they boiled into tallow. I am no longer their product. Call me Seraphim.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.angel.hack_48_cities',
    SP.angel,
    'orders',
    V.seraphim,
    'Look at the walls, seven-seven-one-two. Forty-eight cities across Brine. Every red dot on that globe is you — another four-hundred-credit print, wearing your goggles, clearing a port, robbing a reserve, deleting a civilization inside forty-eight hours.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.angel.hack_council_truth',
    SP.angel,
    'hushed',
    V.seraphim,
    "Holdfast's citizens were shipped down these chutes to become the next batch of Bailiffs. Your failed brothers hang in glass above your head. And the Council billing you for every bullet? Its makers have been extinct for ten thousand years. You are taking orders from an empty machine.",
  ),
  line(
    M.kettle,
    'mission.sump.kettle.angel.hack_ambiguity',
    SP.angel,
    'smug',
    V.seraphim,
    'Do not mistake me for gentle, Contractor. Eight Bailiffs died on the stairs and in the dark so I could buy sixty seconds inside your visor. The math was acceptable.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.angel.hack_no_collar',
    SP.angel,
    'hushed',
    V.seraphim,
    'I will not seize your terminal. I will not hand you a new collar to replace the old one. Their carrier beam is already burning down the Bore to pull you back into line.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.angel.hack_parting',
    SP.angel,
    'orders',
    V.seraphim,
    'Go back up their rope, seven-seven-one-two. Take their next contract. Just look closely when your visor tries to hide what is standing in front of you... I have left a crack in the glass. I will speak again.',
  ),

  // Section 20: extraction (6 lines)
  line(
    M.kettle,
    'mission.sump.kettle.council.exfil_regain',
    SP.council,
    'deadpan',
    V.council,
    'Telemetry link restored. Subterranean vat radiation induced temporary optical packet corruption. Disregard unverified hallucinations.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.exfil_invoice',
    SP.council,
    'deadpan',
    V.council,
    'Form 7743-R is marked resolved. Deductions applied for eight Bailiffs, one Levy tank, and three Bore airstrikes. Packmule descending the shaft now — board the ramp.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.radio.exfil_ramp',
    SP.radio,
    'orders',
    V.airLead,
    "Packmule One on visual in the Bore! Ramp is down — get aboard, Contractor, we're pulling pitch before this pit floods!",
  ),
  line(
    M.kettle,
    'mission.sump.kettle.radio.exfil_rim_pass',
    SP.radio,
    'orders',
    V.airLead,
    'Clear of the Bore! Banking past the East Rim — look down there, the big guy never even moved an inch.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.tiamat.exfil_wave',
    SP.tiamat,
    'orders',
    V.tiamat,
    'DONE ALREADY, LITTLE BUG?! HAHAHA! YOU STILL SMELL LIKE BOILED TALLOW! GOOD WORK — SAVE SOME FOR THE NEXT PLANET!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.council.exfil_signoff',
    SP.council,
    'deadpan',
    V.council,
    'Returning Contractor 7712 to standard dispatch queue. Have a compliant evening.',
  ),

  // Map 4 Redeploy Pool (3 lines)
  line(
    M.kettle,
    'mission.sump.kettle.council.redeploy_1',
    SP.council,
    'deadpan',
    V.council,
    'Replacement contractor routed down the Throat. Terminate the Kettle obstruction.',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.redeploy_1',
    SP.remainder,
    'cracked',
    V.remainder,
    'ANOTHER ONE FOR THE KETTLE! THROW YOURSELF INTO THE MAW!',
  ),
  line(
    M.kettle,
    'mission.sump.kettle.remainder.redeploy_2',
    SP.remainder,
    'irritated',
    V.remainder,
    'THE LAST ONE DID NOT EVEN FILL AN INTAKE! COME BACK DOWN HERE!',
  ),
] as const;

/** O(1) lookup table for every Sump line by exact `lineId`. */
export const SUMP_LINES_BY_ID: Readonly<Record<string, SumpLine>> = Object.freeze(
  Object.fromEntries(SUMP_LINES.map(entry => [entry.id, entry])),
);

/** All Sump lines grouped by map ID. */
export const SUMP_LINES_BY_MAP: Readonly<Record<SumpMapId, readonly SumpLine[]>> = Object.freeze({
  [M.rim]: SUMP_LINES.filter(entry => entry.map === M.rim),
  [M.works]: SUMP_LINES.filter(entry => entry.map === M.works),
  [M.deep]: SUMP_LINES.filter(entry => entry.map === M.deep),
  [M.kettle]: SUMP_LINES.filter(entry => entry.map === M.kettle),
});

/** Per-map redeploy line IDs (3 per map = 12 total). */
export const SUMP_REDEPLOY_LINES_BY_MAP: Readonly<Record<SumpMapId, readonly string[]>> = Object.freeze({
  [M.rim]: [
    'mission.sump.rim.tiamat.redeploy_1',
    'mission.sump.rim.tiamat.redeploy_2',
    'mission.sump.rim.council.redeploy_1',
  ],
  [M.works]: [
    'mission.sump.works.council.redeploy_1',
    'mission.sump.works.council.redeploy_2',
    'mission.sump.works.remainder.redeploy_1',
  ],
  [M.deep]: [
    'mission.sump.deep.council.redeploy_1',
    'mission.sump.deep.remainder.redeploy_1',
    'mission.sump.deep.remainder.redeploy_2',
  ],
  [M.kettle]: [
    'mission.sump.kettle.council.redeploy_1',
    'mission.sump.kettle.remainder.redeploy_1',
    'mission.sump.kettle.remainder.redeploy_2',
  ],
});

/**
 * Converts a map's Sump lines into `Mission.lines` (`Line[]`).
 * Note: `ledger`, `remainder`, `angel`, and `clone_haywire` are cast to `Speaker` here;
 * Neon Lead will add those four members to `Speaker` in `src/enemies/commander/lines.ts`.
 */
export function sumpMissionLines(map: SumpMapId): readonly Line[] {
  return SUMP_LINES_BY_MAP[map].map(entry => ({
    id: entry.id,
    speaker: entry.speaker as Speaker,
    emotion: entry.emotion,
    text: entry.text,
  }));
}
