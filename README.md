<p align="center">
  <img src="assets/logo-256.png" alt="Whisparr Bridge logo: the Whisparr badge in the Stash box" width="160" height="160">
</p>

<h1 align="center">Whisparr v5 ⇄ Stash bridge</h1>

<p align="center">
  <a href="plugins/WhisparrBridge/docs/CHANGELOG.md"><img alt="Version" src="https://img.shields.io/badge/dynamic/yaml?url=https%3A%2F%2Fraw.githubusercontent.com%2FCuddleBear92%2FWhisparr-v5-stashapp-bridge%2Fmain%2Fplugins%2FWhisparrBridge%2FWhisparrBridge.yml&query=%24.version&label=version&color=7c3aed"></a>
  <a href="https://github.com/CuddleBear92/Whisparr-v5-stashapp-bridge/actions/workflows/publish.yml"><img alt="Publish" src="https://img.shields.io/github/actions/workflow/status/CuddleBear92/Whisparr-v5-stashapp-bridge/publish.yml?branch=main&label=publish"></a>
  <a href="https://github.com/CuddleBear92/Whisparr-v5-stashapp-bridge/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/CuddleBear92/Whisparr-v5-stashapp-bridge?label=updated"></a>
  <a href="https://github.com/CuddleBear92/Whisparr-v5-stashapp-bridge/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/CuddleBear92/Whisparr-v5-stashapp-bridge?style=flat"></a>
  <a href="https://github.com/CuddleBear92/Whisparr-v5-stashapp-bridge/issues"><img alt="Issues" src="https://img.shields.io/github/issues/CuddleBear92/Whisparr-v5-stashapp-bridge"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/CuddleBear92/Whisparr-v5-stashapp-bridge?color=blue"></a>
</p>

<p align="center">
  <a href="https://github.com/stashapp/stash"><img alt="Stash plugin" src="https://img.shields.io/badge/Stash-plugin-1f6feb"></a>
  <a href="https://github.com/Whisparr/whisparr-next"><img alt="Whisparr v5" src="https://img.shields.io/badge/Whisparr-v5-e44c65"></a>
  <a href="plugins/WhisparrBridge/whisparr_bridge.js"><img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-UI-F7DF1E?logo=javascript&logoColor=black"></a>
  <a href="plugins/WhisparrBridge/"><img alt="Python" src="https://img.shields.io/badge/Python-3%20%28stdlib%20only%29-3776AB?logo=python&logoColor=white"></a>
  <a href="https://docs.stashapp.cc/"><img alt="React" src="https://img.shields.io/badge/React-Stash%20plugin%20API-61DAFB?logo=react&logoColor=black"></a>
</p>

<p align="center">
  A <a href="https://github.com/stashapp/stash">Stash</a> plugin that shows what your
  <a href="https://github.com/Whisparr/whisparr-next">Whisparr v5</a> server knows about a
  performer, studio or scene, and lets you manage it from that Stash page.
</p>

> Built for **Whisparr v5** (`/api/v5`) only. Whisparr v2/v3 use a different API and won't work.

**[Changelog](plugins/WhisparrBridge/docs/CHANGELOG.md)**: also shown in Stash under
Settings › Plugins › Whisparr Bridge › Version › What's new.

