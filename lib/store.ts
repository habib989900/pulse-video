// Data layer for the Vercel port of DESI PORN.
//
// The Muse version stored two tables in Drizzle + SQLite (app.db):
//   - interactions: likes / saves / follows / watch-history rows
//   - admin_state:  a single JSON payload (site texts, SEO, admin videos,
//                    taxonomy changes) — everything the admin panel manages.
//
// On Vercel there is no bundled SQLite file, so the same two documents
// live as JSON blobs in a Vercel Blob store (private blobs, read/write
// via BLOB_READ_WRITE_TOKEN, which Vercel injects when the store is
// connected to the project). The public shape is unchanged, except
// interactions are PER-VIEWER (2026-11-29): the site has no accounts, so
// each browser gets a stable random viewer id (localStorage) and every
// row carries it — getState returns only that viewer's rows, newest
// first. Rows written before this change have no viewer id and are
// inert (nobody sees them). admin_state is one payload string.
//
// Concurrency: reads are read-modify-write with last-write-wins. That
// matches the traffic this site gets; a lost toggle under simultaneous
// writes is possible but harmless (the button just flips again).
//
// Local development (no Blob token, not on Vercel): the same two
// documents are kept as JSON files under .vercel-data/ (gitignored).

import { get, head, put } from "@vercel/blob";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildEffective, parseAdminState, type AdminState } from "./catalog.js";

export type InteractionKind = "like" | "save" | "follow" | "history" | "dislike";

export interface InteractionRow {
  id: number;
  kind: InteractionKind;
  itemKey: string;
  createdAt: number; // ms epoch
  viewer?: string; // per-viewer id (localStorage "pv-viewer"); rows without one are legacy/global and inert
}

const INTERACTIONS_PATH = "data/interactions.json";
const ADMIN_STATE_PATH = "data/admin-state.json";
/* DMCA / content-removal reports (item 7, 2026-11-29): a visitor's
   takedown report is stored here so the owner can review it in the
   admin panel (Reports section). No email is sent — the form always
   works, even before the owner sets a contact email. */
const REPORTS_PATH = "data/reports.json";

export interface ReportRow {
  id: number;
  createdAt: number;
  name: string;
  email: string;
  url: string;
  work: string;
}

export async function listReports(): Promise<ReportRow[]> {
  const rows = await readJson<ReportRow[]>(REPORTS_PATH, "reports.json", []);
  return [...rows].sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
}

export async function addReport(r: Omit<ReportRow, "id" | "createdAt">): Promise<ReportRow> {
  const rows = await readJson<ReportRow[]>(REPORTS_PATH, "reports.json", []);
  const id = rows.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  const row: ReportRow = { ...r, id, createdAt: Date.now() };
  await writeJson(REPORTS_PATH, "reports.json", [row, ...rows].slice(0, 200));
  return row;
}

export async function deleteReport(id: number): Promise<void> {
  const rows = await readJson<ReportRow[]>(REPORTS_PATH, "reports.json", []);
  await writeJson(REPORTS_PATH, "reports.json", rows.filter((r) => r.id !== id));
}

/* Video comments (item 14, 2026-11-29): real comments visitors write
   on a video page, stored per video so every visitor sees the same
   thread. Capped at 500 per video; the admin panel can delete one. */
const COMMENTS_PATH = "data/comments.json";

export interface CommentRow {
  id: number;
  createdAt: number;
  videoId: string;
  name: string;
  text: string;
}

export async function listComments(videoId: string): Promise<CommentRow[]> {
  const rows = await readJson<CommentRow[]>(COMMENTS_PATH, "comments.json", []);
  return rows.filter((r) => r.videoId === videoId).sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
}

export async function addComment(c: Omit<CommentRow, "id" | "createdAt">): Promise<CommentRow> {
  const rows = await readJson<CommentRow[]>(COMMENTS_PATH, "comments.json", []);
  const id = rows.reduce((m, x) => Math.max(m, x.id), 0) + 1;
  const row: CommentRow = { ...c, id, createdAt: Date.now() };
  const next = [row, ...rows];
  // Cap at 500 comments per video: keep the newest 500 of this video,
  // every other video's comments untouched.
  const perVideo = next.filter((r) => r.videoId === c.videoId).slice(0, 500);
  const others = next.filter((r) => r.videoId !== c.videoId);
  await writeJson(COMMENTS_PATH, "comments.json", [...perVideo, ...others]);
  return row;
}

