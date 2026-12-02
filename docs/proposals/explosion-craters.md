# Let explosions leave a mark

## Built (2026-12-02)

Built on branch `craters`; the system as it stands is described in `docs/notes/fx.md`, "Craters". What changed from the
plan below:

- **Pictures, not marks generated at load.** The owner allowed AI-made textures for this: 34 pictures made with ChatGPT's
  image tool (5 tiers x concrete, dirt, metal x 2, and 4 wall splashes), packed into one WebP atlas (975 KB; 302 KB at half
  size for Low and Medium; 16 MB / 4 MB of video memory). Not drawn on `decalSheet.ts`.
- **Widths** as planned (2.2, 4, 7, 12, 36 m), tier by kind and radius (`fx/recipes/craters.ts`).
- **Placement:** the struck face when the blast has a wall or ceiling normal, else one ray down, nothing in open air, a
  smaller mark the higher the blast. Clipped at ledges and corners by the decals' own depth test. No short check sideways
  for a blast without a normal beside a wall: it marks the floor.
- **Caps** 32 / 64 / 96 / 128 as planned, an eighth kept for fading (3 s), small marks skipped when full, repeat hits
  refresh. Ember glow on shell tier and up for 2.2 s.
- **Not built:** a real dent and rim in the ground, pooled debris left in craters, partial-overlap "keep the stronger
  darkening" (overlapping marks simply blend), the `sandbox/decals.ts` comparison page (`tools/scripts/craters-proof.mjs`
  drives real blasts instead), a ceiling, corner, slope, barrel-chain and two-screen co-op proof (co-op needs no code: every
  screen draws its own from the explosions it already draws).

## What players get today

On `origin/dev` (`b3b1fbcf`), blasts can leave flat burns and cracks. The shared `fx/recipes/explosions.ts` → `explosion` puts a scorch on a nearby floor first, even on a direct wall hit. A wall or ceiling gets that scorch only if the floor check loses and the blast has a surface normal. `weapons/Combat.ts` → `blast` separately stamps floor char for blasts of radius 3.5 m or more, except acid and replays that only draw the blast or affect the local player. This helps explain why a wall can look clean after the smoke clears. Paths below are under `src/`.

`render/Decals.ts` → `add` picks from three generated scorch patterns and reuses the oldest slots when full. The same system draws bullet holes via `fx/recipes/impacts.ts` → `impact` (concrete/dirt, metal and glass variants) and blood via `fx/stains.ts` → `StainQueue.run` and `gore/blood.ts` → `BloodField.splash/pool/smear`. `render/ScorchMap.ts` → `stamp/flush` holds soot and ash on floor tiles (0/8/16/16 on Low/Medium/High/Ultra), also fed by `world/fire.ts` → `stampFloor` (walls get soot decals). There are hand-placed bowls, such as `world/map/fort/props.ts` → `crater`. Live blasts can break props and throw pieces without digging a bowl.

