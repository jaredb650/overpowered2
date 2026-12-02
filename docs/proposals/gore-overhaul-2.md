# Gore overhaul 2: the plan (approved 2026-12-02)

The owner's ask, in short: more layers to the gore. Big hits that don't amputate should tear flesh off and show bone. Limbs
should come off only near joints, and torn, not sliced. Piercing rounds should punch holes you can see through. Fire should
kill and char: burned down to bone with charred muscle still on it, faces burnt to the skull, the boxer's curl, and a white
phosphorus burn of its own. Burning men should scream and sob, not chat on the radio. The active ragdoll should feel as
natural as it once did, then become always physical with one strength dial, the GTA IV way.

Work lands on the branch `gore-overhaul` (made from `origin/dev` 3897ab36), one commit per job, through a private index
(below). Nothing is pushed until the owner says "push". Every behaviour change sits behind a URL switch (default = new)
listed in `docs/notes/gore.md`, so the owner can compare in play.

## What the audits found (2026-12-02)

Three read-only audits ran first (their reports and pictures stay on the dev machine, not in git).

- **Limbs.** They only come off at shoulder, elbow, hip and knee; a hand counts as the forearm, a foot as the shin, and
  where along the bone the round landed is never read (`src/characters/rig.ts`, `src/gore/index.ts` sever path). Limb
  pools are tiny next to what guns spend (a Husk forearm 17.5; an SMG round 25, an Ultramag 300). In Crucible bot fights
  the shotgun cut 348 limbs for 304 kills, and more than half of forearm and shin cuts came from a hand, a foot or the far
  half of the bone.
- **Layers.** Every humanoid already carries a muscle sleeve and long bones under the skin of each limb, built in code at
  load (`src/characters/anatomy/build.ts`), and a hidden inner body (ribs, spine, pelvis, skull) shown only through
  wounds. A deep wound on a calf already shows a thin bone; no gun writes one. A see-through hole already works in a
  limb, not in a chest (organs and spine are never cut).
- **Stumps** are clean because the bone shrinks to a point under one baked cap per joint, and a cut throws no meat or
  bone. Bone pieces exist only for heads (9-piece skull kit), ribs and whole-body bursts.
- **Fire.** The "white ash" was bone-coloured paint from `85801a32` (corpse burn allowed to 1.0 with a painted skeleton),
  so clothed bodies turned into cream mannequins. The orange triangles were embers (`Gore.ashPuff`) drawn as hard
  triangles that could not rise. Fire killed only through health (a Brute lived through 8 s of napalm). White phosphorus
  burned like napalm on a body. The burn curl existed but was weak (4 bodies, small angles, no shoulders).
- **Ragdoll.** It did get worse. 19 Nov: the gore update's bigger flinch fired on the frame the physical body started and
  threw a third to a half of hard staggers off their feet. 22 Nov: `1a457f61` (DynamicBalancer, on by default) replaced
  the animation-following body with formula poses. The 27 Nov commits were not the cause. Cost of an always-physical
  body: about 0.13 ms a body a frame on the dev PC (8 bodies +1.2 ms, 16 +2.1 ms); estimated 0.2 to 0.25 ms on an M1
  laptop (8 bodies about +2 ms).

## The owner's decisions (2026-12-02)

- Fire ignores armour.
- Sticky fire (napalm bombs and strikes, the flamethrower, napalm globs, white phosphorus) cannot be rolled out. Ordinary
  fire (caught from explosions, burning ground or structures) can.
- Charred bodies burn down to the bone **with chunks of charred muscle still on it**, never a clean skeleton under
  floating burnt cloth. Bone shows through a shrunken, blackened body.
- **Burnt faces, burns only:** once the helmet or balaclava burns away, the face is a grimace, lips burned back off bared
  teeth, patches of blackened skull. Helmets may melt off. No death-face grimace for other deaths (it would clash with
  head bursts and the partial-decapitation stumps).
- Burnt bodies leave dark, singed, melted-flesh residue on the ground, not a red pool.
- Burn the skin off the real body over the hidden inner body; no swap to a pre-made charred ragdoll.
- Burning and burnt enemies never talk normally again (see stage 3d).
- He plays on an M1 Mac laptop: the always-physical count must be capped there (about the nearest 6 to 8).
- Pick each agent's model and effort for the job; be conservative with Fable.

