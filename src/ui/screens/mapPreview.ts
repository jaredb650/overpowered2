import type { ContractDef } from '../../contracts/data';
import { activeOfficeTime } from '../../contracts/officeTime';
import type { MapId } from '../../world/map/maps';
import { div, h, span } from '../dom';

// Still frames from the map sandbox. Only the selected image is requested. No map loaders in the menu.
interface Scene { site: string; objective: string; swarmObjective?: string }
const scenes: Partial<Record<MapId, Scene>> = {
  outpost: {
    site: 'The garrison',
    objective: 'Breach the perimeter, fight through the barracks and hunt down the commanding officer on the roof.',
  },
  holdfast: {
    site: 'Free port of Holdfast',
    objective: 'Land with the 14th Recoveries and push through the salt port under air cover. Call in a Distraint Frame if you need one.',
  },
  chancery: {
    site: 'Chancery Estate',
    objective: 'Infiltrate the estate alone. Use suppressed weapons and thermal vision to reach High Magistrate Vane before dawn.',
  },
  bank: {
    site: 'Brine Central Reserve',
    objective: 'Breach the skylight, drill into the bullion vault and get four bags of gold to the getaway Humvee.',
  },
  desert: {
    site: 'Surplus',
    objective: 'Man the convoy gun, tear through the outer wall and track the Salt King to his crashed cargo plane.',
  },
  airbase: {
    site: 'Valken Airbase',
    objective: 'Steal a bomber with Viper Squad, escort it across the strait and lead the air assault on Fortress Halcyon.',
  },
  openmind: {
    site: 'OpenMind HQ',
    objective: 'Grapple across the skyline, break into the eightieth floor and bring down the compute vault beneath the city.',
  },
  sump_rim: {
    site: 'Tallow Rim',
    objective: 'Fight along the slurry trench with the Bailiffs and descend through the Rendering Works to find what stopped production in Bore 9.',
  },
  crucible: {
    site: 'Reactor complex',
    objective: 'Fight waves of husks and machines across the reactor decks. Adjust the rules to build your own run.',
  },
  killhouse: {
    site: 'Kill House',
    objective: 'Hold the yard and catwalks against human squads. The Commander learns from every wave you defeat.',
  },
  rooftop: {
    site: 'Skyline complex',
    objective: 'Cross skybridges between seven towers as SWAT teams breach the stairwells and gunships close in overhead.',
  },
  badlands: {
    site: 'Surplus salt basin',
    objective: 'Take a Frame, tank or aircraft from the staging pad and break up armoured convoys in the canyons.',
  },
  endless_war: {
    site: 'Iron Bastion front',
    objective: 'Protect the command core with your army. Cross the river and sabotage five enemy facilities to slow the assault.',
  },
  dogfight: {
    site: 'USS Sovereign',
    objective: 'Launch from the carrier, intercept incoming squadrons and spend credits on deck defences. Keep the ship afloat.',
  },
  fort: {
    site: 'The fort',
    objective: 'Defend three rings of walls. Spend each wave’s payout on troops, ammunition, air support and repairs.',
  },
  office: {
    site: 'Regional Processing Office 9',
    objective: 'Break through the lobby barricades and survive shift after shift of armed security teams.',
    swarmObjective: 'Clear the office of husks and machines. Watch the volatile copiers and use the roof to escape the swarm.',
  },
};

/** Office shares a location across two contracts. Its picture follows the menu toggle even before deployment. */
export function mapImage(map: MapId, site: string): HTMLImageElement {
  const file = map === 'office' && activeOfficeTime() === 'day' ? 'office-day' : map;
  const img = h('img', 'mm-photo');
  img.alt = site;
  img.draggable = false;
  img.src = new URL(`./previews/${file}.webp`, import.meta.url).href;
  img.addEventListener('error', () => img.remove());
  return img;
}

export function mapPreview(map: MapId, contract: ContractDef): HTMLElement {
  const scene = scenes[map];
  const site = scene?.site ?? contract.name;
  const objective = contract.faction === 'swarm' && scene?.swarmObjective
    ? scene.swarmObjective : scene?.objective ?? contract.briefing.subject;
  return div('mm-preview',
    div('mm-scene', mapImage(map, site),
      div('mm-scene-label', span('mm-site', site), h('h2', 'mm-name', contract.name))),
    h('p', 'mm-objective', objective),
  );
}
