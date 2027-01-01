# ADR 0159: the voice starts with Play

Date: 2027-01-01. Status: implemented on the owner's request; experimental, not released.

## What changed

- The player already had a "Local voice" (ADR 0012), but a person had to find it in Settings. The new host option `autoVoice` turns sound on when the learner presses Play: the recorded voice when the lesson has one, else a voice of the device in the lesson's language. With neither, the lesson plays as text and shows no message.
- Vession's own pages pass it (`playBytes` in `apps/site/player.js`). Omitted, nothing changes, so existing client apps stay silent until sound is chosen.
- Client apps pass `voiceMode: 'auto'` to `createPlayer` (client 0.13.0 and later), with simple or advanced controls. A lesson with recordings that is loaded from bare bytes, where the files cannot be reached, uses the device voice instead of stopping.
- A silent utterance is spoken inside the Play press, because phones allow speech only when it begins in a tap and the first line may come later.
- Sound comes first; a woman's voice is preferred (the owner's choice), for the Local voice setting too. Browsers give no gender, so a list of known voice names decides; then the accent (`en-IN` before `en-US`), then an enhanced version. A voice with an unknown name, as on Android, comes next, and a man's voice last. Only voices the browser marks as local are used: a network voice would send the lesson's words to another company.
- The sound and volume controls also appear for the device voice. A choice by the learner (Text only, or mute) is never overridden. Unmuting speaks the caption on the screen again.

## Version decision

Client 0.12.0 to 0.13.1 (0.13.0 was a local build without the voice choice), one added option value, default unchanged. No change to the lesson format, capabilities or timing. Old `.ves` files get the voice because it reads the narration text they already carry. The lesson clock stays in charge; a sentence still stops at the end of its caption.

## Limits

- Only the tutor's lines are spoken. Text on the board is not.
- The sound depends on the device: another computer or phone may have another voice, or none for that language.
- An MP4 has no device voice. A video with sound needs a recording (ADR 0151).

## Evidence

Automated tests use a stub voice. One sample lesson (Normal pace, 6 lines) was played in headless desktop Edge on Windows with a real mouse press: all six lines were spoken by a local Indian English voice and ended before their captions did. The packed client 0.13.0 was then run in the same browser at 390 px with simple controls and a real mouse press: a lesson without recordings was spoken by the device voice, and a sample with recordings played its audio from the manifest. The same sample loaded from bare bytes used the device voice; one of its first sentences was cut short, because its captions were timed for the recording. NOT RUN: iPhone, iPad, Android and web views (the first recorded sound may also need its own unlock on iPhone), a person listening, Slow and Fast pace, other speeds, Chrome, phones, tablets and screen readers used together with the voice.
