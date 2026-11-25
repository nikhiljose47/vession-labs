# Golden fixtures — wire protocol v1.0

Pinned compatibility artifacts. **Never regenerate one to make a changed encoder pass.**
Changing these bytes changes the wire format, which requires an ADR and a protocol version
decision (see [ADR 0001](../../../../docs/decisions/0001-adr-process.md) and
[ADR 0003](../../../../docs/decisions/0003-golden-fixtures.md)).

Each fixture has three pinned parts: the `.ves` bytes, the size and SHA-256 in
`src/golden.ts`, and the expected decoded IR in `.ir.json`.

| Fixture | Bytes | SHA-256 | Builder |
|---|---:|---|---|
| `minimal.ves` | 429 | `7e192ec6d7d4a2eb2079dbe2391b08c3b621b6030292449af20ccd8ead928980` | `minimalLesson()` |
| `features.ves` | 1218 | `da083de7a11f2730dec144687e55651f6eda93dc558338974428f30ae500ef39` | `featuresLesson()` |

## `minimal.ves`

All seven required sections present, three of them empty — itself part of the contract.
One scene: the spec 09 reference circle (centre 500,350, radius 200) with a chord at y=230
from x=340 to x=660, satisfying 160² + 120² = 200². Covers the envelope, canonical
metadata map ordering (by encoded length then bytes, not alphabetical), delta ticks with
events sharing a tick, style flags `0x00` and `0x05`, `REVEAL`, reflow text and `CLEAR`.

## `features.ves`

Everything spec 02 §9 asks a golden to cover that `minimal.ves` does not:

- **Branch scene** — blocking `QUESTION_SHOW` + `BRANCH` into a scene outside the main playlist.
- **Multilingual UTF-8** — Devanagari, CJK, accented Latin and right-to-left Arabic in one string.
- **Style masks** — `0xFF` (every flag, including custom RGB `#123456` and extended map),
  `0x40` font size, `0x21` colour + empty dash, `0x02` with a `null` PATCH reset.
- **Same-tick order** — five events at tick 10 whose order must survive.
- Anchored label, `HIGHLIGHT`, `ANIMATE`, topology-preserving `MORPH` of a freehand path,
  a template-1 simulation with two bindings and `SET_VAR`, TTS narration, `FOCUS` and reset,
  formula, `CLEAR` scope 2 (removes caption and example, keeps diagram), `CHECKPOINT`, `END`.

## Adding a fixture

Add a builder to `src/lessons.ts`, register it in `test/write-golden.test.ts`, then:

```sh
GOLDEN_WRITE=<name> npx vitest run packages/test-fixtures/test/write-golden.test.ts
```

Pin the printed size and SHA-256 in `src/golden.ts`. The golden suite picks it up automatically.
