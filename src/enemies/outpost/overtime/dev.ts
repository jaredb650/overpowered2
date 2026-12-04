/** The dev link into Overtime: `/?contract=outpost&dev=1&cmdwave=20&ot=1` starts in round 20, as if round 10's form had been accepted. */
import { DEV_TOOLS } from '../../../core/devflags';

const FLAGS = DEV_TOOLS && typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;

/** `ot=1` asked for, with dev tools on. */
export const forcedOvertime = (): boolean => FLAGS?.get('ot') === '1';
