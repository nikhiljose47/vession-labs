# ADR 0158: the plain look, six scene layouts and six colour themes

Date: 2027-01-01. Status: implemented on the owner's request; experimental, not released. The owner approved hand-made samples of the six layouts; the result of a real AI reply has not been seen by anyone.

## Why

Every Teacher lesson had the same picture: a wide blue title, a large tutor at the left and the drawing in the same box. The owner's design file (2026-12-31) asks for one theme for a whole lesson and one layout for each scene, chosen automatically, with the teacher able to change both.

## What changed

- **Plain look (`look/1`, 2026-12-31).** A plain heading at the left and a smaller tutor. The drawing canvas did not change.
- **Layouts (`look/2`).** Big picture, split board, step ladder, before and after, zoom in, discovery. The AI names one for each scene as `layout` in that scene's `teaching` entry. It decides only two things: the canvas for the drawing, and whether the tutor stands in the scene. Step ladder, before and after, and zoom in have no tutor: the drawing has the full width and the words sit in a note under the heading. The prompt gives the exact canvas of each.
- **Themes.** Clean academic, modern editorial, scientific, warm classroom, cinematic minimal, technical drawing. Without a choice the theme follows the class, the approach and the subject (`themeFor`); it is a fixed rule, not chance. Vession paints the board and its own heading, note and cards. The AI's drawing is never recoloured.
- **Default.** A new lesson is coloured with an automatic theme. It was whiteboard. Whiteboard can still be chosen and has no theme. Quick Teacher and Teacher Studio use the same request, so both change; the order in which a batch mixes looks changed with it (`mix/2`).
- **Repair.** With subtitles on, every lesson was refused because no speech bubble is drawn. That check now knows about subtitles.

One list holds both (`apps/site/scene-looks.mjs`). There is no new renderer, and the layouts are not separate video templates.

## Version decision

None needed for the wire: no opcode, field, capability or validator rule changes. A layout is authoring data and is dropped with the beat map. A theme is an ordinary rectangle behind the drawing. Older players play these lessons. The capability registry is generated from the protocol and does not change.

Requests carry the version. A request made before this has `look/1` or no look: it refuses the `layout` key as before and gives the same lesson. Under `look/2` a missing or unknown layout gives the `look/1` board, with a note when the name is unknown.

## Limits

- An open Quick Teacher draft with copied instructions needs the instructions again when its style was left on automatic.
- The layout of a finished lesson cannot be changed without asking the AI again, because the drawing was placed for it.
- Vession checks that the drawing stays in its canvas. It does not check that the AI really followed the idea of the layout, for example equal scales in before and after.
- Curriculum (v3) replies get the theme but keep the usual board; their drawing is laid out by the recipes.
- Not built from the design file: the scientific grid lines, other heading styles, a choice of tutor size, a layout choice for one single scene, pictures of the themes in the pop-up, and a special working view for phones.

## Evidence

Automated tests cover the regions, contrast of at least 4.5 to 1, old requests, prompts and examples. Six scenes written by hand in the reply format were compiled and seen in a headless desktop browser, wide. NOT RUN: a real AI reply, a person's review of a whole lesson, phones, tablets and screen readers. The portrait shape was compiled but not looked at.
