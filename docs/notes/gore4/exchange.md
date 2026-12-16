# A glove, a vest and a panel

The [earlier transfer pass](transfer.md) let gloves and chests pick up from the world. The same wet regions can now press against another active humanoid or loose chain. After all the ragdolls have posed, Rapier supplies both surface points and the contact impulse. The receiving bone and its fitted plate get local marks. A glove leaves a palm and four finger strokes on the plate. Carrying both bodies together adds nothing. Sliding more than 43 mm across the same face stretches the mark along the slip. A heavy vest sliding on the floor leaves a second, shorter edge.

A new or upgraded surface bleed supplies one dose. A cut transfers the remaining film to the loose bones, which keep their original owner's identity. A fresh end without a carried dose starts with six seconds. The maker cannot lift its own drag, smear or print. Each exchange spends 39–61% of the donor's remaining dose plus a small fixed amount, capped by what is available. Up to 68% of that spend can travel on the recipient for six seconds at most, within the donor's drying clock. Its world prints are terminal. A transfer creates no wound, emitter, physical impulse or network event.

## Limits

- The pass shares the existing `transfer4=0` and `gore4=0` switches. Only active, eligible chains with actual solver pressure participate. Frozen and baked shapes, filtered pairs and detached equipment outside a chain are excluded. A brief contact can fall between samples.
- The revised limit is 24 collider probes per frame with up to four world and four actor candidates per probe. Up to 32 chains queue for probing. Loaded areas go first, followed by hands, chest and one rotating pickup area. The existing 7 m and 18 m distance bands remain. Up to six atlas paints and six world stamps run per frame.
- One dose fits per bone. Contact locations use the nearest matching skin triangle within 10 cm of the capsule point. Loose pieces borrow a free layer from the existing 32-layer atlas and yield it first under pressure. Separate plate marks use the existing gear slots on complete characters. The finger spacing approximates a hand capsule.

## Focused check

The test uses isolated hand and chest chains from the standard humanoid rig, real Rapier steps, a flat UV grid and a fitted plate. It checks pressure, co-motion, slide direction, finger gaps, a terminal panel print, a five-minute delay, split ownership, atlas reuse, drag pickup and unchanged recipient velocity. These are simulation and texture checks. They do not measure rendered appearance or frame rate.

```sh
npx vitest run --no-fs-module-cache --maxWorkers=2 src/gore/{wetPairs,wetContact,surfaceBlood,blood}.test.ts \
  -t 'transfer between loaded|secondary contact film|pressure contact|fresh drag|replenish its own'
```
