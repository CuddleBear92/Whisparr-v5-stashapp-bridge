"""Library-wide jobs for the Whisparr Bridge plugin, run from Stash's Tasks page.

sync_watched_tags: puts the "Whisparr Watched" tag (name configurable) on every
Stash performer, studio and scene that is monitored in Whisparr, and takes it
off the ones that are not. Items are matched by their Stash ID from the
stash-box Whisparr uses (StashDB or ThePornDB).

Standard library only.
"""

import json
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

PLUGIN_ID = "WhisparrBridge"
DEFAULT_TAG = "Whisparr Watched"
STASH_PAGE = 500
UPDATE_CHUNK = 250
BOX_HOSTS = {"stashdb": "stashdb.org", "tpdb": "theporndb.net"}


def progress(fraction):
    sys.stderr.write("\x01p\x02%0.3f\n" % max(0.0, min(1.0, fraction)))
    sys.stderr.flush()


# ---------------------------------------------------------------------------
# Stash
# ---------------------------------------------------------------------------


class Stash:
    def __init__(self, conn):
        scheme = conn.get("Scheme") or "http"
        host = conn.get("Host") or "localhost"
        if host in ("0.0.0.0", "::", "[::]"):
            host = "localhost"
        if ":" in host and not host.startswith("["):
            host = "[%s]" % host
        self.url = "%s://%s:%s/graphql" % (scheme, host, conn.get("Port") or 9999)
        cookie = conn.get("SessionCookie") or {}
        self.headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if cookie.get("Name"):
            self.headers["Cookie"] = "%s=%s" % (cookie["Name"], cookie.get("Value", ""))
        # Stash is on this machine; a self-signed certificate is normal there.
        self.ctx = ssl._create_unverified_context() if scheme == "https" else None

    def gql(self, query, variables=None):
        data = json.dumps({"query": query, "variables": variables or {}}).encode("utf-8")
        req = urllib.request.Request(self.url, data=data, headers=self.headers, method="POST")
        with urllib.request.urlopen(req, timeout=120, context=self.ctx) as res:
            body = json.loads(res.read().decode("utf-8"))
        if body.get("errors"):
            raise RuntimeError("; ".join(e.get("message", str(e)) for e in body["errors"]))
        return body["data"]

    def count(self, kind):
        name = "find%ss" % kind.capitalize()
        return self.gql("query { %s(filter: { per_page: 1 }) { count } }" % name)[name]["count"]

    def pages(self, kind):
        """Yields pages of performers/studios/scenes as lists of {id, stash_ids, tags}."""
        name = "find%ss" % kind.capitalize()
        query = (
            "query ($filter: FindFilterType) { %s(filter: $filter) { count %s { id stash_ids { endpoint stash_id } tags { id } } } }"
            % (name, kind + "s")
        )
        page = 1
        while True:
            data = self.gql(query, {"filter": {"page": page, "per_page": STASH_PAGE, "sort": "id", "direction": "ASC"}})[name]
            items = data[kind + "s"]
            if items:
                yield items
            if not items or page * STASH_PAGE >= data["count"]:
                return
            page += 1


# ---------------------------------------------------------------------------
# Whisparr
# ---------------------------------------------------------------------------


def whisparr_settings(raw):
    host = str(raw.get("whisparrHost") or "").strip().rstrip("/")
    if not host:
        raise RuntimeError("Whisparr host is not set in the plugin settings")
    if not host.lower().startswith(("http://", "https://")):
        host = "http://" + host
    u = urllib.parse.urlsplit(host)
    port = int(raw.get("whisparrPort") or 0)
    netloc = u.hostname if ":" not in (u.hostname or "") else "[%s]" % u.hostname
    if port:
        netloc += ":%d" % port
    elif u.port:
        netloc += ":%d" % u.port
    elif u.scheme == "http":
        netloc += ":6969"
    url_base = str(raw.get("whisparrUrlBase") or "").strip().rstrip("/")
    if url_base and not url_base.startswith("/"):
        url_base = "/" + url_base
    base = "%s://%s%s%s" % (u.scheme, netloc, u.path.rstrip("/"), url_base)
    api_key = str(raw.get("whisparrApiKey") or "").strip()
    if not api_key:
        raise RuntimeError("Whisparr API key is not set in the plugin settings")
    return base, api_key


