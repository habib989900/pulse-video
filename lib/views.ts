// Per-page view builders (2026-11-29) — the server side of per-page
// loading. Every function here is a pure function over the effective
// catalog (buildEffective output) plus request params, ported
// verbatim from the client logic in client/src/App.tsx (same order,
// same picks, same weights). api/catalog.ts (GET views) and
// lib/actions.ts (getHomePersonal / getLibrary / getListing) both
// import from here — the logic lives in exactly one place.
//
// No client-only imports: only lib/catalog.ts. Nothing here reads
// the Blob or the filesystem; callers pass in the warm effective
// catalog from getEffective() (lib/store.ts).

import {
  buildEffective,
  slugify,
  toCardVideo,
  toChannelRow,
  toCreatorRow,
  toFullVideo,
  type AdminState,
  type CardVideo,
  type ChannelRow,
  type CreatorRow,
  type FullVideo,
  type Video,
} from "./catalog.js";

export type Effective = ReturnType<typeof buildEffective>;

export const PAGE_SIZE = 12;

export interface PersonalSignals {
  history: string[];
  likes: string[];
  saves: string[];
  follows: string[];
}

export const EMPTY_SIGNALS: PersonalSignals = { history: [], likes: [], saves: [], follows: [] };

const titleCase = (s: string) => s.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/* ---- Row builders, ported from App.tsx ~2810-2855 ---- */

