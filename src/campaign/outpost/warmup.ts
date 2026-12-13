import { BAILIFF_BODIES } from '../../allies/data';
import type { Mission, Script } from '../types';

/** The Outpost's squad and crew ids are their character models. Include cue reinforcements,
 * optional racks and the actual replay kit, even when starting directly at a checkpoint. */
export function outpostWarmup(mission: Mission) {
  const characters = new Set<string>();
  const weapons = new Set(mission.loadout.weapons);
  function collect(script: Script) {
    for (const step of script) {
      if (step.do === 'squad' || step.do === 'vehicle') {
        const members = step.do === 'squad' ? step.men : step.crew ?? [];
        for (const id of members) characters.add(id);
      } else if (step.do === 'battle') {
        for (const id of step.militia) characters.add(id);
      } else if (step.do === 'rack' || step.do === 'give') weapons.add(step.weapon);
    }
  }
  for (const beat of mission.beats) {
    for (const id of beat.checkpoint?.loadout.weapons ?? []) weapons.add(id);
    collect(beat.start ?? []);
    for (const cue of beat.cues ?? []) collect(cue.run);
  }
  // The pilot is staged by the director, outside the squad scripts.
  if (mission.id === 'outpost') characters.add('outpost_commander');
  if (mission.id === 'foreclosure') for (const id of BAILIFF_BODIES) characters.add(id);
  return { characters, weapons };
}
