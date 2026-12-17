# Checkpoint 8 · Partial chains

A high cut can leave the upper section with shoulders attached but without a pelvis. The previous socket check depended on a root at the hips. The [Range fixture](../../../tools/scripts/recovery-coils.mjs) with `TAKE=split LEVEL=1.2 N=95 SKIP=0` reproduced a section rooted at the spine (1), with a rigid chest (2) and upper arms (5 and 8). The vest was missing. The same fixture now shows the vest on that section and no vest on the lower body.

[Self contact](../../../src/gore/rag.ts) follows a surviving rigid chest. The chin check likewise follows a head still joined to that chest. Separate arms and isolated heads do not grow new body surfaces. Contacts between cut siblings still have their original brief release period.

The [fold tests](../../../src/gore/selfContact.test.ts) now cover both shoulders and the head on chains starting at the hips, spine and chest. All six new cases recorded zero solver impulse before the fix. All six now exchange force and stay within the existing 5 cm maximum joint gap during the deliberately forced fold. TypeScript and 221 tests in 13 files passed.