export function hashStr(t: string): number {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function rotateList<T>(arr: T[], n: number): T[] {
  return arr.length === 0 ? arr : [...arr.slice(n % arr.length), ...arr.slice(0, n % arr.length)];
}

export function capPerChannel(list: Video[], maxPer = 2): Video[] {
  const seen = new Map<string, number>();
  return list.filter((v) => {
    const c = (v.channel || "").toLowerCase();
    const n = (seen.get(c) ?? 0) + 1;
    seen.set(c, n);
    return n <= maxPer;
  });
}

export function diversify(list: Video[], n: number, seed: number, exclude: Set<string> = new Set()): Video[] {
  return capPerChannel(rotateList(list.filter((v) => !exclude.has(v.id)), seed)).slice(0, n);
}

/* ---- Shared sorted lists (App.tsx newest / trending / topRated) ---- */

const byViews = (videos: Video[]) => [...videos].sort((a, b) => b.views - a.views);
const byNewest = (videos: Video[]) => [...videos].sort((a, b) => a.days - b.days);
const byRating = (videos: Video[]) => [...videos].sort((a, b) => b.rating - a.rating || b.views - a.views);

/* ---- Site view ---- */

export interface SiteView {
  texts: Record<string, string>;
  buttons: AdminState["buttons"];
  seo: AdminState["seo"];
  ads: AdminState["ads"];
  categories: { name: string; count: string }[];
  modelCount: number;
  channelCount: number;
  tagCount: number;
}

export function buildSiteView(eff: Effective, admin: AdminState): SiteView {
  return {
    texts: admin.texts,
    buttons: admin.buttons,
    seo: admin.seo,
    ads: admin.ads,
    categories: eff.categories.map((c) => ({ name: c.name, count: c.count })),
    /* Taxonomy totals for the drawer rows + SEO descriptions: models
       and channels that actually have videos; every tag comes from a
       video, so the tag total is the whole list. */
    modelCount: eff.creators.filter((c) => c.videos > 0).length,
    channelCount: eff.channels.filter((c) => Number(c.videos) > 0).length,
    tagCount: eff.tags.length,
  };
}

/* ---- Home view ---- */

export interface HomeView {
  trending: CardVideo[];
  latest: CardVideo[];
  latestTotal: number;
  topRated: CardVideo[];
  models: CreatorRow[];
  channels: ChannelRow[];
  chipNames: string[];
}

export function buildHomeView(eff: Effective, chip: string, latestCount: number): HomeView {
  const videos = eff.videos;
  const newest = byNewest(videos);
  const trending = byViews(videos).slice(0, 6);
  /* A chip matches the same rule as a category listing page (the
     video's category, or one of its tags). */
  const latestBase = chip === "All" ? newest : newest.filter((v) => v.category === chip || v.tags.includes(chip.toLowerCase()));
  const topRated = byRating(videos).slice(0, 9);
  const models = eff.creators.filter((c) => c.videos > 0).slice(0, 12).map(toCreatorRow);
  const channels = eff.channels.filter((ch) => Number(ch.videos) > 0).map(toChannelRow);
  /* Home category chips: the categories that actually have videos,
     busiest first. Falls back to the first catalog categories when
     nothing has a count yet. */
  const withVideos = [...eff.categories]
    .filter((c) => Number(c.count) > 0)
    .sort((a, b) => Number(b.count) - Number(a.count))
    .slice(0, 11)
    .map((c) => c.name);
  const chipNames = ["All", ...(withVideos.length ? withVideos : eff.categories.slice(0, 11).map((c) => c.name))];
  return {
    trending: trending.map(toCardVideo),
    latest: latestBase.slice(0, latestCount).map(toCardVideo),
    latestTotal: latestBase.length,
    topRated: topRated.map(toCardVideo),
    models,
    channels,
    chipNames,
  };
}

/* ---- Recommended / Because (App.tsx ~2885-2895, ~2920-2944) ---- */

/* "Recommended for you": score unwatched videos from the viewer's own
   signals — liked videos weigh most, saved next, watched and followed
   models less — plus a small popularity/quality nudge. */
export function recommendedList(eff: Effective, signals: PersonalSignals): Video[] {
  const { history, likes, saves, follows } = signals;
  const videos = eff.videos;
  const watched = new Set(history);
  const likedSet = new Set(likes);
  const savedSet = new Set(saves);
  const byId = (id: string) => videos.find((v) => v.id === id);
  const seed: Video[] = [];
  for (const v of videos) if (likedSet.has(v.id) || savedSet.has(v.id)) seed.push(v);
  for (const id of history.slice(0, 5)) {
    const v = byId(id);
    if (v) seed.push(v);
  }
  const catW = new Map<string, number>();
  const tagW = new Map<string, number>();
  const creatorW = new Map<string, number>();
  for (const v of seed) {
    const w = likedSet.has(v.id) ? 3 : savedSet.has(v.id) ? 2 : 1;
    if (v.category) catW.set(v.category, (catW.get(v.category) ?? 0) + w);
    for (const t of v.tags) tagW.set(t, (tagW.get(t) ?? 0) + w);
    creatorW.set(v.creator, (creatorW.get(v.creator) ?? 0) + w);
    for (const m of v.models ?? []) creatorW.set(m, (creatorW.get(m) ?? 0) + w);
  }
  for (const f of follows) creatorW.set(f, (creatorW.get(f) ?? 0) + 2);
  return videos
    .filter((v) => !watched.has(v.id))
    .map((v) => {
      let s = 0;
      s += (catW.get(v.category) ?? 0) * 2;
      for (const t of v.tags) s += tagW.get(t) ?? 0;
      s += (creatorW.get(v.creator) ?? 0) * 2;
      for (const m of v.models ?? []) s += creatorW.get(m) ?? 0;
      s += Math.log10(v.views + 10) * 0.5 + v.rating / 100;
      return { v, s };
    })
    .sort((a, b) => b.s - a.s)
    .slice(0, 6)
    .map(({ v }) => v);
}

/* "Because you watch" follows the last watched video's category —
   unless that video has no real category, where its first tag names
   the section instead. Slice (2, 11): 9 items, as in the client. */
export function becauseFor(eff: Effective, history: string[]): { becauseCat: string; because: Video[] } {
  const videos = eff.videos;
  const histVid = history[0] ? videos.find((v) => v.id === history[0]) : undefined;
  const becauseCat = histVid
    ? histVid.category !== "Uncategorized"
      ? histVid.category
      : histVid.tags[0]
        ? titleCase(histVid.tags[0])
        : "Travel"
    : "Travel";
  const match = (v: Video) => v.category === becauseCat || v.tags.includes(becauseCat.toLowerCase());
  const inCat = videos.filter(match).sort((a, b) => b.views - a.views);
  const rest = videos.filter((v) => !match(v)).sort((a, b) => b.views - a.views);
  return { becauseCat, because: [...inCat, ...rest].slice(2, 11) };
}

export interface PersonalView {
  recommended: CardVideo[];
  becauseCat: string;
  because: CardVideo[];
}

export function buildPersonalView(eff: Effective, signals: PersonalSignals): PersonalView {
  const { becauseCat, because } = becauseFor(eff, signals.history);
  return {
    recommended: recommendedList(eff, signals).map(toCardVideo),
    becauseCat,
    because: because.map(toCardVideo),
  };
}

/* ---- Listing (App.tsx listingVideos ~2947-2969, sort + filters ~3755-3775) ---- */

export type ListingKind = "search" | "tag" | "category" | "creator" | "channel" | "feed";
export type ListPeriod = "all" | "today" | "week" | "month";

export function listingBase(
  eff: Effective,
  kind: ListingKind,
  name: string,
  period: ListPeriod,
  personal: PersonalSignals = EMPTY_SIGNALS,
): Video[] {
  const videos = eff.videos;
  if (kind === "search") {
    /* The listing name comes from the URL slug, so "k-pop" arrives as
       "K Pop" (space) while titles keep the hyphen — normalise hyphens
       to spaces on both sides. */
    const norm = (s: string) => s.toLowerCase().replace(/-/g, " ");
    const q = norm(name);
    return videos.filter(
      (v) => norm(v.title).includes(q) || norm(v.category) === q || v.tags.some((t) => norm(t).includes(q)) || norm(v.creator).includes(q),
    );
  }
  if (kind === "tag") {
    const q = name.toLowerCase();
    return videos.filter((v) => v.tags.includes(q) || v.category.toLowerCase() === q);
  }
  if (kind === "category") return videos.filter((v) => v.category === name || v.tags.includes(name.toLowerCase()));
  if (kind === "creator") return videos.filter((v) => v.creator === name || v.models.includes(name));
  if (kind === "channel") {
    const ch = eff.channels.find((c) => c.name === name);
    return ch ? videos.filter((v) => v.creator === ch.creator || v.channel === ch.name) : [];
  }
  let feed: Video[];
  if (name === "Recommended") feed = recommendedList(eff, personal);
  else if (name === "Trending") feed = byViews(videos);
  else if (name === "New") feed = byNewest(videos);
  else if (name === "Top rated") feed = byRating(videos);
  else if (name === "Longest") feed = [...videos].sort((a, b) => b.durationSec - a.durationSec);
  else return videos;
  /* Period filter (feed listings only): days is 0 for today's videos. */
  if (period === "today") return feed.filter((v) => v.days <= 0);
  if (period === "week") return feed.filter((v) => v.days <= 7);
  if (period === "month") return feed.filter((v) => v.days <= 30);
  return feed;
}

/* The sort dropdown: "Most relevant" (search default) and any unknown
   value apply no sort — the base keeps catalog order. */
export function applySort(list: Video[], sort: string): Video[] {
  const out = [...list];
  if (sort === "Most viewed" || sort === "Popular") out.sort((a, b) => b.views - a.views);
  else if (sort === "Trending") out.sort((a, b) => b.views / (b.days + 1) - a.views / (a.days + 1));
  else if (sort === "Top rated") out.sort((a, b) => b.rating - a.rating || b.views - a.views);
  else if (sort === "Longest") out.sort((a, b) => b.durationSec - a.durationSec);
  else if (sort === "Newest") out.sort((a, b) => a.days - b.days);
  return out;
}

export interface ListingFilters {
  len: string;
  quality: string;
  added: string;
  incl: string[];
  excl: string[];
}

export const NO_FILTERS: ListingFilters = { len: "Any", quality: "Any", added: "Any time", incl: [], excl: [] };

export function applyFilters(list: Video[], f: ListingFilters): Video[] {
  let out = list;
  if (f.len === "Under 5 min") out = out.filter((v) => v.durationSec < 300);
  else if (f.len === "5–10 min") out = out.filter((v) => v.durationSec >= 300 && v.durationSec < 600);
  else if (f.len === "10–20 min") out = out.filter((v) => v.durationSec >= 600 && v.durationSec < 1200);
  else if (f.len === "20–40 min") out = out.filter((v) => v.durationSec >= 1200 && v.durationSec < 2400);
  else if (f.len === "Over 40 min") out = out.filter((v) => v.durationSec >= 2400);
  if (f.quality === "Full HD 1080p") out = out.filter((v) => v.hd);
  if (f.added === "Today") out = out.filter((v) => v.days <= 1);
  else if (f.added === "This week") out = out.filter((v) => v.days <= 7);
  else if (f.added === "This month") out = out.filter((v) => v.days <= 30);
  else if (f.added === "This year") out = out.filter((v) => v.days <= 365);
  if (f.incl.length) out = out.filter((v) => f.incl.includes(v.category));
  if (f.excl.length) out = out.filter((v) => !f.excl.includes(v.category));
  return out;
}

export function defaultSortFor(kind: ListingKind, name: string): string {
  if (kind === "search") return "Most relevant";
  if (kind === "feed") return name === "Trending" ? "Popular" : name === "Top rated" ? "Top rated" : name === "Longest" ? "Longest" : "Newest";
  return "Newest";
}

const FEED_BY_SLUG: Record<string, string> = {
  "most-popular": "Trending",
  "top-rated": "Top rated",
  "latest-updates": "New",
  longest: "Longest",
  recommended: "Recommended",
  /* The client sends slugify(listing.name) for feed listings, so the
     canonical feed names arrive slugified too ("Trending" -> "trending",
     "New" -> "new") — without these two keys those routes 404. */
  trending: "Trending",
  new: "New",
};
const FEED_NAMES = ["Trending", "Top rated", "New", "Longest", "Recommended"];

/* Resolve a URL slug to the canonical listing name, the way applyRoute
   does: taxonomy kinds match slugify(name); a miss is exists:false.
   Search never misses (the query IS the name); a slugified query
   decodes the way fromSlug does ("k-pop-trio" -> "K Pop Trio"), while
   a raw query keeps its own text. */
export function resolveListingName(eff: Effective, kind: ListingKind, slug: string): { name: string; exists: boolean } {
  const s = (slug ?? "").trim();
  if (kind === "search") {
    if (/^[a-z0-9-]+$/.test(s)) return { name: titleCase(s.replace(/-/g, " ")), exists: true };
    return { name: s, exists: true };
  }
  if (kind === "feed") {
    const bySlug = FEED_BY_SLUG[s];
    if (bySlug) return { name: bySlug, exists: true };
    if (FEED_NAMES.includes(s)) return { name: s, exists: true };
    return { name: s, exists: false };
  }
  const pool: { name: string }[] =
    kind === "category" ? eff.categories : kind === "creator" ? eff.creators : kind === "channel" ? eff.channels : eff.tags;
  const hit = pool.find((x) => slugify(x.name) === s || x.name === s);
  if (hit) return { name: hit.name, exists: true };
  return { name: titleCase(s.replace(/-/g, " ")), exists: false };
}

/* Related searches (App.tsx relatedFor): the base list's tags first,
   then every other tag, minus the listing's own name, capped at 8.
   The base is the unfiltered listing (sort/filters/hide-watched do
   not change it) — period applies for feeds, as in listingVideos. */
export function relatedFor(eff: Effective, base: Video[], listingName: string): string[] {
  const pool = Array.from(new Set(base.flatMap((v) => v.tags)));
  const fill = eff.tags.map((t) => t.name).filter((t) => !pool.includes(t));
  return [...pool, ...fill].filter((t) => t.toLowerCase() !== listingName.toLowerCase()).slice(0, 8);
}

export interface ListingView {
  name: string;
  videos: CardVideo[];
  total: number;
  page: number;
  totalPages: number;
  related: string[];
  creatorInfo?: CreatorRow;
  fallback?: CardVideo[];
  exists: boolean;
}

export interface ListingViewParams {
  kind: ListingKind;
  slug: string;
  sort?: string;
  page?: number;
  len?: string;
  quality?: string;
  added?: string;
  incl?: string[];
  excl?: string[];
  period?: string;
  watchedIds?: string[];
  personal?: PersonalSignals;
}

export function buildListingView(eff: Effective, p: ListingViewParams): ListingView {
  const { name, exists } = resolveListingName(eff, p.kind, p.slug);
  const period: ListPeriod = p.period === "today" || p.period === "week" || p.period === "month" ? p.period : "all";
  /* An unresolved slug lists nothing: the client 404s that route
     instead of listing whatever happens to match the decoded name. */
  const base = exists ? listingBase(eff, p.kind, name, period, p.personal) : [];
  const sorted = applySort(base, p.sort && p.sort.length ? p.sort : defaultSortFor(p.kind, name));
  const filtered = applyFilters(sorted, {
    len: p.len ?? NO_FILTERS.len,
    quality: p.quality ?? NO_FILTERS.quality,
    added: p.added ?? NO_FILTERS.added,
    incl: p.incl ?? [],
    excl: p.excl ?? [],
  });
  const watched = new Set(p.watchedIds ?? []);
  const list = watched.size ? filtered.filter((v) => !watched.has(v.id)) : filtered;
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, p.page ?? 1), totalPages);
  const view: ListingView = {
    name,
    videos: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(toCardVideo),
    total,
    page,
    totalPages,
    related: relatedFor(eff, base, name),
    exists,
  };
  if (p.kind === "creator") {
    const c = eff.creators.find((x) => x.name === name);
    if (c) view.creatorInfo = toCreatorRow(c);
  }
  /* The "No videos here yet" fallback (top rated, 4): shown exactly
     when the unfiltered base is empty — not when filters merely
     exclude everything (that state gets "No videos match these
     filters" + Clear filters instead). */
  if (base.length === 0) view.fallback = byRating(eff.videos).slice(0, 4).map(toCardVideo);
  return view;
}

