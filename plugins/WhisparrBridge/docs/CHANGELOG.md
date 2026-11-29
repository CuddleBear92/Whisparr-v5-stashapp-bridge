# Changelog

All notable changes to Whisparr Bridge. Newest first.

## 0.9.4 — 2026-11-29

- Import window: **Import only from these folders** and **Path mappings** are now lists of rows instead of text boxes. **Browse…** opens a folder browser with the folders Stash can see (the same listing as Stash's Add directory), so the Stash side is picked rather than typed. The Whisparr side of a mapping stays a text box and suggests Whisparr's root folders. **+ Add folder** and **+ Add mapping** add rows; × removes one. Saved settings are unchanged, so existing mappings show up as rows.

## 0.9.3 — 2026-11-29

- **Import tagged scenes** now only moves files from the folders you list under **Import only from these folders** (Settings › Import tagged scenes › Edit), usually Whisparr's download folder. Files anywhere else, and files already in Whisparr's root folder, are never moved, even when tagged. **If you use imports, add your download folder there**: with no folders listed, nothing is imported.

## 0.9.2 — 2026-11-29

- Card badge **Position** now defaults to **Next to the title** (the old "On the age line"). If you picked **By the counters** yourself, that choice is kept.
- **By the counters**: the badge stays on the same row even when a card has three counters, instead of dropping onto a row of its own.

## 0.9.1 — 2026-11-29

- Card badges moved off the picture into the card's text area, with a **Position** setting: **By the counters** (default, next to the scene/movie/tag counters) or **On the age line**. Cards without an age or counters still get their badge.

## 0.9.0 — 2026-11-29

- **Card badges**: the watch counter and coloured light on performer and studio cards in Stash's lists (off by default; Settings › Card badges). All cards on screen are checked in one request, answers are reused for 2 minutes, and nothing is shown or retried for 3 minutes if Whisparr is offline.

## 0.8.5 — 2026-11-29

- The logo now also shows next to the plugin's name in Stash's plugin list, before it's expanded.
- The project is MIT licensed.

## 0.8.4 — 2026-11-29

- New logo: the Whisparr badge overflowing out of the Stash box. Shown in the plugin settings and the README.

## 0.8.3 — 2026-11-29

- **?** help buttons on every row of the plugin settings, explaining each feature in plain words.

## 0.8.2 — 2026-11-29

- Fix: **What's new** showed "Could not load the changelog (HTTP 404)", and the scene tab's **Last import attempt** never appeared. Stash couldn't find the plugin's files because of how their folders were declared.

## 0.8.1 — 2026-11-29

- **What's new** in the plugin settings: the installed version and this changelog, shipped with the plugin.

## 0.8.0 — 2026-11-28

- **Stash-box ID tags**: scenes, performers and studios get a tag for each stash-box they have a Stash ID from (`StashID:ThePornDB`, `StashID:StashDB`, `StashID:PMVStash`, `StashID:JAVStash`, `StashID:FansDB`; all editable, more can be added). Follows the IDs both ways, no Whisparr needed.
- The **Watched tag** settings row became **Tags**, with both kinds of tag in one window. **Sync library now** updates all of them.
- Tags update as soon as the tagger or an edit changes stash IDs (new hooks for scenes, performers and studios).

## 0.7.9 — 2026-11-27

- Import: any rejection from Whisparr now stops the import, including temporary ones (e.g. still unpacking), shown as "try again later".

## 0.7.8 — 2026-11-27

- Import: scenes that already have a file in Whisparr are no longer skipped. The new file is offered as a replacement and Whisparr's upgrade rules (quality, custom format score) decide.

## 0.7.7 — 2026-11-27

- Fix: path lookups (including path mappings) never found the file, because of how Whisparr's manual import treats a scene ID without a download ID.
- Import: the right queue download is used when single-file downloads share one folder.

## 0.7.6 — 2026-11-27

- Import: path mappings are tried first.

## 0.7.5 — 2026-11-27

- Import: only the file's own queue download is checked, so big queues with a shared download folder no longer slow imports to a crawl.

## 0.7.4 — 2026-11-27

- Fix: imports could hang for 15 minutes and block later jobs. The Stash rescan and relink now run as their own queued jobs.

## 0.7.3 — 2026-11-27

- Import: after Whisparr moves the file, the scene is pointed at its new path in Stash (and made the main file if Stash kept both).

## 0.7.2 — 2026-11-27

- Import: files are found through their Activity › Queue download, so Whisparr supplies its own path.
- **Import file into Whisparr** shows the outcome in the scene tab; tagger imports show it as **Last import attempt**.
- Fix: the import could be tagged with another download from a shared folder.

## 0.7.1 — 2026-11-27

- Import: path mappings became optional (download folder and library folder matched automatically).

## 0.7.0 — 2026-11-27

- **Import tagged scenes**: when the tagger gives a scene an ID from Whisparr's stash-box, its file is imported into Whisparr (move and rename), cleared from Activity › Queue, and rescanned in Stash.

## 0.6.1 — 2026-11-27

- **Delete scene…** on the scene's Whisparr tab: deletes it in Stash and removes/excludes or unmonitors it in Whisparr.

## 0.6.0 — 2026-11-27

- Items with more than one ID from the same stash-box get one Whisparr section per ID.
- **Deleted scenes** setting: unmonitor, or remove and exclude, in Whisparr when a scene is deleted from its Stash page.

## 0.5.1 — 2026-11-27

- Library sync works in batches of your Stash items, with a moving progress bar.

## 0.5.0 — 2026-11-27

- Header status light and watch-settings counter, visible while collapsed.
- **Monitor JAV** wherever Whisparr offers it, including the preset.
- Fix: library sync stalled on large Whisparr libraries.

## 0.4.0 — 2026-11-27

- Grouped settings page with windows for the connection, preset and tags.
- **Apply preset** moved to the panel header, applies in one click (optional preview).
- The watched tag is created with Auto Tag off.

## 0.3.0 — 2026-11-27

- Preset for the watch settings (Monitor scenes/movies/new items, Search on add) plus years.
- **Whisparr Watched** tag and the library sync task.

## 0.2.0 — 2026-11-27

- Per-year monitoring (**Years**) and a year preset for performers and studios.

## 0.1.1 — 2026-11-27

- Fix: performer, studio and scene pages crashed.

## 0.1.0 — 2026-11-26

- First version: Whisparr panel on performer and studio pages and a Whisparr tab on scenes, with status, add, edit, search, refresh and remove.
