# Vession performance and payload evidence

**Evidence date:** December 1, 2026. Figures below are reported measurements from the supplied implementation and Chromium benchmark reports. They are not a new run in this change.

![Reported desktop performance snapshot with benchmark limits](assets/vession/performance-snapshot.svg)

## Desktop playback

| Measure | Reported result | Scope |
|---|---:|---|
| Playback cadence | About 60 FPS | Headless Chromium on Windows; software rendering capped at 60 FPS |
| Mount to first frame | 15–36 ms | Reported runs, not a device benchmark |
| Highest seek p95 | 18.1 ms | Across the reported desktop runs |
| Frames over 33 ms | 0 of 12,721 | Three main runs; two 91-second lessons played fully at 2x and the first 240 seconds of a simple 900-second fixture at 2x |

The fixture was only played for four minutes of lesson time. These results do not establish phone performance, heavy-scene performance, or a full 15-minute playback result.

## Lesson payloads

Seven short compiled demonstrations were reported between **867 B and 2,507 B** for raw lesson binaries. These numbers exclude the installed runtime, narration and image/model assets. One separate 91-second demo was measured at **4,734 B raw** and **2,384 B gzip**, with no audio or external assets. Those are different lesson sets; do not compare them as if they were a single benchmark.

The **100,000 B target** for a typical 15-minute visual lesson is an engineering target, not a maximum or a measured result. The 15-minute fixture's payload was not reported here, and its full playback was not run.

## Measurement rules

- Raw `.ves`, gzip/Brotli transfer, narration, external assets and shared player code are separate quantities.
- A partial playback run stays labeled partial.
- FPS is tied to the stated browser, operating system, rendering mode and cap; it is not a universal guarantee.
- Do not extrapolate short samples to a 15-minute lesson.

The benchmark commands and harness are in [`package.json`](../package.json) and [`tools/quality/`](../tools/quality/). This page is the canonical summary for the reported baseline.
