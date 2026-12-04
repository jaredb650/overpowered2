"""A listening file of the new lines (fire, thermite, the sword's arc, grief by how a man died, grenades sent back, grenade
etiquette, the briefings; 2026-12-04, rows 2819 on), as a player hears them: the real game clips, call then answer then reply, each
answer starting when the game would start it. Writes `sampler.mp3` and `index.md` to tools/out/chatter-fire/sampler/.

    /opt/wyoming-whisper/bin/python tools/voice/fire-sampler.py
"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CLIPS = os.path.join(ROOT, 'public', 'audio', 'chatter')
LINES = os.path.join(ROOT, 'src', 'enemies', 'outpost', 'chatter', 'lines.json')
OUT = os.path.join(ROOT, 'tools', 'out', 'chatter-fire', 'sampler')
SR = 24000
FIRST_NEW = 2819
PERS = {'t2': 'Veteran', 't3': 'Stickler', 't4': 'Rookie', 't5': 'Wiseguy'}

EXCHANGES = [
    ('The flamethrower, first seen (Rookie, Veteran, Stickler)', [('t4', "He's got fire! Oh God, he's got fire!", None), ('t2', "Don't let him close. Not once. Hear me?", None), ('t3', 'Burns are not survivable. Maintain distance.', None)]),
    ('Thermite: the correction', [('t2', "Correction! White flame! That's thermite!", None), ('t4', 'Does water stop that? Does anything?', None), ('t3', 'Thermite burns until finished. Not before.', None)]),
    ('A man catches fire', [('t5', "He's burning! He's burning, oh God!", None), ('t2', 'Look away. Shoot the man with the hose.', None)]),
    ('A man catches fire, thermite on him', [('t4', "The fire's going through him! Through him!", None), ('t3', "Don't. You can't put thermite out.", None)]),
    ('"Kill him now!" (Veteran leader, Rookie)', [('t2', 'End him now. Fire needs reach. Take that away.', None), ('t4', "I don't want to die like that! Please!", None), ('t2', 'Burn or hang. Your choice. Move!', None), ('t4', 'Going! Oh God, going!', None)]),
    ('"Kill him now!" with thermite (Stickler leader, Wiseguy)', [('t3', 'Thermite! Kill him before he melts us!', None), ('t5', 'You first. Rank has privileges.', None), ('t3', 'Refusal is noted. So is desertion. Move.', None), ('t5', 'Going. Put that on my headstone.', None)]),
    ('Begging not to go near him', [('t4', "I don't want to burn! Please!", None), ('t2', 'Go. Or we all burn. Go.', None), ('t4', "Going! Don't let me burn!", None)]),
    ('The sword, before it kills: amused', [('t3', 'Is that a sword? Does he know we have guns?', None), ('t4', 'Do we just shoot him? Is that fair?', None), ('t5', "He's an idiot. Shoot the idiot.", None)]),
    ('The sword, after two kills: afraid', [('t4', "Okay. The sword isn't funny anymore.", None), ('t2', 'Range is your friend. Keep range.', None)]),
    ('A second man cut down by the blade', [('t5', 'What is he, a fucking ninja?!', None), ('t2', 'Ninja or not, he bleeds. Shoot!', None)]),
    ('A man burned to death', [('t4', "He was screaming, and then he wasn't.", None), ('t3', 'Kill the man with the fire. Kill him.', None)]),
    ('His grenade kicked back', [('t3', 'What the hell! He kicked my grenade!', None), ('t4', 'Can he do that? Is that allowed?', None)]),
    ('His grenade sliced', [('t2', 'He sliced my grenade! Cut in two!', None), ('t5', 'He cut a grenade. With a sword.', None)]),
    ("A friend's flash at his feet", [('t5', 'Flash! You threw a flash at my feet!', None), ('t4', "Sorry! I'm sorry! My hand slipped!", None), ('t5', "Sorry doesn't fix my eyes!", None)]),
    ('A frag kills a friend: the apology', [('t2', 'You blew up our own man!', None), ('t3', "My error. I'll file the report myself.", None), ('t2', 'Do that again and I shoot you.', None)]),
    ('Briefing: avenging the last wave', [('t3', "In. This one's for the last wave.", None), ('t4', "Avenge them? We can't even see him.", None), ('t2', 'Revenge after. Shoot first.', None)]),
    ('Briefing, the Office: they keep sending us', [('t5', "Next shift's in. They keep sending us.", None), ('t4', 'Why us? Why one at a time?', None), ('t3', 'Because the form says so.', None)]),
    ('Briefing: late rounds', [('t2', "Inbound. Whoever's left. That's us.", None), ('t4', 'Can we wait for daylight? Please?', None), ('t2', 'Few. Enough. Move.', None)]),
]
SPLIT_AFTER = set()


def airtime(text):
    return 0.9 + 0.06 * len(text)


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


def main():
    rows = json.load(open(LINES))
    by_text = {}
    for r in rows:
        if r['faction'] == 'garrison':
            by_text.setdefault(r['text'], []).append(r)
    os.makedirs(OUT, exist_ok=True)
    track = []
    t = 0.5
    index = ['# Fire, the sword, grenades, briefings: a listening file', '', 'The real game clips (`public/audio/chatter/`), call, answer and reply, each answer starting where the game',
             'starts it (the call\'s airtime + 0.1 s, or the end of its clip if longer). `sampler.mp3`, mono 24 kHz.', '']
    missing = []
    for title, lines in EXCHANGES:
        index.append(f'## {title}')
        index.append('')
        prev_end = None
        for i, (voice, text, slot) in enumerate(lines):
            cands = [r for r in by_text.get(text, []) if r['personality'] is None or PERS.get(voice, '').lower() == r['personality']]
            if not cands:
                missing.append(f'no row: {text}')
                continue
            r = cands[0]
            key = r['id'] + (f'~{slot}' if slot else '')
            path = os.path.join(CLIPS, f'{key}.{voice}.mp3')
            if not os.path.exists(path):
                missing.append(f'no clip: {key}.{voice}')
                continue
            x = load(path)
            words = r['text'].replace('{squad}', slot) if slot else r['text']
            if prev_end is not None:
                start = max(prev_end[0] + airtime(prev_end[1]) + 0.1, prev_end[2] + 0.15)
            else:
                start = t
            track.append((start, x))
            new = rows.index(r) >= FIRST_NEW
            index.append(f'- `{int(start // 60)}:{start % 60:05.2f}` {voice} {PERS[voice]}: "{words}"{"" if new else " (existing line)"}')
            end = start + len(x) / SR
            prev_end = (start, words, end)
            t = end
            if (title, i) in SPLIT_AFTER:
                index.append('')
                prev_end = None
                t = end + 1.6
        index.append('')
        t += 1.6
    n = int((t + 0.5) * SR)
    mix = np.zeros(n, dtype=np.float32)
    for start, x in track:
        a = int(start * SR)
        mix[a:a + len(x)] += x[: max(0, n - a)]
    mix = np.clip(mix, -1, 1)
    wav = os.path.join(OUT, 'sampler.wav')
    import wave
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '96k', os.path.join(OUT, 'sampler.mp3')], check=True)
    os.remove(wav)
    index.insert(5, f'Length {int(t // 60)}:{t % 60:04.1f}, {len(track)} clips.')
    index.insert(6, '')
    if missing:
        index += ['## Missing', ''] + [f'- {m}' for m in missing]
    open(os.path.join(OUT, 'index.md'), 'w').write('\n'.join(index) + '\n')
    print(f'{len(track)} clips, {t:.1f} s; missing {len(missing)}')
    for m in missing:
        print(' ', m)
    return 0


if __name__ == '__main__':
    sys.exit(main())