/* ---- Video view (App.tsx upNext / moreLikeThis / tagTitleMatches /
   suggested / becauseVideoList, same order, same picks) ---- */

export interface VideoView {
  video: FullVideo;
  upNext: CardVideo[];
  moreLikeThis: CardVideo[];
  tagTitleMatches: CardVideo[];
  suggested: CardVideo[];
  because: CardVideo[];
  trending: CardVideo[];
}

export function buildVideoView(eff: Effective, id: string, brand: string): VideoView | null {
  const current = eff.videos.find((v) => v.id === id);
  if (!current) return null;
  const videos = eff.videos;
  const relSeed = hashStr(current.id);
  const upNext = (() => {
    const pool = videos.filter(
      (v) =>
        v.id !== current.id &&
        (v.category === current.category ||
          (current.creator != null && v.creator === current.creator) ||
          current.models.includes(v.creator ?? "")),
    );
    const picked = diversify(pool, 4, relSeed);
    const trending = [...videos].filter((v) => v.id !== current.id).sort((a, b) => b.views - a.views);
    return [...picked, ...diversify(trending, 6 - picked.length, relSeed + 7, new Set(picked.map((v) => v.id)))];
  })();
  const moreLikeThis = diversify(
    videos.filter((v) => v.id !== current.id && v.category === current.category),
    8,
    relSeed + 3,
    new Set(upNext.map((v) => v.id)),
  );
  /* Videos matched by shared tags and title words. Each shared tag
     scores 2, each shared significant title word scores 1; ties break
     by views. */
  const tagTitleMatches = (() => {
    const stop = new Set([
      "the", "and", "with", "for", "from", "your", "you", "this", "that", "video", "videos", "free", "watch", "online", "best",
      "full", "part", "vol", "hd",
    ]);
    const words = (t: string) =>
      t
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !stop.has(w));
    const curTags = new Set(current.tags.map((t) => t.toLowerCase()));
    const curWords = new Set(words(current.title));
    const seen = new Set([...upNext, ...moreLikeThis].map((v) => v.id));
    const scored = videos
      .filter((v) => v.id !== current.id && !seen.has(v.id))
      .map((v) => {
        const sharedTags = v.tags.filter((t) => curTags.has(t.toLowerCase())).length;
        const sharedWords = words(v.title).filter((w) => curWords.has(w)).length;
        return { v, score: sharedTags * 2 + sharedWords };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.v.views - a.v.views);
    return diversify(
      scored.map((x) => x.v),
      6,
      relSeed + 5,
      new Set(),
    );
  })();
  const suggested = (() => {
    const exclude = new Set([...upNext, ...moreLikeThis, ...tagTitleMatches].map((v) => v.id));
    const byRatingList = [...videos]
      .filter((v) => v.id !== current.id && !exclude.has(v.id))
      .sort((a, b) => b.rating - a.rating || b.views - a.views);
    return diversify(byRatingList, 5, relSeed + 11);
  })();
  /* "Because you watch" on the video page. becauseTag is the current
     video's first tag; with no tags it falls back to the home
     becauseCat, which needs watch history — the GET has none, so the
     empty-history default "Travel" stands in. */
  const because = (() => {
    const becauseTag = current.tags[0] ?? "Travel";
    const exclude = new Set([...upNext, ...moreLikeThis, ...tagTitleMatches, ...suggested].map((v) => v.id));
    const pool = videos.filter((v) => v.id !== current.id && (v.tags.includes(becauseTag) || v.category === current.category));
    return diversify(pool, 4, relSeed + 13, exclude);
  })();
  return {
    video: toFullVideo(current, eff.tags, brand),
    upNext: upNext.map(toCardVideo),
    moreLikeThis: moreLikeThis.map(toCardVideo),
    tagTitleMatches: tagTitleMatches.map(toCardVideo),
    suggested: suggested.map(toCardVideo),
    because: because.map(toCardVideo),
    /* The video page's "Trending now" row (the design doc's video
       shape lists only the 5 suggestion rows, but the old page also
       rendered this row): top 6 by views, exactly as the old page's
       trending memo — no exclusion of the video being watched. */
    trending: byViews(videos).slice(0, 6).map(toCardVideo),
  };
}

