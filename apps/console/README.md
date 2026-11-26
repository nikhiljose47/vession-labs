# Vession Console

A very small local GUI over the existing command-line tools: bring a lesson (paste, upload or create
it from a brief), check it, and get output. It adds no capability of its own; every button is an
existing `vession` or `caretaker` command. See [ADR 0027](../../docs/decisions/0027-vession-console.md).

```powershell
npm run console
```

Open `http://127.0.0.1:4175/` (set `VESSION_CONSOLE_PORT` to change the port). Stop with Ctrl+C.

## What you can do

| Step | In the page | Runs |
|---|---|---|
| Check setup | **Check setup** | `caretaker doctor` (toolchain, build, browser, whether an AI tool is configured; calls nothing) |
| 1. Bring a lesson | Pick a saved lesson, paste JSON, or choose a `.json` file, then **Save to my lessons** | writes `local/lessons/<lessonId>.json` (previous version kept in `local/lessons/.history/`) |
| 2. Create from a brief | Fill the form, choose how to draft, **Create** | writes `local/chapters/<id>/intake.yaml` (+ `notes.md`, `reply.json`), then `caretaker create` |
| 3. Check | **Validate**, **Compile**, **Review in a browser** | `vession validate`, `vession compile`, `caretaker review` (five viewport sizes; screenshots shown in the page) |
| Output | **Play it here**, **Download .ves**, **Download manifest** | the compiled lesson in `local/console/`, played by the real player |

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
