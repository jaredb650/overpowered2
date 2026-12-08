/**
 * OWNER: the CO-OP builder (what guests must be told about Elites). Empty on purpose.
 *
 * What already crosses the wire: every Elite id (net/world/wire.ts `ENEMY_IDS`, appended), so a guest builds the same body,
 * plates and look (`dressElite` runs from `EnemyManager.spawn` on every screen), the shield flag and its fold (each screen
 * folds its own from the walls), and every attack by name with the host's aim (net/world/attacks.ts).
 *
 * Not yet sent: anything a later module keeps on `Soldier.elite` (fire stage, extinguisher, advisor leaps), adaptations, and
 * radio lines whose rows a guest cannot find. See module.ts.
 */
import type { EliteModuleFactory } from './module';

export const coop: EliteModuleFactory = () => ({});
