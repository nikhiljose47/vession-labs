# ADR 0155: A ready-to-run Native 2D copy for one teacher

Status: accepted (owner, 2026-12-31), experimental

## What changed

- `npm run pack:desktop` (`tools/desktop/pack.mjs`) writes `dist/desktop/Vession-2D`: the existing app, Node, FFmpeg, a Start file and a one-page guide. `--zip` also makes a ZIP.
- `VESSION_ONLY=native` makes the pages offer Native 2D only. It is off by default, and it is a view switch, not access control.
- Lessons made in Quick Teacher, Quick Experiment and Quick Explanation can be saved as an MP4 through the existing video dialog and exporter.

## Why

The owner wants a friend with little computer knowledge to make short explainer videos. A second, cut-down app would have to be fixed twice, so the copy is the same code.
This is an owner-approved exception to `docs/client-distribution.md`, because the copy holds authoring code.

## How private data stays out

Only files tracked by git and on an allow list, built code and the npm packages the app really loads are copied. The result is then scanned for private files, keys and this computer's user path; a finding removes the folder and stops. A folder that has been used is never overwritten.

## Version decision

None needed. No opcode, field, schema, capability or compiled output changes.

## Limits and not run

- Windows 64-bit only, unsigned, no automatic update. FFmpeg builds are usually GPL: the licence is copied when it is found beside the program, and the source is named in `tools/NOTICES.txt`.
- No video button for a lesson with a portrait photo. No recorded voice.
- NOT RUN: a second computer, a real AI reply inside the packaged copy.
