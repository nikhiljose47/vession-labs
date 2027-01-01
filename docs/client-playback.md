# Vession independent playback client 0.13

This folder is a portable ES module package with TypeScript declarations. It contains the existing
Vession decoder, validator, renderer, player and lazy narration/model adapters. No repository clone,
Angular, AI service, compiler, encoder, TTS provider, FFmpeg or runtime npm dependency is required.
Browser JavaScript is inspectable. This is a local candidate, not a production-approved release.

## Build and install

In the private Vession repository: `npm run pack:player`. Copy the **entire** `shared/vession-player/` folder,
including its `chunks/`, to the consuming repository, for example `vendor/vession-client/`.
Install locally with `npm install ./vendor/vession-client`. This installs `@vession/client` 0.13.1;
pin it in the host lockfile. Alternatively, serve the entire folder and import `vession-player.js`
as a browser ES module. Relative chunk paths must stay together. No import map is needed.
`npm pack ./shared/vession-player` can produce a local tarball. It publishes nothing.

`npm run pack:runtime` still produces the six-package distribution under `dist/release/`.
Those general-purpose packages retain their historical codec exports, including encoding utilities.
Use **this client export** when a physically decode-only distribution is required.

## Quick start: copy this folder and play a bare `.ves`

1. In Vession run `npm run pack:player`, then copy the whole `shared/vession-player` folder into your app as `vendor/vession-client`
   (keep `chunks/` next to `vession-player.js`; it is loaded relative to it).
2. Install it locally (`npm install ./vendor/vession-client`) or serve its ES modules with your bundler.
3. Give the player the file's bytes from wherever you keep them. No Vession server is needed.

```js
import { createPlayer } from '@vession/client';
const player = createPlayer(document.querySelector('#lesson'), {
  approvedOrigins: [], showAdvancedControls: false, // the clean student player
  voiceMode: 'auto', // the lesson speaks when the student presses Play
});
const bytes = new Uint8Array(await (await fetch('/my-lessons/lesson.ves')).arrayBuffer()); // or a File, or a database blob
await player.load({ bytes });
player.play();            // from a real click; pause(), seek(seconds), restart(), destroy() as listed below
```

A native lesson made of drawings, maths and interactions (such as a Quick Explanation) is complete in its `.ves`. A lesson that
refers to images, audio or models stores references only; load it with `load({ manifestUrl })` and the manifest plus
`assets/<sha256>` files, or supply them through the host's asset resolver. A `.vespack` holds the lesson only. Neither a `.ves` nor
a manifest is signed, so a bare file does not prove where it came from.

## Simple and advanced controls

One player, two presentations, chosen by a Boolean. It is presentation only, never a permission: both modes play the same
`.ves` bytes with the same renderer and clock, and every authored interaction, question and reveal is present in both.

```js
// Clean student player: play/pause/replay, restart, timeline and time, and (only when the lesson really has them)
// captions, narration sound and fullscreen. Speed, scene navigation and settings are not in the DOM.
const player = createPlayer(host, { approvedOrigins: [], showAdvancedControls: false });
await player.load({ bytes });

// Same player plus the optional tools the lesson supports: speed,
// scene navigation (more than one scene), and a Settings menu (narration, zoom, 3D reset).
const advanced = createPlayer(host2, { approvedOrigins: [], showAdvancedControls: true });

player.setAdvancedControls(true); // switch in place: no reload, time, answers and renderer are kept
```

| Option value | Result |
|---|---|
| `false` | Essential controls only. **New hosts should pass this.** |
| `true` | Adds speed, scene navigation and Settings, each only if the lesson and browser support it. |
| omitted | The earlier single layout, unchanged (existing hosts keep working). |

No empty tabs or fake buttons: a lesson without caption text gets no CC control; one without recorded audio gets
no sound control (with `voiceMode: 'auto'`, a lesson the device can speak gets one too); fullscreen appears only where the browser supports it. Captions are not controlled by the Boolean.
Keyboard shortcuts (Space, arrows) work only while focus is inside the player. While loading the host sees "Loading lesson…"
and, for unreadable bytes, a plain-language message with an `error` event and no player mounted.

## Sound when the student presses Play

Pass `voiceMode: 'auto'` (client 0.13 and later). It works the same with simple and advanced controls. The default stays silent.

1. The lesson has recordings and the player can reach them (`load({ manifestUrl })`, or your `resolveAsset`): the recorded voice plays. It is the same on every device.
2. Otherwise a voice of the device reads the tutor's lines, in the language of the lesson: a woman's voice if there is one, the same accent first. Nothing is sent to a server by the player.
   The voice differs between devices, and some devices have none for a language.
3. With neither, the lesson plays as text with captions.