/* ---- Models / Categories / Channels / Tags tabs ---- */

export interface ModelsView {
  models: CreatorRow[];
  total: number;
  page: number;
  totalPages: number;
}

function letterFilter<T extends { name: string }>(rows: T[], letter: string): T[] {
  const l = letter.toUpperCase();
  if (l === "POPULAR") return rows;
  if (l === "0-9") return rows.filter((r) => /^[0-9]/.test(r.name));
  if (l === "#") return rows.filter((r) => !/^[a-z0-9]/i.test(r.name));
  return rows.filter((r) => r.name.toUpperCase().startsWith(l));
}

function paginate<T>(rows: T[], page: number): { slice: T[]; total: number; page: number; totalPages: number } {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return { slice: rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), total, page: safePage, totalPages };
}

export function buildModelsView(eff: Effective, letter: string, page: number): ModelsView {
  /* Models-tab letter filter (same LETTERS row as the Tags tab):
     "Popular" keeps the most-videos order; a letter shows only the
     models whose name starts with it. Only models with videos. */
  const shown = letterFilter(
    eff.creators.filter((c) => c.videos > 0),
    letter,
  );
  const { slice, total, page: safePage, totalPages } = paginate(shown, page);
  return { models: slice.map(toCreatorRow), total, page: safePage, totalPages };
}

