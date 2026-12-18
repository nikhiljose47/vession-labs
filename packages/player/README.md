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
- **Context:** `setHostContext({ courseId, subjectId, topicId, problemId, conceptId })` supplies ids only your app may set. A lesson cannot set `courseId` or
  `subjectId`; for `topicId`, `problemId` and `conceptId` your app's value replaces one the lesson carries, and a malformed id is dropped.
- **Status:** the contract, broker, Tutor help menu and the iframe and WebView adapters are implemented and unit-tested (see "Tutor help"
  and "Host adapters" below). Not run on real devices, screen readers or a real host app.

## Tutor help (opt-in)

Pass `tutorHelp: true` to `createPlayer` (or `tutorHelp: { broker }` to `mountPlayer`) to show a **Tutor help** button at the bottom-left of
the board. It is off by default, so existing embeds are unchanged. Opening it pauses a playing lesson; **Continue lesson** resumes it once.
A lesson that was ready or paused stays that way. The button hides while a question, an interactive pause or an optional example holds the board.

| Action | Where it comes from | Rule |
|---|---|---|
| Slow down / Go faster | Local: the player clock (0.75×, 1×, 1.25×, 1.5×, 2×) | Changes speed only, never the teaching. The chosen speed stays on Continue. |
| Explain again | Local: seeks to the start of the current scene | Replays the same scene; it is not a new explanation. |
| Next concept | Local: the next scene | Shown only if there is one. Never marks anything mastered. |
| Call my tutor, Message my tutor, Ask a question, Next class, Report a problem, Bookmark this moment | Host: `CALL_TUTOR`, `NOTIFY_TUTOR`, `ASK_QUESTION`, `GET_NEXT_CLASS`, `REPORT_ISSUE`, `BOOKMARK` | Shown only if you registered the command **and** connected a handler. A side-effect command shows exactly what will be sent and waits for **Send**; "Sent" is shown only after your handler answered. One request at a time; **Cancel** aborts it. |

Replies the menu can show: plain text, a schedule (subject and time, never a link), an acknowledgement, a host action, and three that lead somewhere.
**Practice questions** (`questions`) are shown in the panel with the answer hidden until the student presses *Check my answers*; the result is said in words
("Correct." / "Not quite. The answer is ...") with the app's explanation. **A related lesson** (`lessonRef`) shows its title and, if you registered `OPEN_LESSON`,
an *Open ...* button that asks for confirmation first and then sends `OPEN_LESSON` to your app; the player never loads another lesson itself.
**An optional example** (`scenarioRef`) starts the lesson's own example only while its window is open, otherwise says it is not available.
`GET_HINT` (with *Another hint*, levels 1 to 5) and `GENERATE_PROBLEM` (*Practice more*) appear only when the player knows a `problemId` / `topicId`: from the
lesson (its author or the teacher's request supplied it, see below) or from `setHostContext`. The player never invents one. Other built-in commands are accepted by the
broker but not shown by this menu. A reply kind the menu cannot show is reported as such, never guessed. Host text is always plain text.

Optional examples: the top-right control is a compact globe icon (44×44 px) named from the lesson's offer label (for example "Show real-world
application: optional example") with the same text as a tooltip. It exists only inside the authorised window and until the visit limit is used.

With no host app, `tutorHelp: true` (client) or `tutorHelp: {}` (`mountPlayer`) gives the local actions only.

```ts
import { createPlayer } from '@vession/player/client';

const player = createPlayer(container, { approvedOrigins: ['https://cdn.example.com'], tutorHelp: true });
player.commands.registerCommands([{ command: 'NOTIFY_TUTOR', version: 1 }, { command: 'GET_NEXT_CLASS', version: 1 }]);
const disconnect = player.commands.setHandler(async (request, signal) => mySchool.run(request, signal)); // you authenticate and authorise
await player.load({ manifestUrl: 'https://cdn.example.com/lessons/eye/manifest.json' });
// on unmount: disconnect(); player.destroy();
```

Request context (added by the player, never by the lesson text): `lessonId`, `revision`, `sceneId` (wire scene id), `tick` (0.1 s units, not
milliseconds), `locale` and `audience` when the lesson carries one. `conceptId`, `problemId` and `topicId` are sent only when the lesson's authored
`metadata.teachingIds` (compiled to a `vession:ids/1` source reference) or your `setHostContext` provides them; otherwise the commands that need them are hidden.
`courseId` and `subjectId` come only from `setHostContext`.

**Working only.** If the lesson's author marked tutor-layer objects (`chrome: "coach"` on an `ADD`, compiled to `vession:coach/1` references; Vession's Teacher marks
its character, speech bubble, title banner and focus markers), the menu offers *Working only* / *Show tutor again*. It hides exactly those objects on the board with a
style rule: no clock, narration or lesson change, never an interaction's object or target, and nothing is hidden if that would leave the scene empty. A lesson with
no markers does not show the button. Captions are unaffected. See ADR 0145 (amendment).

