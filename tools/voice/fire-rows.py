"""Squad chatter: fire, briefings, the sword's arc, deaths, grenade returns and etiquette (2026-12-04), appended to lines.json.

Run once: python3 tools/voice/fire-rows.py. Appends after the last row (lines.json is append-only: co-op sends row indexes) and
refuses to run twice. It also edits a few existing rows in place by id (never moves or removes one): the flamethrower's two
jokes beyond one are retired (`retired: true`), and the sword's two dead-serious first sightings are kept for after he has
killed with it (`blooded: true`). The game side: docs/notes/chatter.md, "Fire, briefings, the sword's arc".

Each row: (concept, tag, tiers, personality, criteria, text, emotion, direction, extra)
tiers: A all, P high+medium, S low+desperate, H M L D single tiers (letters combine).
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LINES = os.path.join(HERE, '..', '..', 'src', 'enemies', 'outpost', 'chatter', 'lines.json')
TIERS = {'H': ['high'], 'M': ['medium'], 'L': ['low'], 'D': ['desperate']}


# What each tier may not say (chatter.test.ts FORBID): a row is dealt only the tiers its words are allowed in.
FORBID = {
    'high': re.compile(r"\b(it|its|that thing|monster|freak|piece of shit|fuck\w*|shit|hell|bloody|christ|damn|god)\b", re.I),
    'medium': re.compile(r"\b(it|its|that thing|monster|freak|piece of shit|fuck\w*|shit)\b", re.I),
    'low': re.compile(r"\b(tango|hostile|subject|target)\b", re.I),
    'desperate': re.compile(r"\b(it|its|thing|monster|freak|tango|hostile|subject|target)\b", re.I),
}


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


# New concepts: (priority, cooldown). Existing concepts take the priority and cooldown of their own rows.
NEW = {
    'fireWatch': ('critical', 20), 'fireWatchReply': ('emotional', 20), 'fireBeg': ('emotional', 20),
    'fireRush': ('tactical', 30), 'fireRefuse': ('emotional', 30), 'fireForce': ('tactical', 30), 'fireGo': ('emotional', 30),
    'meleeTurn': ('tactical', 120), 'meleeTurnReply': ('emotional', 120),
    'grenadeBack': ('critical', 15), 'grenadeBackReply': ('emotional', 20),
    'throwSorry': ('emotional', 30), 'throwAngry': ('emotional', 30),
}

V, ST, R, W = 'veteran', 'stickler', 'rookie', 'wiseguy'
J = {'joke': True}
NJ = {'joke': False}
RAD = {'radio': True}
RADJ = {'radio': True, 'joke': True}
RADNJ = {'radio': True, 'joke': False}
F = {'flamer': True}
T = {'thermite': True}
SW = {'sword': True}
SWB = {'sword': True, 'blooded': True}

ROWS = [
    # ================= THE FLAMETHROWER: noticing it (terror; "Love fire. Love that for us." stays as the one joke)
    ('notice', 'fire', 'A', None, F, "Flamethrower! He's got a flamethrower!", 'panic', 'shouting, terrified'),
    ('notice', 'fire', 'A', None, F, "Fire! He's carrying fire! Get back!", 'panic', 'shouting, terrified'),
    ('notice', 'fire', 'A', None, F, "Flame unit! Don't let him get close!", 'urgent', 'shouting, scared'),
    ('notice', 'fire', 'A', V, F, 'Flamer. Kill him far out. Never close.', 'urgent', 'hard, grim, fast'),
    ('notice', 'fire', 'A', ST, F, 'Flame weapon sighted. Request permission to withdraw.', 'afraid', 'clipped, voice shaking'),
    ('notice', 'fire', 'A', R, F, "He's got fire! Oh God, he's got fire!", 'panic', 'young, terrified, high'),
    ('notice', 'fire', 'A', W, F, "Fire. Okay. Nobody's funny today. Fire.", 'afraid', 'dry humour gone, scared', NJ),
    ('noticeAsk', 'fire', 'A', None, F, 'How far does that hose reach? How far?', 'afraid', 'scared, fast'),
    ('noticeAsk', 'fire', 'A', None, F, "That's real fire? That's real fuel?", 'afraid', 'scared, disbelieving'),
    ('noticeAsk', 'fire', 'A', V, F, "Don't let him close. Not once. Hear me?", 'urgent', 'grim, hard'),
    ('noticeAsk', 'fire', 'A', ST, F, 'Is incineration covered? Is anyone covered?', 'afraid', 'tight, procedural, scared'),
    ('noticeAsk', 'fire', 'A', R, F, "I don't want to burn. I don't want to burn.", 'panic', 'young, terrified, whispering fast'),
    ('noticeAsk', 'fire', 'A', W, F, 'Can we leave? Seriously. Can we leave?', 'afraid', 'not joking, scared', NJ),
    ('noticeAnswer', 'fire', 'A', None, F, 'Shoot him before he closes. Nothing else matters.', 'urgent', 'hard, scared'),
    ('noticeAnswer', 'fire', 'A', None, F, 'He gets close, you burn. Simple as that.', 'afraid', 'flat, grim'),
    ('noticeAnswer', 'fire', 'A', V, F, 'Kill him at range. Only way this ends.', 'calm', 'gravelly, grim'),
    ('noticeAnswer', 'fire', 'A', ST, F, 'Burns are not survivable. Maintain distance.', 'afraid', 'clipped, tight'),
    ('noticeAnswer', 'fire', 'A', R, F, "I'm not going near him. Nobody is.", 'afraid', 'young, shaking'),
    ('noticeAnswer', 'fire', 'A', W, F, "Nobody's making jokes about this one.", 'afraid', 'quiet, serious', NJ),
    ('radioNotice', 'fire', 'A', None, F, 'All callsigns, flame weapon. Do not close.', 'urgent', 'radio, tense', RAD),
    ('radioNotice', 'fire', 'A', None, F, 'Net, he has a flamethrower. Stay back.', 'urgent', 'radio, scared', RAD),
    ('radioNoticeReply', 'fire', 'A', None, F, 'Copy flamethrower. God help us.', 'afraid', 'radio, shaken', RAD),
    ('radioNoticeReply', 'fire', 'A', None, F, 'Copy. Nobody goes near him.', 'afraid', 'radio, tense', RAD),
    ('radioNoticeReply', 'fire', 'A', V, F, 'Copy flamer. Kill him far out.', 'calm', 'radio, grim', RAD),
    ('gearSwitch', 'fire', 'A', None, F, "He's switched to fire! Back off! Back!", 'panic', 'shouting, terrified'),
    ('gearBack', 'fire', 'A', None, F, 'The fire again! Get back, get back!', 'panic', 'shouting, terrified'),
    ('waveBriefMore', 'fire', 'A', None, F, "He burns men alive. Don't bunch up.", 'afraid', 'radio, grim', RAD),
    # ---- thermite: the correction after the flamethrower, and worse
    ('notice', 'therm', 'A', None, T, "Correction! White flame! That's thermite!", 'panic', 'shouting, horrified'),
    ('notice', 'therm', 'A', None, T, "That fire's white. That's thermite! Thermite!", 'panic', 'shouting, horrified'),
    ('notice', 'therm', 'A', V, T, "Thermite in that fuel. Plate won't save you.", 'urgent', 'grim, hard'),
    ('notice', 'therm', 'A', ST, T, 'Amending: incendiary is thermite. Burns through plate.', 'afraid', 'clipped, shaken'),
    ('notice', 'therm', 'A', R, T, 'Why is his fire white? Why white?', 'panic', 'young, terrified'),
    ('notice', 'therm', 'A', W, T, 'White fire. Great. I hate this. I hate this.', 'afraid', 'scared, no humour', NJ),
    ('noticeAsk', 'therm', 'A', None, T, 'Through plate? That goes through plate?', 'afraid', 'scared, disbelieving'),
    ('noticeAsk', 'therm', 'A', None, T, 'Can you put that out? Can you?', 'afraid', 'scared, fast'),
    ('noticeAsk', 'therm', 'A', V, T, "Thermite doesn't go out. Don't get touched.", 'calm', 'gravelly, grim'),
    ('noticeAsk', 'therm', 'A', ST, T, 'Thermite was not on the threat sheet.', 'afraid', 'clipped, shaken'),
    ('noticeAsk', 'therm', 'A', R, T, 'Does water stop that? Does anything?', 'panic', 'young, frantic'),
    ('noticeAsk', 'therm', 'A', W, T, 'So the armour is decoration now.', 'afraid', 'flat, scared', NJ),
    ('noticeAnswer', 'therm', 'A', None, T, 'Nothing puts thermite out. Nothing.', 'afraid', 'flat, grim'),
    ('noticeAnswer', 'therm', 'A', None, T, 'Thermite burns through steel. Through us.', 'afraid', 'low, grim'),
    ('noticeAnswer', 'therm', 'A', V, T, "Thermite eats plate. Don't let him close.", 'calm', 'gravelly, grim'),
    ('noticeAnswer', 'therm', 'A', ST, T, 'Thermite burns until finished. Not before.', 'afraid', 'clipped, grim'),
    ('noticeAnswer', 'therm', 'A', R, T, 'I saw thermite go through a helmet.', 'afraid', 'young, haunted, quiet'),
    ('noticeAnswer', 'therm', 'A', W, T, "Nobody's walking that off. Shoot him.", 'afraid', 'serious, tight', NJ),
    ('radioNotice', 'therm', 'A', None, T, 'All callsigns, correction: thermite. Burns through plate.', 'urgent', 'radio, shaken', RAD),
    ('radioNoticeReply', 'therm', 'A', None, T, 'Copy thermite. Nobody goes close.', 'afraid', 'radio, shaken', RAD),

    # ================= A friend catching fire in front of him (fire.ts watch)
    ('fireWatch', 'g', 'A', None, {}, "He's burning! He's burning, oh God!", 'panic', 'screaming, horrified'),
    ('fireWatch', 'g', 'A', None, {}, 'Get the fire off him! Somebody, please!', 'panic', 'screaming, desperate'),
    ('fireWatch', 'g', 'A', None, {}, 'Roll! Roll on the ground! Roll!', 'panic', 'screaming, frantic'),
    ('fireWatch', 'g', 'A', None, {}, "Don't touch him! You'll catch too!", 'panic', 'shouting, horrified'),
    ('fireWatch', 'g', 'A', None, {}, "He's on fire! Somebody help him!", 'panic', 'screaming'),
    ('fireWatch', 'g', 'A', None, {}, 'I can hear him burning. I can hear him.', 'afraid', 'horrified, quiet, shaking'),
    ('fireWatch', 'vet', 'A', V, {}, 'Man burning. Nothing to do. Shoot the flamer.', 'urgent', 'hard, grim, fast'),
    ('fireWatch', 'stick', 'A', ST, {}, 'Man alight! Man alight! Medic, nothing works!', 'panic', 'losing composure, shouting'),
    ('fireWatch', 'rook', 'A', R, {}, "He's screaming! Why won't he stop screaming?", 'panic', 'young, hysterical'),
    ('fireWatch', 'wise', 'A', W, {}, 'Oh no. Oh no, not like that.', 'afraid', 'horrified, quiet', NJ),
    ('fireWatch', 'therm', 'A', None, T, "White fire! Eating through his plate!", 'panic', 'screaming, horrified'),
    ('fireWatch', 'therm', 'A', None, T, "The fire won't go out! Won't go out!", 'panic', 'screaming, desperate'),
    ('fireWatch', 'therm', 'A', None, T, "Through his armour! The fire's inside him!", 'panic', 'screaming, horrified'),
    ('fireWatch', 'therm', 'A', V, T, "Thermite. He's done. Don't look.", 'afraid', 'grim, low'),
    ('fireWatch', 'therm', 'A', R, T, "The fire's going through him! Through him!", 'panic', 'young, hysterical'),
    ('fireWatchReply', 'g', 'A', None, {}, "Don't look. Nothing you can do.", 'afraid', 'tight, shaking'),
    ('fireWatchReply', 'g', 'A', None, {}, "He's gone. Kill the one with the fire.", 'urgent', 'hard, scared'),
    ('fireWatchReply', 'g', 'A', None, {}, 'Get away from him! Get back!', 'panic', 'shouting'),
    ('fireWatchReply', 'vet', 'A', V, {}, 'Look away. Shoot the man with the hose.', 'calm', 'gravelly, hard'),
    ('fireWatchReply', 'stick', 'A', ST, {}, 'A medic cannot help him. Nobody can.', 'afraid', 'clipped, shaken'),
    ('fireWatchReply', 'rook', 'A', R, {}, "I can't watch. I can't watch this.", 'afraid', 'young, sobbing'),
    ('fireWatchReply', 'wise', 'A', W, {}, 'Nobody deserves that. Nobody.', 'grief', 'quiet, serious', NJ),
    ('fireWatchReply', 'therm', 'A', None, T, "Don't. You can't put thermite out.", 'afraid', 'flat, grim'),

    # ================= Begging not to go near (fire.ts beg; answered by the leader: CHAIN fireBeg -> fireForce -> fireGo)
    ('fireBeg', 'g', 'A', None, {}, "I'm not going near that! I'm not!", 'panic', 'terrified, shouting'),
    ('fireBeg', 'g', 'A', None, {}, 'Please. Not the fire. Anything but the fire.', 'pleading', 'begging, shaking'),
    ('fireBeg', 'g', 'A', None, {}, 'Shoot me instead. Not that. Not burning.', 'pleading', 'begging, desperate'),
    ('fireBeg', 'g', 'A', None, {}, "No closer! I'm not getting closer!", 'panic', 'terrified, shouting'),
    ('fireBeg', 'vet', 'A', V, {}, 'Not that close. Not to that.', 'afraid', 'gravelly, refusing'),
    ('fireBeg', 'stick', 'A', ST, {}, 'Negative. That distance is not survivable.', 'afraid', 'clipped, refusing, scared'),
    ('fireBeg', 'rook', 'A', R, {}, "I don't want to burn! Please!", 'pleading', 'young, crying'),
    ('fireBeg', 'wise', 'A', W, {}, 'No. Nope. Not for this pay.', 'afraid', 'scared, refusing', NJ),
    ('fireBeg', 'therm', 'A', None, T, 'That stuff goes through plate! No!', 'panic', 'terrified, shouting'),

    # ================= "Kill him now!" (fire.ts rush)
    ('fireRush', 'g', 'A', None, {}, 'Kill him now! Before he reaches us!', 'urgent', 'commanding, desperate'),
    ('fireRush', 'g', 'A', None, {}, 'All guns on the fire! Now!', 'urgent', 'commanding, shouting'),
    ('fireRush', 'g', 'A', None, {}, 'Close and kill! He burns us if we wait!', 'urgent', 'commanding, grim'),
    ('fireRush', 'g', 'A', None, {}, 'Everybody fire! Drop him before he closes!', 'urgent', 'commanding, shouting'),
    ('fireRush', 'vet', 'A', V, {}, 'End him now. Fire needs reach. Take that away.', 'defiant', 'grim, determined'),
    ('fireRush', 'stick', 'A', ST, {}, 'Priority target. All units engage the flame unit.', 'urgent', 'clipped, commanding'),
    ('fireRush', 'rook', 'A', R, {}, 'Kill him! Kill him before he gets here!', 'panic', 'young, desperate, shouting'),
    ('fireRush', 'wise', 'A', W, {}, 'Shoot the fire guy. Everybody. Now.', 'urgent', 'serious, hard', NJ),
    ('fireRush', 'therm', 'A', None, T, 'Thermite! Kill him before he melts us!', 'urgent', 'commanding, desperate'),
    ('fireRush', 'therm', 'A', None, T, "He's got thermite. We end this now!", 'defiant', 'commanding, grim'),
    ('fireRefuse', 'g', 'A', None, {}, 'Not toward the fire! Not me!', 'panic', 'terrified, refusing'),
    ('fireRefuse', 'g', 'A', None, {}, "I can't! I saw what fire does!", 'panic', 'terrified, shouting'),
    ('fireRefuse', 'g', 'A', None, {}, 'You go! You go first!', 'panic', 'terrified, shouting'),
    ('fireRefuse', 'g', 'A', None, {}, "Please, I'll burn! I'll burn!", 'pleading', 'begging'),
    ('fireRefuse', 'vet', 'A', V, {}, "Wrong way. That's the burning way.", 'afraid', 'gravelly, refusing'),
    ('fireRefuse', 'stick', 'A', ST, {}, 'That order is not survivable, sir.', 'afraid', 'clipped, refusing, shaken'),
    ('fireRefuse', 'rook', 'A', R, {}, "I don't want to die like that! Please!", 'pleading', 'young, crying'),
    ('fireRefuse', 'wise', 'A', W, {}, 'You first. Rank has privileges.', 'afraid', 'scared, bitter', NJ),
    ('fireRefuse', 'therm', 'A', None, T, "Thermite goes through plate! I've seen that!", 'panic', 'terrified, shouting'),
    ('fireForce', 'g', 'A', None, {}, 'Move, or I shoot you myself!', 'urgent', 'furious, commanding'),
    ('fireForce', 'g', 'A', None, {}, 'Burn or hang. Your choice. Move!', 'urgent', 'furious, cold'),
    ('fireForce', 'g', 'A', None, {}, "He burns all of us if we don't! Go!", 'urgent', 'desperate, commanding'),
    ('fireForce', 'g', 'A', None, {}, "Go! Now! That's an order!", 'urgent', 'commanding, shouting'),
    ('fireForce', 'vet', 'A', V, {}, 'Go. Or we all burn. Go.', 'calm', 'gravelly, hard'),
    ('fireForce', 'stick', 'A', ST, {}, 'Refusal is noted. So is desertion. Move.', 'urgent', 'clipped, cold'),
    ('fireForce', 'rook', 'A', R, {}, 'Please, just go! We have to!', 'pleading', 'young, desperate'),
    ('fireForce', 'wise', 'A', W, {}, "Go, or I'll tell him where you are.", 'urgent', 'hard, serious', NJ),
    ('fireGo', 'g', 'A', None, {}, 'Going. God help me. Going.', 'afraid', 'terrified, resigned'),
    ('fireGo', 'g', 'A', None, {}, 'Moving! Cover me! Cover me!', 'urgent', 'scared, shouting'),
    ('fireGo', 'g', 'A', None, {}, 'Okay. Okay. Going in.', 'afraid', 'shaking, breathing hard'),
    ('fireGo', 'g', 'A', None, {}, 'Moving up. Stay with me. Stay with me.', 'afraid', 'scared, breathing hard'),
    ('fireGo', 'afraid', 'A', None, {'scared': True}, "Going! Don't let me burn!", 'panic', 'terrified, shouting'),
    ('fireGo', 'afraid', 'A', None, {'scared': True}, 'If I burn, tell my mother.', 'afraid', 'terrified, quiet'),
    ('fireGo', 'grim', 'A', None, {'grim': True}, "With you. Let's end him.", 'defiant', 'grim, determined'),
    ('fireGo', 'grim', 'A', None, {'grim': True}, 'Close the gap. Kill the fire.', 'defiant', 'grim, determined'),
    ('fireGo', 'vet', 'A', V, {}, 'Not like that. Not me. Kill him.', 'defiant', 'gravelly, grim'),
    ('fireGo', 'stick', 'A', ST, {}, 'Proceeding. Under protest. Proceeding.', 'afraid', 'clipped, shaking'),
    ('fireGo', 'rook', 'A', R, {}, 'Going! Oh God, going!', 'panic', 'young, terrified'),
    ('fireGo', 'wise', 'A', W, {}, 'Going. Put that on my headstone.', 'afraid', 'grim, scared', NJ),

    # ================= The sword's arc: amused first, then afraid once he kills with it (notice.ts)
    ('notice', 'swfun', 'A', None, SW, 'Is that a sword? Does he know we have guns?', 'cocky', 'amused, disbelieving', J),
    ('notice', 'swfun', 'A', None, SW, 'He brought a sword. To this.', 'cocky', 'amused, dry', J),
    ('notice', 'swfun', 'A', None, SW, "Ha! He's got a sword! Look at him!", 'cocky', 'laughing, mocking', J),
    ('noticeAsk', 'swfun', 'A', None, SW, 'Do we just shoot him? Is that fair?', 'cocky', 'amused, confused', J),
    ('noticeAsk', 'swfun', 'A', None, SW, 'Does he know what century it is?', 'cocky', 'amused, mocking', J),
    ('noticeAsk', 'swfun', 'A', V, SW, 'Laugh now. Swords still cut.', 'calm', 'gravelly, unimpressed'),
    ('noticeAnswer', 'swfun', 'A', None, SW, 'Let him come. We have rifles.', 'cocky', 'smug', J),
    ('noticeAnswer', 'swfun', 'A', None, SW, "He's an idiot. Shoot the idiot.", 'cocky', 'amused, contemptuous', J),
    ('radioNotice', 'swfun', 'A', None, SW, 'Net, he has a sword. Really. A sword.', 'cocky', 'radio, amused', RADJ),
    ('notice', 'swblood', 'A', None, SWB, "Sword! He's the one cutting us up!", 'panic', 'shouting, scared'),
    ('notice', 'swblood', 'A', None, SWB, "The sword! That's what's killing us!", 'panic', 'shouting, scared'),
    ('noticeAsk', 'swblood', 'A', None, SWB, "That's what's been cutting our guys?", 'afraid', 'scared, disbelieving'),
    ('meleeTurn', 'sword', 'A', None, SW, "Okay. The sword isn't funny anymore.", 'afraid', 'shaken, serious'),
    ('meleeTurn', 'sword', 'A', None, SW, "He's actually killing people with the sword!", 'panic', 'shouting, horrified'),
    ('meleeTurn', 'sword', 'A', None, SW, 'Stop laughing. The sword works. The sword works!', 'panic', 'shouting, scared'),
    ('meleeTurn', 'blade', 'A', None, {'energyBlade': True}, 'That glowing thing cuts through everything!', 'panic', 'shouting, horrified'),
    ('meleeTurn', 'blade', 'A', None, {'energyBlade': True}, 'The light went through his plate. Straight through!', 'panic', 'horrified'),
    ('meleeTurn', 'shovel', 'A', None, {'shovel': True}, "He's killing us with a shovel. A shovel.", 'afraid', 'horrified, disbelieving'),
    ('meleeTurn', 'shovel', 'A', None, {'shovel': True}, 'Nobody laughs at the shovel again.', 'afraid', 'shaken, serious'),
    ('meleeTurn', 'crowbar', 'A', None, {'crowbar': True}, "That crowbar's not a joke. Not anymore.", 'afraid', 'shaken, serious'),
    ('meleeTurn', 'cosh', 'A', None, {'cosh': True}, "The little club. He's beating men to death.", 'afraid', 'horrified, quiet'),
    ('meleeTurn', 'knife', 'A', None, {'knife': True}, "The knife. He's opening people up.", 'afraid', 'horrified, quiet'),
    ('meleeTurn', 'g', 'A', None, {}, "That's not funny anymore. Not funny!", 'panic', 'shouting, scared'),
    ('meleeTurn', 'g', 'A', None, {}, "He's getting close and they're dying!", 'panic', 'shouting, scared'),
    ('meleeTurn', 'g', 'A', None, {}, 'We laughed. Nobody is laughing now.', 'afraid', 'shaken, quiet'),
    ('meleeTurn', 'vet', 'A', V, {}, 'Told you. Never laugh at a blade.', 'calm', 'gravelly, grim'),
    ('meleeTurn', 'stick', 'A', ST, {}, 'Revising the threat level. Severely.', 'afraid', 'clipped, shaken'),
    ('meleeTurn', 'rook', 'A', R, {}, 'I laughed. Why did I laugh?', 'afraid', 'young, shaking'),
    ('meleeTurn', 'wise', 'A', W, {}, 'Okay. I take back every joke.', 'afraid', 'serious, scared', NJ),
    ('meleeTurnReply', 'g', 'A', None, {}, "Keep him at range. Don't let him close.", 'urgent', 'hard, scared'),
    ('meleeTurnReply', 'g', 'A', None, {}, 'Nobody laughs now. Nobody.', 'afraid', 'quiet, grim'),
    ('meleeTurnReply', 'g', 'A', None, {}, 'Shoot him before he reaches you.', 'urgent', 'hard, fast'),
    ('meleeTurnReply', 'vet', 'A', V, {}, 'Range is your friend. Keep range.', 'calm', 'gravelly, flat'),
    ('meleeTurnReply', 'stick', 'A', ST, {}, 'Noted. Melee threat confirmed. Lethal.', 'calm', 'clipped, tight'),
    ('meleeTurnReply', 'rook', 'A', R, {}, "I don't want to be next.", 'afraid', 'young, scared'),
    ('meleeTurnReply', 'wise', 'A', W, {}, 'New rule. Nobody gets close.', 'afraid', 'serious', NJ),

    # ================= Grief by how he died: the thin ones (witness.ts grief; kit.ts deathFlags)
    ('deathSeen', 'burned', 'A', None, {'burned': True}, 'He burned. He just burned.', 'grief', 'horrified, numb'),
    ('deathSeen', 'burned', 'A', None, {'burned': True}, 'The smell. Oh God, the smell.', 'grief', 'retching, horrified'),
    ('deathSeen', 'burned', 'A', None, {'burned': True}, "He burned alive! He burned alive!", 'panic', 'screaming, horrified'),
    ('deathSeen', 'burned', 'A', V, {'burned': True}, "Burned. Don't look. Don't look.", 'grief', 'gravelly, low'),
    ('deathSeen', 'burned', 'A', ST, {'burned': True}, 'Casualty by fire. By fire.', 'grief', 'clipped, shaken'),
    ('deathSeen', 'burned', 'A', R, {'burned': True}, "He was screaming, and then he wasn't.", 'grief', 'young, numb'),
    ('deathSeen', 'burned', 'A', W, {'burned': True}, 'Not like that. Nobody should go like that.', 'grief', 'quiet, serious', NJ),
    ('deathSeen', 'halved', 'A', None, {'halved': True}, 'He cut him in half! In half!', 'panic', 'screaming, horrified'),
    ('deathSeen', 'halved', 'A', None, {'halved': True}, "Two pieces. He's in two pieces!", 'panic', 'horrified'),
    ('deathSeen', 'halved', 'A', V, {'halved': True}, 'Cut clean through. Stay off the blade.', 'grief', 'gravelly, grim'),
    ('deathSeen', 'halved', 'A', ST, {'halved': True}, 'Casualty bisected. Bisected!', 'panic', 'clipped, losing composure'),
    ('deathSeen', 'halved', 'A', R, {'halved': True}, 'His legs are over there! His legs!', 'panic', 'young, hysterical'),
    ('deathSeen', 'halved', 'A', W, {'halved': True}, 'Half of him. He took half of him.', 'grief', 'stunned, quiet', NJ),
    ('deathSeen', 'bladed', 'A', None, {'bladed': True}, "He's cutting us apart! Up close!", 'panic', 'shouting, scared'),
    ('deathSeen', 'bladed', 'A', None, {'bladed': True}, 'He walked right up and cut him!', 'panic', 'shouting, horrified'),
    ('deathSeen', 'bladed', 'A', V, {'bladed': True}, 'Blade work. Keep your distance from him.', 'urgent', 'gravelly, hard'),
    ('deathSeen', 'bladed', 'A', ST, {'bladed': True}, 'Melee casualty. Again.', 'grief', 'clipped, shaken'),
    ('deathSeen', 'bladed', 'A', R, {'bladed': True}, 'He just cut him! He just cut him!', 'panic', 'young, hysterical'),
    ('deathSeen', 'bladed', 'A', W, {'bladed': True}, 'He stabs people. Who stabs people?', 'afraid', 'disbelieving, scared', NJ),
    ('deathSeen', 'ninja', 'A', None, {'ninja': True}, 'What is he, a fucking ninja?!', 'panic', 'shouting, disbelieving'),
    ('deathSeen', 'ninja', 'A', None, {'ninja': True}, 'Two men! With a blade! Who is he?', 'panic', 'shouting, scared'),
    ('deathSeen', 'ninja', 'A', None, {'ninja': True}, "He's cutting through the whole squad!", 'panic', 'screaming'),
    ('deathSeen', 'ninja', 'A', V, {'ninja': True}, "Seen fast. Never this fast.", 'afraid', 'gravelly, shaken'),
    ('deathSeen', 'ninja', 'A', ST, {'ninja': True}, 'Request a new threat category. Ninja. Seriously.', 'panic', 'clipped, unravelling'),
    ('deathSeen', 'ninja', 'A', R, {'ninja': True}, "Is he a ninja? Is that a ninja?", 'panic', 'young, hysterical'),
    ('deathSeen', 'ninja', 'A', W, {'ninja': True}, "Okay. Ninja. He's a ninja.", 'afraid', 'stunned, flat', NJ),
    ('deathSeen', 'apart', 'A', None, {'blownApart': True}, "There's nothing left of him!", 'panic', 'screaming, horrified'),
    ('deathSeen', 'apart', 'A', R, {'blownApart': True}, 'Where is he? Where did he go?', 'panic', 'young, confused, horrified'),
    ('deathSeenReply', 'burned', 'A', None, {'burned': True}, "Don't breathe the smoke. Keep firing.", 'urgent', 'tight, hard'),
    ('deathSeenReply', 'burned', 'A', None, {'burned': True}, 'Kill the man with the fire. Kill him.', 'urgent', 'hard, grim'),
    ('deathSeenReply', 'halved', 'A', None, {'halved': True}, "Don't look at him. Eyes up.", 'urgent', 'tight'),
    ('deathSeenReply', 'bladed', 'A', None, {'bladed': True}, 'Range! Keep him at range!', 'urgent', 'shouting'),
    ('deathSeenReply', 'ninja', 'A', None, {'ninja': True}, 'Ninja or not, he bleeds. Shoot!', 'urgent', 'hard, shouting'),
    ('deathSeenReply', 'ninja', 'A', None, {'ninja': True}, 'Stop saying ninja! Shoot him!', 'urgent', 'furious, scared'),

    # ================= Grenade returns (chatter/returns.ts): thrown back, kicked, sliced, shot
    ('grenadeBack', 'g', 'A', None, {}, "Grenade's coming back! Get down!", 'panic', 'shouting, urgent'),
    ('grenadeBack', 'g', 'A', None, {}, 'Grenade! Ours! Coming back!', 'panic', 'shouting, urgent'),
    ('grenadeBack', 'g', 'A', None, {}, 'Ours is coming back! Move!', 'panic', 'shouting, urgent'),
    ('grenadeBack', 'g', 'A', None, {}, 'He sent the grenade back! Down!', 'panic', 'shouting, urgent'),
    ('grenadeBack', 'throw', 'A', None, {'throw': True}, 'He threw the grenade back! Down! Down!', 'panic', 'shouting, urgent'),
    ('grenadeBack', 'throw', 'A', None, {'throw': True}, 'He caught the grenade! Threw the grenade back!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'throwmine', 'A', None, {'throw': True, 'mine': True}, 'He threw my grenade back! Down!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'kick', 'A', None, {'kick': True}, 'He kicked the frag back! Get down!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'kick', 'A', None, {'kick': True}, 'He kicked the grenade! He kicked the grenade!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'kickmine', 'A', None, {'kick': True, 'mine': True}, 'What the hell! He kicked my grenade!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'kickmine', 'A', None, {'kick': True, 'mine': True}, 'He kicked my grenade back! Down!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'slice', 'A', None, {'slice': True}, 'He cut the grenade in half!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'slice', 'A', None, {'slice': True}, 'He sliced a grenade! He sliced a grenade!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'slicemine', 'A', None, {'slice': True, 'mine': True}, 'He sliced my grenade! Cut in two!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'shot', 'A', None, {'shot': True}, 'He shot it out of the air!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'shot', 'A', None, {'shot': True}, 'He shot the grenade! Mid-air!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'shotmine', 'A', None, {'shot': True, 'mine': True}, 'He shot my grenade! Mid-air!', 'panic', 'shouting, disbelieving'),
    ('grenadeBack', 'flash', 'A', None, {'flash': True, 'mine': True}, 'My flash! He sent my flash back!', 'panic', 'shouting'),
    ('grenadeBack', 'vet', 'A', V, {}, "Grenade's back. Down.", 'urgent', 'gravelly, fast'),
    ('grenadeBack', 'stick', 'A', ST, {}, 'Ordnance returned to sender! Down!', 'panic', 'clipped, shouting'),
    ('grenadeBack', 'rook', 'A', R, {}, 'Why is the grenade coming back?!', 'panic', 'young, terrified'),
    ('grenadeBack', 'wise', 'A', W, {}, 'Return to sender. Great. Down!', 'urgent', 'dry, fast', NJ),
    ('grenadeBackReply', 'g', 'A', None, {}, 'Who does that? Who does that?', 'afraid', 'disbelieving'),
    ('grenadeBackReply', 'g', 'A', None, {}, 'Stop throwing him grenades!', 'urgent', 'furious'),
    ('grenadeBackReply', 'g', 'A', None, {}, "Don't give him any more!", 'urgent', 'shouting'),
    ('grenadeBackReply', 'vet', 'A', V, {}, 'Stop feeding him ordnance.', 'calm', 'gravelly, flat'),
    ('grenadeBackReply', 'stick', 'A', ST, {}, 'Cease grenade use. He returns them.', 'urgent', 'clipped'),
    ('grenadeBackReply', 'rook', 'A', R, {}, 'Can he do that? Is that allowed?', 'afraid', 'young, confused'),
    ('grenadeBackReply', 'wise', 'A', W, {}, 'Keep your grenades. He likes them.', 'cocky', 'dry, sarcastic'),
    ('grenadeBackReply', 'slice', 'A', None, {'slice': True, 'sword': True}, 'He cut a grenade. With a sword.', 'afraid', 'stunned, flat'),
    ('grenadeBackReply', 'shot', 'A', None, {'shot': True}, 'Nobody shoots that well. Nobody.', 'afraid', 'stunned'),

    # ================= Grenade etiquette (conversations.ts): sorry, and angry at a throw too close
    ('fragKilledReply', 'sorry', 'A', None, {}, "Oh God. I'm sorry. I'm so sorry.", 'grief', 'devastated'),
    ('fragKilledReply', 'sorry', 'A', None, {}, "I didn't... I'm sorry. I'm sorry.", 'grief', 'stammering, devastated'),
    ('fragKilledReply', 'vet', 'A', V, {}, "My throw. My fault. I'll carry that.", 'grief', 'gravelly, heavy'),
    ('fragKilledReply', 'stick', 'A', ST, {}, "My error. I'll file the report myself.", 'grief', 'clipped, broken'),
    ('fragKilledReply', 'rook', 'A', R, {}, "I didn't mean to! I didn't mean to!", 'panic', 'young, sobbing'),
    ('fragKilledReply', 'wise', 'A', W, {}, "I... no. No joke. I'm sorry.", 'grief', 'quiet, shaken', NJ),
    ('whoThrew', 'angry', 'A', None, {}, "Who threw that flash? I'll kill him!", 'panic', 'dazed, furious'),
    ('whoThrew', 'angry', 'A', None, {}, "My eyes! Whoever did that, I'll find you!", 'panic', 'dazed, furious'),
    ('watchThrow', 'flash', 'A', None, {'flash': True}, 'Flash! You threw a flash at my feet!', 'panic', 'shouting, furious'),
    ('watchThrow', 'flash', 'A', None, {'flash': True}, 'Not a flash! Not at me!', 'panic', 'shouting, furious'),
    ('watchThrow', 'flash', 'A', None, {'flash': True}, 'Your flash! Right next to me!', 'panic', 'shouting, angry'),
    ('throwSorry', 'g', 'A', None, {}, 'Sorry! Sorry, that was me!', 'afraid', 'guilty, quick'),
    ('throwSorry', 'g', 'A', None, {}, 'My bad! Mine! Sorry!', 'afraid', 'guilty, shouting'),
    ('throwSorry', 'g', 'A', None, {}, 'That was mine. Sorry. Sorry.', 'afraid', 'guilty, quiet'),
    ('throwSorry', 'flash', 'A', None, {'flash': True}, 'Sorry! Shield your eyes! Sorry!', 'afraid', 'guilty, shouting'),
    ('throwSorry', 'vet', 'A', V, {}, 'Mine. Sorry. Shake that off.', 'calm', 'gravelly, brief'),
    ('throwSorry', 'stick', 'A', ST, {}, 'That was my device. Apologies.', 'calm', 'clipped, embarrassed'),
    ('throwSorry', 'rook', 'A', R, {}, "Sorry! I'm sorry! My hand slipped!", 'afraid', 'young, panicked'),
    ('throwSorry', 'wise', 'A', W, {}, 'Okay. That one was me. Sorry.', 'calm', 'sheepish', NJ),
    ('throwAngry', 'g', 'A', None, {}, 'Do that again and I shoot you.', 'defiant', 'furious, cold'),
    ('throwAngry', 'g', 'A', None, {}, 'Throw at him! At him, not me!', 'urgent', 'furious, shouting'),
    ('throwAngry', 'g', 'A', None, {}, 'You nearly killed me!', 'panic', 'furious, shaking'),
    ('throwAngry', 'g', 'A', None, {}, 'Next time, throw farther!', 'defiant', 'furious, shouting'),
    ('throwAngry', 'flash', 'A', None, {'flash': True}, "Sorry doesn't fix my eyes!", 'panic', 'furious, dazed'),
    ('throwAngry', 'flash', 'A', None, {'flash': True}, "I can't see! Thanks for that!", 'panic', 'furious, bitter'),
    ('throwAngry', 'vet', 'A', V, {}, "Throw farther. Or don't throw at all.", 'calm', 'gravelly, cold'),
    ('throwAngry', 'stick', 'A', ST, {}, "That's going in my report. Your name.", 'defiant', 'clipped, furious'),
    ('throwAngry', 'rook', 'A', R, {}, 'You almost got me! Almost!', 'panic', 'young, shaking'),
    ('throwAngry', 'wise', 'A', W, {}, 'Aim at the other guy next time.', 'defiant', 'bitter, dry'),
]

# ================= Wave briefings: many more, by angle, both maps (arrivals.ts ANGLES); radio, 8 words at most.
BRIEF = {
    'first': [
        ('{squad} in position. Target count: one.', None), ('{squad} at the wire. One hostile, per Command.', None),
    ],
    'lostFew': [
        ('In. Last wave came back short.', None), ('Inbound. Gaps in the last wave.', None), ('At the wire. Last wave took losses.', None),
    ],
    'lostMany': [
        ("In. Last wave's gone. All of them.", None), ('Inbound. Nobody from last wave reports.', None), ("At the wire. Last wave's net is silent.", None),
    ],
    'avenge': [
        ("In. This one's for the last wave.", None), ('Inbound. We owe him for last wave.', None), ('At the wire. Last wave gets paid back.', None),
        ('In. Make him pay for last wave.', None), ('Inbound. For the last wave. Every one.', None),
    ],
    'streak': [
        ('In. Losses again. Every single wave.', None), ('Inbound. Every wave comes back short.', None),
        ('At the wire. Back to back losses.', None), ('In. Another wave, another short roster.', None),
    ],
    'tally': [
        ("In. We've lost a barracks today.", None), ("Inbound. Today's losses fill a truck.", None),
        ('At the wire. The list keeps growing.', None), ("In. Too many names on today's list.", None),
    ],
    'again': [
        ('In. They keep sending us.', None), ("Inbound. Next batch. That's us.", None), ('At the wire. Command sends more. Us.', None),
        ('In. Another wave. Same one man.', None), ("Inbound. They're feeding us in. Wave by wave.", None),
    ],
    'late': [
        ("In. Late waves now. Nobody's laughing.", None), ("Inbound. Not many of us left.", None),
        ('At the wire. The barracks are emptying.', None), ('In. Late in the day. Stay close.', None),
        ("Inbound. Whoever's left. That's us.", None),
    ],
    'clean': [
        ('In. Last wave came back whole.', None), ('Inbound. No losses last wave. Somehow.', None),
        ('At the wire. Last wave all walked out.', None),
    ],
    'final': [('In. Final wave. Make this count.', None), ('Inbound. Last wave. Then nothing.', None)],
    '': [('Inbound. Weapons free.', None), ('In. Spreading out.', None), ('At the wire. Going quiet.', None)],
}
OFFICE = {
    'first': ['Morning shift at the lobby. One visitor.', 'First shift in. One unscheduled visitor.', 'Shift one at reception. One man.'],
    'lostFew': ["Next shift's in. Last shift came back short.", "New shift on. Last shift's short-staffed now.", 'Shift change. Last shift lost people.'],
    'lostMany': ["Next shift's in. Nobody from last shift.", "Shift change. Last shift's desks are empty.", 'New shift. Last shift never badged out.'],
    'avenge': ["New shift in. This one's for last shift.", "Next shift. We settle last shift's account.", 'Shift change. Last shift gets avenged.', "Next shift's in. Last shift is owed."],
    'streak': ['Next shift. Losses every shift so far.', 'Another shift. Another empty desk.', 'Shift change. Short-staffed again. Again.'],
    'tally': ["Next shift. Half the floor's gone.", 'New shift. Personnel stopped counting.', 'Shift change. Empty desks outnumber us now.'],
    'again': ["Next shift's in. They keep sending us.", 'Another shift on. Same visitor.', 'Shift change. Still the one visitor.', 'New shift. Overtime for everyone, apparently.'],
    'late': ['Late shift in. Lights are low.', "Night shift. Whoever's left.", "Late shift. Nobody's clocking out tonight.", 'Last shifts now. Keep together.'],
    'clean': ['Next shift. Last shift all clocked out.', 'Shift change. Everyone badged out last time.', 'New shift. Last shift went home whole.'],
    'final': ["Final shift. Nobody's covering after us.", "Last shift in. Building's ours to lose.", 'Final shift on. No relief coming.', 'Closing shift. Lights off after us.'],
    '': ["Next shift's in. Badges on.", 'New shift on the floor.', 'Shift change. Moving in.', 'Fresh shift at reception.'],
}
ASK = {
    'first': [('One man. Why the whole garrison?', None)],
    'lostFew': [('How many is that now?', None), ('And we walk the same road?', None)],
    'lostMany': [('Nobody? Not one?', None), ('The whole wave? Say again.', None)],
    'avenge': [('For them. Copy.', None), ("Pay him back how? He's one man.", None), ("Avenge them? We can't even see him.", R), ('Copy. For them. For all of them.', V)],
    'streak': [('Every wave? Every single one?', None), ("So we're next on the list.", None), ('Is anyone keeping count? Anyone?', R)],
    'tally': [('How many is that today?', None), ('Does anyone have the number?', None), ('Request the running total. For the record.', ST)],
    'again': [('Why us? Why one at a time?', None), ('And who comes after us?', None), ('Great. Taking turns to die.', W, J)],
    'late': [('How many of us are left?', None), ('Is anyone behind us?', None), ('Can we wait for daylight? Please?', R)],
    'clean': [('Nobody? He let them go?', None), ('Then why are we going?', None), ('Lucky them. Who is lucky now?', W, J)],
    'final': [('Last ones? Then we make this count.', None)],
    '': [('Copy. Anything on him?', None), ("What's he carrying?", None), ('Copy. How bad?', ST)],
}
ANSWER = {
    'first': [('One. Nobody believes that either.', None)],
    'lostFew': [('Enough. Stay off the open ground.', None)],
    'lostMany': [('All of them. Every one.', None)],
    'avenge': [('For them. Shoot straight.', None), ("Every round's for them.", None), ('Revenge after. Shoot first.', V), ('Losses noted. Payment is due.', ST)],
    'streak': [('Every one. So be better.', None), ("Then don't be another.", None), ("Every wave. Don't be the next.", V)],
    'tally': [('Too many. Stop counting. Shoot.', None), ("Nobody's counting anymore.", None), ('The total is classified. The total is high.', ST)],
    'again': [("Because we're what's left.", None), ("Because we're next. Move.", V), ('Because the form says so.', ST, J)],
    'late': [('Not many. Stick together.', None), ('Few. Enough. Move.', V), ("I don't want to be last.", R)],
    'clean': [("Don't count on that twice.", None), ('Luck. Luck runs out.', V), ('Statistically, we are due.', ST, J)],
    'final': [('Nobody. So nobody runs.', None)],
    '': [('Eyes open. Mouths shut.', None), ('Move quiet. Shoot first.', None), ('Same as always. Careful.', V)],
}


def brief_rows():
    out = []
    for angle, lines in BRIEF.items():
        crit = {angle: True} if angle else {}
        for text, pers in lines:
            out.append(('waveBrief', angle or 'plain', 'A', pers, crit, text, 'calm', 'radio, clipped, tired' if angle in ('late', 'tally', 'streak') else 'radio, clipped', RAD))
    for angle, lines in OFFICE.items():
        crit = {'office': True, **({angle: True} if angle else {})}
        for text in lines:
            out.append(('waveBrief', f'office{angle.capitalize()}' if angle else 'office', 'A', None, crit, text, 'calm', 'radio, clipped, office-weary', RAD))
    for concept, table in (('waveBriefAsk', ASK), ('waveBriefAnswer', ANSWER)):
        for angle, lines in table.items():
            crit = {angle: True} if angle else {}
            for spec in lines:
                text, pers = spec[0], spec[1]
                extra = dict(RAD)
                if len(spec) > 2:
                    extra.update(spec[2])
                tag = (angle or 'plain') + ({'veteran': 'Vet', 'stickler': 'Stick', 'rookie': 'Rook', 'wiseguy': 'Wise'}.get(pers, ''))
                emo = 'afraid' if angle in ('late', 'streak', 'tally', 'lostMany') else 'calm'
                direct = 'radio, uneasy' if emo == 'afraid' else 'radio, flat'
                if pers == R:
                    direct = 'radio, young, nervous'
                elif pers == V:
                    direct = 'radio, gravelly, flat'
                elif pers == ST:
                    direct = 'radio, clipped, procedural'
                elif pers == W:
                    direct = 'radio, dry, sarcastic'
                out.append((concept, tag, 'A', pers, crit, text, emo, direct, extra))
    return out


# Existing rows edited in place (by id): never moved, never removed.
RETIRE_TEXT = ['Incendiaries need a permit. Does he have one?', "At least we're warm."]
BLOODED_TEXT = ["Blade! He's carrying a sword!", 'Net, be advised. Edged weapon. A sword.']


def words(t):
    return len(re.findall(r"[A-Za-z0-9']+", t))


def main():
    data = json.load(open(LINES))
    have = {r['id'] for r in data}
    by_concept = {}
    for r in data:
        by_concept.setdefault(r['concept'], (r['priority'], r['cooldown']))
    counters = {}
    for r in data:
        m = re.match(r'ch\.garrison\.(\w+)\.(\w+)\.(\d+)$', r['id'])
        if m:
            key = (m.group(1), m.group(2))
            counters[key] = max(counters.get(key, 0), int(m.group(3)))
    new = []
    bad = []
    for spec in ROWS + brief_rows():
        concept, tag, tier, pers, crit, text, emotion, direction = spec[:8]
        extra = spec[8] if len(spec) > 8 else {}
        key = (concept, tag)
        counters[key] = counters.get(key, 0) + 1
        rid = f'ch.garrison.{concept}.{tag}.{counters[key]}'
        if rid in have:
            sys.exit(f'{rid} is already in lines.json')
        if concept in NEW:
            priority, cooldown = NEW[concept]
        else:
            priority, cooldown = by_concept[concept]
        radio = bool(extra.get('radio'))
        allowed = [t for t in tiers(tier) if not FORBID[t].search(text)]
        if not allowed:
            bad.append((rid, text, 'no tier may say it'))
        if words(text) > (8 if radio else 10):
            bad.append((rid, text, words(text)))
        row = {
            'id': rid, 'faction': 'garrison', 'concept': concept, 'criteria': dict(crit), 'unit': None, 'personality': pers,
            'morale_tier': allowed, 'text': text, 'priority': priority, 'cooldown': cooldown, 'radio': radio,
            'interruptible': True, 'emotion': emotion, 'channel': 'radio' if radio else 'shout', 'direction': direction,
        }
        if 'joke' in extra:
            row['joke'] = extra['joke']
        new.append(row)
    # Every new concept: three shared plain rows in every tier (chatter.test.ts, "something for every man to say").
    for concept in NEW:
        for t in ['high', 'medium', 'low', 'desperate']:
            n = sum(1 for r in new if r['concept'] == concept and not r['criteria'] and r['personality'] is None and t in r['morale_tier'])
            if n < 3:
                bad.append((concept, t, f'only {n} plain shared rows'))
    if bad:
        for b in bad:
            print('too long:', *b)
        sys.exit('rows over the word limit')
    seen = {r['text'].lower() for r in data}
    for r in new:
        t = r['text'].lower()
        if t in seen:
            sys.exit(f"repeat: {r['id']} {r['text']}")
        seen.add(t)
    raw = open(LINES).read()
    # In-place edits on the raw text (one row a line), so the diff shows only them and the new rows.
    lines = raw.split('\n')
    edited = 0
    for i, ln in enumerate(lines):
        s = ln.strip().rstrip(',')
        if not s.startswith('{'):
            continue
        r = json.loads(s)
        change = False
        if r['text'] in RETIRE_TEXT and r['criteria'].get('flamer') and not r.get('retired'):
            r['retired'] = True
            change = True
        if r['text'] in BLOODED_TEXT and r['criteria'].get('sword') and 'blooded' not in r['criteria']:
            r['criteria']['blooded'] = True
            change = True
        if change:
            edited += 1
            comma = ',' if ln.rstrip().endswith(',') else ''
            indent = ln[:len(ln) - len(ln.lstrip())]
            lines[i] = indent + json.dumps(r, ensure_ascii=False) + comma
    if edited != len(RETIRE_TEXT) + len(BLOODED_TEXT):
        sys.exit(f'expected {len(RETIRE_TEXT) + len(BLOODED_TEXT)} in-place edits, found {edited}')
    raw = '\n'.join(lines).rstrip()
    assert raw.endswith('}\n]') or raw.endswith('}]'), 'lines.json does not end as expected'
    body = raw[:raw.rindex(']')].rstrip()
    add = ''.join(',\n  ' + json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in new)
    with open(LINES, 'w') as f:
        f.write(body + add + '\n]\n')
    print(f'edited {edited} rows in place; appended {len(new)} rows: {len(data)} to {len(data) + len(new) - 1}')
    json.dump([r['id'] for r in new], open(os.path.join(HERE, '..', 'out', 'chatter-fire', 'new-ids.json'), 'w'))


if __name__ == '__main__':
    main()
