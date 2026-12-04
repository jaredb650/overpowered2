#!/usr/bin/env python3
"""Endless Humans Overtime's trooper rows (the approved script, docs/proposals/overtime-script.md, section 4, plus the troopers'
net lines of sections 1 and 2), as chatter rows.

    python3 tools/voice/overtime-rows.py              write the staging file tools/voice/overtime-rows.json (touches nothing else)
    python3 tools/voice/overtime-rows.py --append     append them to the end of src/enemies/outpost/chatter/lines.json, once

`lines.json` is append-only (co-op sends row indexes): `--append` refuses if any of these ids is already there, and never touches
an existing row. Run it only after the rows of the jobs before it (chatter-fire) are in.

Personalities: V veteran (t2), S stickler (t3), R rookie (t4), W wiseguy (t5); `None` is shared (all four voices). The General's own
lines carry `"voice": "gwhit"`: said by Theatre Command on the net (not by a trooper), voiced only in Whitcombe's voice by
tools/voice/overtime-lines.py --rows (the chatter generator skips them). A conversation's turns are tied together by a `take` flag
in `criteria` (`otTake1`, `otNet1`...) that the caller passes for the whole exchange; where an opener is picked freely, it names its
answer's flag in `follow` (`otAsk3`) and only the answer requires it (overtime/netTalk.ts asks for the answer with that flag).
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
LINES = os.path.join(REPO, 'src', 'enemies', 'outpost', 'chatter', 'lines.json')
STAGING = os.path.join(HERE, 'overtime-rows.json')
P = {'V': 'veteran', 'S': 'stickler', 'R': 'rookie', 'W': 'wiseguy', None: None}
TAG = {'V': 'vet', 'S': 'stick', 'R': 'rook', 'W': 'wise', None: 'any'}
ALL_TIERS = ['high', 'medium', 'low', 'desperate']
STEADY = ['high', 'medium']
SHAKEN = ['medium', 'low', 'desperate']
BROKEN = ['low', 'desperate']
GENERAL = 'calm, cold, precise senior general on a field radio; never raises his voice'
HUSHED_RADIO = 'quiet, shaken, speaking low into his radio'

rows = []


VOICE = {'V': 'gravelly veteran, dry and steady', 'S': 'precise and clipped, by the book', 'R': 'young and nervous',
         'W': 'flat, dry, sarcastic', None: 'a steady soldier'}
MOOD = {'hushed': 'quiet and low', 'afraid': 'uneasy, asking', 'urgent': 'urgent, under fire', 'panic': 'panicked, shouting',
        'calm': '', 'grief': 'shaken'}


def default_direction(who, emotion, radio, joke):
    """Every row gets a delivery note (the chatter notes' rule): the personality's voice, the mood, and the radio."""
    base = 'flat, dry, quietly serious' if who == 'W' and joke is False else VOICE[who]
    parts = [base] + ([MOOD[emotion]] if MOOD.get(emotion) else []) + (['into his radio'] if radio else [])
    return ', '.join(parts)


def row(concept, who, text, *, crit=None, tiers=None, priority='idle', cooldown=60, radio=False, emotion='calm', channel='shout',
        direction=None, interruptible=True, once=None, joke=None, values=None, tag=None, follow=None):
    """One row. `who` is a personality letter, None for shared, or 'G' for the General."""
    general = who == 'G'
    t = tag or ('gen' if general else TAG[who])
    n = 1 + sum(1 for r in rows if r['concept'] == concept and r['_tag'] == t)
    r = {
        'id': f'ch.garrison.{concept}.{t}.{n}', 'faction': 'garrison', 'concept': concept, 'criteria': dict(crit or {}), 'unit': None,
        'personality': None if general else P[who], 'morale_tier': ['high'] if general else list(tiers or ALL_TIERS), 'text': text, 'priority': priority,
        'cooldown': cooldown, 'radio': radio or general, 'interruptible': interruptible, 'emotion': emotion,
        'channel': 'radio' if (radio or general) else channel, 'direction': direction or (GENERAL if general else None), '_tag': t,
    }
    if general: r['voice'] = 'gwhit'
    if once: r['once'] = once
    if follow: r['follow'] = follow
    if joke is not None: r['joke'] = joke
    if values: r['values'] = values
    if r['direction'] is None: r['direction'] = default_direction(who, r['emotion'], r['radio'], joke)
    rows.append(r)


# {squad} is rendered for the eight callsigns of slots.json.

# --- 1.3 The troopers on the net while the General speaks the handover: quiet and shaken. One line from one man, maybe one answer.
for who, text in (('V', "That's Theatre. That's the General himself."), ('S', "That's Theatre's channel. Everyone straighten up. He logs this net."),
                  ('R', 'Who is that? Why has everyone gone quiet?'), ('W', '...Right. No more jokes on the net. I mean it.')):
    row('otHandover', who, text, radio=True, emotion='hushed', direction=HUSHED_RADIO, once='match', joke=False)
row('otHandoverHush', None, "Quiet. He's listening.", radio=True, emotion='hushed', direction='a whisper into the radio', once='match')

# --- 2. Each authorisation's order on the net, and the troop's answer (the troop's own man; the Weapons Team's loader and the Linked
# Pair's second man answer after). Criteria: the troop.
AUTH = [
    ('moraleOfficer', "Morale, keep them in their positions. That is your only job.", ["Yes, sir. They'll hold, sir."]),
    ('optic', 'Optic, call his position every time it changes.', ['Yes, sir. Every time, sir.']),
    ('airLiaison', 'Liaison, you have the guns. Fire on a good mark only.', ['Understood, sir. Good marks only.']),
    ('flameTrooper', 'Flame section, clear the rooms ahead of the squads. Nobody goes in before you.', ['Understood, sir. Nobody before me.']),
    ('weaponsTeam', 'Weapons team, set up covering the yard. Hold it.', ['Yes, sir.', "Level it properly. He's listening."]),
    ('linkedPair', 'Pair, you are cleared.', ['Yes—', '—sir.']),
]
for troop, order, answers in AUTH:
    row('otAuthOrder', 'G', order, crit={troop: True}, priority='tactical', once='match', tag=f'gen.{troop}')
    for i, a in enumerate(answers):
        quiet = troop == 'weaponsTeam' and i == 1
        row('otAuthReply' if i == 0 else 'otAuthReply2', None, a, crit={troop: True}, radio=True, priority='tactical', once='match',
            emotion='hushed' if quiet else 'calm', tag=troop,
            direction='quietly, to his partner, into the radio' if quiet else 'crisp, respectful, into his radio')

# --- 4a. Round 11's briefing: a report, the Rookie's question, an answer, one more thing. One conversation per run.
TAKES = [
    ('V', "Commander's dead. Theatre has us now.", 'Is that better?', ('V', 'For them.')),
    ('S', 'We report to Theatre now. Full drills. Clean comms.', "We've never done full drills.", ('S', 'We do now.')),
    ('W', "Theatre's running it now.", "What's he like?", ('W', 'Nobody who complained about him is still here.')),
    ('V', "Contract's fulfilled, they said.", 'Then why are we still here?', ('V', "Because the General isn't done.")),
]
for i, (who, opener, ask, (aw, answer)) in enumerate(TAKES, 1):
    take = {'overtime': True, f'otTake{i}': True}
    row('otBrief', who, opener, crit=take, radio=True, once='match', priority='tactical', joke=False)
    row('otBriefAsk', 'R', ask, crit=take, radio=True, once='match', emotion='afraid')
    row('otBriefAnswer', aw, answer, crit=take, radio=True, once='match', joke=False)
for text in ("The traps are gone. It's just us now.", "Proper officers on every squad.", "Full ammunition, for once. Nobody's asking why."):
    row('otBriefMore', None, text, crit={'overtime': True}, radio=True, once='match')

# --- 4b. Theatre on the net: mid-round, rare, at most one exchange a round. Squad lines by personality; his the same for all.
NET_ASK = [
    ('S', "Theatre, {squad}. Confirm 'by air'?", 'Confirmed. By air.'),
    ('V', '{squad} requests extraction.', 'Denied. Hold your position.'),
    ('R', 'Theatre, who relieves us?', 'Nobody, {squad}. Hold.'),
    ('W', 'Theatre, {squad} is running low.', 'Resupply in two minutes. Make it last.'),
]
for i, (who, ask, reply) in enumerate(NET_ASK, 1):
    take = {f'otNet{i}': True}
    row('otNetAsk', who, ask, crit=take, radio=True, priority='tactical', cooldown=240, joke=False, emotion='afraid' if who == 'R' else 'calm')
    row('otNetReply', 'G', reply, crit=take, priority='tactical', cooldown=240)
NET_CALL = [
    ("{squad}, report strength.", ('V', "Four, sir. ...Three. Three, sir."), 'Understood. Continue.'),
    ("{squad}, you're bunched up. Spread out.", ('S', 'Spreading, sir.'), None),
    ("{squad}, your radio discipline is poor. Fix it.", ('W', '...Yes, sir.'), None),
    ('All callsigns, Theatre. No shouting at the target. Report, then act.', None, None),
]
for i, (call, answer, close) in enumerate(NET_CALL, 5):
    take = {f'otNet{i}': True}
    row('otNetCall', 'G', call, crit=take, priority='tactical', cooldown=240)
    if answer:
        row('otNetAnswer', answer[0], answer[1], crit=take, radio=True, priority='tactical', cooldown=240, joke=False,
            emotion='hushed', direction='quiet, shaken, into the radio' if answer[0] == 'V' else None)
    if close: row('otNetClose', 'G', close, crit=take, priority='tactical', cooldown=240)

# --- 4c. His orders mid-fight, one per drill that exists today (the Commander's `orders.ts` drills), and the squad's answer.
ORDERS = [
    ('flank', "{squad}, he's watching the front. Go round. Quietly."),
    ('frag', "{squad}, he's behind hard cover. Grenades, then move."),
    ('flash', '{squad}, flash the room. Then enter. Not before.'),
    ('cutOff', '{squad}, take the exit behind him. He leaves through you or not at all.'),
    ('rush', "{squad}, he's committed elsewhere. Close the distance now."),
    ('baseOfFire', '{squad}, keep his head down. The next squad moves while you fire.'),
]
for drill, text in ORDERS:
    row('otOrder', 'G', text, crit={drill: True}, priority='tactical', cooldown=20, tag=f'gen.{drill}')
for text in ('Yes, sir.', 'Moving, sir.', 'On it, sir.'):
    row('otOrderAck', None, text, radio=True, priority='tactical', cooldown=10, direction='crisp, prompt, into his radio')

# --- 4d. A different fear: when the General has spoken on the net this round. Quiet moments and between drills.
FEAR = [
    ('V', 'The Commander shouted. This one writes things down. I\'d rather the shouting.'),
    ('V', "Quiet. He's on the net."),
    ('S', 'He reads every after-action report. Every one. Mine included.'),
    ('S', "Keep it clean. Short reports. He doesn't repeat himself, and he won't ask twice."),
    ('R', 'He said our callsign. How does he know our callsign?'),
    ('W', 'No jokes while he\'s on. The last bloke who joked got transferred. Nobody knows where.'),
    ('W', 'Under the Commander we just died. Under this one we die on schedule.'),
]
for who, text in FEAR:
    row('otFear', who, text, crit={'theatreHeard': True}, cooldown=90, emotion='hushed', direction='low, uneasy' if who != 'W' else 'low, dry, uneasy',
        joke=False if who == 'W' else None)
row('otFear', 'R', 'Is he watching us? Right now?', crit={'theatreHeard': True}, cooldown=90, emotion='afraid', follow='otFearAsk')
row('otFearAnswer', 'V', 'Assume yes.', crit={'otFearAsk': True}, cooldown=90, emotion='hushed')

# --- 4e. "They keep sending us": briefings and quiet moments, from round 13. Three a personality, plus two answers.
SEND = [
    ('V', "They keep sending us. We keep going. Nobody's asked if that's the same thing.", None),
    ('V', "I was in round one. I've been in every round since. I'm the reserve now.", None),
    ('V', 'Same yard. New boots. Same yard.', None),
    ('S', "Our deployment is extended indefinitely. Indefinitely is not a date. I've raised it.", None),
    ('S', 'Fourth intake form this shift. It asks for next of kin on the first page now.', None),
    ('S', "Per Theatre, we are the response. Per me, we are the response's response.", None),
    ('R', 'How many are left at the depot?', ('V', "Us. We're what's left at the depot.")),
    ('R', 'Is there a last round? Somebody must know which one\'s the last round.', ('V', "There is. It's ours.")),
    ('R', 'Did anyone come back from the last lot? Anyone at all?', None),
    ('W', 'Overtime. Time and a half of this.', None),
    ('W', "They've started printing our names in pencil.", None),
    ('W', "Good news. The queue to see him has a fast lane now. It's a helicopter.", None),
]
for i, (who, text, answer) in enumerate(SEND, 1):
    row('otSending', who, text, crit={'overtimeLate': True}, cooldown=120, emotion='afraid' if who == 'R' else 'calm',
        follow=f'otSend{i}' if answer else None)
    if answer: row('otSendingAnswer', answer[0], answer[1], crit={f'otSend{i}': True}, cooldown=120, joke=False)

# --- 4f to 4l. Each troop: rumour (in the briefing), near him (his fact on), and how he went. Criteria: the troop, and the moment.
TROOPS = {
    'moraleOfficer': {
        'rumour': [('V', "They've attached an officer with a megaphone."), ('S', 'A Morale Officer is attached. We will be read regulations at volume.'),
                   ('R', 'What does a morale officer do?', ('V', 'Talks. Until you stop running.')), ('W', "A man to tell me I'm fine, loudly. At last.")],
        'near': [('V', 'Someone take the megaphone off him. Gently. Or not.'), ('S', "He's citing the wrong section. I'm not telling him."),
                 ('R', "I want to run. I can't. Why can't I run?"), ('W', "Every time he says 'hold', my legs hold. I hate it.")],
        'dead': [('V', "Officer's down. ...Officer's down. Go. Go!"), ('S', 'Morale Officer deceased. Regulations suspended. Run.'),
                 ('R', 'Is he—? Oh, thank God. Run!'), ('W', "Megaphone's quiet. Every man for himself. Me first.")],
        'captured': [('V', "They've taken the Morale Officer.", ('W', 'Good. Let them listen to him.'))],
    },
    'optic': {
        'rumour': [('V', "We've got an eye this round. Do what the eye says."), ('S', 'An Optic is issued. Position reports will come from the eye, not from guessing.'),
                   ('R', 'Can it really see through walls?', ('S', 'One wall. Stand behind two.')), ('W', 'Great. Now someone can describe him killing us. Live.')],
        'near': [('V', 'Ask the eye.'), ('S', "Eye says left. I'm logging it as left."), ('R', "The eye says he's looking at me. Is he looking at me?"),
                 ('W', "The eye's commentating again. I preferred not knowing.")],
        'dead': [('V', "The eye's gone quiet. Back to guessing."), ('S', 'Optic down. Position reports suspended. Revert to looking.'),
                 ('R', 'Where is he? Someone ask the— oh.'), ('W', 'Lost the eye. Back to the old way. Dying surprised.')],
    },
    'flameTrooper': {
        'rumour': [('V', "Flame section's with us. Don't stand behind him."), ('S', 'Flame section attached. Safe distance is six metres. I am doing ten.'),
                   ('R', 'Are the tanks on his back full?', ('V', 'Both of them.')), ('W', "We've got a flamer. Smells like progress.")],
        'near': [('V', "Not behind him. I won't say it twice."), ('S', 'You are inside six metres of his tanks. Move.'),
                 ('R', 'If they hit his tanks, what happens to us?', ('V', 'Same as him.')), ('W', 'Nothing says safety like a man wearing two bombs.')],
        'burst': [('V', 'Told him. Told all of them.'), ('S', 'Tank rupture. I filed a concern about exactly this.'),
                  ('R', "He was right there. He was right— there's nothing there.", 'quiet, shaking'), ('W', "And that's why you walk in front of him.")],
        'dead': [('V', "Flamer's down. Tanks held."), ('S', 'Flame section down. Fuel secure. Nobody touch it.')],
    },
    'weaponsTeam': {
        'rumour': [('V', "Heavy gun's coming in. Two lads carrying it."), ('S', 'Weapons team attached. Do not cross their lane. The lane is wherever they point.'),
                   ('R', 'Where do they set it up?', ('W', 'Wherever they stop arguing.')), ('W', "Gun team's here. They've been married longer than my parents.")],
        'gunUp': [('V', "Gun's up. Stay out of its lane."), ('S', 'Gun is set. Lane is live. Do not walk in front of it. Again.'),
                  ('R', 'How do I know where the lane is?', ('V', "You'll know.")), ('W', "Gun's set. Took them four seconds and a divorce.")],
        'playerHasGun': [('V', "He's got our gun."), ('S', 'Our heavy gun is in hostile hands. That is a reportable loss.'),
                         ('R', 'Why has he got our gun? Why is it pointing at us?'), ('W', "Well. It's his lane now.")],
        'dead': [('V', "Gun crew's down."), ('S', 'Crew deceased. Weapon unattended. Somebody sign it out.'),
                 ('R', 'Do we take the gun? Can we just take it?', ('V', 'It weighs more than you.')), ('W', 'Heavy gun. Free to a good home.')],
    },
    'linkedPair': {
        'rumour': [('V', "We've got the twins this round."), ('S', 'A linked pair is attached. Do not stand between them.'),
                   ('R', 'Are they actually twins?', ('W', 'They are now.')), ('W', 'Twins are back. One of them owes me money. Both of them, then.')],
        'near': [('V', "Don't split the twins. You remember last time."), ('S', "One was hit and both flinched. That's in the manual."),
                 ('R', 'They just said the same thing at the same time. Again.'), ('W', 'Ask one a question, get half an answer from each.')],
        'oneDead': [('V', "He's lost his other half. Get clear of him."), ('S', 'Link severed. Surviving half not to be approached for ten seconds.'),
                    ('R', "What's wrong with him? Why's he running at it?"), ('W', "He's taking it badly. Everybody give him room.")],
        'bothDead': [('V', 'Both twins. Same second.'), ('S', "Both halves at once. There's no form for both."),
                     ('R', 'They went together. Is that better? It feels better.', 'quiet'), ('W', 'Well. Neither of them had to hear about it.')],
    },
    'item9': {
        'rumour': [('V', "We've got the conversion with us."), ('S', "Conversion unit attached. Stay off its route. It won't go round you."),
                   ('R', 'Is that thing on our side?', ('V', "It's on its own side.")), ('W', "Item 9's on loan. Like me. Like all of us.")],
        'near': [('V', "Don't look at it. It remembers faces."), ('S', "Give it room. It doesn't follow the plan. It doesn't read the plan."),
                 ('R', "It said 'excuse me'. It said 'excuse me' to me."), ('W', "I knew him in payroll. He was quicker then. No. He wasn't.")],
        'dead': [('V', "It's down. ...Is it down?"), ('S', 'Item 9 destroyed. Who signs for that? I am not signing for that.'),
                 ('R', "Was there someone in there? There was someone in there.", 'quiet'), ('W', "Somebody ring stores. Tell them he's in several aisles.")],
    },
    'airLiaison': {
        'rumour': [('V', "Observer's with us. Guns are on call."), ('S', 'An Air Liaison is attached. When he says clear the area, clear the area.'),
                   ('R', 'Do the guns know which ones are us?', ('V', "They know where he is. Don't be where he is.")),
                   ('W', 'Artillery on the phone, and one man holding the phone.')],
        'near': [('V', "Mark's on. Get off the yard."), ('S', 'Liaison is calling fire. Fifty metres, everyone. Fifty.'),
                 ('R', 'Is that red light on him or on us?'), ('W', 'Stand by the aerial. They never shell the aerial.')],
        'dead': [('V', "Observer's down. We're blind up there."), ('S', 'Liaison deceased. Fire missions are now approximate.'),
                 ('R', "Who's calling the guns now? Is anyone calling the guns?"), ('W', 'Guns are on guesswork now. Like the rest of us.')],
    },
}
MOMENT = {  # concept, its tiers, emotion, channel
    'rumour': ('otTroopRumour', STEADY + ['low'], 'calm', True),
    'near': ('otTroopNear', ALL_TIERS, 'calm', False),
    'dead': ('otTroopDown', ALL_TIERS, 'urgent', False),
    'captured': ('otTroopTaken', ALL_TIERS, 'calm', True),
    'burst': ('otTroopBurst', ALL_TIERS, 'urgent', False),
    'gunUp': ('otTroopNear', ALL_TIERS, 'calm', False),
    'playerHasGun': ('otTroopTaken', ALL_TIERS, 'urgent', False),
    'oneDead': ('otTroopDown', ALL_TIERS, 'urgent', False),
    'bothDead': ('otTroopDown', ALL_TIERS, 'calm', False),
}
seq = 0
for troop, moments in TROOPS.items():
    for moment, lines in moments.items():
        concept, tiers, emotion, radio = MOMENT[moment]
        for line in lines:
            who, text = line[0], line[1]
            answer = line[2] if len(line) > 2 and isinstance(line[2], tuple) else None
            how = line[2] if len(line) > 2 and isinstance(line[2], str) else None
            # `dead` is a fact Comms sets itself (a line naming a dead man): the troop's death is `troopDead`.
            crit = {troop: True, ('troopDead' if moment == 'dead' else moment): True}
            if answer: seq += 1
            panicky = moment in ('dead', 'oneDead') and troop == 'moraleOfficer'
            row(concept, who, text, crit=crit, tiers=BROKEN if panicky else tiers, radio=radio, cooldown=120, joke=False if who == 'W' and moment in ('dead', 'burst', 'bothDead') else None,
                emotion='panic' if panicky else ('hushed' if how else ('afraid' if who == 'R' else emotion)), direction=how, tag=f'{troop}.{TAG[who]}',
                follow=f'otAsk{seq}' if answer else None)
            if answer:
                row(concept + 'Answer', answer[0], answer[1], crit={f'otAsk{seq}': True}, tiers=ALL_TIERS, radio=radio, cooldown=120,
                    tag=f'{troop}.{TAG[answer[0]]}')
# A trooper speaks to Item 9 (his answer is Item 9's own line, ot.item9-voiced; this is the trooper's half).
row('otItem9Ask', 'S', "Excuse me, sir— er, Item?", crit={'item9': True, 'near': True}, tiers=ALL_TIERS, cooldown=600, emotion='afraid', once='match')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--append', action='store_true')
    a = ap.parse_args()
    out = [{k: v for k, v in r.items() if not k.startswith('_')} for r in rows]
    ids = [r['id'] for r in out]
    assert len(set(ids)) == len(ids), 'duplicate ids'
    for r in out: assert len(r['text']) < 110, r['id']
    json.dump(out, open(STAGING, 'w'), indent=1, ensure_ascii=False)
    open(STAGING, 'a').write('\n')
    general = [r for r in out if r.get('voice') == 'gwhit']
    print(f'{len(out)} rows ({len(general)} the General\'s, {sum(1 for r in out if r["personality"])} personality rows) -> {os.path.relpath(STAGING, REPO)}')
    if not a.append: return
    existing = json.load(open(LINES))
    have = {r['id'] for r in existing}
    clash = [i for i in ids if i in have]
    if clash: sys.exit(f'refusing: {len(clash)} of these rows are already in lines.json (first {clash[0]})')
    first = len(existing)
    with open(LINES) as f: text = f.read()
    # Append-only: the file's existing text stays byte for byte; the new rows go before the closing bracket in the file's own style.
    body = text.rstrip()
    assert body.endswith(']'), 'lines.json does not end with ]'
    new = ',\n'.join('  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in out)
    tail = text[len(body):]  # whatever followed the closing bracket, kept as it was
    with open(LINES, 'w') as f: f.write(body[:-1].rstrip() + ',\n' + new + '\n]' + tail)
    print(f'appended rows {first} to {first + len(out) - 1}')


if __name__ == '__main__':
    main()