| Source | What stays after the blast |
| --- | --- |
| Rockets | `weapons/Weapons.ts` → `shootRocket` and `weapons/Projectiles.ts` → `explode` leave the shared scorch and floor char. Longer Tube uses the same marks. WP adds a floor scorch under its cloud (`weapons/wp.ts` → `burstFx`). Thermobaric rockets use a wider blast with a smaller scorch factor (30% of blast radius versus 42% for stock). Hellfire uses its own scorch. Allied rockets can draw just the shared visual scorch (`allies/fire.ts` → `burst`). |
| Grenades | Hand frags and enemy frags go through `Projectiles.stepGrenade` with no hit direction, so they leave floor marks. Enemy flashbangs from `enemies/outpost/weapons.ts` → `lob` leave no floor mark. Launched grenades and satchels (`Weapons.shootGrenade`) can supply a hit direction, including stickies. Bodkin airburst supplies no hit direction. Frame HE adds a scorch on the hit face (`frame/arms/grenade.ts` → `detonateGrenade`). |
| 105 mm / AC-130 | Shoulder-fired `Weapons.shootHowitzer` leaves a shared scorch and floor char. Cluster carriers (`weapons/cluster.ts` → `detonateCluster/detonateAerialCluster`) leave the smaller burns to their bomblets (`frame/bomblets.ts` → `step`). Frame 105 adds a hit-face scorch (`frame/arms/shared.ts` → `shellImpact`). The gunship's `progression/callins/ac130.ts` → `hit105` adds a hit-face crack over the scorch. `hit25/hit40/hitAp/hitFlak/hitWp` use the shared scorch rules, with a burning cloud for WP and pellet impact marks for flak. `hitBomb` adds a large hit-face scorch over two blast effects. |
| Airstrikes and bombs | `progression/callins/airstrike.ts` → `rocket/impact` uses standard rocket burns and adds a broad ground scorch at the finale. Enemy aircraft use shared marks via `enemies/badlands/airstrike.ts` → `detonateDesertOrdnance`. Aircraft drops (`vehicles/drive/vehicle.ts` → `tryFire`, then `Projectiles.explode`) use shared marks for HE and a larger scorch plus floor char and breakage for the thermobaric bomb. Napalm adds burning patches and a centre floor stamp (`Combat.napalmBurst`). |
| Nuke | `progression/callins/nuke.ts` → `detonate/expand` leaves a large centre scorch and crack plus scattered ground burns as the wave passes. The `nuke` recipe adds another ground scorch. Breakable structures can collapse. |
| Tanks and vehicles | Enemy `enemies/vehicles/ground.ts` → `fire` and driven `vehicles/drive/vehicle.ts` → `tryFire` use shared projectile marks. Friendly AI `vehicles/drive/aiDriver.ts` → `detonateFriendlyShell` uses the visual floor scorch. `aiDriver.ts` → `explodeAndWreck` and `enemies/vehicles/index.ts` → `bury` add scorch under wrecks. Driven `vehicle.ts` → `explodeAndDestroy` uses the shared marks. Crawler mortars use the visual scorch, and its wreck adds a ground scorch (`enemies/vehicles/crawler.ts` → `updateMortars/destroyCrawler`). |
| Barrels and breakables | `world/objects.ts` → `detonate` and `world/breakables.ts` → `boom` leave upward scorch decals and floor char from barrels, fuel tanks and other fiery props. Fuel can burn, and props can leave fragments. Cold prop bursts use a ring without a burn of their own. |
| TIAMAT and the Bellows | `allies/tiamat/controller.ts` → `onHowitzerImpact` (also barrage), `executeLeapSlamImpact`, `fireVulcanRound` and `detonatePalmOrb` use shared floor scorch rules without passing a hit direction, plus floor char at the usual size cutoff. `traceAndRenderEyeBeam` and `detonateThrownBody` leave no direct world mark. `weapons/bellows.ts` → `punt/blastLoose/knock` leaves no mark of its own. Any barrel it sets off leaves its usual burns. |

Scripted mortar landings add their own ground scorch (`contracts/defense/shells.ts` and `enemies/commander/mortars.ts` → `land`). The Frame wire bomb and desert finale use `fx/recipes/megaBlast.ts` → `trigger` for a large ground scorch and crack.

## What to build

1. **Make five sizes of visible scars.** Start with mark widths of roughly 2 m for a grenade, 4 m for a rocket, 7 m for a 105, 12 m for a bomb and 36 m for a nuke. Pick by blast size, with named overrides where needed. Generate four patterns per tier at load with uneven rims and soot, then vary their angle and size. Dirt gets churned earth, concrete a pale broken rim, and metal a dark heat stain. Extend `render/decalSheet.ts`, `render/materials/decalAtlas.glsl.ts` and `render/Decals.ts`.
2. **Put the scar on the surface that took the hit.** The hit direction (surface normal) lines up the mark on floors, walls, slopes and ceilings. Use a short surface check for blasts without a direct hit and skip marks in open air. Clip at ledges and corners. Start in `weapons/Projectiles.ts`, `fx/recipes/explosions.ts` and `weapons/Combat.ts`, then switch the custom call-in, barrel, vehicle and TIAMAT paths above. Each real blast gets one scar, even if it plays several effects. In co-op each screen draws its own from existing boom, call-in and prop-break messages. `net/world/booms.ts` currently sends the centre without a normal, so use a nearby surface check there. Marks are cosmetic and need no separate messages.
3. **Keep it cheap and let big hits linger.** Start with 32/64/96/128 marks on Low/Medium/High/Ultra. Preallocate all slots, including a small allowance inside each cap for the oldest marks to fade before reuse. If that allowance fills, skip extra small marks until a slot opens. A close repeat on the same face refreshes one mark. Partial overlaps keep the stronger darkening so repeated hits stay readable. Reuse pooled chunks for scattered debris. Give large player blasts a warm ember glow that dies out in about two seconds. Try a shallow real dent and rim on a few large dirt hits on prepared ground, with player movement and collision kept level. Use `render/quality.ts`, `render/Renderer.ts`, `render/decalShader.glsl.ts` and `world/debris.ts`. Borrow the rim shape from `world/map/fort/props.ts`.
4. **Prove it in play.** Extend `sandbox/decals.ts` to compare the five sizes on all three materials. Test a low wall hit, ceiling, corner, slope, high airburst, repeated hits, barrel chain, a full pool on each quality, map reset and both co-op screens. Run the game tests. Use `tools/shot.mjs` for matched before, fresh and post-smoke shots at 1440 × 900 and 2×, including a co-op pair and a cap-stress shot. Save the pictures under the ignored `tools/out/explosion-craters/` folder.
