# `car-side` — demos built from this entry

The entry itself (`entry.json`) is described in [the catalog README](../README.md): a schematic
side view of a car, two independent rolling wheels, **not reviewed by a subject expert**.

| Script | Writes (all git-ignored) | What it shows |
|---|---|---|
| [`../build-car-demo.mjs`](../build-car-demo.mjs) | `local/lessons/class9-motion-car-demo.json` | Rolling without slipping: angle = distance / radius, with a teaching pointer that stays on the moving hub. |
| [`build-dust-demo.mjs`](build-dust-demo.mjs) | `local/lessons/class9-motion-car-dust-demo.{json,ves,html}` | The ADR 0038 acceptance case: dust **only while the wheels turn**, on a dirt road. |

## The dust demo

```sh
npm run build
node lessons/catalog/car-side/build-dust-demo.mjs
```

It prints the byte cost and writes three files. Open the `.html` to watch the frame strip
(tick 10 → 0 particles, 34–70 → a steady 62, 86 → 0 again) without starting a server.

Two things to know before copying it:

- **Dust is decoration, never teaching.** A student under reduced motion sees no particles at
  all, and must lose nothing by it. The surface a car drives on is an authoring decision: a
  tarmac revision of the same lesson simply leaves the `EMIT` events out.
- **There is no authoring key for `EMIT` yet.** The opcode, the validator and the runtime exist
  ([ADR 0038](../../../docs/decisions/0038-bounded-particle-environment-layer.md)), but
  `packages/authoring` cannot yet read one from a `schemaVersion: 1` source. So this script
  compiles the car with the one real compiler and splices the two `EMIT` events into the compiled
  IR before re-encoding with the one real encoder. That splice is a demo harness and goes away as
  soon as the authoring keys land; do not copy the pattern into a lesson.
