# 03 — Authoring, validation, encoding, compression and delivery

## 1. Authoring source format

Use JSON (UTF-8) as the only required editable authoring format; visual Studio and AI produce the same JSON. Do not ask authors to create binary or write executable code. Use JSON Schema with `additionalProperties:false`, enumerated values, typed arrays and semantic checks. The authoritative initial shape is below; document 09 gives examples. Authoring strings and IDs are readable. The compiler resolves them into numeric indices and typed geometry arrays defined in 02. Source times use integer ticks directly; Studio displays seconds and converts to nearest tick, warning when rounded. No implicit rounding of raw source. Primary and branch scenes are stored in one `scenes` array; `main` names the primary playlist.

```json
{
  "schemaVersion": 1,
  "metadata": {
    "lessonId": "circles-a", "revision": 1, "title": "Circles — A",
    "locale": "en-IN", "classLevel": 9, "subject": "Mathematics",
    "chapter": "Circles", "division": "A", "objectives": ["Identify a chord"],
    "sourceRefs": ["Original teaching example"], "layout": 0
  },
  "main": ["intro"],
  "scenes": [{"id":"intro","durationTicks":80,"title":"A circle","view":[1000,750],
    "events":[
      {"tick":0,"op":"ADD","id":"c","kind":"circle","geom":[500,350,200]},
      {"tick":10,"op":"ADD","id":"caption","kind":"reflowText","geom":[2,0,"This is a circle."]},
      {"tick":20,"op":"ADD","id":"r","kind":"line","geom":[500,350,700,350],"style":{"color":"blue","width":3}},
      {"tick":40,"op":"CLEAR","scope":0}
    ]}],
  "questions":[], "assets":[], "simulations":[], "narration":[]
}
```

Scene title and view auto-generate `SCENE_INIT` as first event. Event arrays already sorted by tick, equal-tick order retained. ADD defaults parent to root (`null`), layer to 0, style to defaults. Human ID strings may use ASCII slug identifiers (unique by scope); compiler assigns scene IDs by source array order, object IDs by creation order, and asset/question/sim/cue IDs by their array order starting at 1. String dictionary assigned by first use in deterministic traversal after normalization. All other geometry positions follow 02, substituting literal strings for string IDs, and readable IDs for references. `style` fields: `color`, `fill`, `width`, `opacity`, `rotation`, `dash`, `fontSize`, `extended`; palette names or `#RRGGBB`, `fill:null`, `fontSize:[0,token]` or `[1,size]`. Op fields for non-ADD follow below. At compile time generate wire metadata duration, capability list and resolved IDs; allow zero asset/quiz/etc entries but never omit required wire sections.

| Authoring op | Additional named fields (besides tick/op) |
|---|---|
| SET_GEOM | id, geom |
| PATCH_STYLE | id, style (null resets a property) |
| SET_VISIBLE | id, visible |
| DELETE | id |
| CLEAR | scope |
| SET_LAYER | id, layer |
| ANCHOR | id, property, anchor (array or null) |
| REPARENT | id, parent (null root), layer |
| ANIMATE | id, property, to, duration, easing |
| REVEAL | id, duration, mode |
| MORPH | id, geom, duration, easing |
| FOCUS | id (null reset), duration, dim |
| CAMERA | region, cx, cy, zoom, duration, easing |
| HIGHLIGHT | id, color, width, duration |
| LAYOUT | mode |
| SIM_START | sim, policy |
| SIM_END | sim, reset |
| QUESTION_SHOW | question, policy |
| BRANCH | question, wrongScene, maxVisits |
| NARRATE | cue |
| STOP_NARRATION | none |
| CHECKPOINT | concept |
| EXPLAIN | id, text |
| SET_VAR | sim, variable (numeric varId), valueMilli |
| RESET_CAMERA | region |
| SET_TEXT | id, text |
| END | none |

Source ADD kinds use names `circle,line,rect,ellipse,path,polygon,diagramText,reflowText,formula,image,group,arc,arrow,graph,primitive3d,numericLabel` in numeric order of 02. Graph, paths, anchors and AST follow the numeric schemas in 02. Named input records in the other arrays: question `{id,kind,prompt,options,correct,explanation,concept}`; asset `{id,kind,sha256,sizeBytes,mime,width,height,durationTicks,alt}` where sha256 is 64 lowercase hex characters and kind numeric as in 02; simulation `{id,templateId,variables,bindings,description}` where variable entries are `[varId,name,minMilli,maxMilli,stepMilli,initialMilli]`, binding entries `[objectSlug,propertyId,expression]`; narration `{id,scene,startTick,durationTicks,text,audio,offsetTicks}` audio slug or null. Assets produced locally are resolved by safe manifest mapping, never arbitrary URL in source; all file paths normalized under approved root. Scene-specific reference checks happen before compile. JSON schema examples and actual schema must agree; document any approved changes.