<sub>The code is [MIT licensed](LICENSE). The logo combines the
[Stash](https://github.com/stashapp/stash) and [Whisparr](https://github.com/Whisparr/whisparr-next)
logos, which belong to their projects and aren't covered by that license.</sub>

## What it does

| Stash page | Where | What you can do |
|---|---|---|
| Performer | Whisparr card under the performer details | See if Whisparr has them, monitoring, quality profile, scenes on disk / total, size, root folder, tags. Add, edit, search, refresh, open in Whisparr, remove. |
| Studio | Whisparr card under the studio details | Same as performers. |
| Scene | New **Whisparr** tab | See if it's in Whisparr and whether the file is downloaded (quality, size, path). Add, monitor/unmonitor, change profile/tags, search, refresh, remove. |

Matching uses the item's **Stash ID** from the stash-box your Whisparr uses
(StashDB or ThePornDB). An item that has no Stash ID from that stash-box shows
"No StashDB ID" / "No ThePornDB ID"; tag it in Stash first.

Editing options:

- **Monitored**: whether Whisparr follows / grabs it.
- **Monitor movies** (performers/studios): also follow full-length movies.
- **Monitor new items** (performers/studios): newly released scenes are added as monitored.
- **Only items released on or after** (performers/studios): a date cut-off.
- **Quality profile**, **root folder** (when adding) and **tags**.
- **Start search after adding**.
- **Years** (performers/studios): every year Whisparr has works for, with monitored
  and on-disk counts, and a switch per year. Like the bookmarks on Whisparr's own
  studio/performer pages, switching a year on monitors every work from that year.
- **Apply preset** (performers/studios): one button that sets the watch settings
  (Monitor scenes, Monitor movies, Monitor new items, Search on add) and the
  monitored years to the preset from the plugin settings. It lists exactly what
  will change before applying. The **Add** form also starts from the preset.
- **Remove**, optionally deleting files and adding an import exclusion. Removing a
  performer or studio removes all of its scenes from Whisparr too.

## Install

### From a plugin source (recommended)

1. In Stash go to **Settings › Plugins › Available Plugins › Add Source**.
2. Name: `Whisparr Bridge`, Source URL:
   `https://cuddlebear92.github.io/Whisparr-v5-stashapp-bridge/index.yml`
3. Install **Whisparr Bridge** from that source.

### Manually

Copy the `plugins/WhisparrBridge` folder into your Stash `plugins` folder
(next to Stash's `config.yml`), then **Settings › Plugins › Reload Plugins**.

### Requirements

- Python 3 available to Stash (the official Stash Docker image has it; otherwise
  set **Settings › System › Python executable path**). The plugin's relay script
  uses the standard library only.
- A Whisparr v5 API key (Whisparr › Settings › General › Security).

## Settings

**Settings › Plugins › Whisparr Bridge** shows four rows:

| Row | What's in it |
|---|---|
| **Version** | The installed version, and **What's new** with the changelog. |
| **Whisparr connection** | Edit opens a window with host (as seen from the Stash server), port (empty = 6969), API key, Whisparr's stash-box (StashDB or ThePornDB), optional URL base and optional link URL for "Open in Whisparr". **Test connection** checks the details and warns if the stash-box doesn't match Whisparr's. |
| **Show on** | Performers / Studios / Scenes switches for where the panel appears. |
| **Card badges** | Performers / Studios switches (off by default) for the watch counter and light on cards in Stash's lists. One request covers every card on screen, answers are reused for 2 minutes, and if Whisparr is offline nothing is shown and it isn't asked again for 3 minutes. **Position**: next to the title (default, right end of the age / parent-studio line) or by the scene/tag counters; cards with no age or no counters still get the badge. |
| **Preset** | On/off switch, and Edit for the preset window: Monitor scenes, Monitor movies, Monitor JAV, Monitor new items, Search on add, years to monitor (`all`, `none`, `2020+`, `2018-2022`, `-2015`, `last 5`, or a mix like `2015, 2019-2021`), unmonitor other years, and **Ask before applying**. |
| **Tags** | Edit opens the Tags window (watched tag and stash-box ID tags, below). **Sync library now** brings all of them up to date across the whole library. |

Performer and studio panel headers show the watch settings at a glance, even
when collapsed: a counter such as **3/4** (Monitor scenes, Monitor movies,
Monitor JAV where available, Monitor new items, Search on add) and a light.
Green = matches the preset (or, with no preset, everything is on), yellow =
monitored but something differs, red = not monitored. Hover it for details.

**Monitor JAV** appears (in the panel, Edit/Add forms and the preset) only where
Whisparr offers it: when its scene source is ThePornDB and the performer or
studio has JAV there.

With the preset on, performer and studio panels show **Apply preset** in their
header, even when collapsed. It applies in one click and shows a summary of what
changed; with **Ask before applying** on, it opens a preview first. If Whisparr
refuses Monitor movies (it needs a TMDB/TPDB link), the rest is still applied.

To turn the whole plugin off, use the Disable button Stash shows next to it.

## How items are matched

Only by **stash-box ID**, never by name, so renames on the stash-box don't
matter. Whisparr v5 identifies performers, studios and scenes by their StashDB
(or ThePornDB) ID; the plugin sends Whisparr exactly the IDs the Stash item has
for the stash-box you chose. Items without one show "No StashDB ID" /
"No ThePornDB ID" and are skipped by the library sync.

An item with **more than one** ID from that stash-box (for example after a merge)
gets one Whisparr section per ID, each labelled "ID 1 of 2 · …", with its own
add, edit and preset. It counts as watched (and gets the tag) when any of its IDs
is monitored in Whisparr.

## Deleted scenes

**Deleted scenes** in the plugin settings decides what happens in Whisparr when
you delete a scene with the **Delete** button on that scene's page in Stash:

- *Do nothing* (default).
- *Unmonitor it in Whisparr*: it stays in Whisparr but won't be searched for again.
- *Remove it from Whisparr and exclude it*: removed, with an import exclusion, so
  a followed studio or performer never adds it back. Files are not touched.

The scene's **Whisparr tab** also has **Delete scene…**: it removes/excludes (or
unmonitors) the scene in Whisparr and deletes it in Stash in one go, with a
choice to keep or delete the file.

Deletes from the duplicate checker, bulk deletes from scene lists and files
deleted outside Stash are deliberately **not** affected. For files that disappear
some other way, Whisparr's own **Settings › Media Management › Unmonitor Deleted
Movies** unmonitors scenes whose file goes missing.

## Stash-box ID tags

With **Stash-box IDs** switched on in the Tags window, every scene, performer
and studio gets a tag for each stash-box it has a Stash ID from, so you can
filter (or exclude) by it in an advanced filter. Defaults, all editable:

| Stash-box | Tag |
|---|---|
| https://theporndb.net/graphql | `StashID:ThePornDB` |
| https://stashdb.org/graphql | `StashID:StashDB` |
| https://pmvstash.org/graphql | `StashID:PMVStash` |
| https://javstash.org/graphql | `StashID:JAVStash` |
| https://fansdb.cc/graphql | `StashID:FansDB` |

Rows can be renamed, switched off, removed, and more stash-boxes added. The tags
follow the IDs both ways (removed when an ID is removed), are created with Auto
Tag off, and don't need Whisparr. They're updated as soon as the tagger or an
edit changes an item's stash IDs, when a page is opened, and by **Sync library
now**.

## The "Whisparr Watched" tag

The plugin keeps a Stash tag (default **Whisparr Watched**) on every performer,
studio and scene that is monitored in Whisparr, and takes it off ones that are
not, so you can filter for them in Stash. The tag is created the first time it's
needed, with Stash's Auto Tag switched off for it (an existing tag of that name
gets Auto Tag switched off too), so only the plugin ever applies it.

