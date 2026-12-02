# Burn lines: the words a burning soldier still says

**Approved by the owner as written on 2026-12-02 (all 36 lines, both voices, #6 and #32 kept) and generated the same day:**
72 clips with Breeze TTS 2 in `trooper1` and `trooper2` (`docs/notes/voices.md`, "Burn lines"), wired in as "How they plug in"
says (`docs/notes/audio.md`, "Burning", "Words"). This is the script for gore overhaul 2, stage 3d
(`docs/proposals/gore-overhaul-2.md`): the few words a soldier who is on fire, or badly burnt, still says over the radio. Every line is original, uses no
brand names and no slurs, and uses only what the soldiers already say on the radio ("Command", the squad name, "medic").
Screams and sobs are already in the game (`src/audio/burnVoices.ts`); these lines are the *words* on top of them.

Voices: the only ground-soldier voices are **trooper1** (`t2`) and **trooper2** (`t3`) in `docs/notes/voices.md`. Each man keeps
his own for life, so **every line below is recorded in both** (36 lines x 2 = 72 clips). Pilots, tank crews and the rest are not
used. If that is too many, cut lines and keep both voices; a line in one voice only would make a man silent when dealt the other.

Category ids follow the chatter table (`ch.garrison.<concept>.<variant>.<n>`). Four new concepts: `burnFire`, `burnWP`,
`burnDown`, `burnLast`. Delivery notes are for Breeze TTS 2's direction field, raw and unpolished, not professional.

## 1. On fire (screamed): `burnFire`

| # | Line | Delivery | Voices | Id |
|---|---|---|---|---|
| 1 | I'm burning! | full scream, voice splitting | t2, t3 | `ch.garrison.burnFire.plea.1` |
| 2 | Put it out! Put it out! | screamed, panting between | t2, t3 | `ch.garrison.burnFire.plea.2` |
| 3 | Water! Anyone, water! | screamed, cracking on "water" | t2, t3 | `ch.garrison.burnFire.plea.3` |
| 4 | Get it off me! | shrieked, breath-starved | t2, t3 | `ch.garrison.burnFire.plea.4` |
| 5 | It's in my eyes! | screamed, then choking | t2, t3 | `ch.garrison.burnFire.plea.5` |
| 6 | Somebody shoot me! | screamed, sobbing through it | t2, t3 | `ch.garrison.burnFire.plea.6` |
| 7 | Mama, please! | high, childlike scream, cracking | t2, t3 | `ch.garrison.burnFire.plea.7` |
| 8 | Don't leave me! | screamed, breaking into a sob | t2, t3 | `ch.garrison.burnFire.plea.8` |
| 9 | Command, I'm on fire! | trying to stay formal, losing it by "fire" | t2, t3 | `ch.garrison.burnFire.radio.1` |
| 10 | Command, I'm burning, I'm burning! | radio call that turns into a scream | t2, t3 | `ch.garrison.burnFire.radio.2` |

## 2. White phosphorus (it keeps burning): `burnWP`

| # | Line | Delivery | Voices | Id |
|---|---|---|---|---|
| 11 | It won't go out! | screamed, disbelief, rising | t2, t3 | `ch.garrison.burnWP.1` |
| 12 | It's eating through! | shrieked, horrified | t2, t3 | `ch.garrison.burnWP.2` |
| 13 | It's white! It's in me! | screamed, hyperventilating | t2, t3 | `ch.garrison.burnWP.3` |
| 14 | Don't touch it! It keeps burning! | screamed warning to a squadmate, cracking | t2, t3 | `ch.garrison.burnWP.4` |
| 15 | It's in the bone! | high wail, then choking | t2, t3 | `ch.garrison.burnWP.5` |
| 16 | Scrape it off! Scrape it! | screamed, frantic | t2, t3 | `ch.garrison.burnWP.6` |
| 17 | Why won't it stop? | screamed, then sobbing | t2, t3 | `ch.garrison.burnWP.7` |
| 18 | Command, it's still burning! | radio call, voice shaking, near-sob | t2, t3 | `ch.garrison.burnWP.radio.1` |

## 3. Burnt, down, alive (weak): `burnDown`

Fire out, out of the fight, crawling or lying down. Spoken, not screamed: the only quiet category.

| # | Line | Delivery | Voices | Id |
|---|---|---|---|---|
| 19 | Medic... please. | whispered, wet, sobbing | t2, t3 | `ch.garrison.burnDown.1` |
| 20 | I can't feel my hands. | croaked, flat, afraid | t2, t3 | `ch.garrison.burnDown.2` |
| 21 | It's so cold. | whispered, trembling | t2, t3 | `ch.garrison.burnDown.3` |
| 22 | Is it out? | whispered, hoarse, a child's question | t2, t3 | `ch.garrison.burnDown.4` |
| 23 | Don't look at me. | croaked, ashamed | t2, t3 | `ch.garrison.burnDown.5` |
| 24 | Still hurts. It still hurts. | sobbing whisper | t2, t3 | `ch.garrison.burnDown.6` |
| 25 | Water... please. | whispered, cracked dry | t2, t3 | `ch.garrison.burnDown.7` |
| 26 | Mother? | whispered, confused, almost hopeful | t2, t3 | `ch.garrison.burnDown.8` |
| 27 | Am I still here? | croaked, drifting | t2, t3 | `ch.garrison.burnDown.9` |
| 28 | Somebody... talk to me. | whispered, breath catching | t2, t3 | `ch.garrison.burnDown.10` |

## 4. Last words over the radio: `burnLast`

Said as he dies, instead of a plain dying take, when he was burnt. The radio habit survives after everything else is gone.

| # | Line | Delivery | Voices | Id |
|---|---|---|---|---|
| 29 | Command... this is... | weak, trailing off, breath rattling | t2, t3 | `ch.garrison.burnLast.1` |
| 30 | Alpha... Alpha, I'm... | croaked, tries the squad name twice | t2, t3 | `ch.garrison.burnLast.2` |
| 31 | Tell them I'm sorry. | whispered, sobbing | t2, t3 | `ch.garrison.burnLast.3` |
| 32 | Log me. Log me as lost. | flat, croaked, the paperwork reflex (Council humour) | t2, t3 | `ch.garrison.burnLast.4` |
| 33 | It's out. Finally, it's out. | whispered, eerily relieved | t2, t3 | `ch.garrison.burnLast.5` |
| 34 | Is the line still open? | whispered, small | t2, t3 | `ch.garrison.burnLast.6` |
| 35 | Don't let them see me. | croaked, breaking | t2, t3 | `ch.garrison.burnLast.7` |
| 36 | Please. Somebody. Please. | whispered, each word weaker | t2, t3 | `ch.garrison.burnLast.8` |

## How they plug in

- **Hook:** add the four concepts to `BURN_LINES_HOOK` (`src/enemies/outpost/comms.ts`). Each gets rows in
  `chatter/lines.json` with `burnt: true`; the normal rows keep `burnt: false`, so a burnt man says these and nothing else.
  `burnFire` for a man alight with ordinary fire, `burnWP` for a man burning with white phosphorus (needs a "white phosphorus"
  flag set from the existing burn source; implementer to confirm it exists), `burnDown` for burnt-and-down, `burnLast` at death.
- **Scream or word:** a burning man is a scream nearly all the time. About **1 take in 5** is words instead of a scream, never two
  words in a row, and **at least 6 s** between a man's lines. Burnt and down, sobs stay the main sound; a `burnDown` line about
  **1 sob in 4**, at least 10 s apart. `burnLast` replaces his death take **about 1 time in 2**.
- **Caps:** words use the same **nearest 3** rule as the screams (`BURN_VOICE_CAP`). A man only speaks if he holds one of the
  three slots, and his slot is held until the line ends, like a take. No fourth voice ever. The radio net's own spacing
  (`RADIO_MIN_GAP`) applies to the radio-call lines (9, 10, 18, 29 to 32, 34), which are the only ones sent on the net.
- **Not repeated:** never the line he said last; the same sentence not again within the existing `SAME_*_TEXT_GAP` windows.
- **Unchanged:** squadmates' normal lines about him ("man down", "medic", "he's burning", grief, revenge) are not touched. A
  burnt man still says none of his own normal lines (reloads, callouts, snide remarks).
- **Co-op:** the speaker's screen picks the line; other screens hear the same clip through the existing remote-chatter path.
  Nothing new on the wire beyond the line id the chatter system already sends. `?burnaudio=0` turns all of this off.

## For the owner to decide

1. Are the lines disturbing enough, or too much? Cut or rewrite any (the wording is final only after your OK).
2. Both soldier voices for every line (72 clips), or fewer lines?
3. Keep #6 ("Somebody shoot me!") and #32 ("Log me as lost")?
