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

## Behaviour and limits

- Each playback frame is the player seeked to its lesson time. Sampling is deterministic; encoded bytes differ across
  encoders and machines.
- Sizes: short side 720, 1080, 1440 or 2160. The board is laid out with a 720 px short side and scaled; portrait and
  square reflow the board, so check labels by eye.
- Questions pause the video (`--think`, then `--reveal`) and show the authored answer and explanation.
- Interactions pause for `--demo` seconds and drive the player's own controller: taps and drag-and-drop by click, the
  others by a few arrow-key steps, which need not reach the authored goal. A pointer ring marks the object.
- Narration, captions and subtitles pause with the picture. Subtitles cover narration cues, not question cards.
  There is no local-voice (TTS) capture. Remediation branches are not exported.
- GPU 3D uses `@vession/gpu3d` and falls back to vector (`--renderer`). It is capped at 2x pixel density, so 4K 3D is
  upscaled. Pixels are not identical across GPUs.
- `--scenes`, `--from`/`--to` and `--split-scenes` export sections.
- 30 minutes by default; `--max-minutes` up to 180 (the audio mix is held in memory).
