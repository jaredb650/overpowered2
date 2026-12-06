#!/usr/bin/env python3
"""The bone spear execution's three new sounds, two takes each, from ElevenLabs Sound Generation.

  python3 -I tools/audio/bone-spear-sfx.py <out dir>           # generate the raw candidates (asks the service: costs credits)
  python3 -I tools/audio/bone-spear-sfx.py <out dir> --encode  # raw takes -> public/audio/sfx/exec/*.mp3

The key is read from ~/.config/op2/elevenlabs.key when a request is made and is never printed, logged or written anywhere.
Encoding: mono, 44.1 kHz, 160 kbit/s, the whole take from its first sample (the start of a sound is never trimmed); only
silence after the sound has died away is cut, with a 30 ms fade. The catalog levels a pack by measured loudness at load
(audio/catalog.ts `execPack`), so nothing is normalised here.
"""
import json, os, subprocess, sys, urllib.request

SOUNDS = {
    'exec_chop_break': (0.8, [
        "Close-up foley: one heavy karate chop landing on a man's upper arm, a deep meaty thud of a hand hitting muscle with a thick dull bone breaking inside the flesh. Single hit, dry, no reverb, no voice, no music.",
        "Close-up foley: a single brutal blunt strike into a thick limb, low heavy body thud with a muffled bone crack inside it, like a baseball bat into a side of beef. Dry, no reverb, no voice.",
        "The sound starts instantly: a hard heavy slap-thud of a hand chopping into a meaty arm with a loud thick bone snap in the same instant. One hit only, very close microphone, dry studio, no reverb, no voice.",
        "The sound starts instantly: a loud punchy body blow and a tree-branch crack of a big bone breaking inside flesh at the same moment. One impact, close microphone, dry, no reverb, no voice, no music.",
        "Instant onset: a fist-sized hammer blow into raw meat on a table with a sharp wooden crack of bone. One single loud impact, close, dry, no room, no voice.",
    ]),
    'exec_elbow_snap': (0.9, [
        "Close-up foley: an elbow joint snapped backwards, one sharp loud wet crack of bone and cartilage followed by a short tearing of flesh and gristle. Dry, no reverb, no voice, no music.",
        "Close-up foley: a joint violently hyperextended and broken, a hard celery-stalk snap layered with a wet gristly crunch and a brief squelch. Single event, dry, no reverb, no voice.",
        "The sound starts instantly: one loud sharp wet snap of a joint breaking backwards, bone cracking and gristle tearing, then a short wet squelch. One event, very close microphone, dry, no reverb, no voice.",
        "Instant onset: a thick bundle of celery and a chicken carcass twisted and snapped in one violent crack, wet and crunchy, ending in a short tear. Close microphone, dry, no reverb, no voice, no music.",
        "The sound starts instantly: a loud double crack of bone snapping, crunchy and wet, with torn cartilage. One event under half a second, close, dry, no room, no voice.",
    ]),
    'exec_skull_through': (1.2, [
        "Close-up foley: something hard punched straight through a human skull, a heavy hollow bone crunch like a melon being smashed, then thick wet squelching gore. Single event, dry, no reverb, no voice, no music.",
        "Close-up foley: a blunt stake rammed through a head, a deep cracking crunch of thick bone giving way with a wet sucking squelch and a splatter at the end. Single event, dry, no reverb, no voice.",
        "The sound starts instantly: a watermelon and a coconut smashed through in one heavy blow, a loud hollow crunch then thick wet squelching pulp. One event, very close microphone, dry, no reverb, no voice.",
        "Instant onset: a heavy wet punch straight through something hollow and bony, a loud crunch with a deep thump, then slimy squelching and dripping gore. One event, close, dry, no room, no voice, no music.",
        "The sound starts instantly: a loud crunching impact breaking thick bone with a heavy low thud, immediately followed by wet sloppy squelch and splatter. Close microphone, dry, no reverb, no voice.",
    ]),
}

# Which raw candidates (numbered from 1, in the order above) became the pack's take 1 and take 2: chosen by measuring each
# (the sound must start at once, carry both a low thud and a crack, and be over inside a second).
PICK = {'exec_chop_break': (2, 4), 'exec_elbow_snap': (5, 2), 'exec_skull_through': (4, 3)}
# A candidate cut short at its end (seconds kept from its first sample): chop candidate 4 has a second blow 0.3 s in.
END = {('exec_chop_break', 4): 0.26}


def generate(out):
    key = open(os.path.expanduser('~/.config/op2/elevenlabs.key')).read().strip()
    for name, (seconds, prompts) in SOUNDS.items():
        for i, text in enumerate(prompts, 1):
            path = os.path.join(out, f'{name}_{i}.raw.mp3')
            if os.path.exists(path):
                continue
            req = urllib.request.Request(
                'https://api.elevenlabs.io/v1/sound-generation',
                data=json.dumps({'text': text, 'duration_seconds': seconds, 'prompt_influence': 0.55}).encode(),
                headers={'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'},
            )
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    data = r.read()
            except Exception as e:  # never echo the request: it carries the key
                print(f'{name}_{i}: failed ({type(e).__name__}: {getattr(e, "code", "")})')
                continue
            open(path, 'wb').write(data)
            print(f'{name}_{i}: {len(data)} bytes')


def encode(out):
    dest = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'audio', 'sfx', 'exec')
    for name in SOUNDS:
        for i, cand in enumerate(PICK[name], 1):
            src = os.path.join(out, f'{name}_{cand}.raw.mp3')
            if not os.path.exists(src):
                print(f'{name}_{i}: no raw take')
                continue
            # The start is kept as it is. Trailing silence only: reverse, strip the (now leading) silence, reverse back.
            af = 'areverse,silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.03,afade=t=in:d=0.03,areverse'
            end = END.get((name, cand))
            if end:
                af = f'atrim=end={end},afade=t=out:st={end - 0.04}:d=0.04'
            dst = os.path.join(dest, f'{name}_{i}.mp3')
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-ac', '1', '-ar', '44100', '-af', af, '-b:a', '160k', dst], check=True)
            print(f'{name}_{i}: {os.path.getsize(dst)} bytes -> {os.path.relpath(dst)}')


if __name__ == '__main__':
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    (encode if '--encode' in sys.argv else generate)(out)
