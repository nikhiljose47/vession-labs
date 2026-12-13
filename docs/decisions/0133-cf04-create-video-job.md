# 0133 - CF04-A: Create runs the motion baker and exports video (experimental, PARTIAL)

Status: accepted for experimental use, 2026-12-12. No wire, opcode, palette, golden or schema change; no new renderer, clock or database.

**What.** `cf04-lower.mjs` lowers a CF03.5 production to baker plan data using a trusted anchor table (street only: courier, receiver, door, parcel). The production's text never supplies coordinates. `cf04-job.mjs` (local authoring server, 127.0.0.1) starts one typed operation, preview or export, as a child process `cf04-run.mjs` over a job directory it wrote; stages are validate, resolve, bake, compose, compile, preview-ready, export, finished. Bakes are cached under `local/cf04/cache/<key>`; the key covers the plan, baker version and asset hashes (camera edits reuse it). Output is renamed into place only on success; a job whose revision is no longer the project's revision is not published; files are served only by validated project/job id and a fixed name list. Reuses the CF03.5 baker, assembler, compiler and exporter.

**Limits / NOT RUN.** One street world, two characters, one parcel; courtyard/room/multi-world, door opening and audio are refused or absent. Hand penetration 38.7 mm on the proof exceeds the CF04 target and is for F04B. Cancel was not exercised against a running bake. No real external AI reply; human review NOT RUN. Public player cannot run a job.

## Addendum (F04B, 2026-12-12): contact fixes, three worlds, clips, first sound

**Contact (measured in the baker, rendered-rate sampling, same plan before/after).** (1) Emotion posture (lean, bounce) is now applied before the arm IK, so hands stay on a held object; (2) the "support" grip wrist sits behind the box centre and the receiver's carry offset is `[0, 0.18, 0.40]`, so the palm, not the forearm, is under the box (forearm/hand penetration 38.7 mm to 0.5 mm in the 40 s production); (3) the fit loop runs up to 10 iterations and accepts a 1-4 mm gap; (4) a courier now keeps facing the desk until the parcel has lifted (body penetration 69 mm to 0). Short-window re-bakes after the fixes: penetration 0 mm (fingers, hands, body) and foot slip 0 mm in the room pickup (11-19 s), garden step-over (33-45 s) and handover (64-82 s) windows; worst intended-grip gap 5.3 mm (target 5) at the pickup. Fingers were 2.3 mm in the full 40 s bake before the last fit change and are not re-measured over the whole film.

**Create.** `cf04-lower.mjs` now builds room, courtyard and street segments (room: pack-parcel, carry-parcel/turn-and-leave; courtyard: walk, step-over; street: arrive, knock, hand-over, joy-reaction) and one parcel timeline; `clip` jobs bake and render a 3-10 s window through the same pipeline; typed edit `scene.ambienceDb` trims ambience. Baker emits foot-contact events. Sound: recorded CC0 room tone, garden birds, paper/cover/handling cues from the existing library, mixed by the CF03 mixer into the lesson's one audio asset. NOT sounded (no recording in the library): footsteps, door knock, street ambience. Mix measured -22.6 LUFS (peak -1.5 dBFS) before the ambience raise; the delivery target of -16 to -14 LUFS is not met and was not re-measured.

**Not done / NOT RUN.** Distinct second character (needs an approved rig-compatible model), doors and openable parcels, curved walking, F04C-H. The shot `exposure` edit field is stored but not used by the video builder. Full-film exports were rendered with an earlier baker; no full export after the final fit change (clips only). Human visual and listening review NOT RUN.

## Addendum CF04-C/D (2026-12-13, experimental)

**What changed.** (1) Second character: `build-cf04-character.mjs` converts a CC0 Quaternius base body to the baker's rig contract, with a per-bone rest-pose correction (the source's bent rest no longer survives retargeting), a stand-pose grounding lift, and hair skinned rigidly to the head joint, so raw vertex bounds (what the composer measures) equal placed bounds (what the renderer fits); node-attached meshes broke that and sank the model. The baker accepts body-only rigs (no face morphs). (2) The street receiver lane moved off the facade (x 5.15). (3) Sound: street ambience and a recorded knock replace two pending items; one recorded step per baked foot contact by world surface (room wood, garden gravel); the street stays pending until a pavement recording exists. (4) `levelTo` adds a look-ahead sample-peak limiter at -1.5 dBFS and two gain passes, so a sparse transient no longer caps mix loudness. (5) Baker: `walk` with `curve: true` (Catmull-Rom path) and an object segment `kind: 'hinge'` (part swings about a vertical hinge).

**Wire/version/capability effect.** No opcode, schema or golden change. Bake keys change because rigs and plans change. New entries in `knowledge/story-capabilities.json`; rights in `docs/creator/cf04-assets.json`.

**Measured.** Bake test: 0 mm penetration, 0 mm foot slip. The-gift-run room clip (0-8 s): 7/7 contacts sounded, mix -16.1 LUFS, peak -1.5 dBFS; peak-to-contact offsets -119..+75 ms (window overlaps neighbouring steps; not a sync proof). Street clip: exported -19.2 LUFS, true peak -1.5 dBTP (clip of a mix levelled over the whole film).

