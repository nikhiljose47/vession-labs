# ADR 0156: a reply is never refused for timing that Vession chose

Date: 2026-12-31. Status: implemented on the owner's report of repeated Quick Teacher errors; experimental, not released.

## What was wrong

Correct replies were refused, and the correction request blamed the AI for things it had not written.

- "overlapping animation on the same property" (on compile): the amber focus marker, which Vession adds itself. With three or more focus targets in one beat, one marker was told to move twice at the same tick. All the refused lessons kept in the local history fail on a `vc-mark-*` object.
- "two ANIMATE animations would overlap after retiming": retiming squeezed every start in a beat into 0.6 s but kept the durations, so two movements written one after the other collided.
- "the prompt already contains the correct answer": a text match. It refused valid questions in which a given value equals the answer (equal chords, given angle 75°, asked angle 75°).
- A label named in `focusIds` of a coach beat was refused, although the instructions allow it.

## What changed

- Movements of one property in a beat play one after the other. Order, and parts that start at the same tick, are kept. The beat is long enough for all of them.
- Movements longer than the reading hold, and simulations of fixed length, get the time they need. Loops are cut to the rounds that fit. FOCUS is kept inside its beat, like HIGHLIGHT.
- Targets marked together each get their own marker. A marker moves on only after it has arrived. Very short highlights fade correctly.
- A question that names its answer is accepted with a note for the teacher to check. The prompt now also says not to state the answer.
- A `transition` written by the AI is dropped when film flow is on, because Vession makes that change itself. A question's `reviewAt` tick is retimed with its scene.

## Version decision

None needed. No opcode, field, schema, capability or validator rule changes; the format still refuses real overlaps. The prompt gains one sentence. A lesson made again from an old reply can differ: two targets marked together now show two markers (before, only the last was marked), and a beat with long movements can last longer.

## Limits and not run

- `DERIVATION` keeps its own list of ticks, which is not retimed.
- Real problems in a reply (wrong request id, gaps between beats, unlisted text, a drawing over the tutor) are still refused.
- NOT RUN: a new real AI reply, and a person watching several markers at once.
