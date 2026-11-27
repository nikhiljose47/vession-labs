# Player demo

Run `npm run demo` from the repository root, then open the local URL printed by the command.
The command builds the workspace and serves only the demo page, the built browser packages,
and the validated `minimal.ves` fixture by default. The server binds to `127.0.0.1`; stop it with Ctrl+C.

The demo decodes the fixture with `decodeLessonStrict` before handing the resulting lesson to
`mountPlayer`. It does not request a network service or an external asset.

To open the C02 explorers, build and compile the sample:

```sh
npm run build
npm run vession -- compile lessons/fixtures/geometry-explorers.json --out local/geometry-explorers.ves
npm run demo
```

Open `http://127.0.0.1:4173/?lesson=geometry` and press Play. Explore the first diagram,
then select Continue lesson to move on to the triangle.

The first two variables in declaration order supply the template parameters. Circle uses
radius and signed chord offset fraction. Triangle uses angles A and B in degrees.
Authored bindings can also use those variables to update objects on the lesson board.

For C03, compile `lessons/fixtures/graph-classification.json` to
`local/graph-classification.ves` with the same CLI, then open
`http://127.0.0.1:4173/?lesson=graph`.
Template 2 uses its first two variables as slope and intercept and displays axes from −10
to 10. Template 3 uses visible MCQ questions with concept `number-classification`;
category names, correct choices and feedback come from each authored question.
Selection provides the keyboard-accessible sorting interaction.

## Narration audio bundle (unverified)

After `vession audio export`, copy the locale folder to `local/audio/export/<locale>/`
(`lesson.ves`, `manifest.json`, `assets/<sha256>`) and open `http://127.0.0.1:4173/?bundle=en-IN`.
The demo verifies each audio file's SHA-256 and size against the manifest before handing the
bytes to the player's existing recorded-audio path. Use the existing Mute button. Browser
decoding and sync on real devices are NOT RUN.
