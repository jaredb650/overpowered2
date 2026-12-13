# Contact detail under load

The existing `?insides=N` setting defaults to six and ranges from zero to 48. Each ranking admits up to N full interiors and, independently, up to N bodies with moving [tissue](tissue.md). A small contact can move on a light interior while a nearby open body keeps its full mesh. Each body can move two patches. Zero disables body patch motion.

A loaded contact gets priority for up to 390 ms at the closest detail level, within eight metres of the player. When a camera is available its frustum must intersect the body's culling sphere. Newer contacts win, then nearer ones, then registration order. Other interiors keep the previous distance order. Rejection retires the transient offsets while preserving the recorded damage. The next hit can compete immediately. `?tissue4=0` restores distance-only ranking.

The pass runs once per Gore update. Direct draws and contacts arriving after ranking can show their first response before the next pass. Resting bodies keep their existing distance thresholds and can update the surface without waking the skeleton. Detached parts retain their own update path.

The [focused tests](../../../src/characters/insideCap.test.ts) use the Husk skeleton and skin. With 64 contacts in 64 ms, six bodies kept motion. After expiry the nearest six had full interiors. Tests also check camera rejection, repeated draws, wake and reuse. These checks count admissions and inspect skin records. They do not measure GPU time.
