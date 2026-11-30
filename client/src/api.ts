// Typed RPC client for the Vercel port.
//
// Same action surface as the Muse version (server/src/actions.ts), but
// plain HTTP: POST { action, args } to /api/actions, which dispatches
// to the matching handler in lib/actions.ts and returns its JSON.
// No SDK, no codegen — the method types below are the contract.
//
// Per-page loading (2026-11-29): the public site no longer downloads
// the whole catalog. Each view fetches only its own rows from the
// CDN-cached GET /api/catalog?view=… (getView below); the POST actions
// (getHomePersonal / getLibrary / getListing) carry the viewer-specific
// inputs the GETs cannot. The admin panel alone still loads the full
// state (getAdminState).

import type { AdsConfig } from "../../lib/catalog";

export type InteractionKind = "like" | "save" | "follow" | "history" | "dislike";

export interface EmbedStream {
  url: string;
  label: string;
  hls: boolean;
}

export interface EmbedFileResult {
  fileUrl: string | null;
  hdFileUrl: string | null;
  fastLabel: string | null;
  streams: EmbedStream[];
  expiresAt: number | null;
}

export interface ReportRow {
  id: number;
  createdAt: number;
  name: string;
  email: string;
  url: string;
  work: string;
}

export interface ReportInput {
  name: string;
  email: string;
  url: string;
  work: string;
  perjury: true;
}

export interface CommentRow {
  id: number;
  createdAt: number;
  videoId: string;
  name: string;
  text: string;
}

export interface CommentInput {
  videoId: string;
  name: string;
  text: string;
}

export interface ViewerState {
  likes: string[];
  saves: string[];
  follows: string[];
  history: string[];
  dislikes: string[];
}

/* ---- Per-view payloads (the server's toCardVideo shape) ---- */

/* One catalog row: everything a card, the player and the lists need.
   Numeric fields are always numbers on the wire (the server coerces
   a missing value to 0 / 9999 / 0); whether the admin actually
   provided the value travels in the has* flags, so the client can
   hide a missing rating instead of showing "0%". The flags are
   optional so a stale edge-cached response without them still parses
   (toVideo falls back to the old null checks then). tags and featured
   are optional for the same reason. */
export interface CardVideo {
  id: string;
  title: string;
  thumbnailUrl: string | null;
  durationSec: number;
  views: number;
  days: number;
  rating: number;
  hasViews?: boolean;
  hasDate?: boolean;
  hasRating?: boolean;
  category: string;
  creator: string;
  models: string[];
  channel: string | null;
  hd: boolean;
  embedUrl: string | null;
  tags?: string[];
  featured?: boolean;
}

/* FullVideo = CardVideo + the fields only the video page needs
   (description / SEO text / tags are dropped from every other view). */
export interface FullVideo extends CardVideo {
  description: string | null;
  seoDescription: string | null;
  seoTitle: string | null;
  tags: string[];
  /* Generated SEO (server-computed in the video view): title /
     description / keywords from the video's most popular tag +
     category + model. Optional: a stale edge-cached video view
     predates them, and the client falls back to the raw title. */
  genTitle?: string;
  genDescription?: string;
  genKeywords?: string;
}

export interface CreatorRow {
  name: string;
  videos: number;
  followers: string;
  photo: string | null;
}

export interface ChannelRow {
  name: string;
  videos: number | string;
  creator: string;
  g?: [string, string];
}

export interface SiteButton {
  id: string;
  name: string;
  label: string;
  link: string;
}

export interface SiteSeo {
  siteTitle: string;
  metaDescription: string;
  metaKeywords: string;
  ogTitle: string;
  ogDescription: string;
}

export interface SiteData {
  texts: Record<string, string>;
  buttons: SiteButton[];
  seo: SiteSeo;
  ads: AdsConfig;
  categories: { name: string; count: number | string }[];
  /* Taxonomy totals for surfaces that only need a number (the
     Categories tab's Models/Channels/Tags rows, the SEO descriptions).
     Optional: the client renders those rows without a number when the
     server does not send them. */
  modelCount?: number;
  channelCount?: number;
  tagCount?: number;
}

export interface HomeData {
  trending: CardVideo[];
  latest: CardVideo[];
  latestTotal: number;
  topRated: CardVideo[];
  models: CreatorRow[];
  channels: ChannelRow[];
  chipNames: string[];
}

export interface ListingCreatorInfo {
  name: string;
  videos: number;
  followers: string;
  photo: string | null;
}

export interface ListingData {
  name: string;
  videos: CardVideo[];
  total: number;
  page: number;
  totalPages: number;
  related: string[];
  creatorInfo?: ListingCreatorInfo;
  fallback?: CardVideo[];
  exists: boolean;
}

export interface VideoData {
  video: FullVideo | null;
  upNext: CardVideo[];
  moreLikeThis: CardVideo[];
  tagTitleMatches: CardVideo[];
  suggested: CardVideo[];
  because: CardVideo[];
  /* The video page's "Trending now" row. Optional: the client hides
     the row when the server does not send it. */
  trending?: CardVideo[];
}

