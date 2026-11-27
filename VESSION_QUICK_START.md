# Vession quick start

Run commands from the repository root after `npm ci`. Lesson sources use the single implemented `schemaVersion: 1` contract documented in `docs/external-authoring/authoring-reference.md`.

## 1. Create and compile a lesson

Create `local/lessons/my-lesson.json`, then validate and compile it:

```powershell
npm run vession -- validate local/lessons/my-lesson.json
npm run vession -- compile local/lessons/my-lesson.json --out local/lessons/my-lesson.ves --manifest local/lessons/my-lesson.manifest.json
npm run vession -- inspect local/lessons/my-lesson.ves
```

For the local GUI, run `npm run console`, open `http://127.0.0.1:4175/`, select the JSON file and choose **Compile and play**.

## 2. Select academic profiles and teacher voices

```powershell
npm run vession -- audio profile list
npm run vession -- audio profile show class-6-8
npm run vession -- audio voices --locale en-IN
npm run vession -- audio modulation --config local/narration.json
```

Profiles guide script writing. Only settings reported as `APPLIED` by `audio modulation` change generated speech. Personal voice enrollment requires the voice owner's consent; do not commit voice data or credentials.

## 3. Generate or import narration

GUI route: `npm run console` → open a lesson → **Edit narration script** → **Add cue** where needed → **Save script**. Choose a teacher voice and **Estimate cost (free)**, then explicitly authorize **Generate narration**; or upload recordings beside the cues and **Process uploaded recordings**. Finish with **Export audio bundle**, **Play with audio**, and **Download bundle ZIP**. No extra terminal command is needed for these steps. Listening review remains the owner's step.

Create the cue plan without a network call:

```powershell
npm run vession -- audio plan local/lessons/my-lesson.json --locale en-IN --out local/audio/my-lesson/plan.json
npm run vession -- audio estimate local/lessons/my-lesson.json --plan local/audio/my-lesson/plan.json --voice simran_en_edtech
```

Paid synthesis requires explicit owner authorization and both flags below:

```powershell
npm run vession -- audio generate local/lessons/my-lesson.json --plan local/audio/my-lesson/plan.json --voice simran_en_edtech --format opus --budget-inr 50 --allow-paid --out local/audio/my-lesson/out
```

To avoid a provider call, import recordings using a JSON map such as `{"cue-id":"C:/recordings/cue.wav"}`:

```powershell
npm run vession -- audio import local/lessons/my-lesson.json --plan local/audio/my-lesson/plan.json --files local/audio/my-lesson/imports.json --format opus --out local/audio/my-lesson/out
npm run vession -- audio export local/audio/my-lesson/out/candidate.json --out local/audio/export --folder my-lesson
```

## 4. Generate a chapter or curriculum

```powershell
npm run vession -- factory plan lessons/curricula/example-ncert-class9-circles.json --out local/factory/circles
npm run vession -- factory status --job local/factory/circles
npm run vession -- factory run --job local/factory/circles --chapter circles
```

The Factory writes briefs first and waits for each source under the job's `sources/` folder. Re-running `factory run` resumes and skips completed lessons. Audio is opt-in; new paid requests additionally require `--with-audio --allow-paid --job-budget-inr N`.

## 5. Review and improve lessons

```powershell
npm run caretaker -- doctor
npm run caretaker -- assess --lesson my-lesson --source local/lessons/my-lesson.json --class 8 --subject Mathematics --locale en-IN --profile class-6-8
npm run caretaker -- review --lesson my-lesson --source local/lessons/my-lesson.json
npm run caretaker -- improve --feedback FEEDBACK_ID
```

Caretaker writes proposals under `reports/`. A person must review rendered content and audio, then explicitly run any `apply`, `mark`, `approve` or knowledge-approval command. Caretaker is not part of playback.

## 6. Export portable content

For a finished Factory job:

```powershell
npm run vession -- factory list --job local/factory/circles
npm run vession -- factory package --job local/factory/circles --out local/export/circles
```

Packaging selects approved revisions by default. For local preview only, add `--drafts`. If the job was planned with a non-default output root, pass the same `--output-root` to `factory package`.

## 7. Build the independent player

```powershell
npm run pack:client
npm pack ./dist/client --pack-destination dist
```

This creates `dist/client/` and `dist/vession-client-0.9.0.tgz`. The client is decode-only and contains JavaScript, declarations, runtime chunks, checksums, integration instructions and notices. It does not contain authoring, encoding, Caretaker, AI/TTS providers or credentials.

## 8. Integrate with another application

Copy the tarball to the other repository and install it locally:

```powershell
npm install ./vendor/vession-client-0.9.0.tgz
```

Minimal browser integration:

```ts
import { createPlayer } from '@vession/client';

const player = createPlayer(document.querySelector('#lesson')!, {
  approvedOrigins: [location.origin],
  voiceMode: 'recorded'
});
await player.load({ manifestUrl: '/content/circumference-pi/manifest.json' });
player.play();

// Component/framework cleanup:
player.destroy();
```

For Angular, create the player in `ngAfterViewInit`, guard browser-only loading with `isPlatformBrowser`, and call `destroy()` in `ngOnDestroy`. A complete implemented example is in `docs/client-playback.md` and in the distributed `README.md`.