Sound starts only after a real tap or click: use the player's own Play button, or call `play()` directly inside your click handler (not after an `await`).
Browsers do not state the gender of a voice, so known names are used; on Android the voice follows the phone's own speech settings. A native app must allow speech in its web view; some Android web views have no speech engine. Recordings are the dependable choice for an app.
NOT RUN: iPhone, iPad, Android and web views.

## Plain JavaScript

```js
import { createPlayer, CLIENT_VERSION, CLIENT_PROTOCOL } from '@vession/client';

const player = createPlayer(document.querySelector('#lesson'), {
  approvedOrigins: [location.origin, 'https://content.example.edu'],
  voiceMode: 'auto', // sound with Play; 'recorded' uses recordings only; default 'none'
});
const unsubscribe = player.subscribe(event => {
  if (event.type === 'error' || event.type === 'asseterror') console.error(event.detail);
  if (event.type === 'complete') console.log('Lesson completed');
  // statechange includes buffering and interaction-paused. Progress is throttled by the existing player.
});
try {
  await player.load({ manifestUrl: '/lessons/selected/r1/manifest.json' });
} catch (error) {
  console.error('Lesson loading failed', error);
}
// Invoke from a real student click. Browser autoplay restrictions still apply.
document.querySelector('#play').onclick = () => player.play();
document.querySelector('#pause').onclick = () => player.pause();
// On route destruction:
// unsubscribe(); player.destroy();
```

The host supplies an actual approved manifest URL, never the example domain above by default.
Relative manifest URLs resolve against `baseUrl` or the document's baseURI. Canonical/asset URLs in
the manifest follow the existing root-relative path or HTTPS policy; `./asset` paths are refused.
Root-relative paths resolve on the manifest origin. HTTPS origins must be allowlisted. For loopback development only, add the
explicit `http://127.0.0.1:PORT` origin and `allowLocalHttp: true`. Bind development servers to loopback.

## Public API

| API | Contract |
|---|---|
| `createPlayer(host, options)` | Mount one existing player; returns a `ClientHandle` |
| `load({manifestUrl})` | Fetch, bound, verify and decode one manifest and canonical lesson |
| `load({bytes})` | Validate canonical `.ves` or bounded `.vespack`; no remote origin authenticity implied |
| `play()` / `pause()` | Control the existing authoritative clock |
| `seek(seconds)` | Promise; finite seconds, existing seek cancellation and interaction re-arming |
| `restart()` | Promise; reset at zero, ready and stopped |
| `setRate(rate)` | Existing rate set: 0.5, 0.75, 1, 1.25, 1.5, 2 |
| `setMuted(boolean)` | Change narration mute and native button together |
| `setVoiceMode('none' or 'recorded')` | Recorded narration or text-only; UI also retains local browser voice. For sound that starts with Play, pass `voiceMode: 'auto'` to `createPlayer` |
| `setAdvancedControls(boolean)` | Show or hide the optional tools in place (see above); applies to later loads too |
| `getState()` | Frozen snapshot: status, currentSeconds, durationSeconds, sceneId, rate, muted, voiceMode |
| `getProgress()` | The learner's position and answers as plain JSON, or null before a lesson is loaded |
| `subscribe(listener)` | Returns unsubscribe; events contain type, state and an unknown detail to narrow |
| `destroy()` | Abort lesson/asset requests, remove listeners, renderer, audio, URLs and frame work; idempotent |
| `CLIENT_VERSION` | Distribution version; separate from runtime package and wire versions |
| `CLIENT_PROTOCOL` | Existing protocol major, maxMinor and capability identifiers; not device certification |

Events: loading, statechange, ready, play, pause, timeupdate, progress, learning, scenechange, interaction,
complete, narrationstatus, asseterror, error. Ready is emitted after configuration.
Existing timeupdate/progress detail uses **ticks** (10 per second); state uses seconds.
Interaction detail is `{interactionId, how: 'completed' or 'skipped'}`. It reports completion/skip,
not every pointer move. `statechange` reports transport state, rate, mute and voice changes; it is not
a per-frame event. `getState` reads the last rendered position without advancing the clock.
Subscribers are isolated: exceptions in a host listener do not break playback.
Loading failures emit error and reject; superseded/destroyed loads settle without mounting stale content.
Load a lesson before invoking transport/audio controls. One handle owns one selected lesson at a time.

## Learning results, saved progress and branding

Everything here is optional, and none of it needs a server. Types are in `learning-api.d.ts`.