export interface CategoriesView {
  categories: { name: string; count: string; cover: CardVideo | null }[];
}

export function buildCategoriesView(eff: Effective): CategoriesView {
  /* Each category's cover: the most-viewed video in that category
     (first one with a thumbnail), never repeating a cover another
     category already took. Same rule as the category count and the
     category listing: the video's category, or one of its tags. */
  const used = new Set<string>();
  const categories = eff.categories.map((c) => {
    const pool = eff.videos.filter((v) => v.category === c.name || v.tags.includes(c.name.toLowerCase()));
    const sorted = [...pool].sort((a, b) => b.views - a.views);
    const top = sorted.find((v) => v.thumbnailUrl && !used.has(v.id)) ?? sorted.find((v) => !used.has(v.id));
    if (top) used.add(top.id);
    return { name: c.name, count: c.count, cover: top ? toCardVideo(top) : null };
  });
  return { categories };
}

export interface ChannelsView {
  channels: ChannelRow[];
  total: number;
  page: number;
  totalPages: number;
}

export function buildChannelsView(eff: Effective, q: string, page: number): ChannelsView {
  const filtered = eff.channels
    .filter((ch) => Number(ch.videos) > 0)
    .filter((ch) => !q.trim() || ch.name.toLowerCase().includes(q.trim().toLowerCase()));
  const { slice, total, page: safePage, totalPages } = paginate(filtered, page);
  return { channels: slice.map(toChannelRow), total, page: safePage, totalPages };
}