export async function deleteComment(id: number): Promise<void> {
  const rows = await readJson<CommentRow[]>(COMMENTS_PATH, "comments.json", []);
  await writeJson(COMMENTS_PATH, "comments.json", rows.filter((r) => r.id !== id));
}
/* ---- Raw-text Blob documents (sitemap chunks, 2026-11-29) ----
   Sitemap chunks are stored as plain .xml files, NOT JSON-wrapped,
   one file per catalog version per chunk (see api/sitemap.ts). These
   mirror readJson/writeJson but for raw text. */
export async function readRawText(blobPath: string, localFile: string): Promise<string | null> {
  const local = localDir();
  if (local) {
    try {
      return await readFile(path.join(local, localFile), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }
  const token = blobToken();
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not set — connect a Blob store to the project.");
  const result = await get(blobPath, { access: "private", token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return await new Response(result.stream).text();
}

export async function writeRawText(blobPath: string, localFile: string, text: string, contentType: string): Promise<void> {
  const local = localDir();
  if (local) {
    await mkdir(local, { recursive: true });
    await writeFile(path.join(local, localFile), text, "utf8");
    return;
  }
  const token = blobToken();
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not set — connect a Blob store to the project.");
  await put(blobPath, text, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType,
    token,
  });
}

function blobToken(): string | undefined {
  return process.env.BLOB_READ_WRITE_TOKEN || undefined;
}

function localDir(): string | null {
  // On Vercel (VERCEL=1) always use Blob. Locally without a token,
  // fall back to JSON files so the API can be tested without a store.
  if (process.env.VERCEL) return null;
  if (blobToken()) return null;
  return path.join(process.cwd(), ".vercel-data");
}

async function readJson<T>(blobPath: string, localFile: string, fallback: T): Promise<T> {
  const local = localDir();
  if (local) {
    try {
      const raw = await readFile(path.join(local, localFile), "utf8");
      return JSON.parse(raw) as T;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return fallback;
      throw err;
    }
  }
  const token = blobToken();
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not set — connect a Blob store to the project.");
  // get() returns null when the blob does not exist yet (safe fallback).
  // Any other failure throws: a transient read error must never be
  // mistaken for "empty", or the next write would wipe the document.
  const result = await get(blobPath, { access: "private", token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return fallback;
  const text = await new Response(result.stream).text();
  return JSON.parse(text) as T;
}

async function writeJson(blobPath: string, localFile: string, value: unknown): Promise<void> {
  const local = localDir();
  if (local) {
    await mkdir(local, { recursive: true });
    await writeFile(path.join(local, localFile), JSON.stringify(value), "utf8");
    return;
  }
  const token = blobToken();
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not set — connect a Blob store to the project.");
  await put(blobPath, JSON.stringify(value), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    token,
  });
}

function sortRows(rows: InteractionRow[]): InteractionRow[] {
  return [...rows].sort((a, b) => b.createdAt - a.createdAt || b.id - a.id);
}

export async function listInteractions(viewer?: string): Promise<InteractionRow[]> {
  const rows = await readJson<InteractionRow[]>(INTERACTIONS_PATH, "interactions.json", []);
  /* Per-viewer scoping: a viewer sees only their own rows. A viewer id
     is a short random token; anything else (missing, non-string) matches
     nothing, so legacy global rows never leak into a visitor's state. */
  const scoped = viewer ? rows.filter((r) => r.viewer === viewer) : rows;
  /* A35: drop malformed rows instead of letting one bad row break
     getState or crash a toggle. A row is valid only if its kind is
     one of the four, its key is a non-empty string and its id/time
     are finite numbers. */
  const valid = scoped.filter(
    (r): r is InteractionRow =>
      !!r && typeof r === "object" &&
      (r.kind === "like" || r.kind === "save" || r.kind === "follow" || r.kind === "history" || r.kind === "dislike") &&
      typeof r.itemKey === "string" && r.itemKey.length > 0 &&
      Number.isFinite(r.id) && Number.isFinite(r.createdAt),
  );
  if (valid.length !== scoped.length) {
    console.warn(`[store] dropped ${scoped.length - valid.length} malformed interaction row(s)`);
  }
  return sortRows(valid);
}

// Monotonic row ids: strictly increasing within this process, and
// dominated by wall-clock ms across processes — so sorting by id desc
// is insertion order, exactly like SQLite AUTOINCREMENT in the Muse
// version. (A random suffix would break same-millisecond ordering.)
let lastId = 0;
function nextId(): number {
  const now = Date.now() * 1000;
  lastId = Math.max(lastId + 1, now);
  return lastId;
}

export async function toggleInteraction(kind: InteractionKind, itemKey: string, viewer?: string): Promise<boolean> {
  /* Verify-and-retry (2026-11-29): toggleInteraction and recordHistory
     both read-modify-write the same interactions.json Blob file with
     no locking, so a concurrent history write (video open/play fires
     one) can overwrite a Like — the tap then never sticks, even after
     the refetch. After writing, re-read and confirm the row is in the
     expected state; if a concurrent write clobbered it, redo the
     toggle from the fresh state (up to 3 attempts). Reads use
     useCache:false, so the verify read is fresh, not a stale CDN copy. */
  /* Per-viewer: the toggle reads/writes only this viewer's rows, but the
     document is shared, so the write must preserve other viewers' rows
     (read the full doc, replace only this viewer's slice). */
  let active = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const all = await listInteractions();
    const rows = viewer ? all.filter((r) => r.viewer === viewer) : all;
    const idx = rows.findIndex((r) => r.kind === kind && r.itemKey === itemKey);
    if (idx >= 0) {
      rows.splice(idx, 1);
      active = false;
    } else {
      const now = Date.now();
      rows.unshift({ id: nextId(), kind, itemKey, createdAt: now, ...(viewer ? { viewer } : {}) });
      active = true;
    }
    const others = viewer ? all.filter((r) => r.viewer !== viewer) : [];
    await writeJson(INTERACTIONS_PATH, "interactions.json", sortRows([...rows, ...others]));
    const check = await listInteractions(viewer);
    if (check.some((r) => r.kind === kind && r.itemKey === itemKey) === active) return active;
  }
  /* All retries were clobbered — report the true state so the caller
     never claims a flip that did not stick. */
  const final = await listInteractions(viewer);
  return final.some((r) => r.kind === kind && r.itemKey === itemKey);
}

export async function recordHistory(itemKey: string, viewer?: string): Promise<void> {
  const all = await listInteractions();
  const rows = viewer ? all.filter((r) => r.viewer === viewer) : all;
  const kept = rows.filter((r) => !(r.kind === "history" && r.itemKey === itemKey));
  const now = Date.now();
  kept.unshift({ id: nextId(), kind: "history", itemKey, createdAt: now, ...(viewer ? { viewer } : {}) });
  /* A39: cap watch history at the 200 newest rows PER VIEWER — the
     document grows without bound otherwise, and every getState reads it. */
  const history = kept.filter((r) => r.kind === "history").slice(0, 200);
  const rest = kept.filter((r) => r.kind !== "history");
  const others = viewer ? all.filter((r) => r.viewer !== viewer) : [];
  await writeJson(INTERACTIONS_PATH, "interactions.json", sortRows([...history, ...rest, ...others]));
}

export async function clearHistory(viewer?: string): Promise<void> {
  const rows = await listInteractions();
  await writeJson(
    INTERACTIONS_PATH,
    "interactions.json",
    viewer ? rows.filter((r) => !(r.kind === "history" && r.viewer === viewer)) : rows.filter((r) => r.kind !== "history"),
  );
}

export async function getAdminPayload(): Promise<string | null> {
  const doc = await readJson<{ payload: string } | null>(ADMIN_STATE_PATH, "admin-state.json", null);
  return doc ? doc.payload : null;
}

export async function saveAdminPayload(payload: string): Promise<void> {
  await writeJson(ADMIN_STATE_PATH, "admin-state.json", { payload });
}

export async function resetAdminPayload(): Promise<void> {
  const local = localDir();
  if (local) {
    const { rm } = await import("node:fs/promises");
    await rm(path.join(local, "admin-state.json"), { force: true });
    return;
  }
  const token = blobToken();
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN is not set — connect a Blob store to the project.");
  // No delete-by-pathname in @vercel/blob's small surface used here;
  // writing an explicit empty document is equivalent to "no saved state".
  await put(ADMIN_STATE_PATH, JSON.stringify(null), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    token,
  });
}

/* ---- Warm effective-catalog cache (per-page loading, 2026-11-29) ----
   Every per-page view is a slice of the effective catalog, but
   building it means re-reading + re-parsing the ~3.8 MB admin payload
   and running buildEffective (O(n^2) creator counts) — ~1-4 s per
   request. This module-level cache holds the built effective catalog
   (plus the parsed admin state, for the site view's texts/ads/SEO)
   keyed by the stored document's version, so a warm view request is
   a metadata check + a slice (~10 ms).

   The version key comes from a Blob `head()` (uploadedAt + size;
   an admin save `put`s a new blob, so uploadedAt changes and the
   cache invalidates) when a Blob token is set, and from the local
   file's mtime + size in local mode (no token, not on Vercel).
   head() is never called without a token. A cached entry is reused
   only when the version matches AND it was built < 60 s ago. If
   head() throws (blob missing / transient), a cached entry is served
   stale instead of rebuilding on every request; a read/parse/build
   failure likewise serves the cached entry when one exists, and only
   throws when there is nothing to serve. Concurrent loads share one
   in-flight promise, so two callers never build twice.

   This lives in store.ts, not catalog.ts, on purpose: catalog.ts is
   imported by the Vite client and must stay pure TypeScript (no
   Node APIs, no Blob SDK), while this cache needs node:fs and
   @vercel/blob. Behavior is exactly what the design specifies. */
export type EffectiveCatalog = ReturnType<typeof buildEffective>;

interface EffectiveCacheEntry {
  key: string;
  eff: EffectiveCatalog;
  admin: AdminState;
  builtAt: number; // ms epoch
}

let effectiveCache: EffectiveCacheEntry | null = null;

/* In-flight dedup: concurrent view requests (e.g. api/catalog.ts's
   site view calling getEffective() + getEffectiveAdmin() together)
   share one load instead of each doing their own head() + read +
   parse + buildEffective. */
let effectiveInflight: Promise<EffectiveCacheEntry> | null = null;

async function loadEffectiveInner(): Promise<EffectiveCacheEntry> {
  const local = localDir();
  const token = blobToken();
  let key: string | null = null;
  let headFailed = false;
  if (!local && token) {
    try {
      const meta = await head(ADMIN_STATE_PATH, { token });
      key = `${meta.uploadedAt.getTime()}:${meta.size}`;
    } catch (err) {
      /* A failed head() cannot prove the stored catalog changed, so
         the request falls back to the last built entry below instead
         of paying a full re-read on every request — and a rebuilt
         entry stored under an unmatchable key can never be reused. */
      headFailed = true;
      console.warn("[store] admin-state head() failed, serving cached catalog:", err instanceof Error ? err.message : err);
    }
  } else if (local) {
    try {
      const st = await stat(path.join(local, "admin-state.json"));
      key = `${Math.floor(st.mtimeMs)}:${st.size}`;
    } catch {
      // No local file yet: the default (empty) catalog, keyed as missing.
      key = "missing:0";
    }
  }
  const now = Date.now();
  if (headFailed && effectiveCache) return effectiveCache;
  if (key !== null && effectiveCache && effectiveCache.key === key && now - effectiveCache.builtAt < 60_000) {
    return effectiveCache;
  }
  /* A read/parse/build failure must not 500 every view while a usable
     catalog is already cached — serve the stale entry and log, and
     only throw when there is nothing to serve at all. */
  try {
    const payload = await getAdminPayload();
    const admin = parseAdminState(payload);
    const eff = buildEffective(admin);
    effectiveCache = { key: key ?? `rebuilt:${now}`, eff, admin, builtAt: now };
    return effectiveCache;
  } catch (err) {
    console.error("[store] effective catalog rebuild failed, serving cached catalog:", err instanceof Error ? err.message : err);
    if (effectiveCache) return effectiveCache;
    throw err;
  }
}

async function loadEffective(): Promise<EffectiveCacheEntry> {
  if (effectiveInflight) return effectiveInflight;
  const p = loadEffectiveInner().finally(() => {
    if (effectiveInflight === p) effectiveInflight = null;
  });
  effectiveInflight = p;
  return p;
}

/** The warm effective catalog (buildEffective output). */
export async function getEffective(): Promise<EffectiveCatalog> {
  return (await loadEffective()).eff;
}

/** The parsed admin state behind the cached effective catalog —
    texts, buttons, SEO and ads for the site view — from the same
    cached entry, so the site view pays no second parse. */
export async function getEffectiveAdmin(): Promise<AdminState> {
  return (await loadEffective()).admin;
}

/** The version key of the currently cached effective catalog (Blob
    head uploadedAt:size, or local file mtime:size), or null when no
    entry is cached or the entry was built without a version
    ("rebuilt:<ts>" — a head() failure left the version unknown).
    Sitemap chunk filenames use this so a chunk file always names the
    catalog version it was built from; a null key means "build and
    serve, but do not write a versioned file". Call only after
    getEffective()/getEffectiveAdmin() so the cache is loaded. */
export function getEffectiveVersionKey(): string | null {
  const k = effectiveCache?.key ?? null;
  if (!k || k.startsWith("rebuilt:")) return null;
  return k;
}