```js
import { createPlayer, createLocalProgressStore } from '@vession/client';

const player = createPlayer(host, {
  approvedOrigins: [location.origin], voiceMode: 'auto', showAdvancedControls: false,
  progress: createLocalProgressStore(learnerKey),      // or 'local', or your own { load(key), save(key, progress) }
  theme: { accent: '#0b5fff', fontFamily: 'Inter, sans-serif', logo: { src: '/logo.png', alt: 'Your school' } },
  autoContinue: true,                                  // or seconds (3-60), or false
  sounds: false,
  nextLesson: { title: 'Area of a sector', open: () => router.go('/lesson/12') },
});
player.subscribe((event) => {
  if (event.type === 'learning') queueForServer(event.detail);  // plain JSON, no personal data
});
```

| `event.detail.name` | When |
|---|---|
| `lesson_started` / `lesson_resumed` | First play / position restored from saved progress |
| `question_shown`, `answer_selected`, `hint_shown` | The question opens, the selection changes, a hint is asked for |
| `question_attempted` | An answer is checked: `correct`, `attempt` (from 1), `hintsUsed`, `answer` |
| `question_skipped` | Left without checking an answer |
| `concept_status` | The evidence for a concept changes: `understood`, `improving` or `needs-revision` |
| `video_progress` | Each further 10% actually played; seeking does not count |
| `lesson_completed` | With a `summary` of counts and concepts. Later retries still send `question_attempted` |

Every event also has `version`, `lessonId`, `revision`, `atSeconds` and `occurredAt`. `questionId`, `conceptId` and `difficulty` appear only when the
author gave them. Concept status is what the answers in this lesson show; it is not a grade.

**Saved progress.** Nothing is stored unless `progress` is set. The player saves on pause, answers, seeks, every five seconds while playing, when the page is
hidden, and on `destroy()`. On reopening it returns to the position and waits, with *Resume* and *Start over*. A new lesson revision starts fresh. On a shared
device give each learner a key. A store that fails or is slow never interrupts the lesson. For your own sync, implement `load` and `save`, or store
`getProgress()` yourself.

**Branding.** The host loads the font; the player downloads nothing. The accent colours the main button, the selected option and the countdown. Button text
turns black or white to stay readable. Green and red are reserved for answer feedback.

## Assets, authorization and caching

Manifest-loaded assets always use the existing loader's approved-origin, size and SHA-256 checks.
The player additionally verifies image/audio MIME and signatures and validates model structure.
Use `fetch: (url, init) => fetch(url, {...init, headers: ...})` for host-owned authorization; preserve
the supplied AbortSignal and redirect policy. Never put secrets in URLs or lesson content.
For byte-loaded content provide `resolveAsset(id, signal)`; the player still validates descriptors
before using bytes. There is no arbitrary content-URL execution.

`cache` optionally accepts the existing `get/put/delete` byte-cache interface. No persistence is
mandatory. A host can use its own bounded adapter or the existing runtime cache in a five-package
installation. Downloads are reverified even after a cache hit. Assets are loaded on demand; narration
retains current/next-cue preloading. Destroy or a new load aborts obsolete manifest/asset requests.
No class/chapter prefetch, service worker or database is installed. Repeated explicit `load` calls
revalidate and decode; ordinary play/pause/seek reuses the already decoded lesson.

HTTP gzip/Brotli is decompressed by fetch before verification. Do not decompress it twice.
Byte input also supports the existing offline `.vespack` envelope. Native Brotli decompression is
feature-detected; an unsupported browser must receive raw/gzip content instead. No new codec is shipped.

## Angular

The standalone client has no Angular dependency. The host can use this component; replace the manifest
input with its selected lesson. It uses the same player as plain JavaScript. Angular compilation and SSR
integration in a real external application are NOT RUN here.

```ts
import { AfterViewInit, Component, ElementRef, Inject, Input, NgZone,
  OnDestroy, PLATFORM_ID, ViewChild } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { ClientHandle } from '@vession/client';

@Component({
  selector: 'app-vession', standalone: true,
  template: '<div #board></div><p role="status">{{message}}</p>',
})
export class VessionComponent implements AfterViewInit, OnDestroy {
  @Input({required: true}) manifestUrl!: string;
  @Input() set showAdvancedControls(value: boolean) { this.advanced = value; this.player?.setAdvancedControls(value); }
  private advanced = false;
  @ViewChild('board', {static: true}) board!: ElementRef<HTMLDivElement>;
  message = '';
  private player?: ClientHandle;
  private disposed = false;
  constructor(private zone: NgZone, @Inject(PLATFORM_ID) private platform: object) {}
  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platform)) return;
    void this.zone.runOutsideAngular(async () => {
      try {
        const {createPlayer} = await import('@vession/client');
        if (this.disposed) return;
        this.player = createPlayer(this.board.nativeElement, {
          approvedOrigins: [location.origin], voiceMode: 'auto', showAdvancedControls: this.advanced,
        });
        this.player.subscribe(event => {
          if (event.type === 'complete') this.zone.run(() => this.message = 'Completed');
          if (event.type === 'error' || event.type === 'asseterror') {
            this.zone.run(() => this.message = 'Lesson or asset could not be loaded');
          }
        });
        await this.player.load({manifestUrl: this.manifestUrl});
        // Built-in controls supply play/pause, seeking, voice, mute, speed and supported fullscreen.
      } catch {
        if (!this.disposed) this.zone.run(() => this.message = 'Lesson could not be loaded');
      }
    });
  }
  ngOnDestroy(): void { this.disposed = true; this.player?.destroy(); }
}
```