## Host adapters

An adapter is a `CommandHandler`. Use one when your player lives in an iframe or a native WebView. Neither adapter trusts the other side for identity.

**Iframe (`@vession/player/host-iframe`).** The page that owns the iframe serves requests; the page inside the iframe forwards them.

```ts
// Inside the iframe (the player page)
import { createIframeHandler } from '@vession/player/host-iframe';
player.commands.setHandler(createIframeHandler({ targetOrigin: 'https://school.example' })); // never '*'

// In the host page
import { serveIframeCommands } from '@vession/player/host-iframe';
const stop = serveIframeCommands({
  frame: () => iframeEl.contentWindow, allowedOrigin: 'https://cdn.example.com',
  handler: async (request, signal) => mySchool.run(request, signal), // authenticate the user and authorise each request here
});
// when the iframe is removed: stop();
```

Both sides check `event.origin` and `event.source` and ignore anything else; messages are tagged `vession.command/1`, bounded to 64 KiB, and
correlated by request id. Cancel crosses the boundary. A thrown host error becomes a fixed `HOST_ERROR` reply: no message or stack is forwarded.

**WebView (`@vession/player/host-webview`), for example Flutter `webview_flutter`.** One channel each way, JSON strings only.

```ts
import { installWebViewBridge } from '@vession/player/host-webview';
// 'VessionHost' is the name of your JavaScriptChannel; the app listens on it.
const bridge = installWebViewBridge({ postMessage: (json) => (window as any).VessionHost.postMessage(json) });
player.commands.setHandler(bridge.handler);
// on teardown: bridge.dispose(); player.destroy();
```

```dart
// Flutter: receive requests, answer through the one fixed function. jsonEncode twice: the outer call makes a safe JavaScript string literal.
controller.addJavaScriptChannel('VessionHost', onMessageReceived: (m) async {
  final msg = jsonDecode(m.message) as Map<String, dynamic>;
  if (msg['vession'] != 'vession.command/1' || msg['kind'] != 'request') return; // 'cancel': abort your work for msg['id']
  final result = await mySchool.run(msg['payload']);                               // authenticate and authorise in the app
  final reply = jsonEncode({'vession': 'vession.command/1', 'kind': 'reply', 'id': msg['id'], 'payload': result});
  await controller.runJavaScript('window.vessionBridge.reply(${jsonEncode(reply)})');
});
```

Also allow-list the URLs the WebView may open, and never inject tokens or secrets into the page. `window.vessionBridge` is installed once and
cannot be replaced by page script. These snippets are examples, not a verified integration: no Flutter app was run.

**Angular / React.** Create the player and set the handler in the mount hook; in the destroy or cleanup hook call the disconnect function and
`player.destroy()`. Under React strict mode the effect runs twice: because `setHandler` replaces the handler and returns its own disconnect, a
second mount does not duplicate it. In Angular, calling `setHandler` outside the zone is fine; run your service calls inside it.

**Without a host.** Register nothing (or never connect a handler): the menu shows only the local actions. A lesson plays fully offline.
**Errors** a host reply may carry: `OFFLINE`, `PERMISSION_DENIED`, `UNAVAILABLE`, `TIMEOUT` (set by the player), `HOST_ERROR` (anything thrown).
**Idempotency:** the same `idempotencyKey` is reused when the student presses "Try again" for one action; deduplicate side effects on it.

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
