/* Whisparr Bridge — Stash UI plugin for Whisparr v5.
 *
 * Adds a Whisparr panel to performer and studio pages and a Whisparr tab to
 * scene pages. Items are matched by their Stash ID from the stash-box that
 * Whisparr uses (StashDB or ThePornDB). All requests go through
 * whisparr_proxy.py on the Stash server via the runPluginOperation mutation.
 */
(function () {
  "use strict";

  const PLUGIN_ID = "WhisparrBridge";
  const API = "/api/v5";

  const PluginApi = window.PluginApi;
  const React = PluginApi.React;
  const { Fragment, useState, useEffect, useCallback, useMemo } = React;
  const h = React.createElement;
  const Bootstrap = PluginApi.libraries.Bootstrap;
  const { Button, Form, Spinner, Nav, Tab } = Bootstrap;

  const STASH_BOXES = {
    stashdb: { label: "StashDB", host: "stashdb.org", whisparrName: "stashdb" },
    tpdb: { label: "ThePornDB", host: "theporndb.net", whisparrName: "tpdb" },
  };

  // ---------------------------------------------------------------------------
  // Stash GraphQL helpers
  // ---------------------------------------------------------------------------

  async function stashGql(query, variables) {
    const res = await fetch("/graphql", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    const json = await res.json();
    if (json.errors && json.errors.length) {
      throw new Error(json.errors.map((e) => e.message).join("; "));
    }
    return json.data;
  }

  let settingsPromise = null;

  // Re-read on every page change so edits on the settings page apply without a reload.
  function loadSettings(force) {
    if (!settingsPromise || force) {
      settingsPromise = stashGql("query { configuration { plugins } }")
        .then((data) => normaliseSettings((data.configuration.plugins || {})[PLUGIN_ID] || {}))
        .catch((err) => {
          settingsPromise = null;
          throw err;
        });
    }
    return settingsPromise;
  }

  function normaliseSettings(raw) {
    let host = String(raw.whisparrHost || "").trim().replace(/\/+$/, "");
    const port = Number(raw.whisparrPort) || 0;
    let urlBase = String(raw.whisparrUrlBase || "").trim().replace(/\/+$/, "");
    if (urlBase && !urlBase.startsWith("/")) urlBase = "/" + urlBase;

    let baseUrl = "";
    if (host) {
      if (!/^https?:\/\//i.test(host)) host = "http://" + host;
      try {
        const u = new URL(host);
        if (port) u.port = String(port);
        else if (!u.port && u.protocol === "http:") u.port = "6969";
        baseUrl = u.origin + (u.pathname.replace(/\/+$/, "") || "") + urlBase;
      } catch (e) {
        baseUrl = "";
      }
    }

    const publicUrl = String(raw.whisparrPublicUrl || "").trim().replace(/\/+$/, "") || baseUrl;

    return {
      baseUrl,
      publicUrl,
      apiKey: String(raw.whisparrApiKey || "").trim(),
      box: raw.useTpdb ? "tpdb" : "stashdb",
      yearPreset: String(raw.yearPreset || "").trim(),
      yearPresetUnmonitorOthers: !!raw.yearPresetUnmonitorOthers,
      presetEnabled: isPresetEnabled(raw),
      presetAskFirst: !!raw.presetAskFirst,
      flagPreset: isPresetEnabled(raw) ? readFlagPreset(raw) : null,
      tagEnabled: !raw.disableWatchedTag,
      onSceneDelete: ["unmonitor", "exclude"].includes(raw.onSceneDelete) ? raw.onSceneDelete : "none",
      tagName: String(raw.watchedTagName || "").trim() || "Whisparr Watched",
      stashIdRules: raw.stashIdTagsEnabled
        ? readStashIdTagList(raw)
            .filter((r) => r.enabled !== false && String(r.tag || "").trim() && String(r.endpoint || "").trim())
            .map((r) => ({ tag: String(r.tag).trim(), endpoint: String(r.endpoint).trim() }))
        : [],
      cardBadges: { performer: !!raw.cardBadgesPerformers, studio: !!raw.cardBadgesStudios },
      cardBadgePosition: raw.cardBadgePosition === "counters" ? "counters" : "details",
      disabled: {
        performer: !!raw.disablePerformers,
        studio: !!raw.disableStudios,
        scene: !!raw.disableScenes,
      },
    };
  }

  // The four watch settings of a performer/studio the preset sets. Stash shows a
  // never-touched BOOLEAN setting as off, so the preset only counts as set up
  // once at least one of them has been saved; until then Apply leaves them alone.
  const PRESET_FLAGS = [
    { key: "monitored", setting: "presetMonitorScenes", label: "Monitor scenes" },
    { key: "moviesMonitored", setting: "presetMonitorMovies", label: "Monitor movies" },
    // Only offered by Whisparr when its source is ThePornDB and the performer/studio has JAV.
    { key: "javMonitored", setting: "presetMonitorJav", label: "Monitor JAV", jav: true },
    { key: "whisparrMonitorNewItems", setting: "presetMonitorNewItems", label: "Monitor new items" },
    { key: "searchOnAdd", setting: "presetSearchOnAdd", label: "Search on add" },
  ];

  // Whisparr shows "Monitor JAV" only when its scene source is ThePornDB and the
  // performer/studio has JAV there.
  function javApplies(meta, item) {
    return !!(meta && meta.source && meta.source.javAvailable && item && item.hasJav);
  }

  // The watch settings that apply to this performer/studio.
  function watchFlagsFor(meta, item) {
    return PRESET_FLAGS.filter((f) => !f.jav || javApplies(meta, item));
  }

  // Summary for the panel header: how many watch settings are on, and a light:
  // red = not monitored, green = everything matches the preset (or, without a
  // preset, everything is on), yellow = monitored but something differs.
  function watchStatus(settings, meta, item) {
    const flags = watchFlagsFor(meta, item);
    const on = flags.filter((f) => !!item[f.key]);
    const target = settings.flagPreset || null;
    const differs = flags.filter((f) => (target ? !!item[f.key] !== target[f.key] : !item[f.key]));
    const level = !item.monitored ? "red" : differs.length ? "yellow" : "green";
    const lines = flags.map((f) => f.label + ": " + (item[f.key] ? "on" : "off"));
    let note;
    if (!item.monitored) note = "Not monitored";
    else if (!differs.length) note = target ? "Matches the preset" : "Everything is on";
    else note = (target ? "Differs from the preset: " : "Off: ") + differs.map((f) => f.label).join(", ");
    return { on: on.length, total: flags.length, level, title: lines.join("\n") + "\n\n" + note };
  }

  // Before there was a "preset enabled" switch, saving any preset toggle turned it on.
  function isPresetEnabled(raw) {
    if (raw.presetEnabled !== undefined && raw.presetEnabled !== null) return !!raw.presetEnabled;
    return readFlagPreset(raw) !== null;
  }

  function readFlagPreset(raw) {
    if (!PRESET_FLAGS.some((f) => raw[f.setting] !== undefined && raw[f.setting] !== null)) return null;
    const preset = {};
    for (const f of PRESET_FLAGS) preset[f.key] = !!raw[f.setting];
    return preset;
  }

  PluginApi.Event.addEventListener("stash:location", () => {
    settingsPromise = null;
    for (const k of Object.keys(tagSyncDone)) delete tagSyncDone[k];
  });

  // ---------------------------------------------------------------------------
  // Whisparr API (through the Python relay)
  // ---------------------------------------------------------------------------

  class WhisparrError extends Error {
    constructor(message, status, body) {
      super(message);
      this.status = status;
      this.body = body;
    }
  }

  function describeError(status, body) {
    if (Array.isArray(body) && body.length && body[0].errorMessage) {
      // FluentValidation errors
      return body.map((e) => (e.propertyName ? e.propertyName + ": " : "") + e.errorMessage).join("\n");
    }
    if (body && typeof body === "object" && body.message) return body.message;
    if (typeof body === "string" && body) return body;
    if (status === 401) return "Whisparr rejected the API key (401)";
    return "Whisparr answered with HTTP " + status;
  }

  async function whisparr(settings, method, path, body, opts) {
    const data = await stashGql(
      "mutation ($plugin_id: ID!, $args: Map) { runPluginOperation(plugin_id: $plugin_id, args: $args) }",
      {
        plugin_id: PLUGIN_ID,
        args: {
          url: settings.baseUrl,
          apiKey: settings.apiKey,
          method,
          path: API + path,
          body: body === undefined ? "" : JSON.stringify(body),
          timeout: (opts && opts.timeout) || 30,
        },
      }
    );
    const out = data.runPluginOperation;
    if (!out || typeof out !== "object") {
      throw new WhisparrError("No response from the plugin relay. Is Python available to Stash?", 0, out);
    }
    if (out.status >= 200 && out.status < 300) return out.body;
    throw new WhisparrError(describeError(out.status, out.body), out.status, out.body);
  }

  // Root folders, quality profiles and tags rarely change; keep them for a minute.
  const metaCache = {};
  function cachedGet(settings, path) {
    const key = settings.baseUrl + path;
    const hit = metaCache[key];
    if (hit && Date.now() - hit.at < 60000) return hit.promise;
    const promise = whisparr(settings, "GET", path).catch((err) => {
      delete metaCache[key];
      throw err;
    });
    metaCache[key] = { at: Date.now(), promise };
    return promise;
  }

  function loadMeta(settings) {
    return Promise.all([
      cachedGet(settings, "/qualityprofile"),
      cachedGet(settings, "/rootfolder"),
      cachedGet(settings, "/tag"),
      cachedGet(settings, "/config/metadatasource").catch(() => null),
    ]).then(([profiles, rootFolders, tags, source]) => ({ profiles, rootFolders, tags, source }));
  }

  // ---------------------------------------------------------------------------
  // Item kinds
  // ---------------------------------------------------------------------------

  const KINDS = {
    performer: {
      label: "performer",
      resource: "/performer",
      lookup: "/lookup/performer",
      lookupKey: "performer",
      whisparrPath: (item) => "/performer/" + item.foreignId,
      name: (item) => item.fullName || item.name,
      searchCommand: (item) => ({ name: "PerformersSearch", performerIds: [item.id] }),
      refreshCommand: (item) => ({ name: "RefreshPerformers", performerIds: [item.id] }),
      // A hidden performer was only pulled in alongside another one; Whisparr
      // makes it visible again when it is added.
      exists: (item) => item && item.visibility !== "hidden",
      hasChildren: true,
      worksPath: (item) => "/performer/" + encodeURIComponent(item.foreignId) + "/works",
      deleteWarning:
        "This removes the performer and every scene/movie Whisparr has for them.",
    },
    studio: {
      label: "studio",
      resource: "/studio",
      lookup: "/lookup/studio",
      lookupKey: "studio",
      whisparrPath: (item) => "/studio/" + item.foreignId,
      name: (item) => item.title,
      searchCommand: (item) => ({ name: "StudiosSearch", studioIds: [item.id] }),
      refreshCommand: (item) => ({ name: "RefreshStudios", studioIds: [item.id] }),
      exists: (item) => !!item,
      hasChildren: true,
      worksPath: (item) => "/studio/" + encodeURIComponent(item.foreignId) + "/works",
      deleteWarning: "This removes the studio and every scene/movie Whisparr has for it.",
    },
    scene: {
      label: "scene",
      resource: "/movie",
      lookup: "/lookup/scene",
      lookupKey: "movie",
      whisparrPath: (item) => "/movie/" + item.foreignId,
      name: (item) => item.title,
      searchCommand: (item) => ({ name: "MoviesSearch", movieIds: [item.id] }),
      refreshCommand: (item) => ({ name: "RefreshMovie", movieIds: [item.id] }),
      exists: (item) => !!item,
      hasChildren: false,
      deleteWarning: "This removes the scene from Whisparr.",
    },
  };

  // ---------------------------------------------------------------------------
  // "Whisparr Watched" tag in Stash
  // ---------------------------------------------------------------------------

  const TAG_MUTATIONS = {
    performer: "bulkPerformerUpdate(input: $input) { id tags { id name } }",
    studio: "bulkStudioUpdate(input: $input) { id tags { id name } }",
    scene: "bulkSceneUpdate(input: $input) { id tags { id name } }",
  };
  const TAG_INPUT_TYPES = {
    performer: "BulkPerformerUpdateInput",
    studio: "BulkStudioUpdateInput",
    scene: "BulkSceneUpdateInput",
  };

  const tagIdPromises = {};

  // Finds the tag by name (case-insensitive), creating it when asked to.
  const WATCHED_DESCRIPTION = "Monitored in Whisparr. Managed by the Whisparr Bridge plugin.";

  function getWatchedTagId(name, create, description) {
    const key = name.toLowerCase() + (create ? "+create" : "");
    if (!tagIdPromises[key]) {
      tagIdPromises[key] = (async () => {
        const data = await stashGql(
          "query ($name: String!) { findTags(filter: { per_page: -1 }, tag_filter: { name: { value: $name, modifier: EQUALS } }) { tags { id name ignore_auto_tag } } }",
          { name }
        );
        const found = data.findTags.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (found) {
          // Auto Tag must never put this tag on anything: only the plugin manages it.
          if (!found.ignore_auto_tag) {
            await stashGql("mutation ($input: TagUpdateInput!) { tagUpdate(input: $input) { id } }", {
              input: { id: found.id, ignore_auto_tag: true },
            });
          }
          return found.id;
        }
        if (!create) return null;
        const created = await stashGql(
          "mutation ($input: TagCreateInput!) { tagCreate(input: $input) { id } }",
          {
            input: {
              name,
              ignore_auto_tag: true,
              description: description || WATCHED_DESCRIPTION,
            },
          }
        );
        return created.tagCreate.id;
      })().catch((err) => {
        delete tagIdPromises[key];
        throw err;
      });
    }
    return tagIdPromises[key];
  }

  // Adds or removes the tag. Goes through Stash's own Apollo client when it can,
  // so the page shows the new tag list straight away.
  async function setWatchedTag(kind, id, tagId, add) {
    const query =
      "mutation WhisparrBridgeTag($input: " + TAG_INPUT_TYPES[kind] + "!) { " + TAG_MUTATIONS[kind] + " }";
    const variables = { input: { ids: [id], tag_ids: { ids: [tagId], mode: add ? "ADD" : "REMOVE" } } };
    const Apollo = PluginApi.libraries.Apollo;
    const service = PluginApi.utils && PluginApi.utils.StashService;
    const client = service && service.getClient ? service.getClient() : null;
    if (client && Apollo && Apollo.gql) {
      await client.mutate({ mutation: Apollo.gql(query), variables });
    } else {
      await stashGql(query, variables);
    }
  }

  const tagSyncDone = {};

  // Adds or removes one plugin-managed tag so the item has it exactly when `want`.
  async function syncTag(kind, entity, name, want, description) {
    if (!entity || !entity.id || !name) return;
    const has = (entity.tags || []).some((t) => (t.name || "").toLowerCase() === name.toLowerCase());
    if (has === want) return;
    const key = kind + ":" + entity.id + ":" + name.toLowerCase() + ":" + want;
    if (tagSyncDone[key]) return; // already sent this change on this page view
    tagSyncDone[key] = true;
    try {
      const tagId = await getWatchedTagId(name, want, description);
      if (tagId) await setWatchedTag(kind, entity.id, tagId, want);
    } catch (err) {
      delete tagSyncDone[key];
      console.error("[WhisparrBridge] could not update the " + name + " tag", err);
    }
  }

  async function syncWatchedTag(settings, kind, entity, watched) {
    if (!settings.tagEnabled) return;
    await syncTag(kind, entity, settings.tagName, watched, WATCHED_DESCRIPTION);
  }

  // ---- Stash-box ID tags (StashID:StashDB etc.): no Whisparr needed

  const DEFAULT_STASH_ID_TAGS = [
    { endpoint: "https://theporndb.net/graphql", tag: "StashID:ThePornDB", enabled: true },
    { endpoint: "https://stashdb.org/graphql", tag: "StashID:StashDB", enabled: true },
    { endpoint: "https://pmvstash.org/graphql", tag: "StashID:PMVStash", enabled: true },
    { endpoint: "https://javstash.org/graphql", tag: "StashID:JAVStash", enabled: true },
    { endpoint: "https://fansdb.cc/graphql", tag: "StashID:FansDB", enabled: true },
  ];

  function readStashIdTagList(raw) {
    try {
      const list = JSON.parse(raw.stashIdTags || "null");
      if (Array.isArray(list)) return list.filter((r) => r && typeof r === "object");
    } catch (e) {
      /* fall through to the defaults */
    }
    return DEFAULT_STASH_ID_TAGS.map((r) => Object.assign({}, r));
  }

  function endpointKey(url) {
    const text = String(url || "").trim();
    try {
      const host = new URL(text.includes("://") ? text : "https://" + text).hostname.toLowerCase();
      return host.startsWith("www.") ? host.slice(4) : host;
    } catch (e) {
      return text.toLowerCase();
    }
  }

  function hasIdFrom(entity, endpoint) {
    const key = endpointKey(endpoint);
    return ((entity && entity.stash_ids) || []).some((s) => s.stash_id && endpointKey(s.endpoint) === key);
  }

  async function syncStashIdTags(settings, kind, entity) {
    for (const rule of settings.stashIdRules || []) {
      await syncTag(
        kind,
        entity,
        rule.tag,
        hasIdFrom(entity, rule.endpoint),
        "Has a Stash ID from " + endpointKey(rule.endpoint) + ". Managed by the Whisparr Bridge plugin."
      );
    }
  }

  // Every Stash ID the item has from Whisparr's stash-box (an item can carry more
  // than one, e.g. after a merge on the stash-box).
  function findStashIds(entity, box) {
    const host = STASH_BOXES[box].host;
    const seen = new Set();
    const ids = [];
    for (const s of (entity && entity.stash_ids) || []) {
      if (!(s.endpoint || "").toLowerCase().includes(host) || !s.stash_id) continue;
      const key = s.stash_id.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(s.stash_id);
    }
    return ids;
  }


  // ---------------------------------------------------------------------------
  // Small UI helpers
  // ---------------------------------------------------------------------------

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    let n = bytes;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    return n.toFixed(i ? 1 : 0) + " " + units[i];
  }

  function Pill({ on, children, title }) {
    return h("span", { className: "wb-pill " + (on ? "wb-pill-on" : "wb-pill-off"), title }, children);
  }

  function Row({ label, children }) {
    return h("div", { className: "wb-row" }, h("span", { className: "wb-label" }, label), h("span", { className: "wb-value" }, children));
  }

  function Switch({ id, label, checked, onChange, disabled, help }) {
    return h(
      Form.Group,
      { className: "wb-switch" },
      h(Form.Check, {
        type: "switch",
        id,
        label,
        checked: !!checked,
        disabled,
        onChange: (e) => onChange(e.target.checked),
      }),
      help ? h(Form.Text, { className: "text-muted" }, help) : null
    );
  }

  let fieldSeq = 0;
  function useFieldId(prefix) {
    const [id] = useState(() => "wb-" + prefix + "-" + ++fieldSeq);
    return id;
  }

  function Select({ label, value, options, onChange }) {
    const id = useFieldId("select");
    return h(
      Form.Group,
      { controlId: id },
      h(Form.Label, null, label),
      h(
        Form.Control,
        { as: "select", size: "sm", value: value == null ? "" : value, onChange: (e) => onChange(e.target.value) },
        options.map((o) => h("option", { key: o.value, value: o.value }, o.label))
      )
    );
  }

  function TagPicker({ tags, value, onChange }) {
    const selected = new Set(value || []);
    if (!tags.length) return null;
    return h(
      Form.Group,
      { role: "group", "aria-label": "Whisparr tags" },
      h(Form.Label, { as: "div" }, "Whisparr tags"),
      h(
        "div",
        { className: "wb-tags" },
        tags.map((t) =>
          h(
            "button",
            {
              type: "button",
              key: t.id,
              className: "wb-tag " + (selected.has(t.id) ? "wb-tag-on" : ""),
              "aria-pressed": selected.has(t.id),
              onClick: () => {
                const next = new Set(selected);
                if (next.has(t.id)) next.delete(t.id);
                else next.add(t.id);
                onChange(Array.from(next));
              },
            },
            t.label
          )
        )
      )
    );
  }

  function remember(key, value) {
    try {
      localStorage.setItem("whisparrBridge." + key, JSON.stringify(value));
    } catch (e) {
      /* ignore */
    }
  }

  function recall(key, fallback) {
    try {
      const v = localStorage.getItem("whisparrBridge." + key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  }

  // ---------------------------------------------------------------------------
  // Forms
  // ---------------------------------------------------------------------------

  function monitorFields(kind, form, set, idPrefix, showJav) {
    const fields = [
      h(Switch, {
        key: "monitored",
        id: idPrefix + "-monitored",
        label: "Monitored",
        checked: form.monitored,
        onChange: (v) => set({ monitored: v }),
        help: kind === "scene" ? "Whisparr searches for and grabs this scene" : "Whisparr follows this " + KINDS[kind].label + "'s scenes",
      }),
    ];
    if (KINDS[kind].hasChildren) {
      fields.push(
        h(Switch, {
          key: "moviesMonitored",
          id: idPrefix + "-movies",
          label: "Monitor movies",
          checked: form.moviesMonitored,
          onChange: (v) => set({ moviesMonitored: v }),
          help: "Also follow full-length movies (needs a TMDB/TPDB link on the stash-box)",
        }),
        showJav
          ? h(Switch, {
              key: "javMonitored",
              id: idPrefix + "-jav",
              label: "Monitor JAV",
              checked: form.javMonitored,
              onChange: (v) => set({ javMonitored: v }),
              help: "Also follow Japanese Adult Video titles from ThePornDB",
            })
          : null,
        h(Switch, {
          key: "monitorNew",
          id: idPrefix + "-new",
          label: "Monitor new items",
          checked: form.whisparrMonitorNewItems,
          onChange: (v) => set({ whisparrMonitorNewItems: v }),
          help: "Newly released scenes are added as monitored",
        }),
        h(
          Form.Group,
          { key: "afterDate", controlId: idPrefix + "-after" },
          h(Form.Label, null, "Only items released on or after"),
          h(Form.Control, {
            type: "date",
            size: "sm",
            value: form.afterDate || "",
            onChange: (e) => set({ afterDate: e.target.value || null }),
          })
        )
      );
    }
    return fields;
  }

  function AddForm({ kind, settings, meta, stashId, onAdded, onCancel }) {
    const k = KINDS[kind];
    const [form, setForm] = useState(() => ({
      rootFolderPath: recall("rootFolderPath", meta.rootFolders[0] ? meta.rootFolders[0].path : ""),
      qualityProfileId: recall("qualityProfileId", meta.profiles[0] ? meta.profiles[0].id : 0),
      monitored: settings.flagPreset ? settings.flagPreset.monitored : true,
      moviesMonitored: settings.flagPreset ? settings.flagPreset.moviesMonitored : false,
      javMonitored: settings.flagPreset ? settings.flagPreset.javMonitored : false,
      whisparrMonitorNewItems: settings.flagPreset ? settings.flagPreset.whisparrMonitorNewItems : true,
      afterDate: null,
      tags: [],
      search:
        settings.flagPreset && kind !== "scene" ? settings.flagPreset.searchOnAdd : recall("searchOnAdd." + kind, false),
    }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const set = (patch) => setForm((f) => Object.assign({}, f, patch));

    const rootOk = meta.rootFolders.some((r) => r.path === form.rootFolderPath);
    const profileOk = meta.profiles.some((p) => p.id === Number(form.qualityProfileId));

    // Whisparr asks the metadata source per item whether it has JAV.
    const [showJav, setShowJav] = useState(false);
    useEffect(() => {
      if (!k.hasChildren || !(meta.source && meta.source.javAvailable)) return;
      let cancelled = false;
      whisparr(settings, "GET", "/lookup/" + kind + "/" + encodeURIComponent(stashId) + "/hasjav").then(
        (res) => !cancelled && setShowJav(!!(res && res.hasJav)),
        () => {}
      );
      return () => {
        cancelled = true;
      };
    }, [kind, stashId]);

    async function add() {
      setBusy(true);
      setError(null);
      try {
        const results = await whisparr(settings, "GET", k.lookup + "?term=" + encodeURIComponent("stash:" + stashId));
        const candidates = (results || []).map((r) => r[k.lookupKey]).filter(Boolean);
        // An id lookup returns at most one item; prefer an exact foreignId match.
        const found =
          candidates.find((x) => x.foreignId && x.foreignId.toLowerCase() === stashId.toLowerCase()) ||
          (candidates.length === 1 ? candidates[0] : null);
        if (!found) {
          throw new Error(
            "Whisparr could not find this " + k.label + " on " + STASH_BOXES[settings.box].label + " (" + stashId + ")"
          );
        }

        const body = Object.assign({}, found, {
          id: 0,
          monitored: form.monitored,
          qualityProfileId: Number(form.qualityProfileId),
          rootFolderPath: form.rootFolderPath,
          tags: form.tags,
        });
        if (k.hasChildren) {
          Object.assign(body, {
            moviesMonitored: form.moviesMonitored,
            javMonitored: showJav && !!form.javMonitored,
            whisparrMonitorNewItems: form.whisparrMonitorNewItems,
            afterDate: form.afterDate,
            searchOnAdd: form.search,
            addOptions: { monitored: form.monitored, moviesMonitored: form.moviesMonitored, searchForMovie: form.search },
          });
        } else {
          body.addOptions = { monitored: form.monitored, searchForMovie: form.search };
        }

        await whisparr(settings, "POST", k.resource, body);
        remember("rootFolderPath", form.rootFolderPath);
        remember("qualityProfileId", Number(form.qualityProfileId));
        remember("searchOnAdd." + kind, form.search);
        onAdded();
      } catch (err) {
        setError(err.message);
        setBusy(false);
      }
    }

    if (!meta.rootFolders.length) {
      return h("div", { className: "wb-warning" }, "Whisparr has no root folders yet. Add one in Whisparr under Settings > Media Management.");
    }

    return h(
      "div",
      { className: "wb-form" },
      h(Select, {
        label: "Root folder",
        value: rootOk ? form.rootFolderPath : "",
        options: (rootOk ? [] : [{ value: "", label: "Choose…" }]).concat(
          meta.rootFolders.map((r) => ({
            value: r.path,
            label: r.path + (r.freeSpace != null ? " (" + formatBytes(r.freeSpace) + " free)" : ""),
          }))
        ),
        onChange: (v) => set({ rootFolderPath: v }),
      }),
      h(Select, {
        label: "Quality profile",
        value: profileOk ? form.qualityProfileId : "",
        options: (profileOk ? [] : [{ value: "", label: "Choose…" }]).concat(meta.profiles.map((p) => ({ value: p.id, label: p.name }))),
        onChange: (v) => set({ qualityProfileId: Number(v) }),
      }),
      monitorFields(kind, form, set, "wb-add-" + kind, showJav),
      h(TagPicker, { tags: meta.tags, value: form.tags, onChange: (v) => set({ tags: v }) }),
      h(Switch, {
        id: "wb-add-search-" + kind,
        label: "Start search after adding",
        checked: form.search,
        onChange: (v) => set({ search: v }),
      }),
      error ? h("div", { className: "wb-error" }, error) : null,
      h(
        "div",
        { className: "wb-actions" },
        h(
          Button,
          { variant: "primary", size: "sm", disabled: busy || !rootOk || !profileOk, onClick: add },
          busy ? h(Spinner, { animation: "border", size: "sm" }) : "Add to Whisparr"
        ),
        h(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: onCancel }, "Cancel")
      )
    );
  }

  function EditForm({ kind, settings, meta, item, onSaved, onCancel }) {
    const k = KINDS[kind];
    const [form, setForm] = useState(() => ({
      monitored: item.monitored,
      moviesMonitored: item.moviesMonitored,
      javMonitored: !!item.javMonitored,
      whisparrMonitorNewItems: item.whisparrMonitorNewItems,
      afterDate: item.afterDate || null,
      searchOnAdd: !!item.searchOnAdd,
      qualityProfileId: item.qualityProfileId,
      tags: item.tags || [],
    }));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const set = (patch) => setForm((f) => Object.assign({}, f, patch));

    async function save() {
      setBusy(true);
      setError(null);
      try {
        const body = Object.assign({}, item, {
          monitored: form.monitored,
          qualityProfileId: Number(form.qualityProfileId),
          tags: form.tags,
        });
        if (k.hasChildren) {
          Object.assign(body, {
            moviesMonitored: form.moviesMonitored,
            whisparrMonitorNewItems: form.whisparrMonitorNewItems,
            afterDate: form.afterDate,
            searchOnAdd: form.searchOnAdd,
          });
          if (javApplies(meta, item)) body.javMonitored = form.javMonitored;
        }
        await whisparr(settings, "PUT", k.resource + "/" + item.id, body);
        onSaved();
      } catch (err) {
        setError(err.message);
        setBusy(false);
      }
    }

    return h(
      "div",
      { className: "wb-form" },
      monitorFields(kind, form, set, "wb-edit-" + kind, javApplies(meta, item)),
      k.hasChildren
        ? h(Switch, {
            id: "wb-edit-search-" + kind,
            label: "Search on add",
            checked: form.searchOnAdd,
            onChange: (v) => set({ searchOnAdd: v }),
            help: "Search for this " + k.label + "'s scenes when they are added to the library",
          })
        : null,
      h(Select, {
        label: "Quality profile",
        value: form.qualityProfileId,
        options: meta.profiles.map((p) => ({ value: p.id, label: p.name })),
        onChange: (v) => set({ qualityProfileId: Number(v) }),
      }),
      h(TagPicker, { tags: meta.tags, value: form.tags, onChange: (v) => set({ tags: v }) }),
      error ? h("div", { className: "wb-error" }, error) : null,
      h(
        "div",
        { className: "wb-actions" },
        h(
          Button,
          { variant: "primary", size: "sm", disabled: busy, onClick: save },
          busy ? h(Spinner, { animation: "border", size: "sm" }) : "Save"
        ),
        h(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: onCancel }, "Cancel")
      )
    );
  }

  function DeleteForm({ kind, settings, item, onDeleted, onCancel }) {
    const k = KINDS[kind];
    const [deleteFiles, setDeleteFiles] = useState(false);
    const [exclude, setExclude] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);

    async function remove() {
      setBusy(true);
      setError(null);
      try {
        await whisparr(
          settings,
          "DELETE",
          k.resource + "/" + item.id + "?deleteFiles=" + deleteFiles + "&addImportExclusion=" + exclude
        );
        onDeleted();
      } catch (err) {
        setError(err.message);
        setBusy(false);
      }
    }

    return h(
      "div",
      { className: "wb-form" },
      h("div", { className: "wb-warning" }, k.deleteWarning),
      h(Switch, {
        id: "wb-del-files-" + kind,
        label: "Also delete files from disk",
        checked: deleteFiles,
        onChange: setDeleteFiles,
        help: "The files Stash scanned would be gone too",
      }),
      h(Switch, {
        id: "wb-del-excl-" + kind,
        label: "Add import exclusion",
        checked: exclude,
        onChange: setExclude,
        help: "Stops lists from adding it back",
      }),
      error ? h("div", { className: "wb-error" }, error) : null,
      h(
        "div",
        { className: "wb-actions" },
        h(
          Button,
          { variant: "danger", size: "sm", disabled: busy, onClick: remove },
          busy ? h(Spinner, { animation: "border", size: "sm" }) : "Remove from Whisparr"
        ),
        h(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: onCancel }, "Cancel")
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Years (per-year monitoring, like the bookmarks on Whisparr's studio/performer pages)
  // ---------------------------------------------------------------------------

  // Parses the "Year preset" setting into a test function.
  // Accepts: empty or "all", "2020", "2018-2022", "2020+" or "2020-", "-2015",
  // "last 5" (this year and the 4 before it), and comma/space separated mixes.
  function parseYearPreset(text) {
    const raw = String(text || "").trim().toLowerCase();
    if (!raw || raw === "all" || raw === "*") return { label: "all years", test: () => true };
    if (raw === "none" || raw === "off") return { label: "none (years are left alone)", none: true, test: () => false };

    const thisYear = new Date().getFullYear();
    const ranges = [];
    const parts = raw.replace(/last\s+(\d+)/g, "last:$1").split(/[\s,;]+/).filter(Boolean);
    for (const part of parts) {
      let m;
      if ((m = part.match(/^last:(\d+)$/))) {
        const n = Number(m[1]);
        if (!n) throw new Error('"last 0" matches no years');
        ranges.push([thisYear - n + 1, Infinity]);
      } else if ((m = part.match(/^(\d{4})$/))) {
        ranges.push([Number(m[1]), Number(m[1])]);
      } else if ((m = part.match(/^(\d{4})-(\d{4})$/))) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        ranges.push([Math.min(a, b), Math.max(a, b)]);
      } else if ((m = part.match(/^(\d{4})(\+|-)$/))) {
        ranges.push([Number(m[1]), Infinity]);
      } else if ((m = part.match(/^-(\d{4})$/))) {
        ranges.push([-Infinity, Number(m[1])]);
      } else {
        throw new Error('Year preset "' + text + '" is not understood at "' + part + '"');
      }
    }
    return {
      label: text.trim(),
      test: (year) => ranges.some(([a, b]) => year >= a && year <= b),
    };
  }

  function groupWorksByYear(works) {
    const byYear = new Map();
    for (const w of works || []) {
      if (!w || !w.year) continue; // Whisparr leaves undated works out of its year list too
      if (!byYear.has(w.year)) byYear.set(w.year, []);
      byYear.get(w.year).push(w);
    }
    return Array.from(byYear.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, list]) => ({
        year,
        works: list,
        total: list.length,
        monitored: list.filter((w) => w.monitored).length,
        onDisk: list.filter((w) => w.hasFile).length,
        size: list.reduce((n, w) => n + (w.sizeOnDisk || 0), 0),
      }));
  }

  function setMonitored(settings, ids, monitored) {
    if (!ids.length) return Promise.resolve();
    return whisparr(settings, "PATCH", "/movie/bulk/monitor?monitored=" + monitored, ids);
  }

  // Works the preset would change: [toMonitor, toUnmonitor], each a list of {year, ids}.
  function planPreset(years, preset, unmonitorOthers) {
    const on = [];
    const off = [];
    if (preset.none) return [on, off];
    for (const y of years) {
      if (preset.test(y.year)) {
        const ids = y.works.filter((w) => !w.monitored).map((w) => w.id);
        if (ids.length) on.push({ year: y.year, ids });
      } else if (unmonitorOthers) {
        const ids = y.works.filter((w) => w.monitored).map((w) => w.id);
        if (ids.length) off.push({ year: y.year, ids });
      }
    }
    return [on, off];
  }

  function describeYears(list) {
    const years = list.map((x) => x.year).sort((a, b) => a - b);
    // Collapse runs: 2018, 2019, 2020 -> 2018-2020
    const out = [];
    let start = null;
    let prev = null;
    for (const y of years.concat([null])) {
      if (start !== null && y === prev + 1) {
        prev = y;
        continue;
      }
      if (start !== null) out.push(start === prev ? String(start) : start + "-" + prev);
      start = y;
      prev = y;
    }
    return out.join(", ");
  }

  // Works out what applying the preset would change. years: from groupWorksByYear.
  function buildPresetPlan(settings, item, years, meta) {
    let preset = null;
    try {
      preset = parseYearPreset(settings.yearPreset);
    } catch (err) {
      return { error: err.message };
    }
    const [on, off] = planPreset(years, preset, settings.yearPresetUnmonitorOthers);
    const flagChanges = settings.flagPreset
      ? watchFlagsFor(meta, item).filter((f) => !!item[f.key] !== settings.flagPreset[f.key]).map((f) => ({
          key: f.key,
          label: f.label,
          to: settings.flagPreset[f.key],
        }))
      : [];
    const count = (list) => list.reduce((n, x) => n + x.ids.length, 0);
    const lines = [];
    for (const c of flagChanges) lines.push("Turn " + (c.to ? "on" : "off") + " " + c.label + ".");
    if (on.length) lines.push("Monitor " + count(on) + " works in " + describeYears(on) + ".");
    if (off.length) lines.push("Unmonitor " + count(off) + " works in " + describeYears(off) + ".");
    return { preset, on, off, flagChanges, lines };
  }

  // Applies a plan from buildPresetPlan. Returns warnings (things that were skipped).
  async function executePresetPlan(settings, kind, item, plan) {
    const k = KINDS[kind];
    const warnings = [];
    const ids = (list) => [].concat.apply([], list.map((x) => x.ids));
    if (plan.flagChanges.length) {
      const changes = {};
      for (const c of plan.flagChanges) changes[c.key] = c.to;
      try {
        await whisparr(settings, "PUT", k.resource + "/" + item.id, Object.assign({}, item, changes));
      } catch (err) {
        // "Monitor movies" needs a TMDB/TPDB link on the stash-box; apply the rest without it.
        if (!(changes.moviesMonitored && err.status === 400 && /movie|tmdb|tpdb/i.test(err.message))) throw err;
        delete changes.moviesMonitored;
        await whisparr(settings, "PUT", k.resource + "/" + item.id, Object.assign({}, item, changes));
        warnings.push("Monitor movies was not turned on: " + err.message);
      }
    }
    await setMonitored(settings, ids(plan.on), true);
    await setMonitored(settings, ids(plan.off), false);
    return warnings;
  }

  // One-click apply, used by the "Apply preset" button in the panel header.
  async function quickApplyPreset(settings, kind, item, meta) {
    const works = await whisparr(settings, "GET", KINDS[kind].worksPath(item));
    const plan = buildPresetPlan(settings, item, groupWorksByYear(works), meta);
    if (plan.error) throw new Error(plan.error + ". Fix it in the plugin's preset settings.");
    if (!plan.lines.length) return { changed: false, lines: [], warnings: [] };
    const warnings = await executePresetPlan(settings, kind, item, plan);
    return { changed: true, lines: plan.lines, warnings };
  }

  function YearsView({ kind, settings, item, meta, showPreset, onChanged, onClose }) {
    const k = KINDS[kind];
    const Toast = PluginApi.hooks.useToast ? PluginApi.hooks.useToast() : null;
    const [years, setYears] = useState(null);
    const [error, setError] = useState(null);
    const [busyYear, setBusyYear] = useState(null);
    const [applying, setApplying] = useState(false);
    const [loadKey, setLoadKey] = useState(0);
    const [presetOpen, setPresetOpen] = useState(!!showPreset);

    useEffect(() => {
      let cancelled = false;
      setError(null);
      whisparr(settings, "GET", k.worksPath(item)).then(
        (works) => !cancelled && setYears(groupWorksByYear(works)),
        (err) => !cancelled && setError(err.message)
      );
      return () => {
        cancelled = true;
      };
    }, [loadKey]);

    async function toggleYear(y, monitored) {
      setBusyYear(y.year);
      try {
        await setMonitored(settings, y.works.map((w) => w.id), monitored);
        setLoadKey((n) => n + 1);
        onChanged();
      } catch (err) {
        if (Toast) Toast.error(err);
        else alert(err.message);
      } finally {
        setBusyYear(null);
      }
    }

    async function applyPreset(plan) {
      setApplying(true);
      try {
        const warnings = await executePresetPlan(settings, kind, item, plan);
        for (const w of warnings) if (Toast) Toast.error(new Error(w));
        if (Toast) Toast.success("Preset applied");
        setPresetOpen(false);
        setLoadKey((n) => n + 1);
        onChanged();
      } catch (err) {
        if (Toast) Toast.error(err);
        else alert(err.message);
      } finally {
        setApplying(false);
      }
    }

    if (error) {
      return h(
        Fragment,
        null,
        h("div", { className: "wb-error" }, error),
        h(
          "div",
          { className: "wb-actions" },
          h(Button, { size: "sm", variant: "secondary", onClick: () => setLoadKey((n) => n + 1) }, "Retry"),
          h(Button, { size: "sm", variant: "secondary", onClick: onClose }, "Back")
        )
      );
    }
    if (!years) {
      return h("div", { className: "wb-loading" }, h(Spinner, { animation: "border", size: "sm" }), " Loading works from Whisparr…");
    }

    // ---- preset confirmation
    let presetBox = null;
    if (presetOpen) {
      const plan = buildPresetPlan(settings, item, years, meta);
      if (plan.error) {
        presetBox = h("div", { className: "wb-error" }, plan.error + ". Fix it in the plugin's preset settings.");
      } else {
        const { preset, lines } = plan;
        const flagSummary = settings.flagPreset
          ? watchFlagsFor(meta, item).map((f) => f.label + " " + (settings.flagPreset[f.key] ? "on" : "off")).join(" · ")
          : null;
        presetBox = h(
          "div",
          { className: "wb-preset" },
          h(
            "div",
            { className: "wb-preset-title" },
            "Preset — ",
            flagSummary
              ? h("strong", null, flagSummary)
              : h("span", { className: "text-muted" }, "watch settings not set up, so they are left alone"),
            h("br"),
            "Years: ",
            h("strong", null, preset.label),
            settings.yearPresetUnmonitorOthers && !preset.none ? " (other years are unmonitored)" : null
          ),
          lines.length
            ? h("ul", { className: "wb-preset-list" }, lines.map((l, i) => h("li", { key: i }, l)))
            : h("div", { className: "text-muted" }, "Nothing to change. This " + k.label + " already matches the preset."),
          h(
            "div",
            { className: "wb-actions" },
            lines.length
              ? h(
                  Button,
                  { variant: "primary", size: "sm", disabled: applying, onClick: () => applyPreset(plan) },
                  applying ? h(Spinner, { animation: "border", size: "sm" }) : "Apply"
                )
              : null,
            h(Button, { variant: "secondary", size: "sm", disabled: applying, onClick: () => setPresetOpen(false) }, lines.length ? "Cancel" : "OK")
          )
        );
      }
    }

    const rows = years.length
      ? years.map((y) =>
          h(
            "div",
            { key: y.year, className: "wb-year" },
            h("span", { className: "wb-year-name" }, y.year),
            h(
              "span",
              {
                className: "wb-year-count " + (y.monitored === y.total ? "wb-full" : y.monitored ? "wb-partial" : ""),
                title: "Monitored / total works",
              },
              y.monitored + " / " + y.total + " monitored"
            ),
            h("span", { className: "wb-year-disk", title: "Works on disk" }, y.onDisk + " on disk" + (y.size ? " · " + formatBytes(y.size) : "")),
            busyYear === y.year
              ? h(Spinner, { animation: "border", size: "sm" })
              : h(Form.Check, {
                  type: "switch",
                  id: "wb-year-" + kind + "-" + y.year,
                  label: h("span", { className: "sr-only" }, "Monitor " + y.year),
                  checked: y.monitored === y.total,
                  disabled: busyYear !== null || applying,
                  onChange: (e) => toggleYear(y, e.target.checked),
                })
          )
        )
      : h("div", { className: "text-muted" }, "Whisparr has no dated works for this " + k.label + " yet.");

    return h(
      Fragment,
      null,
      presetBox,
      h(
        "div",
        { className: "wb-actions wb-years-head" },
        h("span", { className: "wb-grow text-muted" }, "Switching a year on monitors every work from that year."),
        presetOpen || !settings.presetEnabled
          ? null
          : h(Button, { variant: "primary", size: "sm", disabled: applying, onClick: () => setPresetOpen(true) }, "Apply preset"),
        h(Button, { variant: "secondary", size: "sm", onClick: onClose }, "Back")
      ),
      h("div", { className: "wb-years" }, rows)
    );
  }

  // "Delete scene" on the scene tab: deletes the scene in Stash and handles it in
  // Whisparr in one go.
  const useHistorySafe =
    (PluginApi.libraries.ReactRouterDOM && PluginApi.libraries.ReactRouterDOM.useHistory) || (() => null);

  function DeleteSceneForm({ settings, entity, onCancel }) {
    const Toast = PluginApi.hooks.useToast ? PluginApi.hooks.useToast() : null;
    const history = useHistorySafe();
    const [whisparrAction, setWhisparrAction] = useState(settings.onSceneDelete !== "none" ? settings.onSceneDelete : "exclude");
    const [deleteFile, setDeleteFile] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);

    async function run() {
      setBusy(true);
      setError(null);
      try {
        // Whisparr first: once the scene is gone from Stash its IDs can't be read any more.
        await applySceneWhisparrAction(settings, entity, whisparrAction);
        await stashGql("mutation ($input: ScenesDestroyInput!) { scenesDestroy(input: $input) }", {
          input: { ids: [entity.id], delete_file: deleteFile, delete_generated: true },
        });
        if (Toast) Toast.success("Scene deleted" + (whisparrAction === "exclude" ? " and excluded in Whisparr" : whisparrAction === "unmonitor" ? " and unmonitored in Whisparr" : ""));
        if (history) history.push("/scenes");
      } catch (err) {
        setError(err.message);
        setBusy(false);
      }
    }

    return h(
      "div",
      { className: "wb-form" },
      h("div", { className: "wb-warning" }, "Deletes this scene from Stash and handles it in Whisparr. This can't be undone."),
      h(Select, {
        label: "In Whisparr",
        value: whisparrAction,
        options: [
          { value: "exclude", label: "Remove it and add an import exclusion (never re-added)" },
          { value: "unmonitor", label: "Unmonitor it (stays listed, not searched for)" },
          { value: "none", label: "Leave it as it is" },
        ],
        onChange: setWhisparrAction,
      }),
      h(Switch, {
        id: "wb-delscene-file",
        label: "Delete the file from disk",
        checked: deleteFile,
        onChange: setDeleteFile,
        help: "Off = only the Stash entry is removed",
      }),
      error ? h("div", { className: "wb-error" }, error) : null,
      h(
        "div",
        { className: "wb-actions" },
        h(
          Button,
          { variant: "danger", size: "sm", disabled: busy, onClick: run },
          busy ? h(Spinner, { animation: "border", size: "sm" }) : "Delete scene"
        ),
        h(Button, { variant: "secondary", size: "sm", disabled: busy, onClick: onCancel }, "Cancel")
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Status view
  // ---------------------------------------------------------------------------

  function StatusView({ kind, item, meta }) {
    const k = KINDS[kind];
    const profile = meta.profiles.find((p) => p.id === item.qualityProfileId);
    const tagNames = (item.tags || [])
      .map((id) => (meta.tags.find((t) => t.id === id) || {}).label)
      .filter(Boolean);

    const rows = [
      h(
        Row,
        { key: "mon", label: "Monitoring" },
        h(Pill, { on: item.monitored }, item.monitored ? "Monitored" : "Unmonitored"),
        k.hasChildren ? h(Pill, { on: item.moviesMonitored }, "Movies") : null,
        k.hasChildren && javApplies(meta, item) ? h(Pill, { on: item.javMonitored }, "JAV") : null,
        k.hasChildren ? h(Pill, { on: item.whisparrMonitorNewItems }, "New items") : null,
        k.hasChildren ? h(Pill, { on: item.searchOnAdd }, "Search on add") : null
      ),
      h(Row, { key: "qp", label: "Quality profile" }, profile ? profile.name : "#" + item.qualityProfileId),
    ];

    if (k.hasChildren) {
      if (item.afterDate) rows.push(h(Row, { key: "after", label: "Released after" }, item.afterDate));
      rows.push(
        h(
          Row,
          { key: "count", label: "Scenes on disk" },
          (item.sceneCount || 0) + " / " + (item.totalSceneCount || 0)
        )
      );
      if (item.totalMovieCount) {
        rows.push(h(Row, { key: "movies", label: "Movies on disk" }, (item.movieCount || 0) + " / " + item.totalMovieCount));
      }
      rows.push(h(Row, { key: "size", label: "Size on disk" }, formatBytes(item.sizeOnDisk)));
      if (item.rootFolderPath) rows.push(h(Row, { key: "root", label: "Root folder" }, item.rootFolderPath));
    } else {
      const file = item.movieFile;
      rows.push(
        h(
          Row,
          { key: "file", label: "File" },
          item.hasFile && file
            ? (file.quality && file.quality.quality ? file.quality.quality.name + " · " : "") + formatBytes(file.size)
            : h(Pill, { on: false }, "Missing")
        )
      );
      if (item.releaseDate) rows.push(h(Row, { key: "date", label: "Release date" }, String(item.releaseDate).slice(0, 10)));
      if (item.path) rows.push(h(Row, { key: "path", label: "Path" }, item.path));
    }

    if (tagNames.length) rows.push(h(Row, { key: "tags", label: "Tags" }, tagNames.join(", ")));
    return h("div", { className: "wb-status" }, rows);
  }

  // ---------------------------------------------------------------------------
  // Main panel
  // ---------------------------------------------------------------------------

  function WhisparrPanel({ kind, entity, startOpen, stashId, idLabel, onReport }) {
    const k = KINDS[kind];
    const Toast = PluginApi.hooks.useToast ? PluginApi.hooks.useToast() : null;
    const [settings, setSettings] = useState(null);
    const [state, setState] = useState({ phase: "loading" });
    const [open, setOpen] = useState(!!startOpen || recall("open." + kind, false));
    const [mode, setMode] = useState("view");
    const [reloadKey, setReloadKey] = useState(0);
    const [busyCommand, setBusyCommand] = useState(null);
    const [presetBusy, setPresetBusy] = useState(false);
    const [importRun, setImportRun] = useState(null); // {busy} | {ok, message, time}
    const [lastImport, setLastImport] = useState(null);

    // What happened the last time this scene was imported in the background (tagger).
    useEffect(() => {
      if (kind !== "scene") return;
      let cancelled = false;
      fetch("/plugin/" + PLUGIN_ID + "/assets/state/imports.json", { cache: "no-store", credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((all) => !cancelled && all && setLastImport(all[String(entity.id)] || null))
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [kind, entity.id, reloadKey]);

    async function onImportNow() {
      setImportRun({ busy: true });
      try {
        const data = await stashGql(
          "mutation ($plugin_id: ID!, $args: Map) { runPluginOperation(plugin_id: $plugin_id, args: $args) }",
          { plugin_id: PLUGIN_ID, args: { mode: "importScene", sceneId: String(entity.id), wait: true } }
        );
        const out = data.runPluginOperation || { ok: false, message: "No answer from the plugin. Is Python available to Stash?" };
        setImportRun({ ok: !!out.ok, message: out.message, time: Date.now() / 1000 });
        if (out.ok) setReloadKey((n) => n + 1);
      } catch (err) {
        setImportRun({ ok: false, message: err.message, time: Date.now() / 1000 });
      }
    }

    const reload = useCallback(() => {
      setMode("view");
      setReloadKey((n) => n + 1);
    }, []);

    useEffect(() => {
      let cancelled = false;
      loadSettings().then(
        (s) => !cancelled && setSettings(s),
        (err) => !cancelled && setState({ phase: "error", message: "Could not read plugin settings: " + err.message })
      );
      return () => {
        cancelled = true;
      };
    }, []);

    useEffect(() => {
      if (!settings) return;
      if (settings.disabled[kind]) return;
      if (!settings.baseUrl || !settings.apiKey) {
        setState({ phase: "setup" });
        return;
      }
      if (!stashId) {
        setState({ phase: "noid" });
        return;
      }
      let cancelled = false;
      setState((s) => (s.phase === "ready" ? s : { phase: "loading" }));
      Promise.all([
        whisparr(settings, "GET", k.resource + "/" + encodeURIComponent(stashId)).catch((err) => {
          if (err.status === 404) return null;
          throw err;
        }),
        loadMeta(settings),
      ]).then(
        ([item, meta]) => !cancelled && setState({ phase: "ready", item: k.exists(item) ? item : null, meta }),
        (err) => !cancelled && setState({ phase: "error", message: err.message })
      );
      return () => {
        cancelled = true;
      };
    }, [settings, stashId, kind, reloadKey]);

    // Tell the wrapper what Whisparr reports for this ID (it keeps the watched tag in step).
    useEffect(() => {
      if (onReport) onReport(stashId, state.phase === "ready" ? { monitored: !!(state.item && state.item.monitored) } : null);
    }, [state, stashId]);

    if (settings && settings.disabled[kind]) return null;

    async function runCommand(label, command) {
      setBusyCommand(label);
      try {
        await whisparr(settings, "POST", "/command", command);
        if (Toast) Toast.success(label + " started in Whisparr");
      } catch (err) {
        if (Toast) Toast.error(err);
        else alert(err.message);
      } finally {
        setBusyCommand(null);
      }
    }

    async function onApplyPreset() {
      const item = state.item;
      if (settings.presetAskFirst) {
        remember("open." + kind, true);
        setOpen(true);
        setMode("preset");
        return;
      }
      setPresetBusy(true);
      try {
        const res = await quickApplyPreset(settings, kind, item, state.meta);
        for (const w of res.warnings) if (Toast) Toast.error(new Error(w));
        if (Toast) {
          Toast.success(
            res.changed
              ? "Preset applied: " + res.lines.join(" ").replace(/\.(?= )/g, ";")
              : "Nothing to change: this " + k.label + " already matches the preset"
          );
        }
        if (res.changed) setReloadKey((n) => n + 1);
      } catch (err) {
        if (Toast) Toast.error(err);
        else alert(err.message);
      } finally {
        setPresetBusy(false);
      }
    }

    function toggleOpen() {
      remember("open." + kind, !open);
      setOpen(!open);
    }

    // ---- header summary
    let summary;
    if (!settings || state.phase === "loading") summary = h(Spinner, { animation: "border", size: "sm" });
    else if (state.phase === "setup") summary = h(Pill, { on: false }, "Not set up");
    else if (state.phase === "noid") summary = h(Pill, { on: false }, "No " + STASH_BOXES[settings.box].label + " ID");
    else if (state.phase === "error") summary = h(Pill, { on: false }, "Error");
    else if (!state.item) summary = h(Pill, { on: false }, "Not in Whisparr");
    else
      summary = h(
        Fragment,
        null,
        h(Pill, { on: true }, "In Whisparr"),
        k.hasChildren
          ? (() => {
              const st = watchStatus(settings, state.meta, state.item);
              return h(
                "span",
                {
                  className: "wb-watch wb-watch-" + st.level,
                  title: st.title,
                  "aria-label":
                    "Watch settings " +
                    st.on +
                    " of " +
                    st.total +
                    " on, " +
                    { red: "not monitored", green: "all as wanted", yellow: "differs from the preset" }[st.level],
                },
                h("span", { className: "wb-dot", "aria-hidden": true }),
                st.on + "/" + st.total
              );
            })()
          : h(Pill, { on: state.item.monitored }, state.item.monitored ? "Monitored" : "Unmonitored"),
        kind === "scene" ? h(Pill, { on: !!state.item.hasFile }, state.item.hasFile ? "Downloaded" : "Missing") : null
      );

    // ---- body
    let body = null;
    if (open && settings) {
      if (state.phase === "setup") {
        body = h(
          "div",
          { className: "wb-warning" },
          "Set the Whisparr host and API key under Settings > Plugins > Whisparr Bridge."
        );
      } else if (state.phase === "noid") {
        body = h(
          "div",
          { className: "wb-warning" },
          "This " +
            k.label +
            " has no " +
            STASH_BOXES[settings.box].label +
            " Stash ID, so it can't be matched to Whisparr. Tag it with the " +
            STASH_BOXES[settings.box].label +
            " stash-box first" +
            (settings.box === "stashdb" ? " (or turn on \"Whisparr uses ThePornDB\" if that's your source)." : ".")
        );
      } else if (state.phase === "error") {
        body = h(
          Fragment,
          null,
          h("div", { className: "wb-error" }, state.message),
          h("div", { className: "wb-actions" }, h(Button, { size: "sm", variant: "secondary", onClick: reload }, "Retry"))
        );
      } else if (state.phase === "ready") {
        const { item, meta } = state;
        const source = meta.source && meta.source.sceneMetadataSource;
        const mismatch =
          source && String(source).toLowerCase() !== STASH_BOXES[settings.box].whisparrName
            ? h(
                "div",
                { className: "wb-warning" },
                "Whisparr's scene source is " +
                  (String(source).toLowerCase() === "tpdb" ? "ThePornDB" : "StashDB") +
                  " but the plugin is set to " +
                  STASH_BOXES[settings.box].label +
                  ". Fix \"Whisparr uses ThePornDB\" in the plugin settings."
              )
            : null;

        if (!item) {
          body = h(
            Fragment,
            null,
            mismatch,
            mode === "add"
              ? h(AddForm, { kind, settings, meta, stashId, onAdded: reload, onCancel: () => setMode("view") })
              : h(
                  "div",
                  { className: "wb-actions" },
                  h("span", { className: "text-muted wb-grow" }, "Whisparr doesn't have this " + k.label + " yet."),
                  kind === "scene" && entity.files && entity.files.length
                    ? h(
                        Button,
                        {
                          variant: "secondary",
                          size: "sm",
                          title: "Add the scene to Whisparr and import this file (move and rename)",
                          disabled: !!(importRun && importRun.busy),
                          onClick: onImportNow,
                        },
                        importRun && importRun.busy ? h(Spinner, { animation: "border", size: "sm" }) : "Import file into Whisparr"
                      )
                    : null,
                  h(Button, { variant: "primary", size: "sm", onClick: () => setMode("add") }, "Add to Whisparr")
                )
          );
        } else {
          const link = settings.publicUrl ? settings.publicUrl + k.whisparrPath(item) : null;
          body = h(
            Fragment,
            null,
            mismatch,
            mode === "edit"
              ? h(EditForm, { kind, settings, meta, item, onSaved: reload, onCancel: () => setMode("view") })
              : mode === "deleteScene"
              ? h(DeleteSceneForm, { settings, entity, onCancel: () => setMode("view") })
              : mode === "delete"
              ? h(DeleteForm, { kind, settings, item, onDeleted: reload, onCancel: () => setMode("view") })
              : mode === "years" || mode === "preset"
              ? h(YearsView, {
                  kind,
                  settings,
                  item,
                  meta,
                  showPreset: mode === "preset",
                  onChanged: () => setReloadKey((n) => n + 1),
                  onClose: () => setMode("view"),
                })
              : h(
                  Fragment,
                  null,
                  h(StatusView, { kind, item, meta }),
                  h(
                    "div",
                    { className: "wb-actions" },
                    h(Button, { variant: "primary", size: "sm", onClick: () => setMode("edit") }, "Edit"),
                    kind === "scene" && !item.hasFile && entity.files && entity.files.length
                      ? h(
                          Button,
                          {
                            variant: "secondary",
                            size: "sm",
                            title: "Import this Stash file into Whisparr for this scene (move and rename)",
                            disabled: !!(importRun && importRun.busy),
                          onClick: onImportNow,
                          },
                          importRun && importRun.busy ? h(Spinner, { animation: "border", size: "sm" }) : "Import file into Whisparr"
                        )
                      : null,
                    k.hasChildren
                      ? h(Button, { variant: "secondary", size: "sm", onClick: () => setMode("years") }, "Years")
                      : null,
                    h(
                      Button,
                      {
                        variant: "secondary",
                        size: "sm",
                        disabled: !!busyCommand,
                        onClick: () => runCommand("Search", k.searchCommand(item)),
                      },
                      busyCommand === "Search" ? h(Spinner, { animation: "border", size: "sm" }) : "Search"
                    ),
                    h(
                      Button,
                      {
                        variant: "secondary",
                        size: "sm",
                        disabled: !!busyCommand,
                        onClick: () => runCommand("Refresh", k.refreshCommand(item)).then(reload),
                      },
                      busyCommand === "Refresh" ? h(Spinner, { animation: "border", size: "sm" }) : "Refresh"
                    ),
                    link
                      ? h(
                          "a",
                          { className: "btn btn-secondary btn-sm", href: link, target: "_blank", rel: "noopener noreferrer" },
                          "Open in Whisparr"
                        )
                      : null,
                    h("span", { className: "wb-grow" }),
                    h(Button, { variant: "outline-danger", size: "sm", onClick: () => setMode("delete") }, "Remove"),
                    kind === "scene"
                      ? h(
                          Button,
                          {
                            variant: "danger",
                            size: "sm",
                            onClick: () => setMode("deleteScene"),
                            title: "Delete this scene in Stash and remove or unmonitor it in Whisparr",
                          },
                          "Delete scene…"
                        )
                      : null
                  )
                )
          );
        }
      }
    }

    if (body && kind === "scene") {
      const shown = importRun && !importRun.busy ? importRun : lastImport;
      if (importRun && importRun.busy) {
        body = h(
          Fragment,
          null,
          body,
          h("div", { className: "wb-loading wb-import-result" }, h(Spinner, { animation: "border", size: "sm" }), " Importing into Whisparr… this waits for Whisparr to move the file.")
        );
      } else if (shown) {
        const when = shown.time ? new Date(shown.time * 1000).toLocaleString() : "";
        body = h(
          Fragment,
          null,
          body,
          h(
            "div",
            { className: (shown.ok ? "wb-success" : "wb-error") + " wb-import-result" },
            h("strong", null, (shown === importRun ? "Import: " : "Last import attempt" + (when ? " (" + when + ")" : "") + ": ")),
            shown.message
          )
        );
      }
    }

    return h(
      "div",
      { className: "wb-panel wb-panel-" + kind },
      h(
        "div",
        { className: "wb-header" },
        h(
          "button",
          { type: "button", className: "wb-toggle", "aria-expanded": open, onClick: toggleOpen },
          h("span", { className: "wb-caret", "aria-hidden": true }, open ? "▾" : "▸"),
          h("span", { className: "wb-title" }, "Whisparr"),
          idLabel ? h("span", { className: "wb-idlabel", title: stashId }, idLabel) : null,
          h("span", { className: "wb-summary" }, summary)
        ),
        settings && settings.presetEnabled && k.hasChildren && state.phase === "ready" && state.item
          ? h(
              Button,
              {
                variant: "primary",
                size: "sm",
                className: "wb-preset-btn",
                disabled: presetBusy,
                title: settings.presetAskFirst
                  ? "Show what the preset would change, then apply it"
                  : "Apply the preset from the plugin settings now",
                onClick: onApplyPreset,
              },
              presetBusy ? h(Spinner, { animation: "border", size: "sm" }) : "Apply preset"
            )
          : null
      ),
      body ? h("div", { className: "wb-body" }, body) : null
    );
  }

  // One panel per Stash ID from Whisparr's stash-box. The item counts as watched
  // (and gets the tag) when any of its IDs is monitored in Whisparr.
  function WhisparrPanels({ kind, entity, startOpen }) {
    const [settings, setSettings] = useState(null);
    const [reports, setReports] = useState({});

    useEffect(() => {
      let cancelled = false;
      loadSettings().then(
        (s) => !cancelled && setSettings(s),
        () => !cancelled && setSettings({ failed: true })
      );
      return () => {
        cancelled = true;
      };
    }, []);

    const ids = useMemo(() => (settings && !settings.failed ? findStashIds(entity, settings.box) : []), [settings, entity]);
    const onReport = useCallback((id, report) => setReports((r) => Object.assign({}, r, { [id || ""]: report })), []);

    // Stash-box ID tags follow the item's stash IDs (no Whisparr involved).
    useEffect(() => {
      if (settings && !settings.failed) syncStashIdTags(settings, kind, entity);
    }, [settings, entity, kind]);

    useEffect(() => {
      if (!settings || settings.failed || !ids.length) return;
      const all = ids.map((id) => reports[id]);
      if (all.some((r) => !r)) return; // wait until every ID has answered
      syncWatchedTag(settings, kind, entity, all.some((r) => r.monitored));
    }, [settings, ids, reports, entity, kind]);

    if (!settings) return null;
    if (!settings.failed && settings.disabled[kind]) return null;
    if (ids.length <= 1) {
      return h(WhisparrPanel, { kind, entity, startOpen, stashId: ids[0] || null, onReport });
    }
    return h(
      Fragment,
      null,
      ids.map((id, n) =>
        h(WhisparrPanel, {
          key: id,
          kind,
          entity,
          startOpen,
          stashId: id,
          idLabel: "ID " + (n + 1) + " of " + ids.length + " · " + id.slice(0, 8),
          onReport,
        })
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Deleting a scene in Stash
  // ---------------------------------------------------------------------------

  // Called after the scene is deleted from its Stash page. Depending on the
  // setting, unmonitors it in Whisparr, or removes it there and adds an import
  // exclusion so a studio/performer refresh never adds it back. Files are left
  // alone (Stash already handled them).
  // Unmonitors, or removes-and-excludes, every Whisparr scene matching the Stash
  // scene's IDs. Files are left alone. Returns the titles it changed; throws on failure.
  async function applySceneWhisparrAction(settings, scene, action) {
    const changed = [];
    if (action === "none" || !settings.baseUrl || !settings.apiKey) return changed;
    for (const id of findStashIds(scene, settings.box)) {
      const movie = await whisparr(settings, "GET", "/movie/" + encodeURIComponent(id)).catch((err) => {
        if (err.status === 404) return null;
        throw err;
      });
      if (!movie || !movie.id) continue;
      if (action === "unmonitor") {
        if (movie.monitored) await whisparr(settings, "PATCH", "/movie/" + movie.id, { monitored: false });
      } else {
        await whisparr(settings, "DELETE", "/movie/" + movie.id + "?deleteFiles=false&addImportExclusion=true");
      }
      changed.push(movie.title);
    }
    return changed;
  }

  // Called after the scene is deleted with the Delete button on its Stash page.
  async function handleSceneDeleted(scene) {
    let settings;
    try {
      settings = await loadSettings();
    } catch (e) {
      return;
    }
    try {
      const changed = await applySceneWhisparrAction(settings, scene, settings.onSceneDelete);
      if (changed.length) console.info("[WhisparrBridge] " + settings.onSceneDelete + " in Whisparr after delete:", changed);
    } catch (err) {
      console.error("[WhisparrBridge] could not update Whisparr for the deleted scene", err);
    }
  }

  // Stash's scene page calls props.onDelete once its delete dialog has deleted the scene.
  PluginApi.patch.before("ScenePage", function () {
    const args = Array.prototype.slice.call(arguments);
    const props = args[0];
    if (!props || !props.scene || typeof props.onDelete !== "function" || props.onDelete.__whisparrBridge) return args;
    const original = props.onDelete;
    const scene = props.scene;
    const wrapped = function () {
      handleSceneDeleted(scene);
      return original.apply(this, arguments);
    };
    wrapped.__whisparrBridge = true;
    args[0] = Object.assign({}, props, { onDelete: wrapped });
    return args;
  });

  // ---------------------------------------------------------------------------
  // Card badges: the watch counter and light on performer and studio cards
  // ---------------------------------------------------------------------------
  //
  // Kept light: every card on screen is collected and Whisparr is asked about all
  // of them in one request (per kind), with a short time limit. Answers are kept
  // for a couple of minutes, and if Whisparr can't be reached the cards stop asking
  // for a while, so a down Whisparr never slows Stash's lists.

  const CARD_TTL = 2 * 60 * 1000;
  const CARD_OFFLINE_PAUSE = 3 * 60 * 1000;
  const CARD_TIMEOUT = 5;
  const cardCache = { performer: new Map(), studio: new Map() }; // stash id -> {item, at}
  const cardPending = { performer: new Set(), studio: new Set() };
  const cardListeners = new Set();
  let cardOfflineUntil = 0;
  let cardTimer = null;

  function cardFresh(kind, id) {
    const hit = cardCache[kind].get(id.toLowerCase());
    return hit && Date.now() - hit.at < CARD_TTL ? hit : null;
  }

  function requestCardStatus(kind, ids) {
    let added = false;
    for (const id of ids) {
      if (!cardFresh(kind, id)) {
        cardPending[kind].add(id.toLowerCase());
        added = true;
      }
    }
    if (added && !cardTimer) cardTimer = setTimeout(flushCardStatus, 60); // gather the whole page first
  }

  async function flushCardStatus() {
    cardTimer = null;
    if (Date.now() < cardOfflineUntil) {
      cardPending.performer.clear();
      cardPending.studio.clear();
      return;
    }
    let settings;
    let meta = null;
    try {
      settings = await loadSettings();
      meta = await loadMeta(settings).catch(() => null);
    } catch (e) {
      return;
    }
    for (const kind of ["performer", "studio"]) {
      const ids = Array.from(cardPending[kind]);
      cardPending[kind].clear();
      if (!ids.length) continue;
      try {
        const items = await whisparr(settings, "POST", KINDS[kind].resource + "/list", ids, { timeout: CARD_TIMEOUT });
        const byId = new Map((items || []).map((it) => [String(it.foreignId || "").toLowerCase(), it]));
        const now = Date.now();
        for (const id of ids) cardCache[kind].set(id, { item: byId.get(id) || null, meta, at: now });
      } catch (err) {
        cardOfflineUntil = Date.now() + CARD_OFFLINE_PAUSE;
        console.info("[WhisparrBridge] card badges paused for 3 minutes: " + err.message);
        break;
      }
    }
    cardListeners.forEach((fn) => fn());
  }

  // placement: "counters" (next to the scene/tag counters) or "details" (the age line).
  // Only the one chosen in the settings shows.
  function CardBadge({ kind, entity, placement, standalone }) {
    const [settings, setSettings] = useState(null);
    const [, setTick] = useState(0);
    useEffect(() => {
      let cancelled = false;
      loadSettings().then((s) => !cancelled && setSettings(s), () => {});
      const fn = () => setTick((n) => n + 1);
      cardListeners.add(fn);
      return () => {
        cancelled = true;
        cardListeners.delete(fn);
      };
    }, []);
    const ids =
      settings && settings.cardBadges[kind] && settings.cardBadgePosition === placement && settings.baseUrl && settings.apiKey
        ? findStashIds(entity, settings.box)
        : [];
    const key = ids.join(",");
    useEffect(() => {
      if (ids.length) requestCardStatus(kind, ids);
    }, [key, kind]);
    if (!ids.length) return null;

    // With several IDs, show the one Whisparr monitors (else any it has).
    const hits = ids.map((id) => cardFresh(kind, id)).filter((x) => x && x.item && KINDS[kind].exists(x.item));
    const hit = hits.find((x) => x.item.monitored) || hits[0];
    if (!hit) return null; // not in Whisparr, not loaded yet, or Whisparr unreachable
    const st = watchStatus(settings, hit.meta, hit.item);
    const badge = h(
      "span",
      {
        className: "wb-watch wb-watch-" + st.level + " wb-card-badge",
        title: "Whisparr\n" + st.title,
        "aria-label":
          "Whisparr: " + st.on + " of " + st.total + " watch settings on, " +
          { red: "not monitored", green: "all as wanted", yellow: "differs from the preset" }[st.level],
      },
      h("span", { className: "wb-dot", "aria-hidden": true }),
      st.on + "/" + st.total
    );
    // A card with nothing to count has no counters row: bring a divider and a row of its own.
    return standalone ? h(Fragment, null, h("hr"), h("div", { className: "wb-card-counters wb-card-counters-solo" }, badge)) : badge;
  }

  // The badge sits at the right end of the card's first details line (the age line
  // on performer cards), level with the card's text rather than over the picture.
  function cardDetailsRow(details, kind, entity) {
    return h(
      "div",
      { className: "wb-card-details" },
      h("div", { className: "wb-card-details-main" }, details),
      h(CardBadge, { kind, entity, placement: "details" })
    );
  }

  // Or at the right end of the counters row (scenes, groups, tags ...). Stash leaves
  // that row out when there's nothing to count; then the badge brings its own.
  function cardCountersRow(popovers, kind, entity) {
    if (!popovers) return h(CardBadge, { kind, entity, placement: "counters", standalone: true });
    const badge = h(CardBadge, { key: "wb-card", kind, entity, placement: "counters" });
    // Stash renders <><hr/><ButtonGroup className="card-popovers">counters</ButtonGroup></>:
    // add the badge as one more item in that group, so it flows and wraps with the counters.
    if (React.isValidElement(popovers) && popovers.type === Fragment) {
      let added = false;
      const children = React.Children.map(popovers.props.children, (child) => {
        if (!added && React.isValidElement(child) && /(^|\s)card-popovers(\s|$)/.test(child.props.className || "")) {
          added = true;
          return React.cloneElement(child, null, React.Children.toArray(child.props.children).concat(badge));
        }
        return child;
      });
      if (added) return h(Fragment, null, children);
    }
    // Anything else: the counters with the badge in a column beside them.
    return h("div", { className: "wb-card-counters" }, popovers, h(CardBadge, { kind, entity, placement: "counters" }));
  }

  afterPatch("PerformerCard.Details", function (props, result) {
    if (!props || !props.performer) return result;
    return cardDetailsRow(result, "performer", props.performer);
  });

  afterPatch("PerformerCard.Popovers", function (props, result) {
    if (!props || !props.performer) return result;
    return cardCountersRow(result, "performer", props.performer);
  });

  // StudioCard has no slots of its own: change the details and counters of the card it returns.
  afterPatch("StudioCard", function (props, result) {
    if (!props || !props.studio || !React.isValidElement(result)) return result;
    return React.cloneElement(result, {
      details: cardDetailsRow(result.props.details, "studio", props.studio),
      popovers: cardCountersRow(result.props.popovers, "studio", props.studio),
    });
  });

  // ---------------------------------------------------------------------------
  // Settings page (replaces Stash's list of fields for this plugin)
  // ---------------------------------------------------------------------------
  //
  // Values are stored exactly where Stash's own settings UI keeps them (the
  // plugin's config, via configurePlugin), so the settings in the .yml file and
  // this page always agree.

  async function loadRawSettings() {
    const data = await stashGql("query ($ids: [ID!]) { configuration { plugins(include: $ids) } }", { ids: [PLUGIN_ID] });
    return (data.configuration.plugins || {})[PLUGIN_ID] || {};
  }

  async function saveRawSettings(raw) {
    await stashGql("mutation ($id: ID!, $input: Map!) { configurePlugin(plugin_id: $id, input: $input) }", {
      id: PLUGIN_ID,
      input: raw,
    });
    settingsPromise = null;
  }

  // Plain-language help behind the "?" next to each settings row. Strings are
  // paragraphs; arrays are bullet lists. **bold** and `code` work.
  const HELP = {
    Version: [
      "Shows which version of Whisparr Bridge you have installed.",
      "**What's new** lists what changed in each version, newest first. Stash's Available Plugins section tells you when there's an update.",
    ],
    "Whisparr connection": [
      "Tells the plugin where your Whisparr v5 server is, so it can show and change things in it.",
      [
        "**Host**: the address of Whisparr **as the Stash server sees it**, e.g. `192.168.1.20`, or a Docker name like `whisparr`.",
        "**Port**: usually `6969`. Leave it empty for the default.",
        "**API key**: found in Whisparr under Settings › General › Security.",
        "**Scene metadata source**: pick the same one Whisparr uses (StashDB or ThePornDB). Items are matched by their Stash ID from that site, never by name.",
        "**Link URL**: only needed if your browser reaches Whisparr at a different address, for the **Open in Whisparr** links.",
      ],
      "Press **Test connection** to check it before saving.",
    ],
    "Card badges": [
      "Shows the same watch counter and light as the Whisparr panel (e.g. 3/4 with a green light) on performer and studio cards in Stash's lists, so you can see at a glance what Whisparr follows.",
      [
        "**Green**: matches your preset (or, without a preset, everything is on).",
        "**Yellow**: monitored, but something differs. Hover the badge to see what.",
        "**Red**: in Whisparr but not monitored.",
        "No badge: Whisparr doesn't have it, or the item has no Stash ID from Whisparr's stash-box.",
      ],
      "**Position**: **Next to the title** (default) puts it at the right end of the line under the name: the age on performer cards, the parent studio on studio cards. Cards without an age still get it there. **By the counters** puts it in the row with the scene, movie and tag counters; the counters are tightened a little to keep it on the same row.",
      "It's light on purpose: all the cards on screen are checked in **one** request, answers are reused for 2 minutes, and if Whisparr is slow or offline the badges simply don't show and the plugin stops asking for 3 minutes. Stash itself is never held up.",
    ],
    "Show on": [
      "Choose which Stash pages get the Whisparr panel: performer pages, studio pages, and a Whisparr tab on scene pages.",
      "Switching a page type off only hides the panel there. Tags and imports keep working.",
    ],
    Preset: [
      "A preset is your usual way of following a performer or studio in Whisparr, saved once so you can apply it with one click.",
      [
        "**Watch settings**: Monitor scenes, Monitor movies, Monitor JAV (only where Whisparr offers it), Monitor new items and Search on add.",
        "**Years**: which release years to monitor, e.g. `all`, `2020+`, `2018-2022` or `last 5`.",
        "**Ask before applying**: shows what will change first, instead of applying straight away.",
      ],
      "With the preset on, performer and studio panels get an **Apply preset** button in their header. The coloured light next to the counter shows at a glance whether an item matches your preset: green matches, yellow differs, red isn't monitored.",
    ],
    Tags: [
      "Tags the plugin keeps up to date for you, so you can filter on them in Stash (for example in an advanced filter, to find or exclude things).",
      [
        "**Whisparr Watched**: on performers, studios and scenes that are monitored in Whisparr.",
        "**Stash-box IDs**: one tag per stash-box an item has an ID from, e.g. `StashID:StashDB`. Works for any stash-box and doesn't need Whisparr.",
      ],
      "Tags are added and removed automatically: when you open a page, and right after the tagger or an edit changes an item's Stash IDs. Press **Sync library now** once to fill them in across your whole library; it runs in Stash's task queue.",
      "The tags are created with Auto Tag switched off, so Stash's Auto Tag never applies them by itself.",
    ],
    "Import tagged scenes": [
      "Lets the scene tagger feed Whisparr. When you tag a scene whose file is in one of your import folders and Whisparr doesn't have that file yet, the plugin:",
      [
        "adds the scene to Whisparr (and monitors it, if set),",
        "imports the file the same way Whisparr's own Manual Import would: moved and renamed, and cleared from Activity › Queue,",
        "then rescans the new folder in Stash, so your scene points at the file's new location.",
      ],
      "**Import only from these folders** decides which files may be moved at all: list Whisparr's download folder (as Stash sees it). Files anywhere else, and files already in Whisparr's root folder, are never touched, even if you tag them. With no folders listed, nothing is imported.",
      "Whisparr's own rules still apply: a file that isn't an upgrade (lower quality or custom format score) is refused, and nothing is moved.",
      "**Path mappings** are only needed if Stash and Whisparr see the same folders under different paths (e.g. different Docker mounts): one line per folder, Stash path first, e.g. `/H/whisparr => /synology/whisparr`.",
      "The result shows in the scene's Whisparr tab under **Last import attempt**. You can also start it by hand there with **Import file into Whisparr**.",
    ],
    "Deleted scenes": [
      "Decides what happens in Whisparr when you delete a scene with the **Delete** button on that scene's page in Stash.",
      [
        "**Do nothing**: Whisparr isn't touched.",
        "**Unmonitor it**: it stays in Whisparr but won't be searched for or downloaded again.",
        "**Remove it and exclude it**: removed from Whisparr and put on its exclusion list, so following the studio or performer never brings it back.",
      ],
      "Deletes from the duplicate checker or bulk deletes from lists are not affected. The scene's Whisparr tab also has **Delete scene…** to do both at once.",
    ],
  };

  let helpSeq = 0;

  function HelpButton({ title }) {
    const content = HELP[title];
    const [id] = useState(() => "wb-help-" + ++helpSeq);
    if (!content) return null;
    const { OverlayTrigger, Popover } = Bootstrap;
    const body = content.map((block, i) =>
      Array.isArray(block)
        ? h("ul", { key: i }, block.map((li, j) => h("li", { key: j }, renderInline(li, id + "-" + i + "-" + j))))
        : h("p", { key: i }, renderInline(block, id + "-" + i))
    );
    const popover = h(
      Popover,
      { id, className: "wb-help-popover" },
      // Title inside the body: the body always gets a readable text colour.
      h(Popover.Content, null, h("div", { className: "wb-help-title" }, title), body)
    );
    return h(
      OverlayTrigger,
      { trigger: "click", placement: "auto", rootClose: true, overlay: popover },
      h("button", { type: "button", className: "wb-help-btn", "aria-label": "What is " + title + "?" }, "?")
    );
  }

  function SettingRow({ title, value, description, icon, children }) {
    const text = h(
      "div",
      null,
      h("h3", null, title, h(HelpButton, { title })),
      value ? h("div", { className: "value wb-setting-value" }, value) : null,
      description ? h("div", { className: "sub-heading" }, description) : null
    );
    return h(
      "div",
      { className: "setting wb-setting" },
      icon ? h("div", { className: "wb-setting-with-icon" }, icon, text) : text,
      h("div", { className: "wb-setting-controls" }, children)
    );
  }

  function TextField({ id, label, value, onChange, type, placeholder, help }) {
    return h(
      Form.Group,
      { controlId: id },
      h(Form.Label, null, label),
      h(Form.Control, {
        type: type || "text",
        value: value == null ? "" : value,
        placeholder,
        onChange: (e) => onChange(e.target.value),
      }),
      help ? h(Form.Text, { className: "text-muted" }, help) : null
    );
  }

  function SettingsModal({ title, show, onHide, onSave, saving, children, extraButtons }) {
    const { Modal } = Bootstrap;
    return h(
      Modal,
      { show, onHide, size: "lg", className: "wb-modal" },
      h(Modal.Header, { closeButton: true }, h(Modal.Title, null, title)),
      h(Modal.Body, null, children),
      h(
        Modal.Footer,
        null,
        extraButtons,
        h("span", { className: "wb-grow" }),
        h(Button, { variant: "secondary", onClick: onHide, disabled: saving }, "Cancel"),
        h(Button, { variant: "primary", onClick: onSave, disabled: saving }, saving ? h(Spinner, { animation: "border", size: "sm" }) : "Save")
      )
    );
  }

  function ConnectionModal({ raw, show, onHide, onSave }) {
    const [form, setForm] = useState(raw);
    const [showKey, setShowKey] = useState(false);
    const [test, setTest] = useState(null);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
      if (show) {
        setForm(raw);
        setTest(null);
      }
    }, [show]);
    const set = (patch) => setForm((f) => Object.assign({}, f, patch));

    async function runTest() {
      const s = normaliseSettings(form);
      if (!s.baseUrl || !s.apiKey) {
        setTest({ ok: false, message: "Fill in the host and API key first." });
        return;
      }
      setTest({ busy: true });
      try {
        const status = await whisparr(s, "GET", "/system/status");
        const source = await whisparr(s, "GET", "/config/metadatasource").catch(() => null);
        const scene = source && String(source.sceneMetadataSource || "").toLowerCase();
        const sourceName = scene === "tpdb" ? "ThePornDB" : scene ? "StashDB" : null;
        const mismatch = scene && scene !== STASH_BOXES[s.box].whisparrName;
        setTest({
          ok: !mismatch,
          message:
            "Connected to " +
            (status.instanceName || status.appName || "Whisparr") +
            " " +
            (status.version || "") +
            " at " +
            s.baseUrl +
            "." +
            (sourceName ? " Its scene source is " + sourceName + "." : "") +
            (mismatch ? " Set the stash-box below to " + sourceName + " to match." : ""),
        });
      } catch (err) {
        setTest({ ok: false, message: err.message });
      }
    }

    async function save() {
      setSaving(true);
      try {
        await onSave({
          whisparrHost: String(form.whisparrHost || "").trim(),
          whisparrPort: Number(form.whisparrPort) || 0,
          whisparrUrlBase: String(form.whisparrUrlBase || "").trim(),
          whisparrApiKey: String(form.whisparrApiKey || "").trim(),
          useTpdb: !!form.useTpdb,
          whisparrPublicUrl: String(form.whisparrPublicUrl || "").trim(),
        });
        onHide();
      } finally {
        setSaving(false);
      }
    }

    return h(
      SettingsModal,
      {
        title: "Whisparr connection",
        show,
        onHide,
        onSave: save,
        saving,
        extraButtons: h(
          Button,
          { variant: "secondary", onClick: runTest, disabled: test && test.busy },
          test && test.busy ? h(Spinner, { animation: "border", size: "sm" }) : "Test connection"
        ),
      },
      h(
        "div",
        { className: "wb-form-row" },
        h(TextField, {
          id: "wb-set-host",
          label: "Host",
          value: form.whisparrHost,
          onChange: (v) => set({ whisparrHost: v }),
          placeholder: "192.168.1.20, whisparr or https://whisparr.example.com",
          help: "As seen from the Stash server.",
        }),
        h(TextField, {
          id: "wb-set-port",
          label: "Port",
          type: "number",
          value: form.whisparrPort || "",
          onChange: (v) => set({ whisparrPort: v }),
          placeholder: "6969",
          help: "Empty = 6969 (or the https default).",
        })
      ),
      h(TextField, {
        id: "wb-set-key",
        label: "API key",
        type: showKey ? "text" : "password",
        value: form.whisparrApiKey,
        onChange: (v) => set({ whisparrApiKey: v }),
        help: "Whisparr > Settings > General > Security.",
      }),
      h(Form.Check, {
        type: "checkbox",
        id: "wb-set-showkey",
        label: "Show API key",
        checked: showKey,
        onChange: (e) => setShowKey(e.target.checked),
        className: "mb-3",
      }),
      h(Select, {
        label: "Whisparr's scene metadata source (stash-box)",
        value: form.useTpdb ? "tpdb" : "stashdb",
        options: [
          { value: "stashdb", label: "StashDB" },
          { value: "tpdb", label: "ThePornDB" },
        ],
        onChange: (v) => set({ useTpdb: v === "tpdb" }),
      }),
      h(TextField, {
        id: "wb-set-urlbase",
        label: "URL base (optional)",
        value: form.whisparrUrlBase,
        onChange: (v) => set({ whisparrUrlBase: v }),
        placeholder: "/whisparr",
        help: "Only if Whisparr has a URL base set.",
      }),
      h(TextField, {
        id: "wb-set-public",
        label: "Link URL (optional)",
        value: form.whisparrPublicUrl,
        onChange: (v) => set({ whisparrPublicUrl: v }),
        placeholder: "http://192.168.1.20:6969",
        help: "Address your browser uses for \"Open in Whisparr\", if different from the above.",
      }),
      test && !test.busy ? h("div", { className: test.ok ? "wb-success" : "wb-error" }, test.message) : null
    );
  }

  function PresetModal({ raw, show, onHide, onSave }) {
    const initial = () => {
      const flags = readFlagPreset(raw) || {
        monitored: true,
        moviesMonitored: false,
        javMonitored: false,
        whisparrMonitorNewItems: true,
        searchOnAdd: false,
      };
      return {
        flags,
        yearPreset: String(raw.yearPreset || ""),
        yearPresetUnmonitorOthers: !!raw.yearPresetUnmonitorOthers,
        presetAskFirst: !!raw.presetAskFirst,
      };
    };
    const [form, setForm] = useState(initial);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
      if (show) setForm(initial());
    }, [show]);
    const set = (patch) => setForm((f) => Object.assign({}, f, patch));
    const setFlag = (key, v) => setForm((f) => Object.assign({}, f, { flags: Object.assign({}, f.flags, { [key]: v }) }));

    let yearsNote;
    let yearsError = false;
    try {
      yearsNote = "Monitors: " + parseYearPreset(form.yearPreset).label;
    } catch (err) {
      yearsNote = err.message;
      yearsError = true;
    }

    async function save() {
      if (yearsError) return;
      setSaving(true);
      try {
        const patch = {
          yearPreset: form.yearPreset.trim(),
          yearPresetUnmonitorOthers: form.yearPresetUnmonitorOthers,
          presetAskFirst: form.presetAskFirst,
        };
        for (const f of PRESET_FLAGS) patch[f.setting] = !!form.flags[f.key];
        await onSave(patch);
        onHide();
      } finally {
        setSaving(false);
      }
    }

    const flagHelp = {
      monitored: "Monitor to automatically have items added to the library",
      moviesMonitored: "Needs a TMDB/TPDB link on the stash-box; if Whisparr refuses it, the rest still applies",
      javMonitored: "Only used where Whisparr offers it: ThePornDB as source, and the performer/studio has JAV",
      whisparrMonitorNewItems: "Newly discovered works are added monitored",
      searchOnAdd: "Search for scenes when they are added to the library",
    };

    return h(
      SettingsModal,
      { title: "Preset", show, onHide, onSave: save, saving },
      h("p", { className: "text-muted" }, "What \"Apply preset\" sets on a performer or studio. The Add form also starts from these."),
      h("h6", null, "Watch settings"),
      PRESET_FLAGS.map((f) =>
        h(Switch, {
          key: f.key,
          id: "wb-set-" + f.setting,
          label: f.label,
          checked: form.flags[f.key],
          onChange: (v) => setFlag(f.key, v),
          help: flagHelp[f.key],
        })
      ),
      h("h6", { className: "mt-3" }, "Years"),
      h(
        Form.Group,
        { controlId: "wb-set-years" },
        h(Form.Label, null, "Years to monitor"),
        h(Form.Control, {
          type: "text",
          value: form.yearPreset,
          placeholder: "all",
          isInvalid: yearsError,
          onChange: (e) => set({ yearPreset: e.target.value }),
        }),
        h(
          Form.Text,
          { className: yearsError ? "text-danger" : "text-muted" },
          yearsNote,
          h("br"),
          "Examples: all, none, 2020+, 2018-2022, -2015, last 5, or a mix like 2015, 2019-2021. Empty = all; none leaves years alone."
        )
      ),
      h(Switch, {
        id: "wb-set-unmonitor",
        label: "Unmonitor other years",
        checked: form.yearPresetUnmonitorOthers,
        onChange: (v) => set({ yearPresetUnmonitorOthers: v }),
        help: "Off = the preset only adds monitoring",
      }),
      h("h6", { className: "mt-3" }, "Applying"),
      h(Switch, {
        id: "wb-set-askfirst",
        label: "Ask before applying",
        checked: form.presetAskFirst,
        onChange: (v) => set({ presetAskFirst: v }),
        help: "Off = the Apply preset button applies straight away. On = it shows what will change first.",
      })
    );
  }

  function TagsModal({ raw, show, onHide, onSave }) {
    const initial = () => ({
      watchedEnabled: !raw.disableWatchedTag,
      watchedName: String(raw.watchedTagName || ""),
      idEnabled: !!raw.stashIdTagsEnabled,
      rows: readStashIdTagList(raw).map((r) => ({
        endpoint: String(r.endpoint || ""),
        tag: String(r.tag || ""),
        enabled: r.enabled !== false,
      })),
    });
    const [form, setForm] = useState(initial);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
      if (show) setForm(initial());
    }, [show]);
    const set = (patch) => setForm((f) => Object.assign({}, f, patch));
    const setRow = (n, patch) =>
      setForm((f) => Object.assign({}, f, { rows: f.rows.map((r, i) => (i === n ? Object.assign({}, r, patch) : r)) }));

    // Every listed stash-box needs an endpoint and a tag name; tag names must differ.
    const problems = [];
    const seen = new Set();
    form.rows.forEach((r, n) => {
      const tag = r.tag.trim().toLowerCase();
      if (!r.endpoint.trim()) problems.push("Row " + (n + 1) + " needs a stash-box address");
      if (!tag) problems.push("Row " + (n + 1) + " needs a tag name");
      else if (seen.has(tag)) problems.push('"' + r.tag.trim() + '" is used twice');
      seen.add(tag);
    });

    async function save() {
      if (problems.length) return;
      setSaving(true);
      try {
        await onSave({
          disableWatchedTag: !form.watchedEnabled,
          watchedTagName: form.watchedName.trim(),
          stashIdTagsEnabled: form.idEnabled,
          stashIdTags: JSON.stringify(
            form.rows.map((r) => ({ endpoint: r.endpoint.trim(), tag: r.tag.trim(), enabled: r.enabled }))
          ),
        });
        onHide();
      } finally {
        setSaving(false);
      }
    }

    return h(
      SettingsModal,
      { title: "Tags", show, onHide, onSave: save, saving },
      h(
        "p",
        { className: "text-muted" },
        "Tags the plugin keeps up to date on scenes, performers and studios, for filtering. They're created when first needed with Auto Tag switched off, and removed from items that no longer qualify. Renaming a tag leaves the old one as it is. Sync library now (on the Tags row) fills them in across the whole library."
      ),
      h("h6", null, "Whisparr Watched"),
      h(Switch, {
        id: "wb-set-watched-on",
        label: "Tag what's monitored in Whisparr",
        checked: form.watchedEnabled,
        onChange: (v) => set({ watchedEnabled: v }),
      }),
      h(TextField, {
        id: "wb-set-tagname",
        label: "Tag name",
        value: form.watchedName,
        onChange: (v) => set({ watchedName: v }),
        placeholder: "Whisparr Watched",
      }),
      h("h6", { className: "mt-3" }, "Stash-box IDs"),
      h(Switch, {
        id: "wb-set-ids-on",
        label: "Tag items that have a Stash ID from these stash-boxes",
        checked: form.idEnabled,
        onChange: (v) => set({ idEnabled: v }),
        help: "Works for any stash-box, not just the one Whisparr uses. Updated as soon as the tagger or an edit changes an item's stash IDs.",
      }),
      h(
        "div",
        { className: "wb-idtags", role: "group", "aria-label": "Stash-box ID tags" },
        h(
          "div",
          { className: "wb-idtags-head", "aria-hidden": true },
          h("span", null, "On"),
          h("span", null, "Stash-box address"),
          h("span", null, "Tag name"),
          h("span", null, "")
        ),
        form.rows.map((r, n) =>
          h(
            "div",
            { key: n, className: "wb-idtags-row" },
            h(Form.Check, {
              type: "checkbox",
              id: "wb-idtag-on-" + n,
              "aria-label": "Use row " + (n + 1),
              checked: r.enabled,
              onChange: (e) => setRow(n, { enabled: e.target.checked }),
            }),
            h(Form.Control, {
              size: "sm",
              value: r.endpoint,
              "aria-label": "Stash-box address, row " + (n + 1),
              placeholder: "https://stashdb.org/graphql",
              onChange: (e) => setRow(n, { endpoint: e.target.value }),
            }),
            h(Form.Control, {
              size: "sm",
              value: r.tag,
              "aria-label": "Tag name, row " + (n + 1),
              placeholder: "StashID:StashDB",
              onChange: (e) => setRow(n, { tag: e.target.value }),
            }),
            h(
              Button,
              {
                variant: "outline-danger",
                size: "sm",
                "aria-label": "Remove row " + (n + 1),
                onClick: () => set({ rows: form.rows.filter((_, i) => i !== n) }),
              },
              "✕"
            )
          )
        )
      ),
      problems.length ? h("div", { className: "wb-error mt-2" }, problems.join(". ") + ".") : null,
      h(
        "div",
        { className: "wb-actions" },
        h(
          Button,
          { variant: "secondary", size: "sm", onClick: () => set({ rows: form.rows.concat([{ endpoint: "", tag: "", enabled: true }]) }) },
          "Add stash-box"
        ),
        h(
          Button,
          { variant: "secondary", size: "sm", onClick: () => set({ rows: DEFAULT_STASH_ID_TAGS.map((r) => Object.assign({}, r)) }) },
          "Reset list to defaults"
        )
      )
    );
  }

  // ---- Folder browser: Stash's own directory listing (the same one as Settings > Library > Add directory)

  const DIRECTORY_QUERY = "query ($path: String) { directory(path: $path) { path parent directories } }";
  let librariesPromise = null;
  function stashLibraries() {
    if (!librariesPromise) {
      librariesPromise = stashGql("query { configuration { general { stashes { path } } } }")
        .then((d) => ((d.configuration.general || {}).stashes || []).map((s) => s.path).filter(Boolean))
        .catch(() => {
          librariesPromise = null;
          return [];
        });
    }
    return librariesPromise;
  }

  function baseName(path) {
    const parts = String(path || "").replace(/[\\/]+$/, "").split(/[\\/]/);
    return parts[parts.length - 1] || path;
  }

  function FolderBrowser({ start, onPick, onCancel }) {
    const [path, setPathState] = useState(start || "");
    const [typed, setTyped] = useState(false);
    // Clicks list a folder straight away; typing waits for a pause.
    const setPath = (p, fromTyping) => {
      setTyped(!!fromTyping);
      setPathState(p);
    };
    const [listing, setListing] = useState(null);
    const [error, setError] = useState(null);
    const [libraries, setLibraries] = useState([]);
    // Without a starting folder, open at the first Stash library (once that's known).
    const [ready, setReady] = useState(!!start);
    useEffect(() => {
      let live = true;
      stashLibraries().then((libs) => {
        if (!live) return;
        setLibraries(libs);
        if (!start && libs.length) setPath(libs[0]);
        setReady(true);
      });
      return () => {
        live = false;
      };
    }, []);
    useEffect(() => {
      if (!ready) return undefined;
      let live = true;
      const timer = setTimeout(() => {
        stashGql(DIRECTORY_QUERY, { path: path || null }).then(
          (d) => {
            if (!live) return;
            setListing(d.directory);
            setError(null);
          },
          (err) => {
            if (!live) return;
            setListing(null);
            setError(err.message);
          }
        );
      }, typed ? 250 : 0);
      return () => {
        live = false;
        clearTimeout(timer);
      };
    }, [path, ready]);
    const current = (listing && listing.path) || path;
    return h(
      "div",
      { className: "wb-browser" },
      h(Form.Control, {
        size: "sm",
        value: path,
        "aria-label": "Folder path",
        placeholder: "Type a path or pick a folder below",
        onChange: (e) => setPath(e.target.value, true),
      }),
      libraries.length
        ? h(
            "div",
            { className: "wb-browser-libs" },
            h("span", { className: "text-muted" }, "Stash libraries:"),
            libraries.map((lib) => h(Button, { key: lib, variant: "link", size: "sm", onClick: () => setPath(lib) }, lib))
          )
        : null,
      error ? h("div", { className: "wb-error" }, error) : null,
      h(
        "ul",
        { className: "wb-browser-list", "aria-label": "Folders" },
        listing && listing.parent
          ? h("li", null, h("button", { type: "button", onClick: () => setPath(listing.parent) }, "\u2191 Up"))
          : null,
        ((listing && listing.directories) || []).map((dir) =>
          h("li", { key: dir }, h("button", { type: "button", title: dir, onClick: () => setPath(dir) }, "\ud83d\udcc1 " + baseName(dir)))
        ),
        listing && !(listing.directories || []).length ? h("li", { className: "text-muted wb-browser-empty" }, "No folders in here") : null
      ),
      h(
        "div",
        { className: "wb-browser-actions" },
        h(Button, { variant: "secondary", size: "sm", onClick: onCancel }, "Cancel"),
        h(Button, { variant: "primary", size: "sm", disabled: !current || !!error, onClick: () => onPick(current) }, "Use " + (current ? "\u201c" + baseName(current) + "\u201d" : "this folder"))
      )
    );
  }

  function parseMappingRows(text) {
    return String(text || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf("=>");
        return i < 0 ? { stash: l, whisparr: "" } : { stash: l.slice(0, i).trim(), whisparr: l.slice(i + 2).trim() };
      });
  }

  // Import folders: one Stash folder per row, picked with Stash's folder browser.
  function FolderList({ rows, onChange }) {
    const [browsing, setBrowsing] = useState(null); // row index, or "new"
    const update = (i, value) => onChange(rows.map((r, k) => (k === i ? value : r)));
    return h(
      "div",
      { className: "wb-path-list" },
      rows.map((row, i) =>
        h(
          Fragment,
          { key: i },
          h(
            "div",
            { className: "wb-path-row wb-folder-row" },
            h(Form.Control, { size: "sm", value: row, "aria-label": "Import folder " + (i + 1), onChange: (e) => update(i, e.target.value) }),
            h(Button, { variant: "secondary", size: "sm", onClick: () => setBrowsing(browsing === i ? null : i) }, "Browse\u2026"),
            h(Button, { variant: "outline-danger", size: "sm", title: "Remove", "aria-label": "Remove import folder " + (i + 1), onClick: () => onChange(rows.filter((_, k) => k !== i)) }, "\u00d7")
          ),
          browsing === i
            ? h(FolderBrowser, { start: row, onCancel: () => setBrowsing(null), onPick: (p) => (update(i, p), setBrowsing(null)) })
            : null
        )
      ),
      browsing === "new"
        ? h(FolderBrowser, { start: "", onCancel: () => setBrowsing(null), onPick: (p) => (onChange(rows.concat(p)), setBrowsing(null)) })
        : h(Button, { variant: "secondary", size: "sm", className: "wb-path-add", onClick: () => setBrowsing("new") }, "+ Add folder")
    );
  }

  // Path mappings: Stash folder (picked) => Whisparr path (typed; Whisparr's root folders suggested).
  function MappingList({ rows, onChange, suggestions }) {
    const [browsing, setBrowsing] = useState(null);
    const listId = useFieldId("whisparr-paths");
    const update = (i, patch) => onChange(rows.map((r, k) => (k === i ? Object.assign({}, r, patch) : r)));
    return h(
      "div",
      { className: "wb-path-list" },
      rows.length
        ? h("div", { className: "wb-path-row wb-mapping-row wb-mapping-head", "aria-hidden": true }, h("span", null, "Stash sees it as"), h("span"), h("span"), h("span", null, "Whisparr sees it as"), h("span"))
        : null,
      rows.map((row, i) =>
        h(
          Fragment,
          { key: i },
          h(
            "div",
            { className: "wb-path-row wb-mapping-row" },
            h(Form.Control, {
              size: "sm",
              value: row.stash,
              "aria-label": "Stash path " + (i + 1),
              isInvalid: !row.stash && !!row.whisparr,
              onChange: (e) => update(i, { stash: e.target.value }),
            }),
            h(Button, { variant: "secondary", size: "sm", onClick: () => setBrowsing(browsing === i ? null : i) }, "Browse\u2026"),
            h("span", { className: "wb-mapping-arrow" }, "\u21d2"),
            h(Form.Control, {
              size: "sm",
              value: row.whisparr,
              list: listId,
              "aria-label": "Whisparr path " + (i + 1),
              placeholder: "/path/in/whisparr",
              isInvalid: !!row.stash && !row.whisparr,
              onChange: (e) => update(i, { whisparr: e.target.value }),
            }),
            h(Button, { variant: "outline-danger", size: "sm", title: "Remove", "aria-label": "Remove mapping " + (i + 1), onClick: () => onChange(rows.filter((_, k) => k !== i)) }, "\u00d7")
          ),
          browsing === i
            ? h(FolderBrowser, { start: row.stash, onCancel: () => setBrowsing(null), onPick: (p) => (update(i, { stash: p }), setBrowsing(null)) })
            : null
        )
      ),
      h("datalist", { id: listId }, (suggestions || []).map((s) => h("option", { key: s, value: s }))),
      h(Button, { variant: "secondary", size: "sm", className: "wb-path-add", onClick: () => onChange(rows.concat({ stash: "", whisparr: "" })) }, "+ Add mapping")
    );
  }

  function ImportModal({ raw, show, onHide, onSave }) {
    const initial = () => ({
      importFolders: String(raw.importFolders || "").split("\n").map((l) => l.trim()).filter(Boolean),
      importPathMappings: parseMappingRows(raw.importPathMappings),
      importRootFolder: String(raw.importRootFolder || ""),
      importQualityProfileId: Number(raw.importQualityProfileId) || 0,
      importMonitor: raw.importMonitor !== false,
      importRescan: raw.importRescan !== false,
    });
    const [form, setForm] = useState(initial);
    const [meta, setMeta] = useState(null);
    const [metaError, setMetaError] = useState(null);
    const [saving, setSaving] = useState(false);
    const set = (patch) => setForm((f) => Object.assign({}, f, patch));
    useEffect(() => {
      if (!show) return;
      setForm(initial());
      const s = normaliseSettings(raw);
      if (!s.baseUrl || !s.apiKey) {
        setMetaError("Set up the Whisparr connection first to pick a root folder and profile.");
        return;
      }
      loadMeta(s).then(setMeta, (err) => setMetaError(err.message));
    }, [show]);

    const folders = form.importFolders.map((l) => l.trim()).filter(Boolean);
    const mappings = form.importPathMappings.map((r) => ({ stash: r.stash.trim(), whisparr: r.whisparr.trim() })).filter((r) => r.stash || r.whisparr);
    const badLines = mappings.filter((r) => !r.stash || !r.whisparr);

    async function save() {
      if (badLines.length) return;
      setSaving(true);
      try {
        await onSave({
          importFolders: folders.join("\n"),
          importPathMappings: mappings.map((r) => r.stash + " => " + r.whisparr).join("\n"),
          importRootFolder: form.importRootFolder,
          importQualityProfileId: Number(form.importQualityProfileId) || 0,
          importMonitor: form.importMonitor,
          importRescan: form.importRescan,
        });
        onHide();
      } finally {
        setSaving(false);
      }
    }

    return h(
      SettingsModal,
      { title: "Import tagged scenes", show, onHide, onSave: save, saving },
      h(
        "p",
        { className: "text-muted" },
        "When the tagger (or an edit) gives a scene an ID from Whisparr's stash-box, its file is in one of the folders below, and Whisparr doesn't have that file yet, a background job adds the scene to Whisparr, imports the file with move and rename (clearing it from Activity > Queue if it's there) and then scans the new folder in Stash so the scene follows its file."
      ),
      h(
        Form.Group,
        { role: "group", "aria-labelledby": "wb-import-folders-label" },
        h(Form.Label, { as: "div", id: "wb-import-folders-label" }, "Import only from these folders"),
        h(FolderList, { rows: form.importFolders, onChange: (rows) => set({ importFolders: rows }) }),
        h(
          Form.Text,
          { className: folders.length ? "text-muted" : "text-danger" },
          folders.length
            ? "Folders as Stash sees them. Only files in these folders are moved into Whisparr. Files anywhere else, and files already in Whisparr's root folder, are never touched."
            : "Nothing is imported until you add a folder, usually Whisparr's download folder (the one Activity > Queue downloads into)."
        )
      ),
      h(
        Form.Group,
        { role: "group", "aria-labelledby": "wb-mappings-label" },
        h(Form.Label, { as: "div", id: "wb-mappings-label" }, "Path mappings (optional)"),
        h(MappingList, {
          rows: form.importPathMappings,
          onChange: (rows) => set({ importPathMappings: rows }),
          suggestions: meta ? meta.rootFolders.map((r) => r.path) : [],
        }),
        h(
          Form.Text,
          { className: badLines.length ? "text-danger" : "text-muted" },
          badLines.length
            ? "Each mapping needs both paths: the folder as Stash sees it and as Whisparr sees it."
            : "For folders Stash and Whisparr see under different paths, e.g. different Docker mounts. Usually not needed: the plugin also finds files through Whisparr's queue and matches Whisparr's root folder to a Stash library by folder name."
        )
      ),
      metaError ? h("div", { className: "wb-warning" }, metaError) : null,
      meta
        ? h(
            Fragment,
            null,
            h(Select, {
              label: "Root folder for scenes Whisparr doesn't have yet",
              value: form.importRootFolder,
              options: [{ value: "", label: "Whisparr's first root folder" }].concat(meta.rootFolders.map((r) => ({ value: r.path, label: r.path }))),
              onChange: (v) => set({ importRootFolder: v }),
            }),
            h(Select, {
              label: "Quality profile for scenes Whisparr doesn't have yet",
              value: form.importQualityProfileId,
              options: [{ value: 0, label: "Whisparr's first profile" }].concat(meta.profiles.map((p) => ({ value: p.id, label: p.name }))),
              onChange: (v) => set({ importQualityProfileId: Number(v) }),
            })
          )
        : null,
      h(Switch, {
        id: "wb-set-import-monitor",
        label: "Monitor imported scenes",
        checked: form.importMonitor,
        onChange: (v) => set({ importMonitor: v }),
      }),
      h(Switch, {
        id: "wb-set-import-rescan",
        label: "Scan the new folder in Stash afterwards",
        checked: form.importRescan,
        onChange: (v) => set({ importRescan: v }),
        help: "Stash then follows the moved file and keeps the scene. The folder must be inside one of Stash's library paths.",
      })
    );
  }

  // ---- What's new: the changelog shipped in the plugin (docs/CHANGELOG.md)

  const CHANGELOG_URL = "/plugin/" + PLUGIN_ID + "/assets/docs/CHANGELOG.md";

  // **bold**, `code` and [links](https://...) inside a line, as React elements (no HTML).
  function renderInline(text, keyBase) {
    const out = [];
    const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
    let last = 0;
    let m;
    let n = 0;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const key = keyBase + "-" + n++;
      if (m[1]) out.push(h("strong", { key }, m[1]));
      else if (m[2]) out.push(h("code", { key }, m[2]));
      else out.push(h("a", { key, href: m[4], target: "_blank", rel: "noopener noreferrer" }, m[3]));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  // Just enough Markdown for the changelog: ## headings, - lists and paragraphs.
  function renderChangelog(md) {
    const blocks = [];
    let list = null;
    md.split(/\r?\n/).forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith("- ")) {
        if (!list) {
          list = [];
          blocks.push(h("ul", { key: "ul" + i, className: "wb-changelog-list" }, list));
        }
        list.push(h("li", { key: "li" + i }, renderInline(t.slice(2), "li" + i)));
        return;
      }
      list = null;
      if (!t || t.startsWith("# ")) return;
      if (t.startsWith("## ")) blocks.push(h("h5", { key: "h" + i, className: "wb-changelog-version" }, renderInline(t.slice(3), "h" + i)));
      else blocks.push(h("p", { key: "p" + i }, renderInline(t, "p" + i)));
    });
    return blocks;
  }

  function ChangelogModal({ show, onHide }) {
    const { Modal } = Bootstrap;
    const [text, setText] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
      if (!show || text) return;
      fetch(CHANGELOG_URL, { cache: "no-store", credentials: "same-origin" })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error("HTTP " + r.status))))
        .then(setText, (err) => setError("Could not load the changelog (" + err.message + ")."));
    }, [show]);
    return h(
      Modal,
      { show, onHide, size: "lg", className: "wb-modal", scrollable: true },
      h(Modal.Header, { closeButton: true }, h(Modal.Title, null, "What's new in Whisparr Bridge")),
      h(
        Modal.Body,
        { className: "wb-changelog" },
        error ? h("div", { className: "wb-error" }, error) : text ? renderChangelog(text) : h(Spinner, { animation: "border", size: "sm" })
      ),
      h(Modal.Footer, null, h(Button, { variant: "secondary", onClick: onHide }, "Close"))
    );
  }

  async function startTagSync(Toast) {
    try {
      await stashGql(
        "mutation ($id: ID!, $task: String) { runPluginTask(plugin_id: $id, task_name: $task) }",
        { id: PLUGIN_ID, task: "Sync tags" }
      );
      if (Toast) Toast.success("Library sync started. Progress shows in Stash's job queue.");
    } catch (err) {
      if (Toast) Toast.error(err);
      else alert(err.message);
    }
  }

  function BridgeSettings() {
    const Toast = PluginApi.hooks.useToast ? PluginApi.hooks.useToast() : null;
    const [raw, setRaw] = useState(null);
    const [error, setError] = useState(null);
    const [modal, setModal] = useState(null);
    const [version, setVersion] = useState(null);

    useEffect(() => {
      loadRawSettings().then(setRaw, (err) => setError(err.message));
      stashGql("query { plugins { id version } }").then(
        (d) => setVersion(((d.plugins || []).find((p) => p.id === PLUGIN_ID) || {}).version || null),
        () => {}
      );
    }, []);

    async function save(patch) {
      const next = Object.assign({}, raw, patch);
      try {
        await saveRawSettings(next);
        setRaw(next);
      } catch (err) {
        if (Toast) Toast.error(err);
        throw err;
      }
    }

    if (error) return h("div", { className: "wb-error" }, "Could not load the Whisparr Bridge settings: " + error);
    if (!raw) return h("div", { className: "wb-loading" }, h(Spinner, { animation: "border", size: "sm" }));

    const s = normaliseSettings(raw);
    const connValue = s.baseUrl ? s.baseUrl + " · " + STASH_BOXES[s.box].label + (s.apiKey ? "" : " · no API key") : "Not set up";
    let presetValue = null;
    if (s.presetEnabled) {
      const flags = readFlagPreset(raw);
      let years;
      try {
        years = parseYearPreset(s.yearPreset).label;
      } catch (e) {
        years = "invalid (" + s.yearPreset + ")";
      }
      presetValue =
        (flags ? PRESET_FLAGS.filter((f) => flags[f.key]).map((f) => f.label).join(", ") || "all watch settings off" : "watch settings not set") +
        " · Years: " +
        years +
        (s.yearPresetUnmonitorOthers ? " (others unmonitored)" : "") +
        " · " +
        (s.presetAskFirst ? "asks first" : "one click");
    }

    const switchFor = (id, label, checked, onChange) =>
      h(Form.Check, { type: "switch", id, label, checked, onChange: (e) => onChange(e.target.checked), inline: true });

    return h(
      "div",
      { className: "plugin-settings wb-settings" },
      h(
        SettingRow,
        {
          title: "Version",
          value: version ? "Whisparr Bridge " + version : null,
          description: "What changed in each version.",
          icon: h("img", {
            className: "wb-logo",
            src: "/plugin/" + PLUGIN_ID + "/assets/docs/logo.svg",
            alt: "",
            width: 56,
            height: 56,
          }),
        },
        h(Button, { variant: "secondary", size: "sm", onClick: () => setModal("changelog") }, "What's new")
      ),
      h(
        SettingRow,
        { title: "Whisparr connection", value: connValue, description: "Where Whisparr v5 is and which stash-box it uses." },
        h(Button, { variant: "secondary", size: "sm", onClick: () => setModal("connection") }, "Edit")
      ),
      h(
        SettingRow,
        { title: "Show on", description: "Which Stash pages get the Whisparr panel." },
        switchFor("wb-show-performer", "Performers", !raw.disablePerformers, (v) => save({ disablePerformers: !v })),
        switchFor("wb-show-studio", "Studios", !raw.disableStudios, (v) => save({ disableStudios: !v })),
        switchFor("wb-show-scene", "Scenes", !raw.disableScenes, (v) => save({ disableScenes: !v }))
      ),
      h(
        SettingRow,
        { title: "Card badges", description: "Whisparr's watch counter and light on performer and studio cards in Stash's lists." },
        switchFor("wb-badge-performer", "Performers", !!raw.cardBadgesPerformers, (v) => save({ cardBadgesPerformers: v })),
        switchFor("wb-badge-studio", "Studios", !!raw.cardBadgesStudios, (v) => save({ cardBadgesStudios: v })),
        h(
          Form.Control,
          {
            as: "select",
            size: "sm",
            className: "wb-inline-select wb-badge-position",
            "aria-label": "Card badge position",
            value: raw.cardBadgePosition === "counters" ? "counters" : "details",
            onChange: (e) => save({ cardBadgePosition: e.target.value }),
          },
          h("option", { value: "details" }, "Next to the title"),
          h("option", { value: "counters" }, "By the counters")
        )
      ),
      h(
        SettingRow,
        {
          title: "Preset",
          value: presetValue,
          description: "Adds an \"Apply preset\" button to performer and studio panels that sets their watch settings and monitored years.",
        },
        switchFor("wb-preset-enabled", s.presetEnabled ? "On" : "Off", s.presetEnabled, (v) => save({ presetEnabled: v })),
        h(Button, { variant: "secondary", size: "sm", onClick: () => setModal("preset") }, "Edit")
      ),
      h(
        SettingRow,
        {
          title: "Tags",
          value:
            "Watched: " +
            (s.tagEnabled ? s.tagName : "off") +
            " · Stash-box IDs: " +
            (raw.stashIdTagsEnabled ? s.stashIdRules.length + " tag" + (s.stashIdRules.length === 1 ? "" : "s") : "off"),
          description:
            "Tags kept up to date on scenes, performers and studios for filtering: what's monitored in Whisparr, and which stash-boxes each item has IDs from (StashID:StashDB etc.).",
        },
        h(Button, { variant: "secondary", size: "sm", onClick: () => setModal("tag") }, "Edit"),
        h(
          Button,
          {
            variant: "secondary",
            size: "sm",
            disabled: !s.tagEnabled && !raw.stashIdTagsEnabled,
            onClick: () => startTagSync(Toast),
            title: "Bring all of these tags up to date on every performer, studio and scene now",
          },
          "Sync library now"
        )
      ),
      h(
        SettingRow,
        {
          title: "Import tagged scenes",
          value: raw.importOnTag
            ? (String(raw.importFolders || "").trim()
                ? "From " + String(raw.importFolders).trim().split("\n").map((l) => l.trim()).filter(Boolean).join(", ")
                : "No import folders set: nothing is imported") +
              " · " +
              (raw.importPathMappings ? "Path mappings set" : "No path mappings") +
              " · " +
              (raw.importMonitor !== false ? "monitors" : "doesn't monitor") +
              " · " +
              (raw.importRescan !== false ? "rescans Stash" : "no Stash scan")
            : null,
          description: "When the tagger gives a scene an ID from Whisparr's stash-box, import its file into Whisparr (move and rename) and rescan it in Stash.",
        },
        switchFor("wb-import-enabled", raw.importOnTag ? "On" : "Off", !!raw.importOnTag, (v) => save({ importOnTag: v })),
        h(Button, { variant: "secondary", size: "sm", onClick: () => setModal("import") }, "Edit")
      ),
      h(
        SettingRow,
        {
          title: "Deleted scenes",
          description:
            "When you delete a scene from its page in Stash. \"Remove and exclude\" stops a followed studio or performer from adding it back. Whisparr's own \"Unmonitor Deleted Movies\" (Settings > Media Management) also catches files deleted elsewhere.",
        },
        h(
          Form.Control,
          {
            as: "select",
            size: "sm",
            className: "wb-inline-select",
            "aria-label": "When a scene is deleted in Stash",
            value: s.onSceneDelete,
            onChange: (e) => save({ onSceneDelete: e.target.value }),
          },
          h("option", { value: "none" }, "Do nothing in Whisparr"),
          h("option", { value: "unmonitor" }, "Unmonitor it in Whisparr"),
          h("option", { value: "exclude" }, "Remove it from Whisparr and exclude it")
        )
      ),
      h(ConnectionModal, { raw, show: modal === "connection", onHide: () => setModal(null), onSave: save }),
      h(PresetModal, { raw, show: modal === "preset", onHide: () => setModal(null), onSave: save }),
      h(TagsModal, { raw, show: modal === "tag", onHide: () => setModal(null), onSave: save }),
      h(ImportModal, { raw, show: modal === "import", onHide: () => setModal(null), onSave: save }),
      h(ChangelogModal, { show: modal === "changelog", onHide: () => setModal(null) })
    );
  }

  // The logo in front of the plugin's name in Stash's plugin list (visible while
  // collapsed). Stash builds that heading as "<name> (<version>)".
  const PLUGIN_NAME = "Whisparr Bridge"; // the name: in WhisparrBridge.yml
  PluginApi.patch.before("SettingGroup", function () {
    const args = Array.prototype.slice.call(arguments);
    const props = args[0];
    const heading = props && props.settingProps && props.settingProps.heading;
    if (typeof heading !== "string" || !heading.startsWith(PLUGIN_NAME + " (")) return args;
    args[0] = Object.assign({}, props, {
      settingProps: Object.assign({}, props.settingProps, {
        heading: h(
          "span",
          { className: "wb-list-heading" },
          h("img", {
            className: "wb-list-logo",
            src: "/plugin/" + PLUGIN_ID + "/assets/docs/logo.svg",
            alt: "",
            width: 28,
            height: 28,
          }),
          heading
        ),
      }),
    });
    return args;
  });

  // "instead" patches get the component's arguments followed by the next render function.
  PluginApi.patch.instead("PluginSettings", function () {
    const args = Array.prototype.slice.call(arguments);
    const next = args.pop();
    const props = args[0];
    if (props && props.pluginID === PLUGIN_ID) return h(BridgeSettings, props);
    return next.apply(this, args);
  });

  // ---------------------------------------------------------------------------
  // Hook into Stash pages
  // ---------------------------------------------------------------------------

  // Stash calls an "after" patch with every argument React passed the component
  // (props plus React's second argument), then the rendered result last. So the
  // result is always the final argument, not necessarily the second.
  function afterPatch(component, fn) {
    PluginApi.patch.after(component, function () {
      const args = Array.prototype.slice.call(arguments);
      const result = args[args.length - 1];
      const props = args.length > 1 ? args[0] : null;
      try {
        return fn(props, result);
      } catch (err) {
        console.error("[WhisparrBridge] patch for " + component + " failed", err);
        return result;
      }
    });
  }

  afterPatch("PerformerDetailsPanel", function (props, result) {
    if (!props || !props.performer) return result;
    return h(Fragment, null, result, h(WhisparrPanels, { key: "wb-" + props.performer.id, kind: "performer", entity: props.performer }));
  });

  afterPatch("StudioDetailsPanel", function (props, result) {
    if (!props || !props.studio) return result;
    return h(Fragment, null, result, h(WhisparrPanels, { key: "wb-" + props.studio.id, kind: "studio", entity: props.studio }));
  });

  // Scene pages get their own tab. The tab is hidden when the setting turns it off.
  function SceneTabNav() {
    const [hidden, setHidden] = useState(true);
    useEffect(() => {
      let cancelled = false;
      loadSettings().then(
        (s) => !cancelled && setHidden(s.disabled.scene),
        () => !cancelled && setHidden(false)
      );
      return () => {
        cancelled = true;
      };
    }, []);
    if (hidden) return null;
    return h(Nav.Item, null, h(Nav.Link, { eventKey: "whisparr-bridge-panel" }, "Whisparr"));
  }

  afterPatch("ScenePage.Tabs", function (props, result) {
    return h(Fragment, null, result, h(SceneTabNav, { key: "wb-scene-tab" }));
  });

  afterPatch("ScenePage.TabContent", function (props, result) {
    if (!props || !props.scene) return result;
    return h(
      Fragment,
      null,
      result,
      h(
        Tab.Pane,
        { key: "wb-scene-pane", eventKey: "whisparr-bridge-panel", mountOnEnter: true },
        h(WhisparrPanels, { key: "wb-" + props.scene.id, kind: "scene", entity: props.scene, startOpen: true })
      )
    );
  });
})();