def whisparr(base, api_key, method, path, body=None, timeout=300, allow_404=False):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Accept": "application/json", "X-Api-Key": api_key}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base + "/api/v5" + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        if allow_404 and e.code == 404:
            return None
        detail = e.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError("Whisparr answered %s %s with HTTP %d %s" % (method, path, e.code, detail))
    except urllib.error.URLError as e:
        raise RuntimeError("Could not reach Whisparr at %s: %s" % (base, e.reason))


# Whisparr endpoints that take a list of foreign IDs and return the matching items
# it has (unknown IDs are left out).
LOOKUP_PATHS = {"performer": "/performer/list", "studio": "/studio/list", "scene": "/movie/list"}


def watched_among(base, api_key, kind, stash_ids):
    """The subset of stash_ids (lower-cased) that Whisparr has and monitors."""
    if not stash_ids:
        return set()
    items = whisparr(base, api_key, "POST", LOOKUP_PATHS[kind], stash_ids) or []
    return {
        m["foreignId"].lower()
        for m in items
        if m.get("monitored") and m.get("foreignId") and str(m.get("visibility", "")).lower() != "hidden"
    }


def find_tag(stash, name, create, description="Monitored in Whisparr. Managed by the Whisparr Bridge plugin."):
    data = stash.gql(
        "query ($name: String!) { findTags(filter: { per_page: -1 }, tag_filter: { name: { value: $name, modifier: EQUALS } }) { tags { id name ignore_auto_tag } } }",
        {"name": name},
    )
    for t in data["findTags"]["tags"]:
        if t["name"].lower() == name.lower():
            # Auto Tag must never put this tag on anything: only the plugin manages it.
            if not t.get("ignore_auto_tag"):
                stash.gql(
                    "mutation ($input: TagUpdateInput!) { tagUpdate(input: $input) { id } }",
                    {"input": {"id": t["id"], "ignore_auto_tag": True}},
                )
            return t["id"]
    if not create:
        return None
    created = stash.gql(
        "mutation ($input: TagCreateInput!) { tagCreate(input: $input) { id } }",
        {
            "input": {
                "name": name,
                "ignore_auto_tag": True,
                "description": description,
            }
        },
    )
    return created["tagCreate"]["id"]


# ---------------------------------------------------------------------------
# Stash-box ID tags: one tag per stash-box, on everything that has an ID from it
# ---------------------------------------------------------------------------

DEFAULT_STASH_ID_TAGS = [
    {"endpoint": "https://theporndb.net/graphql", "tag": "StashID:ThePornDB", "enabled": True},
    {"endpoint": "https://stashdb.org/graphql", "tag": "StashID:StashDB", "enabled": True},
    {"endpoint": "https://pmvstash.org/graphql", "tag": "StashID:PMVStash", "enabled": True},
    {"endpoint": "https://javstash.org/graphql", "tag": "StashID:JAVStash", "enabled": True},
    {"endpoint": "https://fansdb.cc/graphql", "tag": "StashID:FansDB", "enabled": True},
]


def stash_id_tag_rules(raw):
    """[(tag name, endpoint)] for the enabled stash-box ID tags, or [] when the feature is off."""
    if not raw.get("stashIdTagsEnabled"):
        return []
    try:
        rules = json.loads(raw.get("stashIdTags") or "null")
    except ValueError:
        rules = None
    if not isinstance(rules, list):
        rules = DEFAULT_STASH_ID_TAGS
    out = []
    for r in rules:
        if isinstance(r, dict) and r.get("enabled", True) and str(r.get("tag") or "").strip() and str(r.get("endpoint") or "").strip():
            out.append((str(r["tag"]).strip(), str(r["endpoint"]).strip()))
    return out