## 2. Pipeline and exact boundaries

1. Parse strict bounded JSON from a local source (max 10 MB before normalization; reject duplicate keys, prototype-polluting keys, unknown fields).
2. Validate shape, chapter metadata, primary duration, time order, types, IDs, style and property ranges, asset hash, accessibility metadata, source attribution, math/graph expressions and supported capabilities.
3. Perform a semantic dry run using same pure reducer as runtime or a shared semantic validator. Verify references at exact tick, group ownership, anchors/cycles, cue/branch constraints, simulated bindings, animation overlaps and end boundaries. Report all independent errors with `/scenes/0/events/3/geom/2` style paths; no binary on error.
4. Normalize defaults, remove unused strings/assets, assign IDs, create canonical typed IR, and derive capability list. Optimizer may merge repeated exact state assignments when no intervening event observes them, omit explicit default ADD styles and compress redundant point sequences only when exact equivalence is proved. Do not remove authored pauses, change relative order, remove annotations, quantize text, or approximate a curve without an explicit author option and error tolerance test. Record size savings and before/after state equivalence.
5. Encode sections with 02, write `.ves` to a temporary path then atomic rename. Compute hash and length. Decode output, run semantic validation and compare normalized IR. Print canonical bytes, event count, asset bytes, capability list and diagnostics.
6. Compress for transport; generate manifest with canonical hash and byte length, optional compressed lengths and content encodings. Publication is separate from compilation.

## 3. Compression selection

Brotli (HTTP `Content-Encoding: br`) is initial preferred transport; gzip fallback; use Node zlib adapter during build/benchmark and standard CDN negotiation in production. HTTP fetch returns decompressed body automatically; do not decompress twice or trust `Content-Length` as decoded size. Stream the body into bounded chunks, abort above expected size or hard limit; verify byte length + SHA-256 before decode. Canonical `.ves` has no compression flag. If CDN supports precompressed objects, ensure it sends `Content-Type: application/octet-stream`, correct `Content-Encoding`, and `Vary: Accept-Encoding` for variants; otherwise serve raw origin and allow CDN compression. Test actual responses in target environment, not assumptions about CDN behaviour.

For offline/import transport explicitly define `.vespack`: magic `56 50 4b 00`, one byte codec (0 none,1 gzip,2 Brotli), uvarint decodedLength, uvarint compressedLength, 32-byte canonical hash, exact compressed payload. Bounds in 02 apply before and during decompression. Browser gzip via supported platform decompressor; Brotli via tested browser adapter if needed, lazy-loaded and separately counted; if unsupported reject with helpful message or request raw version. Node can use streaming zlib. Verify checksum/hash, reject trailing bytes and malformed/truncated streams. Offline envelope is not delivered with HTTP content encoding unless verified not to cause redundant compression. Cache canonical validated bytes; never confuse cache key with raw URL alone.

Why not standalone Huffman: it only represents symbol frequency; Brotli also exploits repetition and context and already uses entropy coding. Compare raw JSON, gzip JSON, Brotli JSON, canonical binary, gzip binary and Brotli binary at repeatable settings (e.g. gzip level 6, Brotli quality 5 and 9 offline). Report exact sizes and compile/decode time for fixtures. No guaranteed binary advantage after compression; if compressed JSON is comparable, document the complexity tradeoff; do not silently switch the spec. No base64/hex except diagnostics/hash strings. Audio/images use their own codecs (Opus/compatible fallback, SVG or approved WebP/PNG) and are not blindly recompressed.

## 4. Required CLI commands

`vession validate source.json`; `compile source.json --out lesson.ves --manifest manifest.json`; `inspect lesson.ves --json` (human-readable decoded diagnostics, not authoring round-trip source); `compress lesson.ves --codec gzip|br --out lesson.vespack`; `unpack`; `stats`; `verify-manifest`. Integrate via root scripts. Errors: `SCHEMA_INVALID`, `REFERENCE_INVALID`, `LIMIT_EXCEEDED`, `UNSUPPORTED_VERSION`, `UNSUPPORTED_CAPABILITY`, `INTEGRITY_MISMATCH`, `DECOMPRESSION_FAILED`, `ASSET_MISSING`, `SEMANTIC_INVALID`. Never log keys or private source text by default. Deterministic output across repeated runs; no timestamps/random IDs in canonical lesson.

## 5. Acceptance

Compile two example lessons and 15-minute benchmark; parse byte-for-byte stable output twice; test compressed and raw decoding; confirm no double decompress; corrupt byte and verify integrity failure; reject decompression bomb and malformed input; compare optimizer on/off with scene state and screenshots; ensure unsupported geometry or capability fails before play. Write report with actual sizes, not invented savings.
