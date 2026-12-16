# A split in the paint stays on the panel

![Same Brute and camera at one, two and three impacts on the front panel. Earlier response above, new finish below.](plates.webp)

The Brute already had dents, buckling, local marks, flying panels and separate debris. This pass adds a connected fracture pattern to surviving painted shells. Strain builds around each measured position on the deformed mesh. Hairline splits terminate in intact paint. Repeated contact exposes dull metal and narrow bright edges, including in the strip between neighbouring dents.

The study uses three separate takes on a stock Brute at 4.25 m in the range. The forearm stops the first hit, then the front panel takes one, two or three. The captured frames show the panel after the flash. Both passes reported the same contact frames, region, damage and block results. The panel retained 26.5, 14 and 1.5 HP. The next contact can detach it. Run the saved `sources/plate.sh` with the `buckle` profile on a private game port or use the range's Armour setup at quarter speed.

The shell's private deformation buffer already stores a rolled edge value. A second component holds the accumulated strain, capped at 1.9. The drawing pass branches only on loaded fragments and fades out at distance. Pool reuse clears this component before the next hit. No extra draw, shared geometry mutation, random stream, collision change or game damage is involved. This models fractured paint and exposed metal. Fragments on a fully shattered plate still use the conventional debris variants. Helmets with separate optics and borrowed props keep their original finish. Disable with `anatomy4=0`, `gore4=0`, `armourMarks=0` or `plateWear=0`.

Check with `npx vitest run --no-fs-module-cache --maxWorkers=2 src/enemies/armor.test.ts src/enemies/armorFit.test.ts src/render/PlateMotion.test.ts`. The regression test checks spatial spread, overlap, the upper bound, isolation of shared meshes and repeatable reset.
