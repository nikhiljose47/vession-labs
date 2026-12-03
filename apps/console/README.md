# Vession Console

## About Vession

The header's **About Vession** link opens `/about`: a guide to the system (how it works, teaching, interaction, payload,
Caretaker) and an honest release log ([ADR 0033](../../docs/decisions/0033-console-about-guide-page.md)). *Open demo* is
`/?demo=1` (compiles and plays the motion demo); *Create a Vession* is `/#create-box`. The illustrations are in `assets/`.

## Samples

The lesson list starts with the folders under `samples/`. Each is `lesson.json`, an optional `narration.txt` and an optional `audio/`
(`lesson.ves`, `manifest.json`, `assets/`). Opening a sample loads the lesson and its script together; if `audio/` is there, **Run selected lesson** uses it automatically and
**Generate narration** refuses to spend again unless **Regenerate** is ticked. For a sample, **Export audio** writes the bundle into the sample folder so it can be
committed. Working files stay in the git-ignored `local/console/audio-<id>/`. A browser cannot hand a server a folder path, so to try your own folder choose its
`lesson.json` with **Choose file** and import `narration.txt` in the Narration Studio.

## Narration studio

Start with `npm run console`, then open `http://127.0.0.1:4175/`.

1. Open a lesson and choose **Edit narration script**. Empty scenes have **Add cue**; enter spoken text and start/end seconds inside the scene. Save the script.
2. For AI speech, select a teacher voice, **Estimate cost (free)**, set the monthly INR limit, explicitly authorize the paid request and choose **Generate narration**. The server uses the existing local Sarvam configuration; no key is entered in the browser. No paid action happens until that explicit click.
3. For your own voice, upload a WAV, MP3, Ogg or M4A beside each cue, then choose **Process uploaded recordings**. Each file is limited to 7 MB. This uses the existing import/normalization/compression pipeline.
4. Choose **Export audio bundle**. The Console shows the exact folder and loads the audio lesson immediately; later, **Run selected lesson** reuses that export automatically. Press Play in the player. **Download bundle ZIP** includes only lesson.ves, manifest.json and hashed assets. The ZIP limit is 64 MB; larger bundles can be copied from disk.

When a narrated bundle is open, **Download .ves** and **Download manifest** download the files loaded
in the preview. Use **Download audio ZIP** to include the recordings needed to play narration.

Working audio files stay in `local/console/audio-<lesson-id>/`; the portable bundle is under `bundle/lesson/`. Publish it manually at the URL recorded in the manifest. Script edits invalidate old exports until narration is processed and exported again. Timing follows the existing cue retimer; listen to the complete output before release.

The Console groups lesson building separately from review/downloads. **Run demo** compiles and opens a local sample without a second demo-server command. The lesson board stays white and black; the Console uses blue primary controls.

A very small local GUI over the existing command-line tools: bring a lesson (paste, upload or create
it from a brief), check it, and get output. It adds no capability of its own; every button is an
existing `vession` or `caretaker` command. See [ADR 0027](../../docs/decisions/0027-vession-console.md).

```powershell
npm run console
```

Open `http://127.0.0.1:4175/` (set `VESSION_CONSOLE_PORT` to change the port). Stop with Ctrl+C.

## No lesson yet? Build the AI prompt (Step 1)

Under *1. Load a lesson or create new content*, pick a subject (50 overlays from the authoring kit in `prompt-kit/`) and describe the
lesson. **Download complete prompt** gives one `.md` containing the universal pre-prompt, a Console note (use `schemaVersion: 1`, reply
with one JSON object), the subject overlay, the authoring contract (`docs/external-authoring/authoring-reference.md`) and your short brief;
the pieces can also be downloaded separately. Paste it into an AI chat, then bring the reply back with **Choose file**, or paste it into
*Paste or edit the lesson JSON* and press *Save and use this*. The file picker and saved-lessons list are unchanged. Nothing is sent anywhere
by the Console; the files are served from a fixed whitelist.

## Quality workflow (feedback, review, system notes)

Sections 3 and 4 of the page, plus **Authoring prompt for any AI** in section 1. All of it works with no AI and no API key.

- **Copy authoring prompt** builds one canonical prompt from `knowledge/capabilities.json`, `knowledge/interaction-capabilities.json`,
  the accepted rules in `knowledge/teaching-rules.md`, the authoring contract and one example (`knowledge/approved-examples.json` lists
  human-approved examples; with none, a clearly marked DRAFT template is used). Import the AI's reply with **Choose file** or the paste box.
- **Give feedback** saves a record to `local/feedback/feedback.jsonl` (the file Studio and `caretaker improve` read) tied to the lesson's
  source hash. Time and scene come from the paused player. **Review lesson** runs `caretaker review`; **Improve lesson** runs
  `caretaker improve` (a proposal under `reports/`, optionally with your configured AI after a confirmation; it never edits a lesson).
  `improve` finds sources in `lessons/examples` and `local/lessons` only, so a `samples/` lesson reports BLOCKED.
