# Loose fragments

The two bright, round pieces beside the separating forearm came from the shared `meat` mesh. Its random pale vertices spread into large patches under a strong clearcoat. The long pale shapes are a separate shaft and sliver. They can leave together in the same orientation.

[Fragment surfaces](../../../src/gore/fragmentSurface.ts) reuse all 92 vertices and 180 triangles of the meat mesh. Six sections form an uneven bundle with a recessed torn face and two lighter seams. The shaft and sliver bend towards their tips. Each shape fits its original bounds so the same boxes still determine floor clearance and collisions. The pieces retain their original release times, spin, instance slots and draw counts. Close together, the same underlying shape can still be visible twice.

The material varies the grain by instance slot. Its coordinates turn with the piece and fine relief fades with pixel coverage. Exposed bone keeps patches of ivory between darker stains. The shared short gut piece also receives the flesh material. The existing burn and drying blends follow the changes to colour and roughness. There are no new textures or per-frame CPU updates. Use `?viscera4=0` for the previous meshes and materials.

[The focused tests](../../../src/gore/fragmentSurface.test.ts) compare the boxes, draw objects, seeded UUIDs and random draw count across that switch. They also check mesh closure, inward folds, shading normals and the order of shader operations.

![Matched range renderings of the same sword separation and head scene, earlier loose fragments on the left and revised materials on the right](motion.webp)

The top pair shows the same frame of a live sword separation. The bottom pair shows a separate head scene in the same capture sequence. Left uses the previous fragment materials. Right uses the new pass. Both include the new [moving facial tissue](facial-motion.md) and [limb bands](separation.md).
