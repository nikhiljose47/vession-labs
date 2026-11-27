# Classroom narration rules (T03, T11, T12, T13)

For scripts spoken by a recorded voice. The v0.3 personality and modulation settings are mostly advisory, so these rules
are carried by the wording of the script. See `audio modulation` for what is actually applied.

## Delivery (T03)
- Sound like an experienced Indian classroom teacher: conversational, clear, friendly but professional.
- Short sentences, one idea each. Natural connectors ("so", "now", "notice that") used sparingly; vary rhythm.
- Emphasis through word order and punctuation, not exclamations. A question mark invites thought.
- Avoid: a greeting at every scene, filler, fake praise, artificial excitement, robotic lists. Do not use "Are you ready?",
  "Amazing!", "Fantastic!" or "Wow!" unless it does teaching work (it almost never does).
- Say numbers, symbols and units as a teacher would. Write maths as words; no LaTeX.

## Narration with visuals (T11)
- Explain what a visual means; do not read the on-screen text back.
- The object appears before or exactly when it is mentioned. Never speak of something not yet drawn.
- Give each important drawing time to be inspected before more is said.
- Tie each cue to a meaningful visual event: in the plan, start a cue where the visual change happens.
- One clock only: use the existing cue windows, gaps and blocking interactions; no runtime AI.

## Rhythm and pauses (T12)
- Do not fill every second. Leave short pauses after a definition, thinking time after a real question (6 s is typical for a
  Class 6-8 question; shorter for revision), and time to inspect a diagram.
- Pauses are gaps between plan windows (and the profile's `teachingPauseTicks` on existing gaps). Never remove a meaningful
  pause to hit a target duration; shorten the script instead. Interactions already pause the lesson.

## Indian languages and bilingual teaching (T13)
- Natural Indian English or a native language, as configured. In a native-language script keep English technical terms
  where teachers do, written as the voice should read them.
- Avoid word-for-word translation, unnecessary slang and regional stereotypes. Keep terminology consistent per subject.
- Use `pronunciations` for names, abbreviations and terms; check the chosen voice supports the language (`audio voices --locale`).
- Code-switching works only where the voice supports it (for example `*_enhi_*`); otherwise write one language per cue.
