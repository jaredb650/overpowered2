# Checkpoint 1 · Body contact

Built on the [Gore 12 audit](audit.md). The chest's outer surface is too wide at the shoulder joint to turn on every pair. The head also shares a pivot with a neck welded to the chest.

- Rapier now solves the skull against the chest and lets the skull rotate around its own neck. An open neck joint adds a lightweight front contact for the chin and visor. A locked head remnant sheds it.
- Upper arms meet a massless, inset chest capsule that leaves room for the sockets. Wrists and forearms keep the full trunk and face contacts even if they touch at animation release. A chest in a crowd keeps its original outer hull. Socket tags repeat after 220 chains. Matching tags still collide at the narrower shoulder surface.
- The reflex can push each wrist toward a moving guard or wound target. Equal opposite impulses at one world point let contact stop the hand. Losing an arm or dying breaks the reach. An interrupted push releases its elbow drive.
- The original standing crowd filters, missing limb paths, sleep geometry and gameplay hit shapes remain. The contact shapes approximate the body. They cannot guarantee separation of every decorative vertex or prop.

## Measured

The 32 standard cases at each rate used the same [probe](../../../tools/scripts/recovery.probe.ts) as the reference. Each cell counts frames with more than 35 mm of overlap on the driven bones. The shoulder seam is excluded. Active frame counts differ because the two versions settle or get up at different times.

| Rate | Active samples before / now | Forearm before / now | Hand before / now | Head before / now |
| --- | ---: | ---: | ---: | ---: |
| 30 Hz | 1,950 / 1,972 | 589 / 0 | 376 / 1 | 21 / 0 |
| 60 Hz | 3,937 / 4,068 | 1,163 / 0 | 708 / 1 | 26 / 0 |
| 120 Hz | 8,368 / 8,331 | 2,313 / 0 | 1,463 / 0 | 0 / 0 |

In the six stress cases, two forearm samples at 120 Hz still exceed that threshold on entry. The [force tests](../../../src/gore/selfContact.test.ts) check actual contact impulse in addition to distances. 372 tests in 22 files and TypeScript passed.

In the Range, a forced neck fold repeatedly turns the head for 0.43 s. On the Trooper, 23 frames previously had at least one head vertex inside a small chest ellipsoid, reaching 14.7% of vertices at frame 18. None did in this take. The check uses vertices with at least 97% head influence, a center of (0, 106, 0) mm in chest space and radii of (137, 139, 106) mm. This catches gross clipping through the center of the torso. It does not measure the whole armor surface.

Reproduce with [recovery-range.mjs](../../../tools/scripts/recovery-range.mjs), the Range and `TAKE=neck DETAIL=1 N=72 EYE=0.96,0.27,0.49 FOV=43 FOCUS=head FOLLOW=0.64 SKIP=1`. Compare `?recovery=0` with the default. The test removes the handheld prop to keep the wrist visible. Use `ARMED=1` to retain it.