- Opening a performer, studio or scene page updates that item's tag.
- **Sync library now** in the plugin settings, or **Settings › Tasks › Plugin
  Tasks › Sync Whisparr Watched tags**, goes through
  your whole library. Run it once after installing, and again whenever you want
  everything caught up (it can also be scheduled like any Stash task).

The library sync goes through your Stash performers, studios and scenes in
batches of 500 and asks Whisparr about just those IDs, so the progress bar moves
steadily and tags are written as it goes (stopping it keeps what's done).

Items without a Stash ID from Whisparr's stash-box are never tagged. If you
rename the tag in the settings, the old tag is left as it is.

## Importing tagged scenes into Whisparr

Turn on **Import tagged scenes** in the plugin settings and, under its **Edit**
button, list the folders files may be imported from in **Import only from these
folders** (**+ Add folder** opens a browser of the folders Stash can see; usually Whisparr's download folder, e.g.
`/H/whisparr - download`). Only files in those folders are ever moved. Files
anywhere else, and files already in one of Whisparr's root folders, are left
alone even when you tag them. With no folders listed, nothing is imported.

When the scene tagger (or an edit) gives a scene an ID from Whisparr's
stash-box, the file is in an import folder, and Whisparr doesn't have that file
yet, a background job (visible in Stash's job queue):

1. adds the scene to Whisparr if needed (root folder/profile from the settings
   window) and monitors it, if that's on;
2. finds the file as Whisparr sees it: first your **path mappings** (Import
   tagged scenes › Edit › Path mappings: one row per folder, the Stash side
   picked with **Browse…**, the Whisparr side typed; one for the download
   folder is enough), then the file's own download in
   Activity › Queue (Whisparr lists that download's files itself; the name must
   match exactly), then the same path as Stash;
3. checks the file with Whisparr's manual import for that scene, and stops with
   Whisparr's reason if it would refuse it (e.g. not an upgrade);
4. imports it with **move**, so Whisparr renames and moves it as usual, and
   clears it from Activity › Queue when it came from a download;
5. scans the new folder in Stash, so Stash follows the moved file and keeps the
   scene. The Stash-side folder comes from your mappings, the prefix learned in
   step 2, or a Stash library whose folder name appears in Whisparr's path
   (e.g. Whisparr `/synology/whisparr/…` and Stash library `/data/whisparr`).
   It has to be inside one of Stash's library paths. A short follow-up job runs
   after the scan (Stash runs jobs one at a time, in order) and checks the scene: if Whisparr copied or hardlinked instead of moving
   (e.g. a download that's still seeding), the new file becomes the scene's main
   file. If the scene still points at the old path, the result says so.

In most setups no path mappings are needed.

The scene's Whisparr tab also has **Import file into Whisparr** to do this by
hand; it waits for the result and shows it (or Whisparr's reason) in the tab.
Imports started by the tagger save their outcome too, and the tab shows it as
"Last import attempt". If Whisparr already has a different file for the scene, the new file is offered
as a replacement and Whisparr's upgrade rules decide; if it refuses (e.g. "not an
upgrade"), the reason is shown and nothing is moved. Only a file Whisparr already
manages (same name) is skipped.

Saves that don't change stash IDs return straight away, but the hook still
starts Python briefly on every scene save (~40 ms), which is noticeable only in
very large bulk edits.

## How it talks to Whisparr

Stash's Content-Security-Policy stops plugin JavaScript from calling other
hosts, so requests go through `whisparr_proxy.py` on the Stash server via
Stash's `runPluginOperation` GraphQL mutation. This also means Whisparr only
needs to be reachable from the Stash server, not from your browser. The relay
only forwards to paths under `/api/` on the configured Whisparr URL.

## Publishing (for the repo owner)

`.github/workflows/publish.yml` builds `index.yml` and the plugin zip with
`build_site.sh` and deploys them to GitHub Pages on every push to the repo's default branch
that touches `plugins/` (or when run by hand from the Actions tab). Enable it once under **Settings › Pages › Build and
deployment › Source: GitHub Actions**.

Bump `version:` in `plugins/WhisparrBridge/WhisparrBridge.yml` and add an entry
to `plugins/WhisparrBridge/docs/CHANGELOG.md` for each release;
the published version also carries the commit hash, so Stash sees updates.

## Ideas / roadmap

- Badges on performer/studio/scene **cards** in lists showing Whisparr status.
- Scene tab: show the scene's performers and studio and their Whisparr status, with quick-monitor buttons.
- Bulk actions from Stash lists (add/monitor all selected performers).
- Whisparr queue/download progress for a scene.
- Compare Whisparr's "on disk" scenes with what Stash has, e.g. "in Whisparr but not in Stash".
- Optional TLS verification toggle for self-signed Whisparr certificates.

## License

[MIT](LICENSE) © 2026 CuddleBear92. The Stash and Whisparr logos used in the
project logo belong to their respective projects.
