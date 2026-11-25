# ADR 0012 — Narration synchronization

The visual clock remains authoritative. Recordings use the native media element and cue
source offsets. Loading and media waiting freeze the active main or branch clock in buffering.
Audio playing resumes that clock. Playback errors and blocked autoplay require an explicit
mode change or retry. Text only releases buffering without requesting an audio asset.
Pause, seek, mode changes and destruction cancel pending loads and metadata waits.

Recording descriptors are checked for MIME support, 10 MB size limit, exact byte count,
SHA-256 and container signature. Browser decoding must report a finite duration within
150 ms of the authored duration. Audio source offsets must lie inside that duration.
The player corrects media drift above 200 ms against the visual clock. Device drift targets
require later measurement and are not claimed here.

Local TTS selects a local-service voice matching the lesson language. It restarts the cue
on resume or seek and stops at the authored cue boundary with visible explanatory feedback.
Voice inventory availability depends on the device. Browser-global speech cancellation
requires coordination when multiple players use TTS simultaneously.

Focused clock and signature checks accompany this implementation. Browser media decoding,
autoplay, speech output and device drift measurements remain NOT RUN.