- **Review scores** (Teaching, Visual, Interaction, Reliability, 0-5, reason and evidence each) go to `local/feedback/reviews.jsonl`.
  VQI = 5 x the sum, shown only when a person scored all four. Reliability shows compiled and gzip lesson bytes against 100 KB.
- **Generate implementation notes** writes nothing: it shows `VESSON-IMPROVEMENT-NOTES.md` (Copy, Download MD) built from saved feedback,
  reviews and the registry, for a separate coding agent. A person marks items resolved after rebuilding and re-reviewing.
- AI: the existing command provider in `local/caretaker.json` is reused (`GET /api/ai-status` shows configured or not). No HTTP adapter was
  added, so there is no token-usage figure or budget; live provider calls are NOT RUN.

## The short way

1. **Choose a lesson file…** (or drop it on the box, or pick a saved lesson and press **Open**). It is saved to
   `local/lessons/` at once.
2. Press **Compile and play ▶**. The page compiles it and plays it with the real player.

That is all for a lesson you already have. A file that is not a lesson gets a plain explanation of what
was expected, not a bare error code.

## Accepted files

The experimental **Generate a visual lesson** panel builds a copyable prompt locally and validates
VSI/1 text with the existing authoring compiler. A successful import saves canonical source under
`local/lessons/` and opens the existing player. Compilation is not a teaching or mathematical review.
The mode selector directs Normal lessons to the existing JSON workflow. Broader end-to-end,
accessibility and security tests from the Rapid 3D pack are
still pending. No AI provider is contacted by the panel.

| File | What happens |
|---|---|
| A Vession lesson (`"schemaVersion": 1`) | saved as is |
| A `vession.external-source.proposal` file (`board`, `objects`, events like `[0,"S",["a"]]`) | **converted** into a Vession lesson ([ADR 0028](../../docs/decisions/0028-proposal-dialect-import-adapter.md)); the page lists what the converter decided. Anything it cannot read (questions, interactions, narration) is refused with a reason, not guessed |
| An AI reply that wraps a lesson in `lessonSource` | the lesson is taken out of it |
| Anything else | refused; the message names the keys it found |

## Everything the page can do

| Step | In the page | Runs |
|---|---|---|
| Check setup | **Check setup** | `caretaker doctor` (toolchain, build, browser, whether an AI tool is configured; calls nothing) |
| Bring a lesson | file picker, drop box, saved-lesson list, or **Paste or edit the lesson JSON** | writes `local/lessons/<lessonId>.json` (previous version kept in `local/lessons/.history/`) |
| Create from a brief | **Create a lesson from a brief**, then **Create** | writes `local/chapters/<id>/intake.yaml` (+ `notes.md`, `reply.json`), then `caretaker create` |
| Check | **Validate only**, **Review in a browser** | `vession validate`, `caretaker review` (five viewport sizes; screenshots shown in the page) |
| Output | **Compile and play ▶**, **Download .ves**, **Download manifest** | `vession compile`; the output is in `local/console/` and is played by the real player |

The three ways to draft a lesson from a brief:

- **Just make the hand-off prompt** – nothing is sent anywhere. Give the prompt (and
  [the authoring reference](../../docs/external-authoring/authoring-reference.md)) to any AI.
- **Ask my configured AI tool** – the existing `create --provider`. It reads the git-ignored
  `local/caretaker.json`; the console holds no key. Because it sends the brief and notes to that tool
  (which may call a remote model), it needs the confirmation box ticked each time.
- **I already have an AI reply** – paste it; the Caretaker checks it (same lesson id, locale and
  source references, duration within the brief) and compiles it. A reply that fails those checks is
  refused, not repaired.

When a draft is produced, **Use the AI draft as my lesson** copies it into `local/lessons/`. That is
a plain copy chosen by you; it never touches `lessons/examples/`.

## What it deliberately does not do

- **No human-only steps.** It never runs `apply`, `mark`, `knowledge --approve`, `release-plan` or
  `approve`, and nothing publishes, deploys or pushes.
- **Not a verdict.** A passing review means the automated checks passed. Teaching quality,
  mathematics and pacing still need a person to watch the lesson; the page says so.
- **One command at a time**, with a 20-minute limit. Output is capped.

## Safety

It binds `127.0.0.1` only and refuses any `Host` header that is not loopback (so a web page on another
site cannot reach it by DNS rebinding). Every API call needs a per-run secret token that only the page
it serves knows. The browser can choose a lesson id and a switch, never a command: each action is a
fixed argument list started without a shell. Lesson references must match `local|examples|fixtures/<slug>`,
run and screenshot names are slug-checked, static files come from a fixed allowlist, and it writes only
under `local/`. Text from lessons and reports is shown with `textContent`, never as HTML, under a strict
content-security policy.

## Known limits

- Touch, stylus and screen-reader use of the console page itself are not verified; it is a developer tool.
- The player preview uses the same player as the demo, so its interaction limits apply
  ([registry](../../knowledge/interaction-capabilities.json)).
- `create --provider` was **not** exercised end to end here, because it would send a brief to the
  configured AI tool; its refusal without confirmation was tested.
