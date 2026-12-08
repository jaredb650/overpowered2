# Elite specialists (as built, 2026-12-08)

Elite versions of the five built Overtime specialists. Design: `docs/proposals/elite-troops.md` section 11. Base:
`elite-foundation.md`, `elite-looks.md`, `elite-tactics.md`, `elite-survival.md`. The Garrison versions, Item 9 and the bosses
are unchanged.

**What one is.** An ordinary Elite unit (body, 372 health, today's plates, no Dread, no flee, surrender only as the last man,
fire and rescue behaviour, Elite voice) with one specialty and a few code-built add-ons. No new baked model: 0 MB added to the
model budget.

## The five

| Specialist (unit) | Upgrade the player notices | Counter |
|---|---|---|
| **Doctrine Preacher** (`elite_trooper`) | 16 m anti-break aura (14). A sermon every 8 s: a red ring runs out across the floor and runners inside turn back to the fight (never a kneeling or cuffed man) | Kill him: every Garrison man who leaned on him is shaken at once. Lifted out as the last man he pays 1100 (900 + 200) |
| **Strike Director** (`elite_trooper`) | Locks you through one wall and smoke; a beam and a ring under your feet while he has you, a warning on the feed; strikes come every 0.72 of the usual gap | Two walls break the lock; roofs still stop every strike. Kill him: strikes 12 m wide, every third called off |
| **Heavy Emplacement Team** (2 x `elite_lmg`) | Gun up in 3 s (4): black armoured tripod, 1.9 m shield (1.1), Flail-pattern belt gun, 13.3 rounds a second, no spread, 4.5 a round on you | Hit them while they walk in or set up; the gun swings only 1.1 rad/s and trails you; flank the shield. Kill both and it is yours (E): 44 damage a round, tail off a gunship in about 7 s |
| **Panoptic** (`elite_smg`, bare head) | One wall and smoke, red point through walls to 40 m (bigger than the Optic's), squads kept on you; while you are behind a wall he calls a grenade (every 9 s, thrown 1.4 s after the call) | No head plate. Kill him: the squads lose you |
| **Neural Twins** (2 x `elite_smg`) | Hurt one, the other jolts. Kill one: the other charges at 1.45x speed (1.4), SMG with almost no pause, for 10 s, then drops | Kill both within 3 s: CLEAN DISCONNECT (500). Or keep away for 10 s |

## When they come (`specialistPlan.ts`)

- From round 20: one a round on 20 and 21, two from 22. Never on a boss round. No Director on a machine round (no strikes).
- Each takes a **seat** in one Elite team (the SMG's first, then a shotgun's, the rifleman's, the gun's); the shield, medic,
  minigun, flamer, rockets and marksman are never replaced. Team sizes, the round's men and the Elite cap (18) do not change.
- At most one specialty a team, never the Advisors. All five come once before any comes twice.
- Each counts against its Garrison version's cap (`TroopLedger.room` / `reserve` / `field`), so the field never has more of
  that job than before.
- The gun crew never parachutes in a composed round (the arrival code turns it to the gate), as the Garrison's does not.

## How they fight in a team

- Preacher: in the shield's rear pocket (beside the gun where there is no shield). Director: perched with a view. Panoptic:
  held back. Twins: out on the same flank together. A formation is never built on a specialist.
- Escort: another Elite team walls up on a Preacher or Panoptic as on an officer. His own team does not (he is already inside it).
- The gun crew and a frenzied twin are left out of the formation and of rescue, foam, mercy and deserter jobs. They still
  roll out their own fire; a burning gunner lets go of the gun and comes back. The Director and Panoptic never go after
  deserters.

## Look (`characters/elite/specialistKit.ts`)

| | Told apart by |
|---|---|
| Preacher | Two round loudspeaker horns beside the head, a two-chevron banner over it, a chest vox and jaw amp; they flare while he preaches |
| Director | A relay mast with three cross-bars far over his head, a small dish, a designator grafted over the right eye, the beam |
| Gun crew | One with the gun across his shoulders, one with the folded tripod and shield leaves up his back (gone once the gun is up) |
| Panoptic | Helmet off, a bar of three red lenses over the face, cables down the spine |
| Twins | A lit red spine, neck rings and shoulder nodes beating together; hammering when one is alone; dark when dead |

The mounted gun and shield are `vehicles/emplacements/elite.ts` (`EmplacementSpec.mount`).

## Radio

30 new lines in the three line voices, 13 keys (`tools/voice/elite-lines.json`, rows at the end of `lines.json`; 0.37 MiB):
preach, preacherDown, directorLock, directorMark, directorDown, gunSetup, gunSet, eyeLock, eyeFlush, eyeDown, twinsLink,
twinFrenzy, twinSpent. Voices: Preacher `el1`; Director `el2`; gunner `el3`, loader `el2`; Panoptic `el3`; Twins `el2`.

## Code

| File | What |
|---|---|
| `elite/specialistPlan.ts` | The five, their numbers, the round's choice and seating (pure) |
| `elite/specialists.ts` | The Elite module: enlisting, sermon and rally, grenade call, frenzy, crew's walk, behaviours |
| `elite/specialistFx.ts` | The sermon ring |
| `overtime/troops/{moraleOfficer,airLiaison,weaponsTeam,optic,linkedPair}.ts` | Each Garrison system now takes an Elite as its upgraded form |
| `net/world/overtimeTroops.ts` | Guests |

The Elite gun crew differs from the Garrison's beyond its numbers: it waits to be down off a rope or canopy and for its second
man, takes only ground it can walk to, and walks with the formation's walker.

## Co-op

On the existing `ottroop` rows: a guest dresses an Elite replica in the Elite kit (never the Garrison body), sees the sermon
ring and flare, the Director's beam and lock ring, the crew's load and the armoured gun (`otgun` carries `elite`) and can man
it, the Panoptic's red point, the Twins' beat and frenzy. Radio lines and attacks cross as every Elite's do.

Limits, as the Garrison specialists': the Director locks the host's own player; the Panoptic's grenade is aimed at the host's
fix. Proven with two pages on loopback (`tools/scripts/coop-elite-specialists.mjs`, in `coop-all.mjs`); not over real WebRTC,
and a guest manning the Elite gun was not tried.

## Lab and tests

Dev panel, "ELITE SPECIALISTS": five buttons. On the Test Range they wear their kit but only the Outpost modes run the tricks.

- `elite/specialists.test.ts`, `chatter/elite.test.ts`.
- `tools/scripts/elite-specialists.mjs` (all five in the game), `-arrival.mjs` (a real round and its caps), `-look.mjs`
  (close-ups), `-clip.mjs` (a film with sound for each), `coop-elite-specialists.mjs` (a guest's screen).

## Not done, or weak

- The five have not been played by the owner; the numbers are first guesses.
- The voices are checked by measurement and speech-to-text only.
- Under a catwalk or in a doorway the Preacher's banner and the Director's mast pass through the geometry.
- The **Garrison** Weapons Team still walks straight and can choose ground behind a wall. Stopped twice on the way (8 s
  each with no man getting nearer) it gives the gun up and fights as riflemen.