def _endpoint_key(url):
    """Comparable form of a stash-box endpoint: its host, without www."""
    u = urllib.parse.urlsplit(url if "://" in url else "https://" + url)
    host = (u.hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def has_id_from(stash_ids, endpoint):
    key = _endpoint_key(endpoint)
    return any(s.get("stash_id") and _endpoint_key(s.get("endpoint") or "") == key for s in stash_ids or [])


STASH_ID_TAG_DESCRIPTION = "Has a Stash ID from %s. Managed by the Whisparr Bridge plugin."


class TagIds:
    """Looks tags up once, creating them (with Auto Tag off) only when first needed."""

    def __init__(self, stash, log):
        self.stash, self.log, self.ids, self.descriptions = stash, log, {}, {}

    def existing(self, name):
        if name not in self.ids:
            self.ids[name] = find_tag(self.stash, name, create=False)
        return self.ids[name]

    def ensure(self, name, description):
        if self.existing(name) is None:
            self.ids[name] = find_tag(self.stash, name, create=True, description=description)
            self.log("i", 'Created tag "%s"' % name)
        return self.ids[name]


def apply_tag_changes(stash, kind, tag_ids, wanted, items_tags, descriptions):
    """wanted: {tag name: set of item ids that should have it}, for the items in
    items_tags ({item id: [tag ids]}). Adds/removes so they match.
    Returns {tag name: (added, removed)}."""
    result = {}
    for name, should_ids in wanted.items():
        tid = tag_ids.existing(name)
        has_ids = {i for i, tags in items_tags.items() if tid is not None and tid in tags}
        add = sorted(should_ids - has_ids)
        remove = sorted(has_ids - should_ids)
        if add:
            tid = tag_ids.ensure(name, descriptions.get(name, ""))
            bulk_tag(stash, kind, add, tid, "ADD", items_tags)
        if remove:
            bulk_tag(stash, kind, remove, tid, "REMOVE", items_tags)
        result[name] = (len(add), len(remove))
    return result


def hook_stash_id_tags(conn, hook, log):
    """Scene/Performer/Studio Create/Update hook: brings the item's stash-box ID tags in
    line with its stash IDs straight away (e.g. right after the tagger saves)."""
    kind = str(hook.get("type") or "").split(".")[0].lower()
    if kind not in ("scene", "performer", "studio") or not hook.get("id"):
        return None
    stash = Stash(conn)
    raw = (stash.gql("query { configuration { plugins } }")["configuration"]["plugins"] or {}).get(PLUGIN_ID) or {}
    rules = stash_id_tag_rules(raw)
    if not rules:
        return None
    item_id = str(hook["id"])
    name = "find" + kind.capitalize()
    item = stash.gql(
        "query ($id: ID!) { %s(id: $id) { id stash_ids { endpoint stash_id } tags { id } } }" % name, {"id": item_id}
    )[name]
    if not item:
        return None
    tag_ids = TagIds(stash, log)
    wanted = {tag: ({item_id} if has_id_from(item.get("stash_ids"), ep) else set()) for tag, ep in rules}
    descriptions = {tag: STASH_ID_TAG_DESCRIPTION % _endpoint_key(ep) for tag, ep in rules}
    changes = apply_tag_changes(stash, kind, tag_ids, wanted, {item_id: [t["id"] for t in item.get("tags") or []]}, descriptions)
    done = ["+" + t if a else "-" + t for t, (a, r) in changes.items() if a or r]
    if done:
        log("i", "%s %s: %s" % (kind.capitalize(), item_id, ", ".join(done)))
    return done


def bulk_tag(stash, kind, ids, tag_id, mode, existing_tags):
    """Adds or removes the tag on many items, in chunks."""
    mutation = {
        "performer": ("bulkPerformerUpdate", "BulkPerformerUpdateInput"),
        "studio": ("bulkStudioUpdate", "BulkStudioUpdateInput"),
        "scene": ("bulkSceneUpdate", "BulkSceneUpdateInput"),
    }[kind]
    query = "mutation ($input: %s!) { %s(input: $input) { id } }" % (mutation[1], mutation[0])
    for i in range(0, len(ids), UPDATE_CHUNK):
        chunk = ids[i : i + UPDATE_CHUNK]
        try:
            stash.gql(query, {"input": {"ids": chunk, "tag_ids": {"ids": [tag_id], "mode": mode}}})
        except RuntimeError as e:
            if kind != "studio" or "bulkStudioUpdate" not in str(e):
                raise
            # Older Stash versions have no bulkStudioUpdate: set each studio's full tag list.
            for sid in chunk:
                tags = set(existing_tags.get(sid, []))
                if mode == "ADD":
                    tags.add(tag_id)
                else:
                    tags.discard(tag_id)
                stash.gql(
                    "mutation ($input: StudioUpdateInput!) { studioUpdate(input: $input) { id } }",
                    {"input": {"id": sid, "tag_ids": sorted(tags)}},
                )


def sync_tags(conn, log):
    """Library sync for every tag the plugin manages: the Whisparr Watched tag and
    the stash-box ID tags. Walks Stash in pages and writes changes per page."""
    stash = Stash(conn)
    raw = (stash.gql("query { configuration { plugins } }")["configuration"]["plugins"] or {}).get(PLUGIN_ID) or {}

    watched_tag = None
    base = api_key = None
    if not raw.get("disableWatchedTag"):
        watched_tag = str(raw.get("watchedTagName") or "").strip() or DEFAULT_TAG
        try:
            base, api_key = whisparr_settings(raw)
        except RuntimeError as e:
            log("w", "Skipping the %s tag: %s" % (watched_tag, e))
            watched_tag = None
    rules = stash_id_tag_rules(raw)
    if not watched_tag and not rules:
        log("w", "No tags to manage: the watched tag and the stash-box ID tags are both off")
        return "Nothing to do: the watched tag and the stash-box ID tags are both off in the plugin settings"

    box_host = BOX_HOSTS["tpdb" if raw.get("useTpdb") else "stashdb"]
    descriptions = {tag: STASH_ID_TAG_DESCRIPTION % _endpoint_key(ep) for tag, ep in rules}
    if watched_tag:
        descriptions[watched_tag] = "Monitored in Whisparr. Managed by the Whisparr Bridge plugin."
    tag_ids = TagIds(stash, log)

    kinds = ["performer", "studio", "scene"]
    totals = {kind: stash.count(kind) for kind in kinds}
    grand_total = max(1, sum(totals.values()))
    log(
        "i",
        "Checking %d performers, %d studios and %d scenes for: %s"
        % (totals["performer"], totals["studio"], totals["scene"], ", ".join(([watched_tag] if watched_tag else []) + [t for t, _ in rules])),
    )
    progress(0.0)

    done = 0
    summary = []
    for kind in kinds:
        seen = 0
        counts = {}
        for items in stash.pages(kind):
            items_tags = {item["id"]: [t["id"] for t in item.get("tags") or []] for item in items}
            wanted = {}

            if watched_tag:
                # Every ID each item has from Whisparr's stash-box (there can be more than one)
                sids_by_item = {}
                for item in items:
                    sids = {
                        s["stash_id"].lower()
                        for s in item.get("stash_ids") or []
                        if s.get("stash_id") and box_host in (s.get("endpoint") or "").lower()
                    }
                    if sids:
                        sids_by_item[item["id"]] = sids
                all_sids = sorted(set().union(*sids_by_item.values())) if sids_by_item else []
                watched = watched_among(base, api_key, kind, all_sids)
                # watched when any of its IDs is monitored in Whisparr
                wanted[watched_tag] = {i for i, sids in sids_by_item.items() if sids & watched}

            for tag, ep in rules:
                wanted[tag] = {item["id"] for item in items if has_id_from(item.get("stash_ids"), ep)}

            # Written per page, so tags appear while the job runs and a stopped job keeps its work.
            for tag, (a, r) in apply_tag_changes(stash, kind, tag_ids, wanted, items_tags, descriptions).items():
                ca, cr = counts.get(tag, (0, 0))
                counts[tag] = (ca + a, cr + r)

            seen += len(items)
            done += len(items)
            progress(done / grand_total)
            if seen % (STASH_PAGE * 20) == 0:
                log("i", "%ss: %d of %d checked so far" % (kind.capitalize(), seen, totals[kind]))

        changes = ", ".join("%s +%d/-%d" % (t, a, r) for t, (a, r) in counts.items() if a or r) or "no changes"
        line = "%ss: %d checked, %s" % (kind.capitalize(), seen, changes)
        log("i", line)
        summary.append(line)

    progress(1.0)
    return "Tag sync done. " + "; ".join(summary)


# Older name, used by the task in earlier versions.
sync_watched_tags = sync_tags
