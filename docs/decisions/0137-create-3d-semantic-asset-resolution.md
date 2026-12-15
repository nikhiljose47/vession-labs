# ADR 0137: Create 3D route resolves assets by what they are, and reports what it cannot show

Status: accepted for experimental use, 2026-12-14. Amends ADR 0136 (one Create journey) additively. No wire, opcode, schema or
version change.

## Why

A monkey-and-squirrel story was made with two dressed human characters, a cardboard parcel for the banana and a rural road for a forest
and mountain. Two things caused it: the Stage 2 instructions told the AI to "choose the nearest approved asset" when the library lacked
something, and `checkSceneDesignReply` accepted any asset that appeared in the list. The approved library has no animal, tree, fruit
or mountain asset (`knowledge/capability-categories.json` already said so).

## Decision (`apps/site/scene3d.mjs`, `apps/site/journey.js`, `lessons/catalog/cf035-create.mjs`)

* `storyNeeds(story)` reads, from the approved story only: the kind of each character (first match in a closed word list, identity then
  role then name), the props shown (bible props, plus entry/exit keys that appear in a scene's own words), the kind of each place a
  scene uses, and each scene's `needs.actions` classified into climb, jump, run, walk, eat, swim, fly, sit, sleep, handling or ambient.
  A word outside the list stays unknown and is reported as "not checked"; nothing is guessed.
* `assetTypes(asset)` says what a character asset is from its own id, title and tags. A humanoid skeleton is a person (never an animal);
  a robot is a robot. An environment covers a kind of place only if its own tags or id name it. A clip shows an action only if its
  authored name matches the class; the generic `Interact` clip is accepted only for handling and is reported as generic.
* `capabilityReport(story, listing)` runs **before the AI is asked**. The Appearance step lists every gap in plain words, disables
  "Prepare AI instructions" and renders nothing. A film uses one environment, so it must cover every kind of place the story visits.
* The nearest-asset instruction is removed. Each chosen asset must carry `for` (a character id, a prop id, `environment`, or `extra` for
  an object the story does not name; never a character). An incompatible asset, a repeated or unknown role, or a need left without an
  asset is refused. An AI `unavailable` list is refused with the same gap report. Only assets that can be the things the story names are
  shown to the AI when it names any.
* Stage 3 additionally refuses a scene that omits a participant or plays no clip that shows a required action, and names the clip to
  use. A design stored before roles existed is refused with "choose the assets again".
* Each accepted Stage 2 and Stage 3 reply is returned as a `vession.create-reply/1` record and written, verbatim and with its checked
  result, by `POST /api/c35/reply-log` to `local/cf035/replies/<story>/stage<N>-r<revision>-<time>.json` (git-ignored). A failed save is
  recorded on the draft and never blocks the person.

## Effects

* The reply shape gains `assets[].for` and `unavailable[]`. This is a Create contract, not the lesson format.
* Stories whose places or characters are in the word list but have no matching approved asset (for example a garden with only a road
  environment available) are now refused on this route instead of being given a floor and a stand-in. The 2D route is unaffected.
* The capability map (`knowledge/create-capability-map.json`) and the GUI release log are updated in the same change.

## Not done

No physics, animal rig, terrain system, new asset or new opcode. The word lists are small and closed; scenery detail (a branch, a rock)
is not required of an asset. Not run: the page in a browser (touch, devices and screen readers), an MP4 export through the new gate, and
any demonstration with real animal or nature assets, which are not in the approved library. Tests use synthetic asset metadata only.