Mount a new component per selection, or call `load` for subsequent selections from the host's own
input-change handling. Add cross-origin approved origins explicitly. Existing consumers of
`@vession/angular-adapter` can keep `LessonPlayerController` and the Web Component; that remains
optional and is not bundled into this framework-independent export. React hosts use createPlayer in
an effect and destroy it in the effect cleanup; no separate React renderer is needed.

## Limits and verification

Pure white board and black default content, existing animations/cameras, supported question/simulation
types, OFI tap/reveal/bounded drag/drop, keyboard routes and skip remain in the existing runtime.
Interactive resize/rotate, pinch zoom and OFI 3D manipulation remain deferred. Freehand answers and
equation manipulation remain unsupported. Formula rendering is the existing safe readable fallback;
an approved mathematical typesetter is still a repository gap.

Audio remains cue-level synchronization. Buffering or unavailable recordings expose existing text-only
fallback and status messages; a person chooses Text only to continue after an unavailable recording.
Autoplay, codec support, touch/stylus, physical devices, screen readers, cross-browser playback,
latency, memory, FPS and drift are NOT RUN for this distribution. Browser names are not a certification.
No scores or performance improvements are claimed.

`distribution.json` records actual raw/gzip/Brotli-Q5 JS sizes (including lazy chunks), protocol,
runtime version, commit and dirty-tree status. These are local compression measurements, not HTTP
transfer measurements. Compare the cold-core target of 250,000 Brotli bytes separately from lesson
and audio transfer. SHA256SUMS is an integrity inventory, not a signature. Preserve the previous
versioned folder or package pin for rollback. No publishing, uploading or deployment is performed.

## Other hosts, 3D and packaging (B03, v0.1; not a validated production release)

**React** (guidance; not run in a React application):

```jsx
function Lesson({ manifestUrl }) {
  const host = useRef(null);
  useEffect(() => {
    const player = createPlayer(host.current, { approvedOrigins: [location.origin] });
    player.load({ manifestUrl }).catch(console.error);
    return () => player.destroy();
  }, [manifestUrl]);
  return <div ref={host} />;
}
```

**Flutter** (guidance only; not built or run): there is no Dart SDK. Host a web page that calls `createPlayer`
in a WebView and pass play, pause and seek over the WebView's message channel.

**3D:** `ClientOptions` has no `loadGpu` hook, so this portable client draws 3D with the vector renderer. The optional
GPU adapter (`@vession/gpu3d`, [ADR 0065](decisions/0065-gpu-spatial-adapter.md)) is available only to hosts that use
`@vession/player` directly and pass `loadGpu`.

**Third-party code:** KaTeX (MIT) is bundled as a lazy chunk for formulas; its licence is in `THIRD_PARTY_NOTICES.txt`.

**What to hand over per lesson:** `lesson.ves`, `manifest.json`, the hashed `assets/` folder when the manifest lists
assets, and optionally an MP4 (`npm run video -- <lesson.ves>`). The manifest carries no rights or licence fields:
send source attribution and asset licences beside the files, unchanged. A person approves any distribution.

## Questions, countdown and results

Every question opens as a card centred over the player with the board dimmed; there is no question panel under the board. One question is shown at a time and the
lesson waits while it is open. A non-blocking question has a close button and Escape (closing never answers it, and *Answer question* reopens it); a blocking one is left
with *Skip for now* or *Continue*. During an explanation scene only a *Return to question* button is shown, so the board stays visible. `questionPopup` is accepted but ignored.

After a right answer *Continue* counts down (6-20 s, by explanation length) and then continues. Any touch, scroll or key restarts it and *Stay here* stops it. Pass
`autoContinue: false` to turn it off. A wrong answer never continues by itself; after two misses the right answer is shown.

Dots on the timeline mark the questions. A lesson with questions ends with a results card counted from that playback; nothing is stored or sent. Restarting clears the answers.

## Errors

With `showAdvancedControls` set, a failed load shows a plain sentence and, where it can help, *Try again*. A picture that fails, a recording that fails (*Continue without
sound*) or a lesson that stops shows a notice over the player. Exception text never reaches the learner; the `error` and `asseterror` events still carry it for your logs.
