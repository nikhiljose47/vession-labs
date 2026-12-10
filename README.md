# Vession

**Programmable, interactive teaching — without transmitting every video frame.**

Vession stores drawings, text, motion, questions and interactions as validated lesson instructions. The installed player reconstructs the board locally from one authored clock. Vession is an interactive teaching format, not a photorealistic video generator.

## Reported desktop baseline

| ~60 FPS | 15–36 ms | 18.1 ms | 0 / 12,721 |
|---|---|---|---|
| Playback cadence, capped | Mount to first frame | Highest reported seek p95 | Frames over 33 ms in three main runs |

Reported December 1, 2026 on Windows headless Chromium with software rendering. Two 91-second examples played fully at 2x; a simple 15-minute fixture was played only for its first four minutes at 2x. This is not a phone or full-length benchmark. Seven short compiled demonstrations ranged from **867 B to 2,507 B raw**; the 15-minute payload target under 100,000 B remains unverified. See [performance and limits](docs/performance.md).

![Vession architecture: local authoring and encoding, compact lesson transfer, then client decoding and interactive playback](docs/assets/vession/engine-pipeline.svg)

## Explore

| Page | Contents |
|---|---|
| [About & Engine](docs/about-engine.md) | Architecture, teaching principles and capability limits |
| [Performance](docs/performance.md) | Reported measurements, payloads and benchmark scope |
| [Roadmap](docs/roadmap.md) | Teaching-quality and authoring milestones |
| [Developer guide](docs/developer-guide.md) | Install, commands, authoring, Caretaker, Studio and embedding |
| [Console guide](apps/console/README.md) | Local authoring and preview workflow |
| [Authoring reference](docs/external-authoring/authoring-reference.md) | Supported lesson source contract |
| [Showcase sources](lessons/examples/) | Native lesson examples and drafts |

## Run locally

Requires Node.js 22+ and npm 12.

```sh
npm ci
npm run console
```

Open `http://127.0.0.1:4175/` for the Vession home and guided Create views (and `http://127.0.0.1:4175/dev` for the Dev Console workspace) to choose a lesson or brief, compile and play. The player works without an AI provider; optional Caretaker generation depends on local provider configuration.

## Milestones

Long-term integrated demonstrations the engine is aiming at. These are targets, not shipped features: none has been demonstrated, and each needs capabilities beyond the current registry.

| Milestone | Integrated demonstration | Status |
|---|---|---|
| M1 | Human solves a Rubik's Cube | Target, not demonstrated |
| M2 | Human enters and drives a car | Target, not demonstrated |
| M3 | Human operates industrial machinery | Target, not demonstrated |
| M4 | Human performs an experiment involving fluids | Target, not demonstrated |
| M5 | Multiple characters interact inside a city | Target, not demonstrated |
| M6 | AI generates a complete interactive world from a prompt | Target, not demonstrated |

## Status

The engine and local authoring tools are implemented with documented limits. Teaching-quality, scientific review, real-device behavior, full 15-minute playback and production readiness remain in progress. Narration is optional. Local MP4 video export exists as an authoring tool (`npm run video`), while native playback remains the primary path. No lesson is approved for production by this README.
