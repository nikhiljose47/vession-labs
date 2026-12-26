# 02 — Vession wire protocol v1.0 (normative)

This is the initial proposed interoperable format. Implement golden fixtures before adding features. The format must represent every capability below without transmitting video frames. Terms MUST/SHOULD are requirements/recommendations. Schema changes require an ADR, version bump when necessary, and compatibility tests. No byte-level example here is a measured file-size claim.

## 1. Canonical bytes and envelope

All bytes are unsigned; all variable integers are unsigned LEB128: seven low payload bits per byte, high bit continuation; little-endian groups, shortest encoding only. `0=00`, `127=7f`, `128=80 01`, `9000=a8 46`. Accept max 5 bytes for u32; reject overflow, noncanonical encodings and truncation. Fixed integers, if added, are little-endian. UTF-8 is strict, with no invalid sequences; preserve authored characters and whitespace. Structured subpayloads use deterministic CBOR (RFC 8949 core deterministic rules): definite lengths, shortest integer encodings, canonical map key order, no tags, no indefinite values, no NaN/infinity, no duplicate keys, no floats in wire geometry or expression constants. Integers may be signed in CBOR. Do not write a general-purpose CBOR implementation if a tested small library can enforce these constraints; if needed enforce canonical re-encode equality on bounded sections. Do not accept arbitrary JS objects/prototype-bearing maps from untrusted input.

```text
4 bytes magic: 56 45 53 00 (VES + NUL)
1 byte major = 1
1 byte minor = 0
1 byte flags = 0 (reserved)
1 byte reserved = 0
uvarint sectionCount
repeated sectionCount times, sorted by section ID:
  uvarint sectionId
  uvarint byteLength
  byte[byteLength] body
```

Required sections: 1 metadata, 2 strings, 3 scene event streams, 4 questions, 5 assets, 6 simulations, 7 narration. Empty arrays are valid for optional content; mandatory sections remain present. IDs 8–127 reserved for future required sections, IDs >=128 reserved for explicitly ignorable extension sections. Unknown required section, unknown critical opcode, unsupported capability, nonzero reserved byte or unsupported major MUST cause a friendly incompatible/corrupt lesson error before rendering. Unknown optional sections are skipped by length only if no required feature depends on them. Reject duplicate sections, trailing bytes and count mismatches. Initial decoder accepts v1.0; newer minor versions accepted only when explicitly supported and declared required capabilities are all available.

Compression is outside the canonical envelope (03). Compute SHA-256 on exact decompressed canonical bytes; manifest expected hash and size must match. Content hash is irreversible and never used as a reconstruction payload. Use HTTPS; a hash alone does not establish publisher authenticity. Manifest comes from trusted origin or separately authenticated/signed distribution. No Base64 for ordinary binary fetches.

## 2. Units and identifiers

