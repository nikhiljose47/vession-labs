# ADR 0153: Lessons of up to 25 minutes

Date: 2026-12-26. Status: accepted by the owner ("raise limit to 25 min"); experimental, not released.

## What changed

- One lesson may last 15,000 ticks (25 minutes) instead of 9,000 (15 minutes): `LIMITS.maxMainTicks`.
- A lesson over 15 minutes needs the new capability `longlesson1`. The compiler adds it from the length; an author never writes it.
- The length choices and checks of Quick Teacher, Teacher Studio, the Console, the Content Factory and the Caretaker follow the new limit. A Caretaker brief still defaults to 15 minutes.

## Version decision

The protocol stays at 1.0. No opcode, field, section or default changes. A lesson of 15 minutes or less compiles to the same bytes as before, and an updated player plays every older lesson. A player without `longlesson1` refuses a longer lesson as "needs a newer player" instead of playing it in part.

## Unchanged

Optional examples stay at 3 minutes. The limits on events, scenes, objects and file size are the same. VSI/1 imports stay within the 1,200 seconds of their own contract.

## Limits and not run

- Players already given to clients must be packed again before they can play a lesson over 15 minutes. That was NOT RUN.
- Not measured: memory, speed and recorded sound for 25 minutes on a phone.
- An AI may cut off a reply for a very long lesson. Vession refuses an incomplete reply. No AI has written a lesson of this length yet.
