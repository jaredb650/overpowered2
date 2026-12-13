# Landing sounds

`?landingSound=0` restores the previous mix. On a wet body landing within 18 m, the existing slosh follows the body's weight. It sounds softer on dirt and brighter on metal. The floor still speaks first, with the wet layer 30 ms later. The occasional drag accent now lasts 320 ms of sample time. The moving sound comes from the same three positional scrape slots as before.

A wet skid reaches its initial level sooner. As the body slows, the scrape drops in pitch according to the speed it has lost. The last drop uses the existing 80 ms hold. Dry bodies and machines keep their old response. The controller adds no starts, random draws, timers or surface probes.

## Listening check

The local [comparison](../../../tools/out/gore3-next-1213/sound/landings.m4a) opens with a dry landing. Compare the old wet landing at 1.98 s with the new one at 3.73 s. The quieter pair at 5.48 and 7.23 s leaves out the floor thud so the changing skid is easier to hear.

Two Troopers fell in the Test Range with Web Audio running and drawing disabled. The clip replays [53 motion samples](../../../tools/out/gore3-next-1213/sound/landings.json) from the second fall through the game's mixer with a single concrete contact, fixed takes, no pitch jitter, and music and ambience muted. Both wet passes used four starts. The final pitch target fell from 0.83× to 0.62×. Over 1.1 seconds the isolated detail gained 2.0 dB RMS. Both complete wet landings measured −22.1 dBFS RMS. No voices were stolen or dropped during this comparison.

All 85 checks passed in the audio, bank, mixer and dev flag suites.