- Tick = 100 ms. Scene tick zero is scene start. Main duration sum <=15000 ticks; more than 9000 needs capability `longlesson1` (ADR 0153). Event ticks are integer `0 <= tick < durationTicks`. Multiple events at same tick run in exact encoded order. Continuous animation durations use integer ticks; render at fractional tick according to playback clock, not 10 FPS. Every scene ends with no ongoing transient animations beyond its duration (validator enforces). Scene changes reset board, camera, scene variables and local object IDs.
- All object, scene, string, asset, simulation, question and voice IDs are nonnegative u32; object/scene IDs start at 1; dictionary IDs are zero-based indices. Parent `0` means root. Object IDs unique for entire scene, never reused even after deletion. Cross-scene references prohibited except scene/branch references.
- Geometry uses integer logical units in a diagram group local viewBox; default 1000 x 750, author may choose integer 1..8192 each. Coordinates may be signed within +/-32768. Width/height/radius positive; stroke widths >0. Rotation/angle in tenths of degrees (e.g. 900 = 90 degrees); positive clockwise in screen coordinates. Opacity 0..1000 permille. Use safe arithmetic and reject invalid sizes/overflow. For mathematical geometry, simulation coordinates can be fixed point then converted to display coordinates; mathematical y-up mapping explicit.
- Text uses integer logical size for diagram labels, relative typographic tokens for reflowable content. Runtime default diagram size 24 logical units; reflowable body 16 CSS px minimum by default (respect user zoom). Optional font size overrides and font role tokens. Same font resources bundled/cached across lessons; never assume identical OS fonts. White background (#FFFFFF), black default (#000000); transparent fill; default stroke 2 logical units, opacity 1000, rotation 0, solid dash; text default role body and regular weight.

## 3. Section schemas (CBOR unless specified)

Metadata section is a map with required keys: `lessonId` (stable ASCII slug), `revision` (positive int), `title` (UTF-8), `locale` (BCP-47), `classLevel` (positive int), `subject`, `chapter`, `division` (strings), `durationTicks` (main total), `main` (nonempty ordered array of unique scene IDs), `requiredCapabilities` (sorted unique strings from section 8 below), `objectives` (array of strings), `layout` (profile ID `0` adaptive), `sourceRefs` (array of original/licensed source attribution strings). Unknown metadata keys rejected in v1.0. May include `translations` only via separate manifest, not this map. Textual source fields should be concise.

Strings section = array of distinct UTF-8 strings; IDs are array indices. Order is deterministic first occurrence during normalized authoring traversal; unused strings removed. Store text, LaTeX, aria descriptions, labels, and templates here. No HTML; math parser is restricted. Asset section = array of `[assetId, kind, sha256Bytes32, sizeBytes, mimeStringId, width, height, durationTicks, altStringIdOrNull]`. kind `1=image,2=audio,3=model`; unused dimensions/time zero; asset URL resolved by trusted manifest; alt required for meaningful visual assets. Asset descriptor size is exact file bytes. Unique IDs; never embed URL from arbitrary script.

Questions section = array of `[questionId, kind, promptStringId, optionsStringIds, correct, explanationStringId, conceptStringId]`; kind 1 MCQ: 2–6 options, correct zero-based int; kind 2 multiple-select: sorted unique index array, 2–6 options; kind 3 numeric: options empty, correct `[expectedMilli, toleranceMilli]`, finite signed fixed point, nonnegative tolerance; explanation required. Practice answers are intentionally local and not suitable for high-stakes examinations. Questions ordered by author. Optional prompt math rendered as restricted inline notation, not raw HTML.

Simulations section = array of `[simId, templateId, variables, bindings, descriptionStringId]`. Each variable `[varId, nameStringId, minMilli, maxMilli, stepMilli, initialMilli]`; signed integers at scale 1000; positive step; initial within range and aligned to grid. Template IDs (minimum required): 1 circle-chord; 2 coordinate graph; 3 number-classification; 4 triangle-angle; 5 primitive-3D exploration. Bindings `[objectId, propertyId, expression]` apply to same scene; simulation must be activated in exactly one scene. Expression = bounded AST arrays: `[0,constantMilli]`, `[1,varId]`, `[2,a,b]` add, `[3,a,b]` subtract, `[4,a,b]` multiply, `[5,a,b]` divide, `[6,a]` sqrt, `[7,a]` sin degrees, `[8,a]` cos degrees, `[9,a,b]` min, `[10,a,b]` max, `[11,a]` abs. Integer constants scale 1000; evaluate using bounded double math then quantize at output, never `eval`. Bindable property IDs: 1 x,2 y,3 radius,4 x1,5 y1,6 x2,7 y2,8 width,9 height,10 rotationTenths,11 angleStartTenths,12 angleSweepTenths,13 displayedNumericValueMilli. Rotation and angle output converted from degrees to tenths; numeric display from value to milli. Invalid domain: retain last valid visual state, show accessible error, no infinite/NaN output. For dependent variable changes compute from snapshot and commit atomically; no expression references other expressions/objects, no cycles. Template-specific built-in drag/drop, graph and 3D behaviour are defined in 04/05; all template control parameters derive from variables and object bindings, not code.

Narration section = array of `[cueId, sceneId, startTick, durationTicks, textStringId, audioAssetIdOrNull, offsetTicks]`; offset 0 for TTS-only; no overlapping narration cues in one scene; start + duration <= scene duration; recorded source offsets within asset duration (allow measured rounding tolerance one tick). Caption uses same cue text; translation can generate another lesson revision. A cue's duration is a scheduling window, not proof of TTS spoken length.

## 4. Scene stream (binary section 3)

```text
uvarint sceneCount
for each scene (sorted by sceneId):
  uvarint sceneId
  uvarint durationTicks
  uvarint eventCount
  repeat eventCount:
    uvarint deltaTicks
    u8 opcode
    uvarint payloadLength
    byte[payloadLength] payload
```

First delta is relative to scene start; subsequent deltas relative to previous event. Delta 0 legal. Sum validated against scene duration before allocation/execution. First event MUST be `SCENE_INIT` at tick 0, exactly once. Main scene IDs in metadata define playback order; additional scenes used for remediation. All payloads except ADD/PATCH_STYLE are canonical CBOR arrays. Those two start with raw one-byte style flags followed by one canonical CBOR array (even flags=0). Length counts raw flag byte when present. No event payload may contain trailing bytes.

### Object kinds (ADD geometry array by type)

| Type | Kind | geom array, in exact order |
|---:|---|---|
| 1 | circle | [cx,cy,r] |
| 2 | line | [x1,y1,x2,y2] |
| 3 | rect | [x,y,w,h,cornerRadius] |
| 4 | ellipse | [cx,cy,rx,ry] |
| 5 | path/freehand | [commands] (see below) |
| 6 | polygon/polyline | [points,closedBool] where point=[x,y] |
| 7 | diagram text | [x,y,stringId,anchor] anchor 0 start,1 middle,2 end |
| 8 | reflow text | [region,order,stringId] |
| 9 | formula | [region,order,latexStringId] |
| 10 | image | [assetId,x,y,w,h,fit] fit 0 contain only in v1 |
| 11 | group | [x,y,w,h,region,viewW,viewH] |
| 12 | arc/sector | [cx,cy,r,startTenths,sweepTenths,sectorBool] |
| 13 | arrow | [x1,y1,x2,y2,headSize] |
| 14 | graph | [x,y,w,h,xMinMilli,xMaxMilli,yMinMilli,yMaxMilli,stepXMilli,stepYMilli,series] |
| 15 | 3D primitive | [x,y,w,h,shape,params] |
| 16 | numeric label | [x,y,valueMilli,decimals,prefixStringId,suffixStringId] |

Paths: commands `[0,x,y]` move, `[1,x,y]` line, `[2,cx,cy,x,y]` quadratic, `[3,c1x,c1y,c2x,c2y,x,y]` cubic, `[4]` close. First command move; each segment finite/bounded, no arbitrary SVG string. Freehand may be polyline or path. Graph series is an array of `[kind,data]`; kind 1 sampled points `[[xMilli,yMilli],...]`; kind 2 AST from simulation expression grammar using only variable id 0 for x. Renderer samples bounded 256–1024 points, handles discontinuities without linking gaps. Graph steps positive and ranges ordered. 3D shape 1 cube `[edge]`, 2 sphere `[radius]`, 3 cylinder `[radius,height]`, 4 cone `[radius,height]`, 5 molecule `[atoms,bonds]` with atom `[x,y,z,radius,paletteIndex]` and bond `[atomIndexA,atomIndexB]`, 6 approved asset `[assetId]`. All are bounded, optional model asset parsed by safe loader (no remote references or scripts). 3D rotation defaults and interaction via built-in template; renderer has 2D labelled fallback. For group local geometry, child transforms relative to group viewBox; use uniform scale, nested groups bounded. Reflow text/formula parent must be root and uses region; vector text within diagram not reflowed. Layer signed small int, creation order breaks ties.

Regions: 0 diagram, 1 title, 2 content, 3 example, 4 caption, 5 compare-left, 6 compare-right. Layout profile 0 adaptive (04). Anchor descriptor `[sourceObjectId, anchorKind, param, offsetX, offsetY]`, kinds 1 center,2 start,3 end,4 midpoint,5 circle edge at param angle tenths. Anchor targets and anchored objects must share parent group in v1. Anchors cannot cycle; dependent geometry recomputed topologically after updates. `ANCHOR` target property IDs 1 position,2 line start,3 line end; supported kinds validated. Default offset zero; keep labels linked to geometry.

## 5. Style property flags (raw byte)

| Bit | Mask | Property | Value if set, in this order |
|---:|---:|---|---|
| 0 | 0x01 | stroke/text colour | color encoding |
| 1 | 0x02 | fill | null transparent or color encoding |
| 2 | 0x04 | width | positive integer logical units |
| 3 | 0x08 | opacity | 0..1000 |
| 4 | 0x10 | rotation | signed tenths degrees |
| 5 | 0x20 | dash | array positive integer lengths, empty solid |
| 6 | 0x40 | font size | `[kind,value]`, kind 0 token,1 custom integer |
| 7 | 0x80 | extended styles | map integer keys to values |

Palette 0 black `000000`, 1 white `FFFFFF`, 2 blue `0057B8`, 3 red `C62828`, 4 green `007A42`, 5 orange `B84D00`, 6 purple `6A1B9A`, 7 teal `007C83`. Palette index is a logical 3-bit value; in v1 CBOR integer stores it in one byte (not a packed bit stream). Custom RGB encoded as byte string of exactly three bytes; decoder rejects any other color. Font tokens 0 body,1 small,2 subtitle,3 title,4 large,5 tiny diagram label,6 equation,7 emphasis. Renderer maps tokens to logical sizes and responsive CSS sizes; default body. Extended keys: 1 fontWeight (400/600/700), 2 fontRole (0 sans,1 serif,2 mono,3 handwriting), 3 altStringId, 4 lineCap (0 butt,1 round,2 square). Unknown keys reject. No unsafe font URI. ADD missing properties use defaults; PATCH missing properties retain existing; PATCH value null resets a property to default (for fill null is transparent). Number of styleValues must equal popcount(flags), order ascending bit. Explicit default flags eliminated by optimizer on ADD only. Colour is optional, never sole semantic signal. Palette definitions fixed per major version.

## 6. Opcode table (initial allocation)

All IDs below are hexadecimal byte values. Arrays are exact; authoring aliases compile to these commands. Required capabilities are enforced in metadata and runtime; never silently ignore semantic commands.

| Code | Name | Payload |
|---|---|---|
| 01 | SCENE_INIT | [titleStringId,layoutProfile,viewW,viewH] |
| 02 | ADD | style byte + [id,type,parentId,layer,geom,styleValues] |
| 03 | SET_GEOM | [id,geom] (whole typed geometry replacement) |
| 04 | PATCH_STYLE | style byte + [id,styleValues] |
| 05 | SET_VISIBLE | [id,bool] |
| 06 | DELETE | [id] (group removes descendants; references must be resolved) |
| 07 | CLEAR | [scope] scope 0 all board objects; 1 diagram region; 2 content/example/caption; 3 compare regions |
| 08 | SET_LAYER | [id,layer] |
| 09 | ANCHOR | [id,targetPropertyId,anchorDescriptorOrNull] |
| 0A | REPARENT | [id,parentId,layer] (preserve local coordinates, no cycle) |
| 0B | ANIMATE | [id,property,to,durationTicks,easing] |
| 0C | REVEAL | [id,durationTicks,mode] mode 0 stroke,1 text grapheme,2 fade |
| 0D | MORPH | [id,targetGeom,durationTicks,easing] |
| 0E | FOCUS | [id,durationTicks,dimPermille] duration 0 reset, id 0 for reset |
| 0F | CAMERA | [region,cx,cy,zoomPermille,durationTicks,easing] zoom 1000..8000 |
| 10 | HIGHLIGHT | [id,color,width,durationTicks] duration >0; transient overlay |
| 11 | LAYOUT | [mode] 0 adaptive default,1 diagram only,2 text only,3 compare |
| 12 | SIM_START | [simId,interactionPolicy] 0 passive,1 pause for explicit Continue,2 optional exploration |
| 13 | SIM_END | [simId,resetBool] |
| 14 | QUESTION_SHOW | [questionId,policy] 0 below-board available,1 blocking checkpoint |
| 15 | BRANCH | [questionId,wrongSceneId,maxVisits] |
| 16 | NARRATE | [cueId] |
| 17 | STOP_NARRATION | [] |
| 18 | CHECKPOINT | [conceptStringId] (learning event, not seek snapshot) |
| 19 | EXPLAIN | [id,explanationStringId] (local explanation tooltip/button) |
| 1A | SET_VAR | [simId,varId,valueMilli] |
| 1B | RESET_CAMERA | [region] |
| 1C | SET_TEXT | [id,stringId] |
| 1D | END | [] (optional marker; no early stop, last event only) |

ANIMATE property 1 translation `[x,y]` (object transform offset, starts 0, relative to base geometry), 2 rotation tenths, 3 scale permille (positive), 4 opacity permille, 5 3D orientation `[yawTenths,pitchTenths]`; easing 0 linear,1 ease-in,2 ease-out,3 ease-in-out (fixed cubic functions specified in runtime tests). Overlapping animations on same property not allowed; another property can animate concurrently. Start values sampled at start tick; after duration retain final value. MORPH requires same geometry type, same path topology/point count and compatible fields; otherwise author compiles into hide/show or independent transition. REVEAL begins hidden at event, reaches fully visible at end; no change to geometry. CLEAR and DELETE cancel affected animations, focus, anchors and sim bindings; validator rejects dangling references before next command. CAMERA acts on diagram/compare viewports; transforms never affect responsive text UI. FOCUS uses dimming of unrelated objects and an accessible focus description; HIGHLIGHT uses outline overlay without mutating base style. Authoring FOCUS/ZOOM/PAN/GROUP/BIND/SIMULATE/INTERACT/RENDER_3D/COMPARE map to these primitive commands rather than separate opcodes.

BRANCH immediately follows blocking QUESTION_SHOW at same tick; branch only after wrong answer if policy permits, at most maxVisits (1..3). Branch scene cannot be in main playlist, cannot branch recursively, cannot contain a blocking branch question in v1, and must be otherwise valid. Player snapshots main state, pauses primary clock, plays branch independently, then restores main scene at blocked tick and offers retry/continue. No branch time is added to main playback seek timeline. See 05 for exact behavior. NARRATE cue must match scene and tick; no duplicate cue events. STOP_NARRATION stops active cue; validator checks consistent intervals.

## 7. Safety limits (hard caps, not performance promises)

Decode before rendering, bound everything before allocation, parse in worker when available. Raw canonical lesson <=2,000,000 bytes; explicit compressed payload <=2,000,000 bytes; total asset descriptors <=128; one image <=5 MB, audio <=10 MB, model <=5 MB, entire approved per-lesson assets <=30 MB; reject rather than truncate. Main <=9000 ticks, branch <=1800 ticks each; scenes <=100, total event count <=50,000, per-scene active objects <=2,000; per-path commands <=4096, total points across lesson <=100,000, nesting depth <=16, string table <=10,000 entries, one string <=16,384 UTF-8 bytes, question count <=200, simulations <=50, each <=32 variables and 128 bindings, expression depth <=16 and nodes <=128, CBOR nesting <=32, section count <=32. Bound image decoded pixels <=16 megapixels and model geometry <=100k triangles; actual mobile budgets stricter (08). Reject out-of-range types, invalid IDs, illegal cycles, dangling references, invalid maths, out-of-order cues, unsupported opcode and malicious payload. Stop playback safely with a visible diagnostic. Decompression must enforce output limit during streaming, not after allocating unbounded output.

## 8. Capability identifiers

`core2d`, `math`, `responsive`, `audio-recorded`, `audio-tts`, `images`, `simulations`, `graph`, `primitive3d`, `model3d`, `branches`, `assessment`, `focus`, `morph`. `core2d`, `responsive` mandatory. Compiler derives required capabilities from actual use, except optional voice alternatives/fallbacks described in metadata manifest and player options. Missing mandatory capability => no silent playback. Optional audio and 3D fallback explicitly indicated in manifest, checked at startup; use transcript/labelled static representation where supported. Never advertise a capability without passing its tests.

## 9. Golden tests

Construct byte-level tests for uvarint boundaries 0/127/128/9000/u32 max, invalid long and overlong forms; section header order, style mask flags 0x01/0x40/0xFF, custom RGB, multilingual UTF-8, exact same-tick order, full branch scene, unknown optional/critical data, truncated streams, unknown major, malformed CBOR/AST, limits, invalid geometry and references. Pin fixture SHA-256 and expected decoded IR; never regenerate golden bytes merely to make an incompatible change pass. Compiler output for same normalized source must be identical independent of platform/clock. Independently decode minimal bytes and re-encode; verify round trip equals normalized source semantics.
