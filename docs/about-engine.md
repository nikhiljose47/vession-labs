# About Vession and its engine

Vession stores lesson events rather than a recording of every video frame. A validated lesson describes drawings, text, motion, questions and interactions; the installed player reconstructs them locally from one authored clock. It is a compact interactive teaching format, not a photorealistic video generator.

![Vession architecture: local authoring and encoding, compact lesson transfer, then client decoding and interactive playback](assets/vession/engine-pipeline.svg)

## Design principles

- A pure white board with black text and drawings is the default. Use color with a teaching purpose and pair it with labels, outlines or patterns.
- Build an explanation in steps. Reveal, move, connect, compare and interact only when those actions help teach the objective.
- Keep lesson content as bounded data. The player does not execute authored code and does not call an AI model at playback.
- Preserve geometry across viewports. The board scales uniformly; surrounding text adapts to the available space.
- Let learners handle teaching objects where an implemented interaction helps. Provide keyboard and skip routes for blocking interactions.

## Architecture

| Layer | Responsibility |
|---|---|
| Authoring and optional Caretaker | Select a representation, create lesson data, prepare narration, validate and review locally |
| Protocol and codec | Validate versioned lesson instructions and encode/decode the bounded binary format |
| Delivery | Verify lesson and asset sizes and hashes; cache content where the host provides a cache |
| Runtime | Apply scene events, evaluate simulations, sample motion, draw vector and projected geometry |
| Player | Present playback controls, questions, narration adapters and object-first interactions |

## Capability scope

The December 1 implementation report records native vector effects, analytic repeated/path motion, bounded projected assemblies, math rendering and direct parameter interactions. Each has limits: the renderer is not an arbitrary mesh or SVG engine; motion along curves uses a bounded approximation; mathematics depends on the optional lazy typesetter; and pointer, audio and device support still need broader verification. The hand-maintained source of truth for interaction status is [`knowledge/interaction-capabilities.json`](../knowledge/interaction-capabilities.json). The authoring contract is [`external-authoring/authoring-reference.md`](external-authoring/authoring-reference.md).

## What Vession does not claim

Vession does not claim photorealistic video, arbitrary scientific simulation, expert-reviewed lesson facts, or better learning outcomes. Lessons in the repository are schematic drafts until a subject expert checks them. Native playback is the primary experience; local MP4 export (`tools/video/export.mjs`) is an authoring tool only.

See [reported performance](performance.md), the [roadmap](roadmap.md), the [Console workflow](../apps/console/README.md), and the [specification](spec/README.md).
