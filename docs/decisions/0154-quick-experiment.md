# ADR 0154: Quick Experiment, a separate page on the shared Teacher path

Date: 2026-12-27. Status: accepted by the owner ("Yes labs or quick experiment one"); experimental, not released.

## What changed

- A new page, `/create/experiment` (`apps/site/experiment.js`, `experiment.mjs`), collects an experiment: question, apparatus, steps, result. It has three ready examples and its own stored draft.
- The shared policy has a new approach, `experiment`. It replaces the card's sequence with: question, apparatus, safety where needed, prediction, steps, observation, reason, answer.
- The approach names its own example reply (a spring with one and two newtons), so the AI copies the shape of an experiment and not of a general demonstration.
- The page turns the experiment into the ordinary Quick Teacher draft. The request, prompt, reply checks, timing, compiler and player are the existing ones (`/create/explanation?teacher=4&from=experiment`).

## Why

The owner wants a special flow and special instructions for each area. Those are a page and a policy entry. A second prompt builder or pipeline would have to be fixed twice.

## Version decision

None needed. No opcode, field, schema, capability or compiled output changes. Requests without the approach give the same prompt and request id as before.

## Limits and not run

- All four parts are required, because neither Vession nor the AI may invent a result. Vession does not check the science or the safety advice.
- Native 2D only. There are no ready-made apparatus drawings yet. "Interactive science experiments" stays DEFERRED in the registry.
- Teacher Studio does not list it as a lesson type.
- NOT RUN: a real AI reply, phones, touch and screen readers.
