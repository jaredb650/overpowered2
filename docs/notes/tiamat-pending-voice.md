# TIAMAT: lines with no voice yet

These 100 lines are in the game as subtitles and comms text only. They have no clip and no manifest entry: the owner has not approved voice
generation yet. They are marked `textOnly: true` in `src/allies/tiamat/lines.ts` and `src/allies/tiamat/voice.test.ts` fails
if this list and the flags differ, or if any other TIAMAT line lacks a clip.

To voice them (with the owner's approval and Breeze TTS 2 running): `node tools/scripts/tiamat-voice-gen.mjs`
(`--dry-run` lists them first). Then drop the `textOnly` wrapper in lines.ts and delete these rows. See
`docs/notes/voices.md`, "TIAMAT's voice".

## rocket_block (12)

| id | subject | line |
|---|---|---|
| `tiamat.combat.rocket_block.1` | any | Rocket? Meet wall! |
| `tiamat.combat.rocket_block.2` | any | Boom! On my shield! Tickles! |
| `tiamat.combat.rocket_block.3` | any | Is that all? I have been hit harder by paperwork! |
| `tiamat.combat.rocket_block.4` | any | Shield: one. Rocket: zero! |
| `tiamat.combat.rocket_block.rocketeer.1` | rocketeer | Rocket man! You spent your one rocket on my shield! |
| `tiamat.combat.rocket_block.rocketeer.2` | rocketeer | You aimed at TIAMAT? Bold. Wrong, but bold! |
| `tiamat.combat.rocket_block.tank.1` | tank | Tank shell on the shield! Try a bigger one! |
| `tiamat.combat.rocket_block.tank.2` | tank | A cannon ball! Cute! Dented the paint, no more! |
| `tiamat.combat.rocket_block.heli.1` | heli | Helicopter rockets! Bounce off, rotor-pig! |
| `tiamat.combat.rocket_block.jet.1` | jet | Jet missile! On my shield! Come back and try again! |
| `tiamat.combat.rocket_block.player.1` | player | Your rocket, little contractor?! On my shield?! Aim at THEM! |
| `tiamat.combat.rocket_block.player.2` | player | Friendly rocket on the wall! Watch where you point that tube! |

## rocket_catch (12)

| id | subject | line |
|---|---|---|
| `tiamat.combat.rocket_catch.1` | any | Got it! Hold still, little rocket! |
| `tiamat.combat.rocket_catch.2` | any | Caught! Look, I am holding a bomb! |
| `tiamat.combat.rocket_catch.3` | any | Mine now! Thank you for the gift! |
| `tiamat.combat.rocket_catch.4` | any | Ha! In the claw! |
| `tiamat.combat.rocket_catch.rocketeer.1` | rocketeer | Rocket man, you threw me a present! |
| `tiamat.combat.rocket_catch.rocketeer.2` | rocketeer | Caught your rocket! Do you want it back? You will get it back! |
| `tiamat.combat.rocket_catch.tank.1` | tank | A tank shell! In my hand! Ha ha ha! |
| `tiamat.combat.rocket_catch.tank.2` | tank | I am holding a tank shell! Tell no one how heavy it is! |
| `tiamat.combat.rocket_catch.heli.1` | heli | Snatched from the sky! Rotor-pig, your rocket is mine! |
| `tiamat.combat.rocket_catch.jet.1` | jet | A jet missile! Caught like a ball! Come here, jet! |
| `tiamat.combat.rocket_catch.player.1` | player | Your rocket! I will use it better than you! |
| `tiamat.combat.rocket_catch.player.2` | player | Little contractor, I caught your rocket! Do you see how good I am? |

## rocket_return (12)

| id | subject | line |
|---|---|---|
| `tiamat.combat.rocket_return.1` | any | Return to sender! |
| `tiamat.combat.rocket_return.2` | any | Special delivery! Postage paid! |
| `tiamat.combat.rocket_return.3` | any | Take it back! I do not accept gifts! |
| `tiamat.combat.rocket_return.4` | any | Your rocket! Catch! |
| `tiamat.combat.rocket_return.rocketeer.1` | rocketeer | Rocket man! Here is your rocket! Open it! |
| `tiamat.combat.rocket_return.tank.1` | tank | Tank! Eat your own shell! |
| `tiamat.combat.rocket_return.heli.1` | heli | Helicopter! Your own rocket! Fall down! |
| `tiamat.combat.rocket_return.heli.2` | heli | Back up the sky it goes! Burn, rotor-pig! |
| `tiamat.combat.rocket_return.jet.1` | jet | Jet! Your missile is coming back for you! |
| `tiamat.combat.rocket_return.jet.2` | jet | Fast jet, faster rocket! Goodbye! |
| `tiamat.combat.rocket_return.player.1` | player | Your rocket, thrown better! Watch and learn! |
| `tiamat.combat.rocket_return.player.2` | player | Contractor! I improved your rocket! It has arms now! |

## rage (12)

| id | subject | line |
|---|---|---|
| `tiamat.combat.rage.1` | any | ENOUGH! Now I am ANGRY! |
| `tiamat.combat.rage.2` | any | You wanted TIAMAT? Now you get ALL of TIAMAT! |
| `tiamat.combat.rage.3` | any | Warnings off! Safeties off! EVERYTHING off! |
| `tiamat.combat.rage.4` | any | I was holding back! I was being NICE! |
| `tiamat.combat.rage.5` | any | No more shield! No more mercy! No more PATIENCE! |
| `tiamat.combat.rage.6` | any | My chassis is broken! So is my temper! RUN! |
| `tiamat.combat.rage.7` | any | RED! EVERYTHING IS RED! I LOVE IT! |
| `tiamat.combat.rage.8` | any | I will tear this whole sector out by the roots! |
| `tiamat.combat.rage.9` | any | Come closer! I want to be the last thing you see! |
| `tiamat.combat.rage.10` | any | Rage mode! There is no off switch! I checked! |
| `tiamat.combat.rage.11` | any | Fear me properly this time! |
| `tiamat.combat.rage.12` | any | The Council built me for this! Hold on, little contractor, it gets loud! |

## jet_swat (12)

| id | subject | line |
|---|---|---|
| `tiamat.combat.jet_swat.1` | any | Come down from there! |
| `tiamat.combat.jet_swat.2` | any | Too low, jet! Got you! |
| `tiamat.combat.jet_swat.3` | any | Caught the sky coward! Crunch! |
| `tiamat.combat.jet_swat.4` | any | You flew in MY airspace! Gotcha! |
| `tiamat.combat.jet_swat.5` | any | Jet in the claw! Look at it wriggle! |
| `tiamat.combat.jet_swat.6` | any | Eat dirt, jet! Eat all of it! |
| `tiamat.combat.jet_swat.7` | any | I can jump, little jet! Nobody told you I could jump! |
| `tiamat.combat.jet_swat.8` | any | Fast? Not fast enough! SLAM! |
| `tiamat.combat.jet_swat.9` | any | Falling out of the sky! My favourite weather! |
| `tiamat.combat.jet_swat.10` | any | One jet, torn out of the clouds! Applause! |
| `tiamat.combat.jet_swat.11` | any | Hands off the sky! It is mine! |
| `tiamat.combat.jet_swat.12` | any | Who is scared now, jet?! |

## jet_swat_miss (10)

| id | subject | line |
|---|---|---|
| `tiamat.combat.jet_swat_miss.1` | any | Missed! The jet was too fast! Cowardly flying! |
| `tiamat.combat.jet_swat_miss.2` | any | Come back! I was not finished! |
| `tiamat.combat.jet_swat_miss.3` | any | Hold still, jet! You are ruining my jump! |
| `tiamat.combat.jet_swat_miss.4` | any | That landing was deliberate! Ignore it! |
| `tiamat.combat.jet_swat_miss.5` | any | Bah! My knees! Cheating jet! |
| `tiamat.combat.jet_swat_miss.6` | any | Too high! I meant to miss! Mostly! |
| `tiamat.combat.jet_swat_miss.7` | any | Do not laugh, contractor! He cheated! |
| `tiamat.combat.jet_swat_miss.8` | any | Next time you do not get away! Next time! |
| `tiamat.combat.jet_swat_miss.9` | any | Hit the ground instead! Rude ground! |
| `tiamat.combat.jet_swat_miss.10` | any | Fast little sky coward! I will remember the stripes on your wings! |

## idle_sit (10)

| id | subject | line |
|---|---|---|
| `tiamat.banter.idle_sit.1` | any | This wreck is my throne. The Salt King had a plane, I have a truck. |
| `tiamat.banter.idle_sit.2` | any | Sit. Rest. Ignore the oil dripping on my leg. |
| `tiamat.banter.idle_sit.3` | any | Good wreck. Very sturdy. Someone did a nice job destroying it. |
| `tiamat.banter.idle_sit.4` | any | A king needs a seat. The seat does not need to be good. |
| `tiamat.banter.idle_sit.5` | any | Do not tell the Council I am sitting down. I am inspecting. |
| `tiamat.banter.idle_sit.6` | any | My knees creak. It is not age. It is gravity being rude. |
| `tiamat.banter.idle_sit.7` | any | I would nap, but I do not sleep. I stare angrily at nothing instead. |
| `tiamat.banter.idle_sit.8` | any | Wake me when more enemies arrive. I am not sleeping. I am resting my rage. |
| `tiamat.banter.idle_sit.9` | any | Look at me, little contractor. Warlord at ease. Fear the stillness. |
| `tiamat.banter.idle_sit.10` | any | This armchair used to be a tank. Now it is mine. |

## idle_kick (10)

| id | subject | line |
|---|---|---|
| `tiamat.banter.idle_kick.1` | any | Still warm! Kick! |
| `tiamat.banter.idle_kick.2` | any | This one is in the way. I will fix that. |
| `tiamat.banter.idle_kick.3` | any | Football! Terrible football! They have no bounce! |
| `tiamat.banter.idle_kick.4` | any | Tidying up! Paperwork says clear the field! |
| `tiamat.banter.idle_kick.5` | any | Are you dead? Are you? Kick. Yes. Dead. |
| `tiamat.banter.idle_kick.6` | any | Over the wall with you! Distance counts! |
| `tiamat.banter.idle_kick.7` | any | Little meat-sack. Little meat-sock! |
| `tiamat.banter.idle_kick.8` | any | I was bored. You were available. |
| `tiamat.banter.idle_kick.9` | any | That is for the dent in my shin! |
| `tiamat.banter.idle_kick.10` | any | One for the Council! Two for me! |

## idle_clean (10)

| id | subject | line |
|---|---|---|
| `tiamat.banter.idle_clean.1` | any | Blood in the hinge. Again. Always in the hinge. |
| `tiamat.banter.idle_clean.2` | any | A claw this size takes polish. Polish takes patience. I have neither. |
| `tiamat.banter.idle_clean.3` | any | Between the fingers! They hide between the fingers! |
| `tiamat.banter.idle_clean.4` | any | I should have a servant for this. Maintenance, bring me a rag! No one? Fine. |
| `tiamat.banter.idle_clean.5` | any | Shining my claw! Look at it gleam! Who is the shiny one? Me! |
| `tiamat.banter.idle_clean.6` | any | Ceramite does not chip. It only looks sad when dirty. |
| `tiamat.banter.idle_clean.7` | any | Someone left a helmet in my knuckle. Rude. |
| `tiamat.banter.idle_clean.8` | any | Wipe, wipe, wipe. I conquer worlds and I do laundry. |
| `tiamat.banter.idle_clean.9` | any | Do you want to hold my cleaning cloth, contractor? No? Smart. |
| `tiamat.banter.idle_clean.10` | any | I keep the claw clean for the next ones. Very polite of me. |