## Stages

### Stage 0: fix what's broken

| Job | Commit | Result |
|---|---|---|
| Ragdoll repair: animation back under a body staggering or dying on its feet; flinch snap fixed; balancer behind `?balancer=1` | `39d8472e` | Hard staggers caught 12/12 at every strength (was 12/6/0); deaths on the feet land at frames 44 to 134 (was all the same frame), travel 0.21 m (was 0.07) |
| Fire rules: armour ignored, sticky vs ordinary fire, burned through = dead (`?fireRules=0` for the old) | `0442f199` | Ordinary fire kills a Trooper in 4.0 s, a Brute in 7.1 s (was survived); a direct napalm or flamethrower coating kills in about 2.5 s |
| Chest blow-open by hit energy, on the side hit, on living bodies and corpses (`?torsoRules=0`) | `cedb7aed` | Crucible shotgun kills opened 10% → 53%; within 8 m 51% → 92%; Harrow 0% → 37%; SMG 0% → 7% |
| Fire look quick fix: no cream body, black cracked crust with cooling cracks, shrink, ash flakes instead of triangles, burnt-body ground stain (`?burnlook=0` for the old) | `aa3cc199` | Corpses burn through to 0.75 (was 1.0), bone only as slivers; cracks cool over about 8 s; limbs about 20% thinner; grey ash and soot instead of orange triangles; a dark singe under burnt bodies, no red pool; no measurable frame cost with 10 burning corpses |

### Stage 1: the layer under the skin, built once

One "skin open here" value with two drivers (bullets and fire, `material.ts` SKIN_GONE with WEAR_DRIVER and FIRE_DRIVER)
and one upgrade of the hidden inner body: hands, feet, a proper skull, thicker bones, a raw look and a charred look (charred
muscle clinging to bone), shown at distance too. The owner sees close-ups on a Husk and a Trooper before anything is built
on it. Fable, high. Built as `00550a4e` (API on `Character`: `stripLimb`, `boreThrough`, `openPatch`, `setBurnOpen`;
`?underskin=0` for the old).