export interface ModelsData {
  models: CreatorRow[];
  total: number;
  page: number;
  totalPages: number;
}

export interface CategoriesData {
  categories: { name: string; count: number | string; cover: CardVideo | null }[];
}

export interface ChannelsData {
  channels: ChannelRow[];
  total: number;
  page: number;
  totalPages: number;
}

export interface TagsData {
  tags: { name: string; count: number }[];
}

export interface SuggestData {
  videos: CardVideo[];
  models: CreatorRow[];
  tags: string[];
}

export interface PersonalData {
  recommended: CardVideo[];
  becauseCat: string;
  because: CardVideo[];
}

export interface LibraryData {
  videos: CardVideo[];
  creators: CreatorRow[];
}

export interface ListingParams {
  kind: string;
  slug: string;
  sort: string;
  page: number;
  len?: string;
  quality?: string;
  added?: string;
  incl?: string[];
  excl?: string[];
  period?: string;
}

/* AbortSignal.timeout() needs Chrome 103+ / Safari 16+ — the old
   Android System WebView on some phones (the same old engine that
   predates CSS @layer) does not have it, so every api.call() threw
   "AbortSignal.timeout is not a function" there and likes, saves
   and dislikes could never be sent. Fall back to a manual
   AbortController, which has existed since Chrome 66. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const c = new AbortController();
  window.setTimeout(() => c.abort(), ms);
  return c.signal;
}

/* Per-viewer identity (2026-11-29): the site has no accounts, so each
   browser gets a stable random id in localStorage. Likes, saves,
   follows and watch history are scoped to it server-side — without this
   every visitor saw everyone else's likes and history. */