**Limits / NOT RUN.** No outfit (pack awaited), so Priya is an underwear base mesh. Hinge has no separable door-leaf or parcel-flap model: nothing visibly opens. Curved walk not used by a production or seen. F04E creative controls not started. Garden-footstep clip, full-film export, human visual/listening review, `npm run check`: NOT RUN.

## Addendum CF04-C/D/E props and controls (2026-12-13, experimental)

**What changed.** `cf04-factory.mjs` builds articulated props from parameters (no downloaded media): a door (frame with a dark recess, leaf with handles; width, height, thickness, materials, hinge side, in/out, keyframed angles) and an open-top carton (body + four flaps; dimensions, materials, open/close keyframes, side flaps first). The baker gains keyframed `hinge` angles and an `attached` segment (a part hinged to a parent object; pose = parent pose + Ry(yaw)·Rx(pitch) offsets); poses carry `pitch`, written as the existing ROTATE track's x component. Object manifests may carry exact `boundsM`. Poses name the model's box centre, as the renderer centres every model on its pose. New scene edits: `scene.door`, `scene.doorAngle`, `scene.parcelOpens`, `scene.walkCurve`, with Create controls. The street lowering uses them; defaults are door opens 80° after the knock, the parcel opens on the joy reaction, no curve.

**Wire/version/capability effect.** No opcode, schema or golden change: ROTATE already carried three Euler components. Bake keys include the props.

**Verified.** Rendered clips of the parcel film (18-23 s and 30-34 s), looked at by the author: the door is full size and swings into the dark recess, and the flaps go from closed to folded outside. A copy of the project with a curve set, rendered 22-30 s: the curved arrival bakes, but only its end was in frame. Focused tests cover door direction and hinge radius, flap fold and order, and the scene edits.

**Limits / NOT RUN.** Receiver palms do not touch the box (an existing support-grip gap). No collision proxy for a swinging leaf. The wardrobe and pavement footsteps are still pending downloads. The Create controls were not clicked in a browser; the full film and human review are NOT RUN.

## Addendum F04G-1: A Special Delivery 180 s through Create (2026-12-13, experimental)

**What changed.** Room actions reach/grasp/lift lower to the verified desk pickup (no new physical meaning). Street gains open-door (receiver exits through the factory door, routed round the held box), look-around (gaze sweep), and long step-over windows (look, then step). New typed edit `scene.cast` (bible characters only). Film sound is split at scene boundaries into AAC/MP4 parts (the format caps audio at 10 MB and total assets at 60 MB; protocol limits unchanged). Limiter ceiling -2 dBFS because AAC adds up to ~0.6 dB. Baker contact metrics skip objects an actor never grips and frames out of reach (a 180 s bake went from >2 h to ~19 min). The last export part is clamped inside the film's measured end.

**Measured (full export, job 4cf918540a3738c4-r11).** 180.02 s, 1920x1080, 30 fps, H.264 + AAC; -16.2 LUFS integrated, -1.2 dBTP; penetration fingers 29.9 mm (Maya, 128.4 s), hands 2 mm, body 0 mm; foot slip 0; receiver right-hand support gap 738 mm; 53 of 78 footstep contacts sounded (street pending a pavement recording).

**Data edits (owner fixture project, through Create, undoable).** sc-door, sc-handover, sc-joy: world street; cast maya, priya.

**NOT RUN.** Portrait export, human watch/listen review, the three proof films (news, extended cartoon, technical documentary).

## Addendum F04G-2: capability routing, proof films and portrait (2026-12-13, experimental)

**What changed.** `lessons/catalog/cf04-route.mjs` chooses, per production, which existing pipeline makes the film. A production with `reuse.mechanism` (fixed table: `compressor`, `workstation`) reuses the existing B02 mechanism lesson unchanged (crank-slider, gears, belt, workspace environment, lighting); the job adds only the on-screen label and recorded room tone, then compiles and exports through the same CF04 runner. Every other production lowers to the character baker as before. Genre `news` puts a FICTIONAL RECONSTRUCTION label in every scene; `technical-documentary` labels its idealisation. Clip jobs accept 3-30 s (20-30 s previews). Jobs accept `aspect: '9:16'` for a portrait export of the same film (no reframing). Three fixture projects (`lessons/catalog/build-f04g-fixtures.mjs`) and a review page builder (`lessons/catalog/build-f04h-review.mjs`).

**Wire / version.** No protocol, opcode, clock or renderer change. Mechanism lessons are reused byte-for-byte apart from the added label and audio asset.

**Limits.** Two mechanisms only; Create scene edits do not apply to a mechanism film (its camera and timing are the original lesson's). No recorded machine sound exists, so the documentary is silent under room tone. Portrait uses the 16:9 camera. The baker caps character films at 230 s, so the briefs' 300 s cartoon and documentary and 180 s news film are shorter (see the F04H gates log).