**The owner's review (2026-12-02):** the skinny charred body as a whole is exactly what he wanted. But for wounds the old
look generally wins: the new strips, chest and thigh are too clean; he wants the shredded, stringy muscle and ragged edges
of the old one back (stage 1's tidy-up of "loose flaps" and ragged skin edges is the likely cause). Bones go back to the old
thin thickness (fix running, Opus medium). Burnt faces: keep **both** as variations, the old one (mask melted into the
face) and the new one (burnt skull, bared teeth). Done: `19e9a2e3` (thin bones) and `a5856872` (shredded edges, flaps and
strands back, meat on the stripped bones, a ripped chest; both burnt faces via `setBurntFace(burntFaceFor(uid))`). The owner
approved this look on 2026-12-02 ("the newest ones generally look the best"); his one note: the new rim blood is a little
bright next to the old, darker look with more bleeding round the wound.

### Blood rethink (owner, 2026-12-02; after 2b, Opus)

Today a badly hurt body can get big blood splotches pasted onto one area like stickers. They can look good, but the
owner wants blood to come from the wounds instead: big wounds bleed, and the blood slowly spreads over the body from
the wound, soaking outward and running down with gravity in thin Overgrowth-style streaks, dripping off onto the
floor. **Keep** the look of a body completely soaked in blood: a man shot up badly enough ends up drenched, but he gets
there by bleeding, not by a sticker. Darker blood, as he prefers.

The streak system exists (`src/gore/surfaceBlood.ts`, gravity-walking droplets in three bleeding tiers, painted into
the body's blood layer) but he never notices it in play. Check it still works after the 27 Nov changes to
`surfaceBlood.ts` and `anatomy/bloodSurface.ts`, find why it doesn't show (tiers, caps, thinness, colour, distance),
make it the main way blood gets onto a body, and replace the pasted splotches with soak that grows from the wounds.

### Armour hit marks (owner, 2026-12-02; Opus)

A round that hits a plate or a helmet leaves a mark of its own on the armour at the impact point: a dent with scuffed,
chipped paint and bright scratched metal (a small crater for a big round, a splash of lead for a pistol), never blood.
Precise hits (`eecb5a52`) already places a mark exactly where the round struck the armour; this makes that mark read
as an armour impact. Sparks on the hit stay as they are. Every co-op screen draws its own from the hit.

### Precise hits (owner's playtest, 2026-12-02; GPT, high; done: `eecb5a52`, `ed2b9d1d`, `?preciseHits=0` for the old)

Bullet holes sometimes don't appear, or appear in the wrong place (a Gimlet round into the vest left a hole on the
pelvis). Every hit must leave a mark exactly at its impact point on the visible body: a hole, a mark on a plate or helmet,
or the bigger damage when the hit is big enough. Target: 100% of hits marked, within about 2 cm; when a body's wound
slots are full, recycle an old small hole rather than drop the new one; a co-op guest's predicted hole lands on the same
point as the host's.

Result: missed marks 596 of 1,096 shots (54%) to 0; worst offset 65 cm to under 1 mm. Causes were far bodies skipping
wounds, wounds drawn under armour, holes missing the skin, vest hits read as belly, and nearby holes merging. Not checked:
burnt and sliced bodies, WebRTC, the M1 cost of far bodies now drawing holes.

Cost (final check, then the performance pass): the exact skin ray cost about 43 ms over `?preciseHits=0` a shotgun blast into
a crowd of 20 on the dev PC, 8.8 ms after `d38155ad`, now 0.7 ms median and 1.7 ms at the 95th percentile, with every mark on
the same point (`docs/notes/wounds.md`, "What the skin ray costs"). Not measured on the M1.

### Stage 2: bullets

- **2a (GPT, high):** hands and feet become their own cut zones. A big hit near a joint cuts there; a big hit mid-limb
  strips it (a large wound until 2b); a second big hit on a stripped part cuts it. Pools rethought. Co-op: a strip event
  or flag, four new region ids at the end of the wire list.
- **2b (Opus, high):** the strip wound (a band of skin and muscle torn off down to the bone, shredded ragged ends, the
  outline pinched in) and the see-through bore (widest for the Sabot dart and the Lance, then Hyper and Ultra Mag, small
  for AP; chest bores cut organs and spine). A bore on a plated body only on the host's word. **Wounds that get worse
  (owner, important):** once a chest is blown open and the lungs show, further heavy hits into that opening destroy the
  lungs and organs along the shot's line, and enough of them punch a straight cavity clean through that you can see
  through.
- **2c (Fable, high):** torn limb stumps, three or four variants each for arm and leg, built with the head-stump kit, on
  the body and on the loose limb; a long-bone shard kit like the skull kit; meat and bone thrown on every cut; pale flecks
  on heavy hits.
  **Done (`?tornstumps=0`, `?boneshards=0` for the old; `docs/notes/stumps.md`, "Limb stumps"; `docs/notes/gore.md`, "Torn
  limbs and bone out of them").** Four tears (pulled out of the joint, snapped, shredded, torn across) at each of six
  joints, on the body and on the limb, picked from the hit so every co-op screen agrees with nothing new on the wire;
  fitted to all 18 humanoids of flesh from their own meshes; three levels of detail and a far-batch copy; a charred look.
  Four kinds of bone piece, thrown on cuts (2 or 3), strips (1 or 2), broken joints (1) and chest blow-outs, with pale
  flecks on heavy hits. 12 bodies with two limbs off each: 48 more draws and 90,000 more triangles up close, no
  measurable frame time on the dev PC; not measured on the M1.

### Stage 3: fire

- **3a (Opus, high):** skin and clothes burn away in holes that spread from where the fire caught; the charred, shrunken
  inner body shows, with charred muscle on the bones; plate armour stays, sooted; burnt faces and skulls (burns only; two
  variations: the mask melted into the face, and the burnt skull with bared teeth);
  melting helmets; a greasy sheen on the burnt-body ground stain (stage 0 made it dark but not glossy; needs a new stain
  type) and real floor charring (the permanent floor-scorch call drew nothing on the Test Range). Shooting or blowing open
  a charred body must throw charred chunks and open a charred wound, not raw pink meat and a red chest (stage 0 found it
  does today).
  - **Done (`?burnaway=0` for before; `docs/notes/gore.md`, "Burnt away"):** skin and clothes burn off in holes from where
    the fire caught and up to 3 more places it catches while flames are on him (and round the 3 biggest white phosphorus
    specks), alive to 0.4 open, a corpse on to 0.55 to 0.94 by how cooked it died, down to the skinny charred body; the
    face from the uid, the helmet sagging and dropping off as the head opens (a skull face's goggles and respirator burn
    away with it); seared dark-red blistered skin and scorched cloth instead of the pink phase; no blood and a charred wall
    round a hole in a charred body; a greasy residue decal and the floor charred under a burnt body (the floor scorch drew
    nothing because its tiles sat at a rounded floor height, a centimetre over the Test Range's floor). Nothing on the wire.
- **3b (Opus, high):** the boxer's curl at real angles with shoulders, wrists and neck, on 8 bodies, its speed tied to
  the heat; a living "on fire" posture that carries into the fall.
- **3c (Opus, high; Fable only if the look falls short):** white phosphorus: burning specks stuck to the body spitting
  white sparks, thick white smoke, few flames, holes eaten quickly to bone around each speck (about 4 burn points a body),
  never rolled out; its own reaction (stops, claws at himself, knees, curls) and its own sizzle sounds. Co-op needs wire
  room (the enemy flag byte is full); speck places come from the enemy's id so every screen agrees.
- **3d, burn voices and chatter (Opus, high), after 3a to 3c:**
  - A "burnt" mark on any enemy on fire or seriously burnt switches off all his normal radio and callout lines for good:
    no reloads, no snide comments.
  - On fire: screams (the owner's `screaming_on_fire`, `sad_screams_moaning` and `screaming_gurgling_dying` takes).
  - Survived a burn but out of the fight (crawling, downed, mortally wounded): sobbing and dying sounds (`sobbing_dying`,
    `gurgling_dying`).
  - Any words still said are screamed in pain or terror over the radio: a new set of burn-only lines generated with
    Breeze TTS 2 in the soldiers' existing voices (`docs/notes/voices.md`). The script goes to the owner for an OK
    before anything is generated.
    The script for approval: `docs/proposals/burn-lines-script.md` (36 lines, nothing generated).
  - The owner's 18 source files are WAV inside `.mp3` (40 kHz stereo, 3 to 7 s): trim the lead-in, level by measured
    loudness, credit in `docs/CREDITS.md`, list in `docs/notes/audio.md`. Co-op players hear them too.
  - **Done (lane S, with 3e), except the screamed words:** the burnt mark (`src/enemies/burnt.ts`: on fire, or `burnCooked`
    0.5 and over, humans only) mutes `Comms.say`/`relay`, enemy barks, pain and death cries and the dying grunt; on fire he
    screams (`burn_scream`, `burn_moan`, `burn_death`), burnt and down or mortal he sobs (`burn_sob`), nearest 3, never the
    same take twice in a row, a dying take at his death (`src/audio/burnVoices.ts`). Nothing new on the wire. The hook for
    the Breeze TTS lines is `BURN_LINES_HOOK` in `comms.ts` (empty). `?burnaudio=0` turns it all off. Details:
    `docs/notes/audio.md`, "Burning".
- **3e, fire sounds (Opus, high; can go with 3d or earlier):** the owner's recorded burning loops, played in the world:
  - White phosphorus ("thermite"): a sizzling, spitting loop around every white phosphorus cloud and on bodies burning
    with it (3 takes, 5 to 11 s).
  - Napalm: its own burning loop around napalm fires and napalm-coated bodies (1 take).
  - Ordinary fire: a generic burning loop around ordinary fires, burning ground and structures (1 take).
  - Burning flesh: a sizzle-and-crackle loop around burning and smouldering bodies (2 takes).
  - Same handling as 3d (WAV inside `.mp3`, 40 kHz stereo; trim, level, credit, catalog, `src/audio/audio.test.ts`).
    Loops must be pooled and capped (nearest few fires and bodies), fade with distance, and stop when the fire does.
    Check what fire sounds already exist from the world fire overhaul (`c075176d`) and replace or layer, don't double.
  - **Done (lane S):** `src/audio/fireBeds.ts`: every cloud, cluster of burning ground, burning shack or building node and
    burning or smouldering body reports itself each frame; the nearest 2 white phosphorus, 2 napalm, 2 ordinary fire and 3
    flesh loops sound (9 at most), sources of a kind closer than 3.5 to 4 m are one sound, a source gone for 0.3 s fades
    out. Replaces the synth `fire_roar_loop` and `flame_burn_loop`. A WP-burning body is told apart (`burnKind`, set by the
    cloud). `?burnaudio=0` is the old sound.

### Stage 4: the always-physical ragdoll

- **4a (Fable, high):** an enemy keeps thinking, moving and shooting while his body is physical; the AI position is the
  truth while the strength is high and the hips are within 0.3 m, past that the body is.
  **Done (`?physai=0` for the old; `docs/notes/gore.md`, "Still fighting on its muscles").** A hard stagger where the
  player sees it puts the body on its muscles and the enemy stays in the fight: the AI's place is where the body's
  animation stands, and gore runs the animator. Strength is one number, 0 to 1: under 0.5 no aimed fire (and wider fire
  up to 1), under 0.3 no moving on purpose, slower walking up to 0.6. Hips more than 0.3 m off drain it (gone in about
  a third of a second at 0.45 m; let go at once at 0.6 m), and with none left the body falls where it is and is the
  truth. No 2.5 s clock: strength comes back at 0.6 a second after the stagger, and once it is full and the body calm it
  is handed back mid-stride with a fade that keeps its speed. On the Test Range a Trooper strafing at 4.4 m/s takes a
  hard chest shot, never goes down, moves again at 1.3 s and fires three rounds from about 2 s while still on its
  muscles (before: rooted 2.1 s). Cost about 0.13 ms a body: 8 about +1.0 ms, 16 about +2.1 ms here; at Chrome's 2x
  throttle (about the M1) about +1.5 and +3 ms. Co-op: nothing new on the wire; a guest's copy falls only on the host's
  word. Hooks for 4b are listed in the note. Left for 4b: stairs and ledges hand a loosened body back to its animation
  (or trip a weak one), and bodies on their muscles in a tight crowd trip over each other now and then.
- **4b (Opus, high):** the nearest enemies in view are always physical at strength 1 (6 to 8 on a laptop, up to 16 on the
  dev PC, a quality setting); one strength dial that hits, wounds, fire and blasts lower and time raises (dazed = low,
  death = 0), retiring the separate sway and flinch springs for near bodies; feet pinned to the real floor (the
  balancer's raycasts) so stairs and slopes work; one measurement on the owner's Mac.
  **Done (`?alwayson=0` for 4a; `docs/notes/gore.md`, "Always on its muscles, the nearest few").** The nearest enemies in
  view within 15 m are on their body for good, taken and given back at full strength; "Physical bodies" in Settings, Video
  (Off / 4 / 6 / 8 / 12 / 16, default 8, cut by the automatic step-down) and a row in the cheat panel. Rounds land on the real
  body and loosen the part struck (no flinch spring in the animation); fire rests it at 0.62 and shakes it; a daze rests it
  lower; a blast's edge loosens and pushes it rather than always throwing it. Out of a stagger only its hips or chest leaving
  the animation (or its strength spent) fells it. Feet stand on the real floor (a raycast under each foot), so the range's
  stairs keep it on its muscles. Living bodies pass through each other (their own collision groups): 16 Husks rushing the
  player through each other, 10 s, four seeds, fell twice in all (9 to 16 a run before). Cost in a Crucible fight here: 8
  about +0.6 ms, 16 about +1.4 ms; at Chrome's 2x throttle (about the M1) 8 about +1.4 ms. Not measured on the Mac itself.
  Co-op: nothing new on the wire; a guest's copy on its muscles now plays every move the host sends (`moves.ts`).

## How the work is staffed

Cheapest model that does the job well; Fable only for the most complex work (hard modelling, the AI-on-physics engineering),
not for visual work as such; at most two or three jobs at once; one Fable job at a time.

| Kind of job | Model |
|---|---|
| Hard modelling: torn stumps, bone kit | Fable, high |
| Visual work that drives what stage 1 built: strip and bore looks, the shredded-look pass, the charred body | Opus, high |
| Hardest engineering: AI running on a physical body | Fable, high |
| Physics tuning, effects, sound wiring, smaller look fixes | Opus, high |
| Game rules, co-op wire, specs, code reviews | GPT-6.2 Sol (ChatGPT), high |
| Plain test runs and sweeps | Sonnet or Opus, medium |

## Rules for every agent

- Edit in the shared folder (the owner plays from it). It is a mix of two git versions (local `dev` and `origin/dev`
  split on 27 Nov); the owner said not to clean it up: never checkout, restore, stash or reset anything.
- Commit only your own hunks to `gore-overhaul`, never `dev`:
  ```sh
  export GIT_INDEX_FILE=<scratch>/idx-<you>
  OLD=$(git rev-parse refs/heads/gore-overhaul); git read-tree "$OLD"
  git diff "$OLD" -- <your files> > all.patch     # keep ONLY your hunks in mine.patch
  git apply --cached mine.patch
  git diff --cached "$OLD" --name-only; git diff --cached "$OLD"
  TREE=$(git write-tree); [ "$TREE" = "$(git rev-parse "$OLD^{tree}")" ] && exit 1
  NEW=$(git commit-tree "$TREE" -p "$OLD" -F msg.txt)
  git update-ref refs/heads/gore-overhaul "$NEW" "$OLD"
  unset GIT_INDEX_FILE
  ```
- Prove each commit in your own clean worktree at the new commit (outside /tmp, own `npm ci`): `npx tsc --noEmit`, your
  tests, and the whole Vitest suite at the end against the branch's starting point (report only new failures).
- Own Vite on your own port with `OP2_NO_HMR=1`; never port 5173. Owner-facing pictures at dpr 2, 1440x900; contact
  sheets for anything that moves.
- Co-op: every screen makes its own gore from the host's hits; anything new the host decides goes on the wire. Run the
  matching `tools/scripts/coop-all.mjs` proofs.
- Update the system's note in `docs/notes/` with what was built and the numbers.

## After the push (2026-12-02)

The branch up to `b264e604` went to `dev` with the other open threads (merge `92148436`, final-check docs `06beee51`). Three
commits on `gore-overhaul` came after and are not on `dev` yet: `461bf095` (the burnt men's approved burn lines, 72 clips),
`f29ad354` (a co-op hit shown to watching guests back under its 125-byte budget) and `9cb9f502` (the claims-matrix proof
puts out the last trial's fire first).

**Co-op suite** (`coop-all.mjs`, suites clean, bad, rtc, four, guest; 195 runs on `d38155ad`, the code of `b264e604` but
for the skin ray's speed): 169 passed. Each failure was run at the starting point 3897ab36 too:

- **The gore work's, fixed on the branch:** `gore-bytes` (a hit to a watcher 134 bytes against 125, from the precise hits'
  struck point; `f29ad354`) and `claims-matrix`, all four (the airstrike row: ground the host's trial left burning killed
  the guest's fresh targets under the fire rules before the guest's strike landed, a fault of the proof, not the game;
  `9cb9f502`). On `9cb9f502` both pass, and the whole gore lane with precise-hits and fixhits passes, 18 of 18.
- **There before the gore work** (same failure at 3897ab36): `fx-matrix` (the Bodkin OICW's launcher thump, the Kiln's hose
  drawing), `callins-matrix` (the Frame not gone when the caller's is), `worldb-vehicles` (the attack helicopter on the
  guest), `missions-play/campaign` and `/foreclosure` (stuck in a section), `fixtail-rules/humans` (limb pools on the
  guest's page for heavy helmets and the jammer).
- **Once by chance** (passed on re-runs on the branch): `team-endings/wipe`, `attacks-crucible` (the machine rebooted under
  them), `motion-moves` bad, `motion-vehicles` bad, `fixtail-rules` bad, `wire-stall` 4p, `guest-seat/foreclosure`.
