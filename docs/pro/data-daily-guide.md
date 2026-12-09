# Daily contribution guide (experimental, this computer only)

Start: `npm run build`, then `VESSION_CONSOLE_PORT=4205 npm run console`
(PowerShell: `$env:VESSION_CONSOLE_PORT=4205; npm run console`).

| What | URL |
|---|---|
| Intelligence Studio | http://127.0.0.1:4205/intelligence |
| Every tool, one page | http://127.0.0.1:4205/intelligence?view=all |

First time: under **Acting as**, set your name and the roles `owner,contributor`. The browser remembers them.

## Each day
1. **Today** → **Next contribution**. It opens the one thing to do next, or creates a family's two drafts.
2. Fill the editor. Object: summary, parts and anchors. Action: roles, what is true before and after.
   Rights: source and creator, licence evidence, permitted uses (publishing needs `commercial-playback`; training needs `training`).
3. Pictures: choose up to 8 PNG or GLB files and name the views (front, side, top).
4. Relationships: link the action to its object (`actsOn`). Publish the object first. Do not link two unpublished records both ways.
5. Choose what it is used for and what happens if it is wrong, then **Submit for review**. Errors say how to fix them.
6. Something wrong later: open the record → **Report a correction** with Before and After.
7. **Back up now** (roles must include `owner`). Copies go to `local/intelligence-backups/`; copy them to another disk yourself.

## Review
A different person must review. Nobody else is enrolled yet, so records wait at "submitted": that is expected. Do not approve your own
work under a second name; it is not an independent review.

## Restore
Stop the Console, then `node tools/pro/intel-restore.mjs local/intelligence-backups/<time> local/intelligence`.

## Try it without touching your data
`node tools/pro/pro05-data-proof.mjs`, then start the Console with `VESSION_INTEL_DIR=local/pro05-synthetic/intelligence`.

## Sample entry (illustrative wording, not a fact about a real part)
Door action: acting role `person`, target role `door`; before: "door closed, person within reach of the handle";
after: "door open, handle released".

Access: the server listens on 127.0.0.1 only and has no login. Anyone using this Windows account can read and change the store.
