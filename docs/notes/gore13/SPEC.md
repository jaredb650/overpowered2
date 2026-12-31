> **Saved as the goal, 2026-12-27.** Owner's orders with it: do every phase and every box without stopping to ask, then show proof (photos and films).
> The "performance and co-op" box is split in two. **Performance** belongs to this job. **Co-op compatibility** is a separate second phase that starts only
> after the owner has approved the single-player system and it is on the public site. No co-op suite runs before that. Pushing still needs the owner's word.

# Gore 13 — Volumetric Flesh & Destructible Anatomy

## 1. Vision

Transform the existing gore system so that characters feel like solid, densely constructed bodies composed of independently destructible layers of skin, fat, muscle, connective tissue, bone and organs.

The primary visual reference is [Osmg's 3D Flesh demonstration](https://x.com/Osmg900/status/2136879709401313626), specifically its chest destruction, facial deformation, peeling flesh, dangling material and persistent anatomical damage.

**Ignore the reference's blood simulation entirely.** Preserve OP2's existing blood technology.

The fundamental objective is to eliminate the impression that our characters are hollow shells wrapped around skeletons. Every destructive impact should communicate physical volume, material thickness, weight and structural damage.

We already have an extraordinarily sophisticated foundation. This overhaul should make that sophistication unmistakably visible during ordinary gameplay.

---

## 2. Absolute visual priorities

In order of importance:

1. **Eliminate artificial black wound edges completely.**
2. Establish convincing physical thickness throughout every anatomical layer.
3. Create dense, substantial, deformable peeling skin and flesh.
4. Replace the appearance of hollow muscle shells with substantial muscle masses.
5. Improve the dimensionality and progressive destruction of chest cavities.
6. Expand dynamic facial and cranial destruction.
7. Introduce independently destructible, physically dangling clothing.
8. Make surviving material respond to subsequent damage and body movement.
9. Maintain visual coherence across living characters, ragdolls, corpses and detached pieces.

Every improvement must be evaluated from ordinary gameplay distances as well as extreme close-ups.

---

# 3. Eliminate the black edges

**This is a non-negotiable requirement.**

The existing black and nearly black boundaries surrounding damaged areas substantially undermine the quality of the entire gore system.

These boundaries make otherwise sophisticated geometry resemble cutout textures, artificial holes, disconnected layers and paper-thin surfaces.

### 3.1 Remove artificial darkening

Audit every material, shader and rendering pass responsible for:

- Black wound outlines.
- Artificially darkened circular borders.
- Near-black backing geometry.
- Uniformly dark cavity interiors.
- Excessive contact shadowing.
- Excessive ambient occlusion.
- Black gaps between anatomical layers.
- Dark seams between generated and original geometry.
- Black undersides of peeled flesh.
- Artificially suppressed reflections on exposed tissue.

Remove or fundamentally redesign any technique responsible for these artifacts, regardless of how deeply embedded it is in the current implementation.

Previous artistic decisions regarding wound darkness should be reconsidered.

### 3.2 Replace darkness with physical definition

Depth should primarily be communicated through:

- Actual overlapping geometry.
- Self-occlusion.
- Visible cross-sections.
- Directional lighting.
- Material-dependent reflections.
- Surface curvature.
- Anatomical color variation.
- Localized contact shadows.
- Subtle warm light transmission through thin tissue.

Deep cavities should retain natural shadows. The perimeter of an opening must never acquire a continuous black outline simply because it is an opening.

### 3.3 Interior lighting

Develop a dedicated lighting response for exposed anatomy that preserves:

- Warm underlying flesh coloration.
- Readable muscle fibers.
- Pale fat deposits.
- Visible bone surfaces.
- Moisture-dependent highlights.
- Distinct separation between overlapping layers.

Prevent ambient occlusion, material darkening and baked shadows from compounding into featureless black surfaces.

Preserve readability under blue nighttime lighting, daylight, interior lighting, weapon lights and harsh directional lighting.

### 3.4 Acceptance criteria

- No continuous artificial black borders around wounds.
- No black paper-like edges when viewed obliquely.
- No unexplained black triangles or exposed backing surfaces.
- No uniformly black undersides on detached or hanging material.
- Natural shadowing remains present within genuinely recessed areas.
- Wounds remain readable without requiring additional blood coverage.

---

# 4. Volumetric anatomical layers

## 4.1 Fundamental construction

Every destructible anatomical layer must possess convincing physical volume.

When a layer is breached, its newly exposed boundary must reveal a substantial cross-section.

A fragment viewed completely edge-on should remain visibly substantial.

The implementation may use locally generated geometry, procedural solid reconstruction, volumetric fields, fitted anatomical meshes, tetrahedral representations or a hybrid approach.

The visual result takes precedence over preserving the existing representation.

## 4.2 Target layer thickness

Initial artistic targets for a standard humanoid:

| Material | Target visible thickness |
|---|---:|
| Lightweight clothing | 1–3 mm |
| Heavy clothing | 3–7 mm |
| Leather and reinforced fabric | 4–9 mm |
| Skin with attached subcutaneous tissue | 8–15 mm |
| Scalp with underlying tissue | 8–13 mm |
| Fat deposits | 5–25 mm |
| Facial muscle | 5–15 mm |
| Chest muscle | 20–40 mm |
| Abdominal muscle | 15–35 mm |
| Major limb muscle | 15–50 mm |
| Skull | 5–10 mm |

These are artistic starting points. Thickness must vary according to anatomical location, character proportions, body composition, damage and deformation.

Avoid mechanically stacking every maximum thickness into the same location.

### 4.3 Cross-sectional geometry

Every exposed edge should support:

- An exterior surface.
- A continuous connecting wall.
- An interior surface.
- Irregular thickness.
- Rounded and folded boundaries.
- Material-specific internal coloration.
- Small variations in density and structure.

The cross-section must remain connected while the material moves.

Avoid uniform extrusion distances, perfectly perpendicular sidewalls and identical layered rings.

---

# 5. Dense, physically convincing skin peeling

## 5.1 Visual objective

**Peeling skin must feel thick, heavy, dense and substantial.**

A peeled section should resemble a piece of soft, flexible material carrying underlying fat and connective tissue.

It must never resemble:

- Paper.
- A decal.
- A thin rubber sheet.
- A flat hanging triangle.
- A weightless ribbon.
- A piece of ordinary fabric painted red.

The reference's partially peeled skull is a particularly important target. The viewer should immediately recognize the thickness of the surviving covering and understand where it separated from the underlying anatomy.

## 5.2 Three-dimensional construction

A peeled section should contain three distinct visible surfaces.

### Exterior

- Original character skin.
- Original texture coordinates.
- Existing scars and markings.
- Hair and facial details where applicable.
- Existing damage and discoloration.
- Material continuity with the surrounding body.

### Cross-section

- Irregular skin thickness.
- Pale connective tissue.
- Uneven fat deposits.
- Torn fibers.
- Rounded, compressed and stretched edges.
- Localized separation between constituent layers.

### Underside

- Fleshy internal material.
- Uneven subcutaneous fat.
- Small attached muscle fragments.
- Visible connective structures.
- Appropriate moisture and surface response.

The underside should have independent geometry and material definition.

## 5.3 Scale

Support a wide range of peeling sizes.

| Category | Approximate extent |
|---|---:|
| Small torn lip | 1–3 cm |
| Localized flap | 3–7 cm |
| Substantial peeled section | 7–15 cm |
| Major facial or torso peel | 12–25 cm |
| Catastrophic separation | Anatomically available surface |

Large wounds should be capable of producing correspondingly large surviving sections.

Existing small-fragment restrictions must not prevent major wounds from developing substantial hanging material.

## 5.4 Physical behavior

Peeling flesh should exhibit:

- Meaningful mass.
- Gravity.
- Rotational inertia.
- Elastic resistance.
- Internal damping.
- Bending resistance.
- Local compression.
- Stretching near attachments.
- Thickness preservation.
- Delayed movement relative to its parent body.
- Collision with adjacent anatomy.

A heavy flap should lag behind a sudden movement, swing through its resting position, fold against the body and gradually settle.

It should visibly deform around the underlying skull, shoulder, ribs or limb.

Thicker material should bend more reluctantly and carry greater momentum.

### 5.5 Attachment behavior

Support:

- Broad attached roots.
- Multiple independent attachment points.
- Narrow surviving bridges.
- Partially detached corners.
- Progressive attachment failure.
- Stretching connective fibers.
- Secondary tears.
- Complete separation.

A partially peeled section must remain physically connected to the specific surviving material that supports it.

When that material is destroyed, the flap should lose the corresponding support.

### 5.6 Persistent deformation

A folded section may remain folded.

A stretched attachment may permanently elongate.

A compressed section may retain an irregular crease.

Damage should leave persistent changes to the material's resting shape instead of consistently returning it to its original undeformed geometry.

---

# 6. Subcutaneous fat and connective tissue

Introduce a clearly distinguishable intermediate layer between skin and muscle.

## 6.1 Appearance

Subcutaneous material should provide:

- Pale yellow, cream and pink coloration.
- Irregular clustered deposits.
- Rounded lobules.
- Uneven thickness.
- Soft transitions into underlying muscle.
- Localized fibrous connections.

Its appearance should vary considerably across the body.

Avoid a perfectly uniform yellow outline surrounding every injury.

## 6.2 Physical behavior

Fat and connective tissue should:

- Remain attached to peeled skin.
- Separate unevenly from muscle.
- Compress between contacting surfaces.
- Stretch across newly opened gaps.
- Remain partially attached during progressive separation.
- Break into irregular pieces under additional damage.

The layer should contribute significantly to the perceived density of peeled material.

## 6.3 Material separation

It must be possible for:

- Skin to separate while fat remains attached to the body.
- Fat to separate together with skin.
- Muscle to become exposed beneath surviving fat.
- Connective tissue to temporarily hold otherwise detached material.

These outcomes should follow the local damage and remaining structural connections.

---

# 7. Volumetric muscle overhaul

## 7.1 Fundamental objective

Replace the current visual impression of a thin muscle shell surrounding the skeleton.

Muscle must feel like substantial material occupying the available space between skin and bone.

The chest is the highest-priority region.

## 7.2 Anatomical muscle masses

Introduce recognizable, individually shaped muscle volumes throughout the humanoid body.

### Torso

- Left and right pectoral masses.
- Abdominal sections.
- Oblique muscles.
- Shoulder and deltoid masses.
- Intercostal tissue.
- Back muscle groups.
- Trapezius and neck musculature.

### Arms

- Biceps.
- Triceps.
- Forearm muscle groups.
- Shoulder connections.
- Tendon transitions.

### Legs

- Quadriceps.
- Hamstrings.
- Calf muscles.
- Major thigh muscle groups.
- Tendon transitions.

### Head and neck

- Cheek musculature.
- Jaw musculature.
- Facial connective tissue.
- Neck muscle bundles.

These masses should conform to the character's existing anatomy and proportions.

## 7.3 Muscle cross-sections

When exposed or destroyed, muscle should reveal:

- Thick irregular sectional walls.
- Directional muscle fibers.
- Torn bundles.
- Rounded surviving masses.
- Pale tendons and internal connective structures.
- Uneven compression.
- Deep recesses between neighboring muscle groups.

Eliminate the appearance of a single uninterrupted red sheet stretching across the chest.

## 7.4 Independent destruction

Damage should be capable of:

- Removing a portion of one muscle.
- Separating adjacent muscle groups.
- Exposing bone beneath surviving muscle.
- Tearing a muscle away from one attachment.
- Leaving a portion suspended from another attachment.
- Destroying deeper muscle independently of surrounding skin.

Material removal must leave newly generated internal surfaces wherever the remaining volume is exposed.

## 7.5 Dynamic behavior

Surviving muscle masses should respond to:

- Recoil.
- Sudden changes in body velocity.
- Ragdoll motion.
- Gravity.
- Ground contact.
- Compression against bone.
- Subsequent impacts.

Partially detached muscle should feel heavier, denser and less flexible than peeled skin.

Where appropriate, surviving muscle may protrude beyond the character's original silhouette.

---

# 8. Chest cavity reconstruction

## 8.1 Reference objective

The chest destruction visible at approximately **0:03–0:08** in the reference should establish the visual standard.

The viewer should be able to identify several distinct layers simultaneously.

1. Torn clothing.
2. Peeled skin.
3. Exposed fat.
4. Thick, damaged muscle.
5. Broken ribs and sternum.
6. Surviving organs.
7. Deeper anatomy and the rear cavity wall.

Each layer should possess independent depth, boundaries, material response and movement.

## 8.2 Preserve interior volume

Rework the existing chest blowout behavior.

A substantial opening in the front of the chest should not automatically consume an equally large volume throughout the torso.

Independently calculate:

- Exterior opening dimensions.
- Skin separation.
- Muscle destruction.
- Internal channel dimensions.
- Bone destruction.
- Organ damage.
- Exit wound dimensions.
- Remaining rear-wall thickness.

Allow large front-facing cavities to coexist with substantial surviving internal anatomy.

## 8.3 Progressive chest destruction

### Stage 1 — Surface rupture

- Clothing splits and lifts.
- Skin opens.
- Fat becomes visible.
- Muscle begins to tear.
- The surrounding body retains most of its original volume.

### Stage 2 — Developed opening

- Skin folds outward.
- Thick muscle cross-sections become exposed.
- Individual ribs become visible.
- Surviving tissue remains attached between ribs.
- The cavity retains significant internal depth.

### Stage 3 — Major chest destruction

- Larger sections of exterior material separate.
- Muscle groups rupture independently.
- Ribs fracture and become displaced.
- Internal organs become clearly visible.
- Hanging sections alter the external silhouette.

### Stage 4 — Severe structural destruction

- Additional ribs separate.
- Portions of organs become exposed, damaged or displaced.
- Internal attachments fail.
- Remaining anatomical material moves independently.
- The rear cavity wall becomes increasingly visible.

### Stage 5 — Complete penetration

- A genuine opening through the torso becomes possible.
- Remaining anatomy follows the actual path of destruction.
- Broken rib ends retain their physical shape.
- Surviving tissue and clothing hang from the remaining structure.

Actual damage severity should determine whether intermediate stages are skipped.

## 8.4 Asymmetry

Avoid defaulting to centered, circular or symmetrical chest destruction.

Support:

- One-sided chest collapse.
- Localized pectoral destruction.
- Exposed ribs on one side.
- Partial sternum destruction.
- Different amounts of surviving muscle on either side.
- Irregular openings extending toward the shoulder or abdomen.
- Oblique internal channels.

An opening should reflect the location, direction, energy and history of the damage.

---

# 9. Rib cage and bone destruction

## 9.1 Individual structural elements

Improve the visual and physical independence of:

- Individual ribs.
- Sternum.
- Clavicles.
- Shoulder structures.
- Vertebral sections.
- Cranial plates.
- Major limb bones.

## 9.2 Broken bone appearance

Exposed broken bone should feature:

- Visible cortical thickness.
- Irregular fracture surfaces.
- Distinct internal material.
- Split and splintered ends.
- Surviving attached tissue.
- Directionally appropriate displacement.

Avoid perfectly aligned, uniformly cut bone ends across a large cavity.

## 9.3 Partial attachment

Broken sections should be capable of remaining suspended by:

- Muscle.
- Connective tissue.
- Cartilage.
- Remaining bone connections.
- Surrounding skin.

A broken rib may move slightly independently of its neighbors while retaining one end of its attachment.

Subsequent damage may remove the remaining attachment.

---

# 10. Dynamic head and facial destruction

## 10.1 Visual objective

The reference sequences at approximately **0:17–0:22** and **0:35–0:41** should guide this work.

Severe head damage should produce highly recognizable, asymmetric changes to the character's silhouette.

Preserve the character's visual identity wherever surviving anatomy permits.

## 10.2 Independent anatomical layers

Support separate destruction and displacement of:

- Hair.
- Scalp.
- Facial skin.
- Subcutaneous tissue.
- Facial muscle.
- Skull.
- Jaw.
- Teeth.
- Nose.
- Ears.
- Eyes.
- Underlying interior anatomy.

These layers must be able to separate at different distances from the same impact.

## 10.3 Scalp peeling

Introduce substantial scalp sections that:

- Retain original hair and surface appearance.
- Possess a thick, irregular underside.
- Expose the skull beneath.
- Curl and fold outward.
- Hang alongside the head.
- React to rapid head movement.
- Settle against the face or neck.
- Tear away under additional damage.

A peeled scalp should visibly wrap around the curvature of the remaining skull.

## 10.4 Facial peeling

Support localized and extensive facial separation.

Possible outcomes include:

- A cheek partially peeled away.
- Skin hanging below the jaw.
- A section of facial covering folded sideways.
- A partially exposed skull beneath surviving facial features.
- A displaced facial section retaining neighboring features.
- Several interconnected sections moving independently.

Avoid relying exclusively on small, isolated facial fragments.

## 10.5 Cranial destruction

Expand the existing head fracture system to produce:

- Irregular missing portions.
- Asymmetric destruction.
- Partial cranial plates.
- Hinged skull fragments.
- Surviving sections of the original head.
- Different fracture depths.
- Multiple interacting fractures.
- Progressive collapse of weakened regions.

Reduce the frequency of visually repetitive circular tunnels and identical missing crowns where damage conditions allow.

## 10.6 Persistent movement

The head should continue to exhibit convincing secondary motion during:

- Walking.
- Staggering.
- Turning.
- Falling.
- Ragdoll movement.
- Getting back up.
- Being dragged.
- Additional impacts.

The damaged silhouette should remain coherent throughout these transitions.

---

# 11. Independent clothing destruction

## 11.1 Separate clothing from skin

Clothing must behave as a distinct material layer wherever the character design supports it.

A shirt should be capable of tearing farther than the underlying skin.

A sleeve should remain partially attached to a damaged arm.

A piece of clothing may survive even when the flesh beneath it has been removed.

## 11.2 Large-scale fabric peeling

Support:

- Torn shirt fronts.
- Hanging sleeves.
- Loose sections of trousers.
- Folded collars.
- Partially detached pockets.
- Torn uniforms.
- Ripped straps.
- Separated armor coverings.
- Hanging sections of masks and headgear.

Preserve the original material, texture coordinates, patterns, seams and color of each surviving section.

## 11.3 Fabric physics

Clothing should possess:

- Lower mass than skin.
- Greater flexibility.
- Reduced bending resistance.
- Independent folding.
- Flutter during rapid movement.
- Gravity-driven sagging.
- Collision with body surfaces.
- Secondary tearing.
- Persistent creases.

Fabric should visibly separate from the underlying body when the attachment is damaged.

## 11.4 Material distinctions

| Material | Behavior |
|---|---|
| Cotton | Soft, flexible, irregular fraying |
| Denim | Heavier folds and stronger remaining strips |
| Tactical fabric | Stiffer, structured folds |
| Leather | Thick, resistant bending |
| Rubber | Elastic deformation and recoil |
| Plastic armor | Cracking, bending and hinged fragments |
| Metal armor | Rigid deformation and mechanical separation |

## 11.5 Integration with major wounds

Major blowouts, explosions, large openings and catastrophic destruction must directly inform the clothing destruction system.

Generate clothing separation from the final extent of the damaged area.

A large chest opening produced by several individual pellets must be recognized as a large opening by the fabric system.

---

# 12. Unified destruction and material ownership

## 12.1 Shared damage representation

Establish a coherent representation of the final destroyed region that can inform every participating material layer.

Each affected section should understand:

- Which material has been removed.
- Which material survives.
- Which underlying structures are exposed.
- Which surfaces remain connected.
- Which attachment points have failed.
- Which sections should deform, hang or detach.
- Where the newly exposed cross-sections belong.

Prevent separate destruction systems from producing contradictory geometry.

## 12.2 Per-layer boundaries

Each layer should derive its own irregular boundary from the shared damage region.

For example, a single impact may produce:

- A broad clothing tear.
- A narrower skin opening.
- A partially peeled skin flap.
- An asymmetric muscle cavity.
- Two broken ribs.
- A much narrower internal channel.
- A small exit wound.

The relationship between these boundaries is a major contributor to perceived depth.

## 12.3 Material continuity

When material separates:

- Preserve its original appearance.
- Preserve existing wounds.
- Preserve existing surface history.
- Preserve deformation where appropriate.
- Preserve momentum.
- Transfer ownership of attached secondary material.
- Remove the corresponding material from its original location.

Avoid duplicated geometry, regenerating destroyed tissue, floating fragments and disconnected roots.

---

# 13. Progressive and repeatable destruction

Every previously damaged area should remain responsive to additional damage.

A subsequent impact should be capable of:

- Expanding an existing wound.
- Joining adjacent openings.
- Removing a surviving tissue bridge.
- Detaching a hanging skin flap.
- Tearing through dangling clothing.
- Breaking an exposed rib.
- Destroying previously exposed muscle.
- Removing additional underlying anatomy.
- Altering an existing fracture.
- Independently damaging a detached section.

Previously generated material should participate in subsequent destruction whenever supported by the active detail budget.

Avoid replacing developed wounds with unrelated generic damage outcomes.

---

# 14. Secondary motion and material weight

Different materials must communicate different physical properties.

| Property | Fabric | Skin and fat | Muscle | Bone |
|---|---|---|---|---|
| Mass | Low | Medium | High | High |
| Flexibility | Very high | Medium | Low–medium | Minimal |
| Stretch | Low | Medium–high | Medium | Minimal |
| Damping | Low | Medium | High | Attachment-dependent |
| Folding | Extensive | Moderate | Limited | None |
| Thickness retention | Low | High | Very high | Rigid |

### Required interactions

- A character abruptly turns and dangling flesh follows with visible delay.
- A falling body compresses exposed material against the ground.
- A loose section swings forward when a character stops.
- A hanging piece folds against a neighboring limb.
- Remaining attachments stretch under the weight of suspended material.
- A secondary impact redirects existing motion.
- Detached pieces inherit their actual movement.

Prevent excessive bouncing, chaotic vibration, rubber-like oscillation and perpetual movement.

Material should settle naturally.

---

# 15. Silhouette and visual readability

The destruction must remain obvious without requiring a close-up inspection.

### At 1 meter

- Individual anatomical layers are distinguishable.
- Cross-sections show meaningful thickness.
- Material transitions are coherent.
- Fine tissue and surface detail are visible.

### At 3 meters

- The viewer can distinguish hanging skin from clothing.
- Chest cavities have visible depth.
- Broken ribs remain recognizable.
- Facial destruction changes the head's shape.
- Loose material moves independently.

### At 5–10 meters

- Major damage alters the character's silhouette.
- Large missing areas remain obvious.
- Substantial hanging material remains visible.
- Different destruction outcomes are distinguishable.

Prioritize larger structural forms before microscopic detail.

---

# 16. Performance and technical architecture

Preserve OP2's ability to sustain large encounters.

Use localized simulation around damaged regions wherever practical.

### Recommended approaches

- Procedurally generated solid cross-sections.
- Localized volumetric reconstruction.
- Existing tetrahedral tissue infrastructure.
- Connected-component analysis.
- Position-based or constraint-based deformation.
- Material-specific bending and stretch constraints.
- Persistent damage masks.
- Shared geometry and material resources.
- Reusable simulation buffers.
- Sleeping secondary motion.
- Distance-dependent detail.
- GPU-assisted deformation where beneficial.

### Detail hierarchy

**Close range**

Full anatomical thickness, separate material layers, dynamic attachments, detailed cross-sections and secondary destruction.

**Medium range**

Simplified volumetric sections, reduced simulation resolution and retained major flaps.

**Long range**

Preserved damaged silhouette, simplified geometry and settled deformation.

### Requirements

- No visible regeneration during LOD changes.
- No disappearance of major damage when a body falls asleep.
- No substantial simulation work for intact characters.
- No unbounded accumulation of active secondary physics.
- Preserve deterministic gameplay behavior.
- Preserve co-op compatibility.
- Preserve existing character pooling and lifecycle behavior.
- Maintain compatibility with the existing gore quality settings.

Performance optimizations must preserve the principal visual characteristics of the overhaul.

---

# 17. Existing systems to build upon

The following existing systems should serve as foundations wherever appropriate.

| System | Responsibility |
|---|---|
| `SurfaceWoundBook` | Persistent damage history |
| `SolidShell` | Localized solid wound geometry |
| `SolidMotion` | Deformable volumetric wound simulation |
| `TearBuilder` | Generated wound walls and exposed boundaries |
| `PeelField` | Separation of original surface material |
| `IslandMesh` | Detached material construction |
| `ClothStrip` | Flexible garment simulation |
| `FibreSeam` | Progressive connective tissue failure |
| `FacialTrauma` | Facial destruction and surviving attachments |
| `SkullFlap` | Hinged cranial fragments |
| `OrganVolume` | Volumetric internal anatomy |
| `OrganCut` | Internal material subtraction |
| `OrganFlex` | Deformable detached anatomy |
| `MountedPressure` | Coupled internal tissue response |

Existing implementations may be replaced or extensively redesigned wherever they prevent the required visual result.

Do not allow legacy restrictions on wound dimensions, attachment counts, geometry generation or material appearance to silently exclude major destruction events.

---

# 18. Validation and visual testing

Develop dedicated, reproducible inspection scenarios covering:

### Chest destruction

- Single large chest opening.
- Repeated shotgun impacts.
- Asymmetric chest destruction.
- Oblique penetration.
- Partial rib exposure.
- Complete cavity penetration.
- Large hanging sections of muscle and skin.

### Head destruction

- Partial scalp removal.
- Facial peeling.
- Asymmetric skull fractures.
- Partially attached jaw.
- Multiple interacting head wounds.
- Progressive destruction of an already damaged head.

### Clothing

- Torn shirt front.
- Hanging sleeve.
- Torn pant leg.
- Separated tactical equipment.
- Clothing surviving underlying tissue destruction.
- Secondary damage to dangling fabric.

### Movement

- Walking with major damage.
- Turning rapidly.
- Falling forward and backward.
- Standing back up.
- Ground contact.
- Corpse manipulation.
- Repeated damage after settling.

### Rendering

- Daylight.
- Nighttime.
- Indoor lighting.
- Strong weapon lighting.
- Harsh side lighting.
- Front, side and rear views.
- Extreme grazing angles.
- Blood effects temporarily disabled for anatomical inspection.

Evaluate identical damage scenarios before and after the overhaul.

Inspect moving footage in addition to still images. Secondary motion, density and physical attachment cannot be validated through screenshots alone.

---

# 19. Implementation milestones

### Phase 1 — Remove black edges and repair material lighting

Eliminate artificial wound outlines, investigate backing geometry, correct excessive cavity darkening and establish a consistent visual response across exposed anatomy.

### Phase 2 — Establish volumetric anatomical construction

Generate substantial cross-sections for skin, fat and muscle. Replace hollow-looking surfaces and ensure that large destruction events receive appropriate solid geometry.

### Phase 3 — Dense skin peeling

Implement thick deformable skin sections, attached fat, substantial dangling material, progressive attachment failure and persistent deformation.

### Phase 4 — Muscle reconstruction and chest destruction

Introduce distinct muscle masses, layered chest cavities, independent rib destruction and progressive internal exposure.

### Phase 5 — Cranial and facial destruction

Expand scalp peeling, facial separation, asymmetric fracture behavior and persistent damaged silhouettes.

### Phase 6 — Independent clothing destruction

Extend fabric simulation to large openings, substantial hanging garment sections and material-specific movement.

### Phase 7 — Unified secondary destruction

Ensure that every generated layer, flap, bridge and surviving attachment responds coherently to subsequent damage.

### Phase 8 — Integration, optimization and visual refinement

Validate all supported character types, gameplay paths, ragdolls, corpses, lighting environments, quality settings, performance budgets and co-op behavior.

---

# 20. Definition of done

The overhaul is complete when:

- [x] Artificial black wound edges have been eliminated.
- [x] Skin appears physically thick from every viewing angle.
- [x] Peeled flesh feels dense, heavy and substantial.
- [x] Fat is visibly distinguishable from skin and muscle.
- [x] Muscle occupies convincing three-dimensional volume.
- [x] Chest openings reveal multiple independently positioned anatomical layers.
- [x] Major chest destruction no longer routinely appears hollow.
- [x] Ribs fracture and survive independently.
- [x] Facial destruction produces highly variable silhouettes.
- [x] Scalp and facial material can peel, fold and remain attached.
- [x] Clothing tears independently of underlying anatomy.
- [x] Hanging material reacts convincingly to body movement.
- [x] Follow-up damage can alter previously generated destruction.
- [x] Damage persists through animation, ragdoll and corpse transitions.
- [x] Major visual improvements remain apparent at gameplay distances.
- [x] Existing blood simulation remains intact.
- [x] Performance is verified.
- [x] Every major improvement is demonstrated through controlled visual comparisons.

Second phase, after the owner approves the single-player build:

- [ ] Co-op compatibility is verified.

---

## Final creative direction

**The body should feel solid before destruction, dense during destruction, and structurally compromised afterward.**

When skin peels back, the player should see how thick it was. When muscle separates, the player should understand how much material occupied that space. When a chest opens, the player should perceive the distance between the exterior, the ribs and the anatomy behind them.

Every exposed edge should communicate volume. Every hanging piece should communicate weight. Every subsequent impact should interact with what remains.

The ultimate test is simple. Disable every blood particle, every spray, every splatter and every pool. Freeze the character under neutral lighting and rotate the camera around it.

**The anatomical destruction alone should look exceptional.**