export function viewerId(): string {
  try {
    const k = "pv-viewer";
    let v = window.localStorage.getItem(k);
    if (!v) {
      v = (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
        ? crypto.randomUUID()
        : `pv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(k, v);
    }
    return v;
  } catch {
    return "pv-anon";
  }
}

async function call<T>(action: string, args: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, args }),
      /* The serverless function caps at ~10s of work; a hung request
         must fail loudly instead of spinning forever. */
      signal: timeoutSignal(15000),
    });
  } catch (e) {
    /* The manual-controller fallback aborts with AbortError rather
       than TimeoutError — both mean the request timed out. */
    if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new Error("Request timed out — please try again");
    }
    throw e;
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed: ${res.status}`);
  }
  return data as T;
}

/* CDN-cached per-view GET (per-page loading, 2026-11-29): GET
   /api/catalog?view=… returns only that view's rows, and the edge
   caches it (public, max-age=60, s-maxage=60,
   stale-while-revalidate=86400), so 50k–100k concurrent readers are
   served from the edge instead of invoking a function each. Empty
   params are omitted: a filter of "Any" is no filter, and the server
   treats a missing param as unset. A non-OK status throws
   `catalog <status>` — the video page reads a 404 from that message
   to tell an unknown video id from a failed load. */
async function getView<T>(view: string, params: Record<string, string | number | undefined>): Promise<T> {
  const qs = new URLSearchParams({ view });
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }
  const res = await fetch(`/api/catalog?${qs.toString()}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  return (await res.json()) as T;
}

/* Listing filters as URL params: "Any" / "Any time" mean no filter
   and are omitted; incl/excl lists ride as one comma-joined param. */
function listingQueryParams(p: ListingParams): Record<string, string | number | undefined> {
  return {
    kind: p.kind,
    slug: p.slug,
    sort: p.sort,
    page: p.page,
    len: p.len === "Any" ? undefined : p.len,
    quality: p.quality === "Any" ? undefined : p.quality,
    added: p.added === "Any time" ? undefined : p.added,
    incl: p.incl?.length ? p.incl.join(",") : undefined,
    excl: p.excl?.length ? p.excl.join(",") : undefined,
    period: p.period,
  };
}

export const api = {
  getState: (): Promise<ViewerState> => call("getState", { viewer: viewerId() }),
  getAdminState: (_args: Record<string, never>): Promise<{ payload: string | null }> =>
    call("getAdminState", _args),
  /* Site-wide text/ads/SEO + category names (~15 KB). index.html
     boot-prefetches this exact request while the JS bundle is still
     downloading; take that stashed promise for the first call only,
     falling through to a normal request on rejection. */
  getSite: async (): Promise<SiteData> => {
    const w = window as unknown as { __pvBootSite?: Promise<SiteData> };
    if (w.__pvBootSite) {
      const boot = w.__pvBootSite;
      delete w.__pvBootSite;
      try {
        return await boot;
      } catch {
        /* fall through to a normal request below */
      }
    }
    return getView<SiteData>("site", {});
  },
  /* Home rows (~40 KB). Same boot-prefetch pattern as getSite: the
     first call is always the defaults (chip "All", 6 latest), which
     is exactly what index.html prefetches. */
  getHome: async (args: { chip: string; latestCount: number }): Promise<HomeData> => {
    const w = window as unknown as { __pvBootHome?: Promise<HomeData> };
    if (w.__pvBootHome) {
      const boot = w.__pvBootHome;
      delete w.__pvBootHome;
      try {
        return await boot;
      } catch {
        /* fall through to a normal request below */
      }
    }
    return getView<HomeData>("home", { chip: args.chip, latestCount: args.latestCount });
  },
  getListing: (p: ListingParams): Promise<ListingData> =>
    getView<ListingData>("listing", listingQueryParams(p)),
  /* POST variant of the listing GET: same params + the watched ids in
     the body (a GET cannot carry them). Used when Hide watched is ON,
     and for the Recommended feed, which is scored from this browser's
     history/likes/saves/follows; the common case stays on the cached GET.
     incl/excl ride as ARRAYS here — the getListing zod schema requires
     arrays, and spreading the GET-shaped helper would send one
     comma-joined string and 400. */
  getListingPost: (p: ListingParams & { watchedIds: string[]; history?: string[]; likes?: string[]; saves?: string[]; follows?: string[] }): Promise<ListingData> => {
    const params = listingQueryParams(p);
    /* incl/excl ride as ARRAYS here — the getListing zod schema
       requires arrays, and the GET-shaped helper joins them into one
       comma-separated string, which would 400. */
    delete params.incl;
    delete params.excl;
    return call("getListing", { ...params, incl: p.incl ?? [], excl: p.excl ?? [], watchedIds: p.watchedIds, history: p.history ?? [], likes: p.likes ?? [], saves: p.saves ?? [], follows: p.follows ?? [] });
  },
  getVideo: (args: { id: string }): Promise<VideoData> =>
    getView<VideoData>("video", { id: args.id }),
  getModels: (args: { letter: string; page: number }): Promise<ModelsData> =>
    getView<ModelsData>("models", { letter: args.letter, page: args.page }),
  getCategories: (): Promise<CategoriesData> => getView<CategoriesData>("categories", {}),
  getChannels: (args: { q: string; page: number }): Promise<ChannelsData> =>
    getView<ChannelsData>("channels", { q: args.q, page: args.page }),
  getTags: (args: { letter: string }): Promise<TagsData> =>
    getView<TagsData>("tags", { letter: args.letter }),
  getSuggest: (args: { q: string }): Promise<SuggestData> =>
    getView<SuggestData>("suggest", { q: args.q }),
  /* Viewer-specific home rows (Recommended / Because you watch),
     scored from this browser's history, likes, saves and follows. */
  getHomePersonal: (args: { history: string[]; likes: string[]; saves: string[]; follows: string[] }): Promise<PersonalData> =>
    call("getHomePersonal", { ...args }),
  /* Profile / History rows + creator photos, by id and by name. */
  getLibrary: (args: { ids: string[]; names: string[] }): Promise<LibraryData> =>
    call("getLibrary", { ...args }),
  toggleInteraction: (args: { kind: InteractionKind; itemKey: string }): Promise<{ active: boolean }> =>
    call("toggleInteraction", { ...args, viewer: viewerId() }),
  recordHistory: (args: { itemKey: string }): Promise<{ ok: true }> => call("recordHistory", { ...args, viewer: viewerId() }),
  clearHistory: (): Promise<{ ok: true }> => call("clearHistory", { viewer: viewerId() }),
  verifyAdminCode: (args: { code: string }): Promise<{ admin: boolean; token: string | null }> =>
    call("verifyAdminCode", args),
  saveAdminState: (args: { payload: string; token: string }): Promise<{ ok: true }> =>
    call("saveAdminState", args),
  resetAdminState: (args: { token: string }): Promise<{ ok: true }> => call("resetAdminState", args),
  resolveEmbedFile: (args: { embedUrl: string }): Promise<EmbedFileResult> =>
    call("resolveEmbedFile", args),
  /* DMCA / content-removal reports (item 7): anyone can file one;
     the admin reads and deletes them from the Reports section. */
  submitReport: (args: ReportInput): Promise<{ ok: true }> => call("submitReport", { ...args }),
  listReports: (args: { token: string }): Promise<{ reports: ReportRow[] }> => call("listReports", args),
  deleteReport: (args: { token: string; id: number }): Promise<{ ok: true }> => call("deleteReport", args),
  /* Video comments (item 14): anyone can read and write; delete is admin-only. */
  submitComment: (args: CommentInput): Promise<{ ok: true; id: number }> => call("submitComment", { ...args }),
  listComments: (args: { videoId: string }): Promise<{ comments: CommentRow[] }> => call("listComments", args),
  deleteComment: (args: { token: string; id: number }): Promise<{ ok: true }> => call("deleteComment", args),
};
