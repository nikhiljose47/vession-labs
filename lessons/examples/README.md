# Lesson library layout

    lessons/examples/<class>/<subject>/<NN>-<chapter-slug>/<lessonId>.json   reviewed sources
    local/lessons/<class>/<subject>/<NN>-<chapter-slug>/<lessonId>.json      untrusted drafts (git-ignored)

- Add a subject or class by creating `<class>/<subject>/` with a `chapters.json` like `class-10/mathematics/chapters.json`.
- File name = `metadata.lessonId`; suggested id: `c10-maths-<NN>-<chapter-slug>-<topic>`.
- Chapter lists are DRAFT and unverified until the owner confirms the edition (see AGENTS.md).
- Caretaker `apply` accepts these subfolders. `improve` currently looks only for `<root>/<lessonId>.json`, so it will not find nested lessons until `locateLesson` is extended (not done).
