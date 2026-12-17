# `@vession/player`

`mountPlayer(host, lesson)` mounts the native player UI into an `HTMLElement`. Pass an
`IrLesson` returned by `decodeLessonStrict`; this package does not decode or validate files.
The player imports only the runtime and protocol types, renders lesson text as text, and
keeps progress host-owned by emitting `timeupdate` and `progress` events.

Call the returned handle's `destroy()` when the host route is removed. Run `npm run demo` at
the repository root to build and open the local validated fixture.

Narration defaults to Text only. The narration selector offers Recorded voice and Local voice.
For recordings, pass `resolveAudioAsset(assetId)` returning approved bytes as `Uint8Array`
or null. The adapter checks descriptor size, SHA-256 and browser MIME support before playback.
Only local-service voices matching the lesson language are used for speech synthesis.
Local speech restarts the caption after seeking and stops at its authored end.

Recording loading and buffering freeze the visual clock. Playback resumes when audio starts.
Errors and blocked autoplay keep the clock frozen with an explicit Text only choice.
Recorded bytes must match their MIME signature and decoded duration within 150 ms of the descriptor.
During playback, drift above 200 ms triggers an audio position correction against the visual clock.
Device synchronization measurements and browser autoplay verification remain pending.
Speech synthesis cancellation is browser-global;
multiple simultaneously speaking players require host coordination.

For static 3D models pass resolveModelAsset(assetId), returning Uint8Array bytes or null.
Approved MIME is application/vnd.vession.mesh+json. The JSON structure is
`{"format":"vession-mesh-1","vertices":[[0,0,0],[1,0,0],[0,1,0]],"triangles":[[0,1,2]]}`.
The descriptor must contain the exact byte size and SHA-256. The player verifies both before
parsing. Each model is limited to 5 MB, 10,000 vertices and 10,000 triangles.
The renderer displays projected edges with yaw/pitch sliders, pointer rotation and reset.
Parsed models are cached until player destruction. GLB assets currently show the unavailable fallback.

## Host commands (Teacher V4, ADR 0145)

`@vession/player/commands` lets a student ask your app for things Vession does not do itself: notify a tutor, similar problems,
the next class and so on. Vession never contacts your servers. You register only the commands your app implements, and you
connect one async handler. Your app authenticates the user and checks permissions on every request; nothing in a request is
trusted for identity.

```ts
import { createPlayer } from '@vession/player/client';
import type { CommandHandler } from '@vession/player/commands';

const player = createPlayer(el, { approvedOrigins: ['https://cdn.example.com'], commands: { timeoutMs: 15000 } });
player.commands.registerCommands([
  { command: 'NOTIFY_TUTOR', version: 1, label: 'Message my tutor' },
  { command: 'SIMILAR_PROBLEMS', version: 1, results: ['questions'] },
]);
const handler: CommandHandler = async (request, signal) => {
  // request: { version: 1, requestId, idempotencyKey, command, params, context: { lessonId, revision, sceneId?, tick?, audience?, ... } }
  // Deduplicate side effects on request.idempotencyKey. Respect `signal` (cancelled on lesson change, destroy, timeout).
  return { status: 'ok', kind: 'acknowledgement', data: { delivery: 'delivered' } };
};
const disconnect = player.commands.setHandler(handler);
// On unmount: disconnect(); player.destroy();
```

- **Built-in commands:** `BUILTIN_COMMANDS` holds each command's parameters (bounded: ids up to 64 characters, counts 1-10), its allowed
  result kinds and whether it has a side effect. They are CALL_TUTOR, NOTIFY_TUTOR, ASK_QUESTION, EXPLAIN_AGAIN, ALTERNATIVE_EXPLANATION,
  SIMPLIFY, EXPLAIN_DEEPER, GET_HINT, GENERATE_PROBLEM, SIMILAR_PROBLEMS, CHECK_ANSWER, SHOW_SCENARIO, START_ASSESSMENT, RECOMMEND_NEXT,
  OPEN_LESSON, GET_NEXT_CLASS, BOOK_SESSION, REVISE_TOPIC, BOOKMARK and REPORT_ISSUE. Custom commands are named `x-<org>.<name>` and
  declare a label, params (from the same bounded `ParamSpec` language), result kinds and `sideEffect`.
- **Replies:** `{ status: 'ok', kind, data }`, where kind is one of `acknowledgement`, `text`, `questions`, `lessonRef`, `scenarioRef`,
  `schedule` or `hostAction`. Alternatively `{ status: 'unavailable' | 'error' | 'cancelled', code?, message? }`, or throw an object
  with `code: 'OFFLINE' | 'PERMISSION_DENIED' | 'UNAVAILABLE'`. The broker checks the shape and size of every reply (64 KiB at most) and
  refuses anything else. Host errors are never shown to students, and replies are plain data: no HTML, script or navigation URL.
- **Context:** `setHostContext({ courseId, subjectId })` supplies ids only your app may set. Lesson data cannot set them.
- **Status:** the contract and broker are implemented and unit-tested. The student-facing menu, confirmations and the iframe/WebView
  adapters belong to the TV4-03 player work, which is not yet built. Until then, nothing calls your handler.

## Web Component

Import `@vession/player/register` in a browser to register `vession-player`.
For server-safe explicit registration import `registerVessionPlayer` from
`@vession/player/element` and call it after entering the browser environment.
Repeated registration returns the existing constructor.

```ts
import { registerVessionPlayer } from '@vession/player/element';
registerVessionPlayer();
const element = document.createElement('vession-player');
element.configure({ reducedMotion: true });
document.body.append(element);
await element.load(validatedLesson);
element.play();
await element.seek(2); // seconds
element.setRate(1.25);
element.destroy();
```

Load accepts decoded, validated IR. Byte/manifest transport belongs to the host loader.
Configure before load. Load replaces any previous mounted player. Concurrent loads retain
only the latest request. Disconnect disposes the player, reconnect remounts the retained
lesson at the beginning. Explicit destroy also discards the lesson.
Events bubble across the Shadow DOM boundary with their existing typed detail.

The element entry loads the player dynamically. Narration loads after selecting a voice mode,
and static mesh parsing loads when an approved model is requested.
All entries include generated TypeScript declarations. The register entry is marked as a
side effect for bundlers. Optional adapter entries are `@vession/player/narration` and
`@vession/player/model`. No additional font or GPU assets are required by these adapters.
Math currently uses the documented readable fallback, pending a future typesetter selection.

Open the local demo with `?component` to exercise the Web Component.
Tarball installation and Angular integration verification are subsequent roadmap tasks.