export interface TagsView {
  tags: { name: string; count: number }[];
}

export function buildTagsView(eff: Effective, letter: string): TagsView {
  /* ALL matching rows (no pagination; the tab shows all rows).
     "Popular" sorts by count, like the client. */
  const l = letter.toUpperCase();
  const shown =
    l === "POPULAR"
      ? [...eff.tags].sort((a, b) => b.count - a.count)
      : letterFilter(eff.tags, letter);
  return { tags: shown.map((t) => ({ name: t.name, count: t.count })) };
}

/* ---- Search suggestions (App.tsx suggestions memo) ---- */

export interface SuggestView {
  videos: CardVideo[];
  models: CreatorRow[];
  tags: string[];
}

export function buildSuggestView(eff: Effective, qRaw: string): SuggestView {
  const q = qRaw.trim().toLowerCase();
  if (q.length < 2) return { videos: [], models: [], tags: [] };
  return {
    videos: eff.videos
      .filter(
        (v) =>
          v.title.toLowerCase().includes(q) ||
          v.creator.toLowerCase().includes(q) ||
          v.tags.some((t) => t.includes(q)) ||
          v.category.toLowerCase().includes(q),
      )
      .sort((a, b) => b.views - a.views)
      .slice(0, 5)
      .map(toCardVideo),
    models: eff.creators
      .filter((c) => c.name.toLowerCase().includes(q))
      .sort((a, b) => b.videos - a.videos)
      .slice(0, 3)
      .map(toCreatorRow),
    tags: eff.tags
      .filter((t) => t.name.toLowerCase().includes(q))
      .slice(0, 3)
      .map((t) => t.name),
  };
}

/* ---- Library (profile / history byId lookups + Following photos) ---- */

export interface LibraryView {
  videos: CardVideo[];
  creators: CreatorRow[];
}

export function buildLibraryView(eff: Effective, ids: string[], names: string[]): LibraryView {
  const seenIds = new Set<string>();
  const videos: CardVideo[] = [];
  for (const id of ids) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const v = eff.videos.find((x) => x.id === id);
    if (v) videos.push(toCardVideo(v));
  }
  const seenNames = new Set<string>();
  const creators: CreatorRow[] = [];
  for (const name of names) {
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    const c = eff.creators.find((x) => x.name === name);
    if (c) creators.push(toCreatorRow(c));
  }
  return { videos, creators };
}
