"""A listening file of the new exchanges ("talking to each other 2", 2026-12-04), as a player hears them: the real game clips,
call then answer then reply, each answer starting when the game would start it (its call's airtime, rules.ts `airtime`, plus
0.1 s, or after the call's clip if that runs longer), a pause between exchanges. Writes `sampler.mp3` and `index.md` (start
times and words) to tools/out/chatter-talk-2/sampler/.

    /opt/wyoming-whisper/bin/python tools/voice/talk2-sampler.py
"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
CLIPS = os.path.join(ROOT, 'public', 'audio', 'chatter')
LINES = os.path.join(ROOT, 'src', 'enemies', 'outpost', 'chatter', 'lines.json')
OUT = os.path.join(ROOT, 'tools', 'out', 'chatter-talk-2', 'sampler')
SR = 24000
NEW_CONCEPTS = {'checkIn', 'checkInReply', 'pressure', 'pressureReply', 'steady', 'steadyReply', 'waitUp', 'keepUp', 'getBack', 'refuseBack', 'eyesOn',
                'dyingReply', 'dyingLast', 'fixAck', 'backUp', 'spareMag', 'magThanks', 'lostReply', 'playerHitReply', 'welcomeBack',
                'dazedReply', 'surrenderSeen', 'griefAck'}
PERS = {'t2': 'Veteran', 't3': 'Stickler', 't4': 'Rookie', 't5': 'Wiseguy'}

# (title, [(voice, text, slot value or None), ...]): the text is a row's words exactly (a row with {squad} written as it is).
EXCHANGES = [
    ("I'm hit, checked on, answers (hurt)", [('t3', 'Dammit, I am hit!', None), ('t5', 'You good, or do I get your boots?', None), ('t3', 'Through and through. I can work.', None)]),
    ("I'm hit, scared", [('t4', "I'm hit, I'm hit!", None), ('t2', 'Where are you hit? Show me!', None), ('t4', "There's a lot of blood. Is that a lot?", None)]),
    ('Plate held', [('t2', 'Ha. Plates held.', None), ('t4', 'Plate held? Nothing went in?', None), ('t2', 'Plate took the round. Just bruised.', None)]),
    ('An artery', [('t5', "Hit an artery. Clock's running.", None), ('t3', 'Apply direct pressure. As trained.', None), ('t5', "Pressing. Blood's soaking through.", None)]),
    ('Gut shot', [('t4', 'Oh god, oh god...', None), ('t2', "Don't push them back in. Just hold.", None), ('t4', 'Why is blood so warm?', None)]),
    ('Panic, steadied by the man beside him', [('t4', 'Oh God, oh God, oh God!', None), ('t2', 'Breathe out, then squeeze. Like the range.', None), ('t4', "Okay. Okay. Just don't leave.", None)]),
    ('Fear, steadied', [('t3', 'Rounds are hitting him. He does not care.', None), ('t5', 'Breathe. Bad day. Not your last.', None), ('t3', 'Acknowledged. Composure resumed.', None)]),
    ('A rout: two scared men', [('t5', "I'm out! I'm out!", None), ('t3', 'Wait. Is this a withdrawal or a rout?', None), ('t5', 'Then keep up!', None)]),
    ('A runner told to get back', [('t4', 'Run! Just run!', None), ('t2', "Running's how you die. Back.", None), ('t4', "I'm sorry! I'm sorry!", None)]),
    ('Contact, a man who sees him too', [('t3', 'Contact front. One tango, armed.', None), ('t2', 'Seen. Firing.', None)]),
    ('Contact, scared', [('t4', 'There! There!', None), ('t5', "Got eyes! He's moving!", None)]),
    ('A dying man and the man beside him', [('t4', "Don't leave me!", None), ('t2', "I've got you. I'm here.", None), ('t4', 'I want to go home.', None)]),
    ('A dying man, steady', [('t3', 'I am done. Take my mags.', None), ('t5', "Hey. No jokes now. I'm here.", None), ('t3', 'Put me in the log.', None)]),
    ("Command's fix, the radioman's callsign", [('t2', 'Command: thermal fix. Grid to follow.', None), ('t4', '{squad} copies. Moving.', 'Bravo')]),
    ('Reload, covered, back up', [('t5', 'Reloading. Cover.', None), ('t3', 'Covering.', None), ('t5', 'Miss me?', None)]),
    ('Dry, a magazine thrown', [('t2', 'Anyone have a spare mag?', None), ('t4', 'Here! Take this one!', None), ('t2', 'Good man.', None)]),
    ('Lost him', [('t3', 'Lost visual on the tango.', None), ('t2', 'He comes back. They always come back.', None)]),
    ('Hit the player', [('t4', 'I hit it! I hit it!', None), ('t3', 'Hit noted. Continue.', None)]),
    ('Dazed, then back', [('t5', 'Which way is up? Which way—', None), ('t2', "Rung bell. You'll live. Up.", None), ('t5', "Okay. Okay, I'm back.", None), ('t3', 'Noted. Resume your sector.', None)]),
    ('A man gives up', [('t4', "Don't shoot!", None), ('t3', 'That is not a sanctioned option.', None)]),
    ('Man down, answered, acknowledged', [('t5', 'We have a casualty.', None), ('t2', 'Eyes up. Eyes on the fight.', None), ('t5', 'He was right there.', None)]),
    ('The same check in the other voices', [('t5', 'Took one. I am fine.', None), ('t3', 'Report your condition.', None), ('t5', 'Ask me after.', None),
                                            ('t2', 'Hit. Still in the fight.', None), ('t4', 'Oh no. Are you bleeding? Are you?', None), ('t2', 'Had worse. Eyes front.', None)]),
]
# The last group is two exchanges: split it where the speaker of the call comes round again.
SPLIT_AFTER = {('The same check in the other voices', 2)}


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
    index = ['# Talking to each other 2: a listening file', '', 'The real game clips (`public/audio/chatter/`), call, answer and reply, each answer starting where the game',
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
            new = r['id'].split('.')[2] in NEW_CONCEPTS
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
