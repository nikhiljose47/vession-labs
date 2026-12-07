# MP4 video export (experimental)

Authoring-time only. Nothing is uploaded or published, and the lesson is not changed.

    npm run build
    npm run video -- local/audio/export/<name>/lesson.ves --preset final --aspect 16:9 --subtitles both
    npm run video -- <lesson.ves> --check        # report only, writes nothing

Requires Chrome or Edge (`VESSION_BROWSER`) and FFmpeg with an H.264 encoder and AAC on PATH (`VESSION_FFMPEG`). FFmpeg is not bundled.
Output defaults to `local/video/<name>-<resolution>.mp4`. Run with `--help` for all options.

In the Console, compile a lesson and press **Export MP4**.

## For other tools

Call `node tools/video/export.mjs <lesson.ves> --out <file.mp4> [options]` with an argument array. Exit 0 is success,
1 a refusal (reason on stderr), 2 an unexpected failure. `progress` lines go to stdout. With `--stdin-cancel`, writing
`cancel` to stdin stops cleanly. Assets are read from `assets/` beside the lesson, or `--assets`.

## Preview and distribution

The default is a private preview. `--purpose distribution --by <name>` with `--no-intelligence` or `--records id@rev,...` checks rights through the I14 tracker and records the file's digest. Assets outside the asset store are not machine-checked.

## Behaviour and limits

- Cached deformation, live cloth (desktop profile), live particles (GPU renderer only) and region streaming (desktop profile) are loaded when the lesson names them.
- Each playback frame is the player seeked to its lesson time. Sampling is deterministic; encoded bytes differ across
  encoders and machines.
- Sizes: short side 720, 1080, 1440 or 2160. The board is laid out with a 720 px short side and scaled; portrait and
  square reflow the board, so check labels by eye.
- Questions pause the video (`--think`, then `--reveal`) and show the authored answer and explanation.
- Interactions pause for `--demo` seconds and are scripted through the player's own controller: tap and reveal click;
  drag-and-drop goes to the target; chord goes to the diameter; rotation turns the authored amount; face picking turns
  until the wanted face shows. Free move and parameter drag have no authored goal, so they move to the far allowed end.
  The export reports each as `reached` or `not reached`.
- `--cinematic` hides interaction outlines, selection and focus rings. Authored highlights and text stay.
- Narration, captions and subtitles pause with the picture. Subtitles cover narration cues, not question cards.
  There is no local-voice (TTS) capture. Remediation branches are not exported.
- GPU 3D uses `@vession/gpu3d` and falls back to vector (`--renderer`). Export asks for the output's pixel ratio (up to
  4x, 3x for 4K), limited by the card; the real canvas size is reported. Pixels are not identical across GPUs.
- `--scenes`, `--from`/`--to` and `--split-scenes` export sections.
- 30 minutes by default; `--max-minutes` up to 180 (the audio mix is held in memory).
