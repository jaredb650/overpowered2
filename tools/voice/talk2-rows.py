"""Squad chatter, "talk to each other" 2 (2026-12-04): the answers a fight is made of, appended to lines.json.

Run once: python3 tools/voice/talk2-rows.py. It appends rows after the last one (lines.json is append-only: co-op sends row
indexes), and refuses to run twice (an id that already exists stops it). The game side is comms.ts CHAIN and
docs/notes/chatter.md, "Talking to each other 2".

Each row: (concept, tag, tiers, personality, criteria, text, emotion, direction, extra)
tiers: A all, P high+medium, S low+desperate, H, M, L, D single tiers (letters combine: "PL" = high, medium, low).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LINES = os.path.join(HERE, '..', '..', 'src', 'enemies', 'outpost', 'chatter', 'lines.json')

TIERS = {'H': ['high'], 'M': ['medium'], 'L': ['low'], 'D': ['desperate']}


def tiers(code):
    if code == 'A':
        return ['high', 'medium', 'low', 'desperate']
    if code == 'P':
        return ['high', 'medium']
    if code == 'S':
        return ['low', 'desperate']
    out = []
    for ch in code:
        out += TIERS[ch]
    return out


# concept: (priority, cooldown)
CONCEPTS = {
    'checkIn': ('emotional', 25),
    'checkInReply': ('emotional', 25),
    'pressure': ('emotional', 25),
    'pressureReply': ('emotional', 25),
    'steady': ('emotional', 30),
    'steadyReply': ('emotional', 30),
    'waitUp': ('emotional', 20),
    'keepUp': ('emotional', 20),
    'getBack': ('tactical', 25),
    'refuseBack': ('emotional', 25),
    'eyesOn': ('tactical', 20),
    'dyingReply': ('emotional', 40),
    'dyingLast': ('emotional', 60),
    'fixAck': ('tactical', 45),
    'backUp': ('tactical', 20),
    'spareMag': ('tactical', 30),
    'magThanks': ('emotional', 30),
    'lostReply': ('tactical', 30),
    'playerHitReply': ('tactical', 25),
    'welcomeBack': ('emotional', 30),
    'dazedReply': ('emotional', 30),
    'surrenderSeen': ('emotional', 40),
    'griefAck': ('emotional', 40),
}

V, ST, R, W = 'veteran', 'stickler', 'rookie', 'wiseguy'
J = {'joke': True}
NJ = {'joke': False}

ROWS = [
    # ---- "I'm hit!" / "Plate held!" / "Went through the plate!" -> "You good?" -> "Still in it."
    ('checkIn', 'pro', 'P', None, {}, "Where'd that round go?", 'calm', 'quick, concerned, low'),
    ('checkIn', 'pro', 'P', None, {}, 'How bad? Can you work?', 'calm', 'quick, concerned, businesslike'),
    ('checkIn', 'pro', 'P', None, {}, 'You hit? Show me where.', 'urgent', 'quick, concerned'),
    ('checkIn', 'pro', 'P', None, {}, 'Can you keep going?', 'calm', 'firm, concerned'),
    ('checkIn', 'shaky', 'S', None, {}, 'Are you okay? Are you okay?', 'afraid', 'frightened, fast'),
    ('checkIn', 'shaky', 'S', None, {}, 'Where are you hit? Show me!', 'urgent', 'shouting, scared'),
    ('checkIn', 'shaky', 'S', None, {}, 'Can you still shoot? Can you?', 'afraid', 'shouting, desperate'),
    ('checkIn', 'plate', 'A', None, {'plate': True}, 'That hit your plate. You good?', 'calm', 'quick, concerned'),
    ('checkIn', 'plate', 'A', None, {'plate': True}, 'Plate held? Anything get through?', 'urgent', 'quick, concerned'),
    ('checkIn', 'vet', 'A', V, {}, 'Bleeding much? Can you shoot?', 'calm', 'dry, flat, practical'),
    ('checkIn', 'stick', 'A', ST, {}, 'Report your condition.', 'calm', 'precise, clipped, procedural'),
    ('checkIn', 'stick', 'A', ST, {}, 'Status. Ambulatory or not?', 'calm', 'precise, clipped'),
    ('checkIn', 'rook', 'A', R, {}, 'Oh no. Are you bleeding? Are you?', 'afraid', 'young, nervous, fast'),
    ('checkIn', 'rook', 'A', R, {'plate': True}, 'Plate held? Nothing went in?', 'afraid', 'young, nervous, fast'),
    ('checkIn', 'wise', 'A', W, {}, 'You good, or do I get your boots?', 'calm', 'dry, wry'),
    ('checkIn', 'wise', 'A', W, {}, 'Still got the usual number of holes?', 'calm', 'dry, wry'),

    ('checkInReply', 'pro', 'P', None, {}, 'Still with you.', 'calm', 'tight, determined'),
    ('checkInReply', 'pro', 'P', None, {}, "I'm good. Keep shooting.", 'calm', 'tight, dismissive'),
    ('checkInReply', 'pro', 'P', None, {}, "I'll live. Probably.", 'calm', 'strained, flat'),
    ('checkInReply', 'shaky', 'S', None, {}, "I'm okay! I'm okay!", 'afraid', 'shaky, fast'),
    ('checkInReply', 'shaky', 'S', None, {}, "I don't know! I think so!", 'afraid', 'shaky, breathless'),
    ('checkInReply', 'shaky', 'S', None, {}, 'Yeah! Yeah, I can shoot!', 'afraid', 'shaky, shouting'),
    ('checkInReply', 'hurt', 'P', None, {'hurt': True}, 'Bleeding. Still working.', 'pain', 'through gritted teeth'),
    ('checkInReply', 'hurt', 'P', None, {'hurt': True}, 'Through and through. I can work.', 'pain', 'strained, steady'),
    ('checkInReply', 'hurt', 'P', None, {'hurt': True}, 'Bad one. I can still shoot.', 'pain', 'strained, quiet'),
    ('checkInReply', 'hurt', 'S', None, {'hurt': True}, "Hurts! I'm still here!", 'pain', 'pained, shouting'),
    ('checkInReply', 'hurt', 'S', None, {'hurt': True}, "There's a lot of blood. Is that a lot?", 'afraid', 'shaky, frightened, quiet'),
    ('checkInReply', 'hurt', 'S', None, {'hurt': True}, "I can't feel my fingers. I'm fine.", 'pain', 'shaky, in denial'),
    ('checkInReply', 'plate', 'A', None, {'plate': True}, 'Plate took the round. Just bruised.', 'calm', 'winded, tight'),
    ('checkInReply', 'plate', 'P', None, {'plate': True}, "Cracked a rib, maybe. Still up.", 'pain', 'winded, wincing'),
    ('checkInReply', 'plate', 'S', None, {'plate': True}, "Knocked the wind out! I'm up!", 'afraid', 'gasping, shaky'),
    ('checkInReply', 'vet', 'A', V, {}, 'Had worse. Eyes front.', 'calm', 'gravelly, flat'),
    ('checkInReply', 'vet', 'A', V, {'hurt': True}, 'Round went in. Round stays in.', 'pain', 'gravelly, strained, flat'),
    ('checkInReply', 'stick', 'A', ST, {}, "Minor. I'll file the form after.", 'calm', 'precise, tight'),
    ('checkInReply', 'stick', 'A', ST, {'hurt': True}, 'Wounded, ambulatory. Logging that.', 'pain', 'precise, strained'),
    ('checkInReply', 'rook', 'A', R, {}, 'I think so? Is burning normal?', 'afraid', 'young, shaky, unsure'),
    ('checkInReply', 'rook', 'A', R, {'hurt': True}, "There's a hole in me. An actual hole.", 'afraid', 'young, shaky, disbelieving'),
    ('checkInReply', 'wise', 'A', W, {}, 'Never better. Obviously.', 'calm', 'dry, wry, winded'),
    ('checkInReply', 'wise', 'A', W, {}, 'Ask me after.', 'calm', 'dry, tight', NJ),

    # ---- "Medic!" / gut / artery / a limb off -> "Pressure on it!" -> "I am! It's not stopping!"
    ('pressure', 'pro', 'P', None, {}, 'Pressure! Both hands, now!', 'urgent', 'urgent, firm'),
    ('pressure', 'pro', 'P', None, {}, 'Press hard. Harder than that.', 'urgent', 'firm, controlled'),
    ('pressure', 'pro', 'P', None, {}, "Keep pressure. Don't look down.", 'calm', 'low, firm'),
    ('pressure', 'shaky', 'S', None, {}, 'Push down! Push down hard!', 'panic', 'frantic, shouting'),
    ('pressure', 'shaky', 'S', None, {}, 'Hold the wound shut! Hold!', 'panic', 'frantic, shouting'),
    ('pressure', 'shaky', 'S', None, {}, "Don't let go! Don't you let go!", 'afraid', 'desperate, shouting'),
    ('pressure', 'limb', 'P', None, {'limb': True}, 'Belt above the wound. Pull hard.', 'urgent', 'firm, fast'),
    ('pressure', 'limb', 'P', None, {'limb': True}, 'Strap high and tight. Now.', 'urgent', 'firm, fast'),
    ('pressure', 'limb', 'S', None, {'limb': True}, 'Tourniquet! Pull! Tighter!', 'panic', 'frantic, shouting'),
    ('pressure', 'gut', 'P', None, {'gut': True}, "Don't push them back in. Just hold.", 'calm', 'quiet, steady, grim'),
    ('pressure', 'gut', 'A', None, {'gut': True}, 'Lie still. Keep your hands there.', 'calm', 'quiet, steady'),
    ('pressure', 'vet', 'A', V, {}, "Press. Breathe. Don't look.", 'calm', 'gravelly, slow, steady'),
    ('pressure', 'stick', 'A', ST, {}, 'Apply direct pressure. As trained.', 'calm', 'precise, procedural, firm'),
    ('pressure', 'rook', 'A', R, {}, 'Oh no. Just press down. Press!', 'panic', 'young, panicked'),
    ('pressure', 'wise', 'A', W, {}, "Hands on the hole. That's the whole plan.", 'calm', 'dry, steady', NJ),

    ('pressureReply', 'pro', 'P', None, {}, "Pressing. Blood's soaking through.", 'pain', 'weak, strained'),
    ('pressureReply', 'pro', 'P', None, {}, 'Okay. Okay. Pressing.', 'pain', 'weak, breathing hard'),
    ('pressureReply', 'pro', 'P', None, {}, 'Pressing. Hands are wet.', 'pain', 'weak, strained, quiet'),
    ('pressureReply', 'shaky', 'S', None, {}, "I'm pressing! Nothing's stopping!", 'panic', 'panicked, pained'),
    ('pressureReply', 'shaky', 'S', None, {}, 'Why is blood so warm?', 'afraid', 'weak, frightened, quiet'),
    ('pressureReply', 'shaky', 'S', None, {}, 'My hands keep slipping!', 'panic', 'panicked, pained'),
    ('pressureReply', 'shaky', 'S', None, {}, "Blood's coming through my fingers!", 'panic', 'panicked, sobbing'),
    ('pressureReply', 'vet', 'A', V, {}, 'Already am. Not my first hole.', 'pain', 'gravelly, strained'),
    ('pressureReply', 'stick', 'A', ST, {}, 'Pressure applied. Bleeding continues.', 'pain', 'precise, weak'),
    ('pressureReply', 'rook', 'A', R, {}, "I can't! There's too much!", 'panic', 'young, sobbing, panicked'),

    # ---- panic or fear -> a steadying word from a man who is not leading -> "Okay. Okay."
    ('steady', 'pro', 'P', None, {}, 'Easy. Breathe. Stay with me.', 'calm', 'low, steady, reassuring'),
    ('steady', 'pro', 'P', None, {}, 'Slow down. Aim. Then fire.', 'calm', 'low, steady'),
    ('steady', 'pro', 'P', None, {}, "Hey. Look at me. You're fine.", 'calm', 'low, firm, reassuring'),
    ('steady', 'pro', 'P', None, {}, 'Stay in cover. Do your job.', 'calm', 'firm, flat'),
    ('steady', 'pro', 'P', None, {}, 'Deep breath. Short bursts.', 'calm', 'low, steady'),
    ('steady', 'shaky', 'S', None, {}, 'Hold together! Stay with us!', 'urgent', 'shouting, strained'),
    ('steady', 'shaky', 'S', None, {}, "Stay with me! Don't run!", 'urgent', 'shouting, pleading'),
    ('steady', 'shaky', 'S', None, {}, "We're okay! We're still okay!", 'afraid', 'shaky, trying to sound sure'),
    ('steady', 'shaky', 'S', None, {}, "Don't look over there! Look at me!", 'urgent', 'shouting, desperate'),
    ('steady', 'vet', 'A', V, {}, 'Panic later. Shoot now.', 'calm', 'gravelly, flat'),
    ('steady', 'vet', 'A', V, {}, 'Breathe out, then squeeze. Like the range.', 'calm', 'gravelly, slow, patient'),
    ('steady', 'stick', 'A', ST, {}, 'Fear is noted. Return fire.', 'calm', 'precise, clipped'),
    ('steady', 'stick', 'A', ST, {}, 'Compose yourself. You are on the clock.', 'calm', 'precise, stern'),
    ('steady', 'rook', 'A', R, {}, "Okay! I'm scared too! Just stay!", 'afraid', 'young, shaky, earnest'),
    ('steady', 'rook', 'A', R, {}, 'We stick together. Right? Right?', 'afraid', 'young, nervous'),
    ('steady', 'wise', 'A', W, {}, "Hey. Screaming isn't a tactic.", 'calm', 'dry, wry'),
    ('steady', 'wise', 'A', W, {}, 'Breathe. Bad day. Not your last.', 'calm', 'low, steady, sincere', NJ),

    ('steadyReply', 'all', 'A', None, {}, "Okay. Okay. I'm here.", 'afraid', 'shaky, breathing hard'),
    ('steadyReply', 'all', 'A', None, {}, "Breathing. I'm breathing.", 'afraid', 'shaky, slow breaths'),
    ('steadyReply', 'pro', 'P', None, {}, 'Right. Right. Sorry.', 'calm', 'embarrassed, collecting himself'),
    ('steadyReply', 'shaky', 'S', None, {}, "I can't stop shaking!", 'panic', 'panicked, voice cracking'),
    ('steadyReply', 'shaky', 'S', None, {}, "He's not normal! You saw!", 'panic', 'panicked, high'),
    ('steadyReply', 'vet', 'A', V, {}, "Yeah. Yeah. I'm back.", 'calm', 'gravelly, steadying'),
    ('steadyReply', 'stick', 'A', ST, {}, 'Acknowledged. Composure resumed.', 'calm', 'precise, shaky underneath'),
    ('steadyReply', 'rook', 'A', R, {}, "Okay. Okay. Just don't leave.", 'afraid', 'young, shaky, small'),

    # ---- a rout: "Run!" / "I'm out!" -> "Wait for me!" -> "Then keep up!"; or a steady man: "Get back here!" -> "No!"
    ('waitUp', 'all', 'A', None, {}, 'Wait for me! Wait!', 'panic', 'panicked, running, shouting'),
    ('waitUp', 'all', 'A', None, {}, 'Hey! Take me with you!', 'panic', 'panicked, shouting'),
    ('waitUp', 'all', 'A', None, {}, 'Which way? Which way?', 'panic', 'panicked, breathless'),
    ('waitUp', 'all', 'A', None, {}, "I'm coming! Don't stop!", 'panic', 'running, breathless'),
    ('waitUp', 'all', 'A', None, {}, 'Not without me!', 'panic', 'panicked, shouting'),
    ('waitUp', 'vet', 'A', V, {}, "Go. I'm right behind you.", 'urgent', 'gravelly, running'),
    ('waitUp', 'stick', 'A', ST, {}, 'Wait. Is this a withdrawal or a rout?', 'afraid', 'precise, breathless, rattled'),
    ('waitUp', 'rook', 'A', R, {}, "Wait! I don't know the way back!", 'panic', 'young, panicked, high'),

    ('keepUp', 'all', 'A', None, {}, 'Then keep up!', 'panic', 'running, shouting back'),
    ('keepUp', 'all', 'A', None, {}, "Run! Don't look back!", 'panic', 'running, shouting'),
    ('keepUp', 'all', 'A', None, {}, "Faster! He's right behind us!", 'panic', 'panicked, running'),
    ('keepUp', 'all', 'A', None, {}, 'This way! Move!', 'urgent', 'running, shouting'),
    ('keepUp', 'vet', 'A', V, {}, 'Stay low. Follow me.', 'urgent', 'gravelly, breathing hard'),
    ('keepUp', 'stick', 'A', ST, {}, 'This is a withdrawal! Officially!', 'panic', 'precise, breathless'),
    ('keepUp', 'rook', 'A', R, {}, "I don't know! Just run!", 'panic', 'young, panicked'),

    ('getBack', 'pro', 'P', None, {}, 'Get back here! Now!', 'urgent', 'angry, commanding'),
    ('getBack', 'pro', 'P', None, {}, 'Back in your hole! Back!', 'urgent', 'angry, shouting'),
    ('getBack', 'all', 'A', None, {}, 'Where are you going? Get back!', 'urgent', 'shouting, furious'),
    ('getBack', 'shaky', 'S', None, {}, 'You run, he shoots you in the back!', 'urgent', 'shouting, desperate'),
    ('getBack', 'shaky', 'S', None, {}, "Come back! Don't leave us!", 'afraid', 'shouting, desperate'),
    ('getBack', 'vet', 'A', V, {}, "Running's how you die. Back.", 'urgent', 'gravelly, hard'),
    ('getBack', 'stick', 'A', ST, {}, 'Desertion is a form. A long one. Back!', 'urgent', 'precise, stern, shouting'),
    ('getBack', 'rook', 'A', R, {}, "Don't go! Please, we need you!", 'afraid', 'young, pleading'),
    ('getBack', 'wise', 'A', W, {}, 'Sure. Run. He loves that.', 'calm', 'dry, sarcastic, loud'),

    ('refuseBack', 'all', 'A', None, {}, "No! No, I'm done!", 'panic', 'panicked, running'),
    ('refuseBack', 'all', 'A', None, {}, 'You stay and die, then!', 'panic', 'panicked, angry, running'),
    ('refuseBack', 'all', 'A', None, {}, "I can't! I can't!", 'panic', 'sobbing, running'),
    ('refuseBack', 'all', 'A', None, {}, 'Not for this pay!', 'panic', 'panicked, shouting back'),
    ('refuseBack', 'rook', 'A', R, {}, "I'm sorry! I'm sorry!", 'panic', 'young, sobbing'),

    # ---- "Contact!" -> a man who sees him too: "Eyes on."
    ('eyesOn', 'pro', 'P', None, {}, 'Eyes on.', 'calm', 'clipped, focused'),
    ('eyesOn', 'pro', 'P', None, {}, 'Got him. Engaging.', 'urgent', 'clipped, focused'),
    ('eyesOn', 'pro', 'P', None, {}, 'I see him.', 'calm', 'clipped, focused'),
    ('eyesOn', 'pro', 'P', None, {}, 'Confirmed. On him.', 'calm', 'clipped, focused'),
    ('eyesOn', 'pro', 'P', None, {}, 'Same one. Tracking.', 'calm', 'low, focused'),
    ('eyesOn', 'shaky', 'S', None, {}, 'I see him! I see him!', 'afraid', 'frightened, shouting'),
    ('eyesOn', 'shaky', 'S', None, {}, "Got eyes! He's moving!", 'urgent', 'shouting, tense'),
    ('eyesOn', 'shaky', 'S', None, {}, 'There! Yeah, there!', 'urgent', 'shouting, tense'),
    ('eyesOn', 'vet', 'A', V, {}, 'Seen. Firing.', 'calm', 'gravelly, flat'),
    ('eyesOn', 'stick', 'A', ST, {}, 'Visual confirmed.', 'calm', 'precise, clipped'),
    ('eyesOn', 'rook', 'A', R, {}, 'I see him! Oh no, I see him!', 'afraid', 'young, frightened'),
    ('eyesOn', 'wise', 'A', W, {}, 'Hard to miss, honestly.', 'calm', 'dry, wry'),

    # ---- a dying man -> the man beside him -> his last words
    ('dyingReply', 'all', 'A', None, {}, "I've got you. I'm here.", 'grief', 'quiet, gentle, close'),
    ('dyingReply', 'all', 'A', None, {}, 'Stay with me. Eyes on me.', 'grief', 'quiet, urgent, gentle'),
    ('dyingReply', 'pro', 'P', None, {}, "Don't talk. Save your breath.", 'grief', 'quiet, gentle'),
    ('dyingReply', 'all', 'A', None, {}, "I'm here. You're not alone.", 'grief', 'quiet, gentle'),
    ('dyingReply', 'pro', 'P', None, {}, "Medic's coming. Hold on.", 'grief', 'quiet, lying gently'),
    ('dyingReply', 'all', 'A', None, {}, 'Shh. I know. I know.', 'grief', 'whispered, gentle'),
    ('dyingReply', 'shaky', 'S', None, {}, 'No, no, no. Stay awake!', 'grief', 'desperate, voice breaking'),
    ('dyingReply', 'vet', 'A', V, {}, "I'll tell them. Rest now.", 'grief', 'gravelly, quiet, gentle'),
    ('dyingReply', 'stick', 'A', ST, {}, "I'll write everything down. Everything.", 'grief', 'quiet, steady, sincere'),
    ('dyingReply', 'rook', 'A', R, {}, 'Please, just stay. Please.', 'grief', 'young, crying'),
    ('dyingReply', 'wise', 'A', W, {}, "Hey. No jokes now. I'm here.", 'grief', 'quiet, sincere, gentle', NJ),

    ('dyingLast', 'all', 'A', None, {}, 'Getting dark.', 'pain', 'faint, fading whisper'),
    ('dyingLast', 'all', 'A', None, {}, 'Tell my mother something good.', 'pain', 'faint, fading'),
    ('dyingLast', 'all', 'A', None, {}, "I can't see you.", 'pain', 'faint, frightened whisper'),
    ('dyingLast', 'all', 'A', None, {}, 'Okay. Okay. Stay.', 'pain', 'faint, fading'),
    ('dyingLast', 'all', 'A', None, {}, 'Thank you. Thank you.', 'pain', 'faint, whispered'),
    ('dyingLast', 'vet', 'A', V, {}, "Should've retired.", 'pain', 'gravelly, faint, dry'),
    ('dyingLast', 'stick', 'A', ST, {}, 'Put me in the log.', 'pain', 'precise, faint'),
    ('dyingLast', 'rook', 'A', R, {}, 'I want to go home.', 'pain', 'young, faint, crying'),
    ('dyingLast', 'wise', 'A', W, {}, 'Tell them I was funny.', 'pain', 'faint, a weak smile', NJ),

    # ---- Command's fix on the radio -> the radioman acknowledges with his callsign
    ('fixAck', 'all', 'A', None, {}, '{squad} copies. Moving.', 'calm', 'speaking into his radio, clipped', {'radio': True}),
    ('fixAck', 'all', 'A', None, {}, '{squad}, copy. Closing in.', 'calm', 'speaking into his radio, clipped', {'radio': True}),
    ('fixAck', 'all', 'A', None, {}, 'Copy, Command. {squad} moving.', 'calm', 'speaking into his radio, clipped', {'radio': True}),
    ('fixAck', 'all', 'A', None, {}, '{squad} acknowledges. On our way.', 'calm', 'speaking into his radio, clipped', {'radio': True}),
    ('fixAck', 'vet', 'A', V, {}, 'Copy. Going.', 'calm', 'speaking into his radio, gravelly, flat', {'radio': True}),
    ('fixAck', 'stick', 'A', ST, {}, 'Fix received and logged. Moving.', 'calm', 'speaking into his radio, precise', {'radio': True}),
    ('fixAck', 'rook', 'A', R, {}, 'Copy. Um. Moving now.', 'calm', 'speaking into his radio, nervous', {'radio': True}),
    ('fixAck', 'wise', 'A', W, {}, 'Copy. Love a grid.', 'calm', 'speaking into his radio, dry', {'radio': True}),

    # ---- "Reloading!" -> "Covering." -> "Back up."
    ('backUp', 'pro', 'P', None, {}, 'Back up.', 'calm', 'clipped, ready'),
    ('backUp', 'pro', 'P', None, {}, 'Back on the gun.', 'calm', 'clipped, ready'),
    ('backUp', 'pro', 'P', None, {}, 'Loaded. Thanks.', 'calm', 'clipped, quick'),
    ('backUp', 'shaky', 'S', None, {}, "I'm up! I'm up!", 'urgent', 'shouting, breathless'),
    ('backUp', 'shaky', 'S', None, {}, 'Loaded! Back on!', 'urgent', 'shouting, breathless'),
    ('backUp', 'shaky', 'S', None, {}, 'Back in! Firing!', 'urgent', 'shouting, breathless'),
    ('backUp', 'vet', 'A', V, {}, 'Up. Carry on.', 'calm', 'gravelly, flat'),
    ('backUp', 'stick', 'A', ST, {}, 'Weapon serviceable. Firing.', 'calm', 'precise, clipped'),
    ('backUp', 'rook', 'A', R, {}, "Okay, I'm up! Thanks!", 'urgent', 'young, breathless'),
    ('backUp', 'wise', 'A', W, {}, 'Miss me?', 'calm', 'dry, wry'),

    # ---- "I'm out!" -> "Mag, catch!" -> "Got it."
    ('spareMag', 'pro', 'P', None, {}, 'Mag, catch!', 'urgent', 'quick, shouting'),
    ('spareMag', 'pro', 'P', None, {}, 'Here. Last spare.', 'calm', 'quick, flat'),
    ('spareMag', 'pro', 'P', None, {}, 'Take mine. Go.', 'calm', 'quick, firm'),
    ('spareMag', 'shaky', 'S', None, {}, "Catch! Don't drop this!", 'urgent', 'shouting, tense'),
    ('spareMag', 'shaky', 'S', None, {}, 'Here! Here, take one!', 'urgent', 'shouting, fast'),
    ('spareMag', 'shaky', 'S', None, {}, 'Mag! Mag coming over!', 'urgent', 'shouting, fast'),
    ('spareMag', 'vet', 'A', V, {}, 'Here. Count your rounds.', 'calm', 'gravelly, flat'),
    ('spareMag', 'stick', 'A', ST, {}, 'One magazine. Sign for that later.', 'calm', 'precise, clipped'),
    ('spareMag', 'rook', 'A', R, {}, 'Here! Take this one!', 'urgent', 'young, fast'),
    ('spareMag', 'wise', 'A', W, {}, "Here. I want that back.", 'calm', 'dry, wry'),

    ('magThanks', 'pro', 'P', None, {}, 'Good throw.', 'calm', 'quick, clipped'),
    ('magThanks', 'pro', 'P', None, {}, 'Thanks. Loading.', 'calm', 'quick, clipped'),
    ('magThanks', 'pro', 'P', None, {}, 'I owe you a drink.', 'calm', 'quick, grateful'),
    ('magThanks', 'shaky', 'S', None, {}, 'Caught! Loading!', 'urgent', 'breathless, fast'),
    ('magThanks', 'shaky', 'S', None, {}, 'Got one! Thanks!', 'urgent', 'breathless, fast'),
    ('magThanks', 'shaky', 'S', None, {}, 'Mag in! Mag in!', 'urgent', 'breathless, shouting'),
    ('magThanks', 'vet', 'A', V, {}, 'Good man.', 'calm', 'gravelly, flat'),
    ('magThanks', 'stick', 'A', ST, {}, 'Received. Thank you.', 'calm', 'precise'),
    ('magThanks', 'rook', 'A', R, {}, 'Thank you! Thank you!', 'urgent', 'young, breathless, grateful'),
    ('magThanks', 'wise', 'A', W, {}, 'Generous. Suspiciously.', 'calm', 'dry, wry'),

    # ---- "Lost visual." -> "He's close. Check corners."
    ('lostReply', 'pro', 'P', None, {}, "He's close. Check corners.", 'calm', 'low, focused'),
    ('lostReply', 'pro', 'P', None, {}, "Hold your sector. He'll show.", 'calm', 'low, steady'),
    ('lostReply', 'pro', 'P', None, {}, "Don't chase. Let him come.", 'calm', 'low, firm'),
    ('lostReply', 'pro', 'P', None, {}, 'Watch the roofline.', 'calm', 'low, focused'),
    ('lostReply', 'shaky', 'S', None, {}, "Eyes out! He's here somewhere!", 'afraid', 'tense, shouting'),
    ('lostReply', 'shaky', 'S', None, {}, "Don't move! Listen!", 'afraid', 'hushed, frightened'),
    ('lostReply', 'shaky', 'S', None, {}, 'Watch the corners! Watch them!', 'afraid', 'tense, shouting'),
    ('lostReply', 'vet', 'A', V, {}, 'He comes back. They always come back.', 'calm', 'gravelly, flat'),
    ('lostReply', 'stick', 'A', ST, {}, 'Last known position. Work from there.', 'calm', 'precise, procedural'),
    ('lostReply', 'rook', 'A', R, {}, 'How does he just vanish?', 'afraid', 'young, nervous'),
    ('lostReply', 'wise', 'A', W, {}, 'Great. He does magic now.', 'calm', 'dry, sarcastic'),

    # ---- "Tagged him!" / "He's hurt!" -> "Again. Same spot."
    ('playerHitReply', 'pro', 'P', None, {}, 'Again. Same spot.', 'calm', 'clipped, focused'),
    ('playerHitReply', 'pro', 'P', None, {}, 'Keep on him.', 'urgent', 'clipped, focused'),
    ('playerHitReply', 'pro', 'P', None, {}, "Good. Don't let him rest.", 'urgent', 'clipped, hard'),
    ('playerHitReply', 'shaky', 'S', None, {}, 'Again! Hit him again!', 'urgent', 'shouting, desperate'),
    ('playerHitReply', 'shaky', 'S', None, {}, 'Did that do anything?', 'afraid', 'shouting, frightened'),
    ('playerHitReply', 'shaky', 'S', None, {}, "Don't stop! Keep shooting!", 'urgent', 'shouting, desperate'),
    ('playerHitReply', 'vet', 'A', V, {}, 'Good. Now twice more.', 'calm', 'gravelly, flat'),
    ('playerHitReply', 'stick', 'A', ST, {}, 'Hit noted. Continue.', 'calm', 'precise, clipped'),
    ('playerHitReply', 'rook', 'A', R, {}, 'Did that work? Is he slowing?', 'afraid', 'young, hopeful, nervous'),
    ('playerHitReply', 'wise', 'A', W, {}, 'Look at you. Gold star.', 'calm', 'dry, wry'),

    # ---- back from a rung bell -> "Good. Gun up."; still dazed -> "Shake it off! On me!"
    ('welcomeBack', 'all', 'A', None, {}, 'Good. Gun up.', 'calm', 'quick, firm'),
    ('welcomeBack', 'pro', 'P', None, {}, 'Welcome back. Eyes out.', 'calm', 'quick, dry'),
    ('welcomeBack', 'all', 'A', None, {}, 'Good. Back to work.', 'calm', 'quick, firm'),
    ('welcomeBack', 'shaky', 'S', None, {}, "You're back! Good! Get up!", 'urgent', 'shouting, relieved'),
    ('welcomeBack', 'vet', 'A', V, {}, "Good. You didn't miss much.", 'calm', 'gravelly, flat'),
    ('welcomeBack', 'stick', 'A', ST, {}, 'Noted. Resume your sector.', 'calm', 'precise, clipped'),
    ('welcomeBack', 'rook', 'A', R, {}, 'Oh good. You were out cold.', 'afraid', 'young, relieved'),
    ('welcomeBack', 'wise', 'A', W, {}, 'Good. You still owe me money.', 'calm', 'dry, wry'),

    ('dazedReply', 'all', 'A', None, {}, 'Come on! Up! On me!', 'urgent', 'firm, shouting'),
    ('dazedReply', 'pro', 'P', None, {}, "Stay down a second. I've got you.", 'calm', 'low, steady'),
    ('dazedReply', 'all', 'A', None, {}, 'Up. Up. Follow my voice.', 'urgent', 'firm, steady'),
    ('dazedReply', 'shaky', 'S', None, {}, "You're okay! You're just rung!", 'afraid', 'shouting, shaky'),
    ('dazedReply', 'vet', 'A', V, {}, "Rung bell. You'll live. Up.", 'calm', 'gravelly, flat'),
    ('dazedReply', 'stick', 'A', ST, {}, 'Concussion. Probable. Keep moving.', 'calm', 'precise, clipped'),
    ('dazedReply', 'rook', 'A', R, {}, 'Are you okay? Can you hear me?', 'afraid', 'young, worried'),
    ('dazedReply', 'wise', 'A', W, {}, 'Morning. You missed a lot.', 'calm', 'dry, wry'),

    # ---- a man gives up -> his squadmate
    ('surrenderSeen', 'all', 'A', None, {}, 'What are you doing? Get up!', 'urgent', 'shocked, shouting'),
    ('surrenderSeen', 'pro', 'P', None, {}, "Don't. He won't take you.", 'calm', 'low, grim'),
    ('surrenderSeen', 'all', 'A', None, {}, 'Pick your rifle up!', 'urgent', 'shouting, angry'),
    ('surrenderSeen', 'shaky', 'S', None, {}, "He'll kill you anyway!", 'afraid', 'shouting, frightened'),
    ('surrenderSeen', 'vet', 'A', V, {}, 'Your call. Bad one.', 'calm', 'gravelly, flat'),
    ('surrenderSeen', 'stick', 'A', ST, {}, 'That is not a sanctioned option.', 'calm', 'precise, appalled'),
    ('surrenderSeen', 'rook', 'A', R, {}, 'Wait, can we do that?', 'afraid', 'young, genuinely asking'),
    ('surrenderSeen', 'wise', 'A', W, {}, 'Bold. Tell me how that goes.', 'calm', 'dry, sarcastic'),

    # ---- "Man down!" -> "Eyes up." -> "Yeah. Okay."
    ('griefAck', 'all', 'A', None, {}, 'Yeah. Okay.', 'grief', 'quiet, numb'),
    ('griefAck', 'pro', 'P', None, {}, 'Copy. Eyes up.', 'grief', 'flat, swallowing it'),
    ('griefAck', 'all', 'A', None, {}, 'He was right there.', 'grief', 'quiet, numb'),
    ('griefAck', 'shaky', 'S', None, {}, 'I know. I know. Okay.', 'grief', 'shaky, breathing hard'),
    ('griefAck', 'vet', 'A', V, {}, 'Yeah. Later.', 'grief', 'gravelly, quiet'),
    ('griefAck', 'stick', 'A', ST, {}, 'Understood. Sector.', 'grief', 'precise, tight, holding it in'),
    ('griefAck', 'rook', 'A', R, {}, 'How are you so calm?', 'grief', 'young, shaky, stunned'),
]


def main():
    data = json.load(open(LINES))
    have = {r['id'] for r in data}
    counters = {}
    new = []
    for spec in ROWS:
        concept, tag, tier, pers, crit, text, emotion, direction = spec[:8]
        extra = spec[8] if len(spec) > 8 else {}
        key = (concept, tag)
        counters[key] = counters.get(key, 0) + 1
        rid = f'ch.garrison.{concept}.{tag}.{counters[key]}'
        if rid in have:
            sys.exit(f'{rid} is already in lines.json: these rows were appended before')
        priority, cooldown = CONCEPTS[concept]
        radio = bool(extra.get('radio'))
        row = {
            'id': rid, 'faction': 'garrison', 'concept': concept, 'criteria': dict(crit), 'unit': None, 'personality': pers,
            'morale_tier': tiers(tier), 'text': text, 'priority': priority, 'cooldown': cooldown, 'radio': radio,
            'interruptible': True, 'emotion': emotion, 'channel': 'radio' if radio else 'shout', 'direction': direction,
        }
        if 'joke' in extra:
            row['joke'] = extra['joke']
        new.append(row)
    texts = [r['text'].lower() for r in data] + []
    seen = set(texts)
    for r in new:
        t = r['text'].lower()
        if t in seen:
            print('repeat:', r['id'], r['text'])
        seen.add(t)
    # Appended as text, one row a line like the rest, so the diff is the new rows only.
    raw = open(LINES).read().rstrip()
    assert raw.endswith('}\n]') or raw.endswith('}]'), 'lines.json does not end as expected'
    body = raw[:raw.rindex(']')].rstrip()
    add = ''.join(',\n  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in new)
    with open(LINES, 'w') as f:
        f.write(body + add + '\n]\n')
    data.extend(new)
    print(f'appended {len(new)} rows: {len(data) - len(new)} to {len(data) - 1}')


if __name__ == '__main__':
    main()
