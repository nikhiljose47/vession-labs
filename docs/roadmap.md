# Vession roadmap

![Roadmap from engine implementation through teaching quality, authoring and release review](assets/vession/roadmap.svg)

## Current milestone

The engine has a broad local implementation, with limits recorded in the authoring reference and status reports. Desktop playback has initial benchmark evidence. The next milestone is to use the existing system to create coherent, rich lessons and improve the authoring handoff based on actual rendered output.

| Area | State | Next evidence needed |
|---|---|---|
| Engine capabilities | Implemented with documented limits | Representative lesson use and browser checks |
| Desktop performance | Partial evidence | Full-length and complex-scene runs; real devices |
| Teaching and visual quality | In progress | Three complete native references, including one 15-minute lesson; rendered review |
| Reliable AI authoring | In progress | Capability-aware prompt delivery, optional vision critique, targeted repair evidence |
| Production readiness | Pending | Expert review, audio and interaction checks, integration and release approval |

## Work order

1. Keep the authoring bundle, capability registry, prompt and examples aligned with the runtime.
2. Fix the local browser capture navigation timeout. Use the existing optional vision interface only when a compatible provider is configured; otherwise provide screenshots for a human and record AI vision as NOT RUN.
3. Build native reference lessons for heart and circulation, aircraft and flight, and crystal structure. Make one a complete 15-minute lesson. Compile and review them in the Vession player; report exact raw and compressed sizes separately.
4. Identify concrete visual or teaching weaknesses from rendered frames and improve the authoring prompt or catalog before considering runtime changes.
5. Complete subject-expert, device, synchronization and release reviews before making production claims.

## Later or conditional

Add new rendering capabilities only when a reviewed lesson demonstrates a specific blocker. Possible follow-up areas include arbitrary shape clipping and richer projected parts. Local MP4 export (`tools/video/export.mjs`) exists as authoring tooling; native playback remains the product path.
