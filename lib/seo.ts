// Server-side rendering of /sitemap.xml and /robots.txt.
//
// The XML is built from the SAME shared module the client uses
// (lib/catalog.ts: buildEffective + buildSitemapXml) plus the saved
// admin state from the Blob store — so the served sitemap lists
// exactly what the public site shows: built-in videos plus admin
// imports, minus deletes, with taxonomy renames applied. The in-app
// /files/sitemap.xml view and the admin Download/Copy buttons call the
// same builders, so all three can never drift apart.
//
// If the admin payload cannot be read (transient store error), the
// sitemap falls back to the built-in catalog rather than failing:
// a crawler gets a valid sitemap, just possibly missing the newest
// imports, and the failure is logged.

import type { VercelRequest } from "@vercel/node";
import {
  buildEffective,
  buildRobotsTxt,
  buildVideoSeo,
  cleanDesc,
  explicitSeoDescription,
  explicitSeoTitle,
  isVideoFileUrl,
  isoDateTimeFromDays,
  isoDuration,
  publicUrl,
  slugify,
  resolveEmbed,
  type Video,
} from "./catalog.js";
import { getEffective, getEffectiveAdmin } from "./store.js";

/** Site base (origin + "/") for the incoming request, from the
    forwarded proto/host Vercel sets. Falls back to the live origin
    when the headers are absent (local testing). */
export function siteBaseFromRequest(req: VercelRequest): string {
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() || "https";
  const host = (req.headers.host as string | undefined) || "pulse-video-five.vercel.app";
  return `${proto}://${host}/`;
}

/* Sitemap INDEX for the split sitemap (2026-11-29): /sitemap.xml
   lists the chunk files instead of every URL. Only chunk count +
   URLs — no video XML — so it is cheap to build per request. */
export function buildSitemapIndex(base: string, chunkCount: number): string {
  const locs = Array.from(
    { length: chunkCount },
    (_, n) => `  <sitemap>\n    <loc>${escAttr(publicUrl(base, `/sitemap-${n}.xml`))}</loc>\n  </sitemap>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locs.join("\n")}\n</sitemapindex>\n`;
}

export function renderRobotsTxt(base: string): string {
  return buildRobotsTxt(base);
}

/* ---------------- A8: server-injected per-video meta ----------------
   The app is hash-routed and its per-view meta/JSON-LD is rendered
   by JavaScript, so a crawler or link unfurler that does not run JS
   sees the generic home-page tags for every video link. The served
   sitemap lists real /video/<id> paths — and this module injects the
   matching title, description, OG tags, canonical URL and VideoObject
   JSON-LD into the HTML shell for those paths, server-side, from the
   same Blob catalog the site itself renders. The client still boots
   normally from the injected HTML (same mount point, same scripts)
   and routes to the video; only the <head> differs. If this ever
   regresses on Preview (slow load, broken routing, wrong meta), the
   fix is to remove the /video/:id rewrite in vercel.json — the plain
   shell comes back and nothing else changes. */

export interface VideoPageMeta {
  title: string;
  description: string;
  /* Per-video keywords (from the video's tags); "" on non-video
     pages, where the shell's site-wide keywords tag is left alone. */
  keywords: string;
  ogImage: string | null;
  canonical: string;
  brand: string;
  jsonLd: Record<string, unknown>;
}

export function buildVideoPageMeta(base: string, v: Video, brand: string, tagCounts: { name: string; count: number }[]): VideoPageMeta {
  /* Generated SEO (2026-11-30): the title/description come from the
     video's most popular tag + category + model, not the raw title /
     description. An explicit per-video seoTitle/seoDescription still
     wins — but only when it differs from the title/description (the
     import's verbatim copies do not count). The JSON-LD carries the
     same title/description the page shows — never the raw
     v.title/v.description. */
  const gen = buildVideoSeo(v, tagCounts, brand);
  const title = explicitSeoTitle(v) || gen.title;
  const rawDesc = explicitSeoDescription(v) || gen.description;
  const description = rawDesc.replace(/\s+/g, " ").trim().slice(0, 160);
  const ogImage = v.thumbnailUrl && !isVideoFileUrl(v.thumbnailUrl) ? v.thumbnailUrl : `${base}og-image.png`;
  const canonical = publicUrl(base, `/video/${v.id}`);
  const dur = isoDuration(v.durationSec);
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: title,
    description,
    url: canonical,
    ...(v.thumbnailUrl && !isVideoFileUrl(v.thumbnailUrl) ? { thumbnailUrl: [v.thumbnailUrl] } : {}),
    ...(v.hasDate ? { uploadDate: isoDateTimeFromDays(v.days) } : {}),
    ...(dur ? { duration: dur } : {}),
    ...(v.embedUrl ? { embedUrl: resolveEmbed(v.embedUrl).src } : {}),
    ...(v.hasViews ? { interactionStatistic: { "@type": "InteractionCounter", interactionType: { "@type": "WatchAction" }, userInteractionCount: v.views } } : {}),
    ...(v.creator ? { actor: { "@type": "Person", name: v.creator } } : {}),
    /* .xxx's sitemap carries a 0-5 rating; the same value belongs on
       the VideoObject as an AggregateRating (rating is stored 0-100). */
    ...(v.hasRating && v.rating > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Number((v.rating / 20).toFixed(1)), bestRating: 5 } } : {}),
    inLanguage: "en",
    isFamilyFriendly: false,
    genre: v.category,
  };
  return { title, description, keywords: gen.keywords, ogImage, canonical, brand, jsonLd };
}


/* ---------------- Server meta for taxonomy / feed / tab pages ----------------
   Same idea as the per-video inject, for the sitemap's non-video URLs:
   a category, model, channel, tag, feed or tab page gets its own title,
   description, OG/canonical and ItemList JSON-LD in the first HTML
   response, so link unfurlers (X, Facebook, Telegram, WhatsApp) and AI
   crawlers — which do not run JS — see the real page, not the generic
   home shell. Returns null when the route names nothing (unknown slug):
   the caller then serves the plain shell and the client shows its 404. */
export function buildRoutePageMeta(
  base: string,
  route: string,
  brand: string,
  eff: ReturnType<typeof buildEffective>,
): VideoPageMeta | null {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const cap = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  const ogImage = `${base}og-image.png`;
  const videosFor = (kind: string, name: string): Video[] => {
    const q = name.toLowerCase();
    if (kind === "category") return eff.videos.filter((v) => v.category === name || v.tags.includes(q));
    if (kind === "creator") return eff.videos.filter((v) => v.creator === name || v.models.includes(name));
    if (kind === "channel") {
      const ch = eff.channels.find((c) => c.name === name);
      return ch ? eff.videos.filter((v) => v.creator === ch.creator || v.channel === ch.name) : [];
    }
    if (kind === "tag") return eff.videos.filter((v) => v.tags.includes(q) || v.category.toLowerCase() === q);
    return [];
  };
  const itemList = (title: string, list: Video[], crumb: { name: string; item: string }[]) => {
    const graph: Record<string, unknown>[] = [{
      "@type": "ItemList",
      name: title,
      numberOfItems: list.length,
      itemListElement: list.slice(0, 20).map((v, i) => ({ "@type": "ListItem", position: i + 1, name: v.title, url: publicUrl(base, `/video/${v.id}`) })),
    }];
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: publicUrl(base, "/") },
        ...crumb.map((c, i) => ({ "@type": "ListItem", position: i + 2, name: c.name, item: c.item })),
      ],
    });
    return { "@context": "https://schema.org", "@graph": graph };
  };
  const mk = (title: string, description: string, canonical: string, list: Video[], crumb: { name: string; item: string }[]): VideoPageMeta => ({
    title: `${title} | ${brand}`,
    description: cap(clean(description)),
    /* Route pages keep the shell's site-wide keywords tag. */
    keywords: "",
    ogImage,
    canonical,
    brand,
    jsonLd: itemList(title, list, crumb),
  });

  // Feed pages: /most-popular, /top-rated, /latest-updates, /longest, /recommended
  const feeds: Record<string, { label: string; title: string }> = {
    "/most-popular": { label: "Trending", title: "Top Trending Videos" },
    "/top-rated": { label: "Top rated", title: "Top Rated Collection" },
    "/latest-updates": { label: "New", title: "Just Added Videos" },
    "/longest": { label: "Longest", title: "Longest Videos" },
    "/recommended": { label: "Recommended", title: "Recommended Videos" },
  };
  if (feeds[route]) {
    const f = feeds[route];
    const sorted = [...eff.videos].sort((a, b) =>
      f.label === "Trending" ? b.views - a.views
      : f.label === "Top rated" ? b.rating - a.rating
      : f.label === "New" ? a.days - b.days
      : f.label === "Longest" ? b.durationSec - a.durationSec
      : b.views - a.views);
    return mk(f.title, `${f.title} — watch free videos in HD on ${brand}, updated daily.`, publicUrl(base, route), sorted, [{ name: f.title, item: publicUrl(base, route) }]);
  }
  // Tab pages: /categories, /models, /channels, /tags
  const tabs: Record<string, { title: string; desc: string }> = {
    "/categories": { title: "Video Categories", desc: `Browse all video categories on ${brand} — ${eff.categories.length} categories of free HD videos.` },
    "/models": { title: "Models with the Most Videos", desc: `Models on ${brand} — ${eff.creators.length} models with free HD videos.` },
    "/channels": { title: "Channels", desc: `Channels on ${brand} — ${eff.channels.length} channels of free HD videos.` },
    "/tags": { title: "Video Tags", desc: `Browse videos by tag on ${brand} — ${eff.tags.length} tags from A to Z.` },
  };
  if (tabs[route]) {
    const t = tabs[route];
    return mk(t.title, t.desc, publicUrl(base, route), eff.videos, [{ name: t.title, item: publicUrl(base, route) }]);
  }
  // Taxonomy pages: /categories/<slug>, /models/<slug>, /channels/<slug>, /tag/<slug>
  const m = route.match(/^\/(categories|models|channels|tag)\/(.+)$/);
  if (!m) return null;
  const [, head, slug] = m;
  const kind = head === "categories" ? "category" : head === "models" ? "creator" : head === "channels" ? "channel" : "tag";
  const pool = kind === "category" ? eff.categories.map((c) => c.name)
    : kind === "creator" ? eff.creators.map((c) => c.name)
    : kind === "channel" ? eff.channels.map((c) => c.name)
    : eff.tags.map((t) => t.name);
  const name = pool.find((n) => slugify(n) === slug);
  if (!name) return null;
  const list = videosFor(kind, name);
  const n = list.length;
  const desc =
    kind === "category" ? `${name} videos — watch ${n} free ${name} videos in HD on ${brand}, updated daily.`
    : kind === "creator" ? `${name} videos — watch ${n} videos featuring model ${name} in HD on ${brand}.`
    : kind === "channel" ? `${name} channel — watch ${n} videos from ${name} in HD on ${brand}.`
    : `Videos tagged "${name}" — ${n} free videos in HD on ${brand}.`;
  const seg = kind === "category" ? "Categories" : kind === "creator" ? "Models" : kind === "channel" ? "Channels" : "Tags";
  const segRoute = kind === "category" ? "/categories" : kind === "creator" ? "/models" : kind === "channel" ? "/channels" : "/tags";
  return mk(`${name} Videos`, desc, publicUrl(base, route), list, [
    { name: seg, item: publicUrl(base, segRoute) },
    { name, item: publicUrl(base, route) },
  ]);
}

/** The effective video (if any) for a video page, plus the site brand
    from the saved admin texts and the catalog tag counts (for the
    generated video SEO). Null when the id is not a video — and
    null when the effective catalog cannot be loaded at all (same as
    today's payload-read failure path); a stale cached catalog still
    serves the video instead of a false 404. */
export async function getVideoForPage(videoId: string): Promise<{ video: Video; brand: string; tags: { name: string; count: number }[] } | null> {
  let eff: Awaited<ReturnType<typeof getEffective>>;
  let admin: Awaited<ReturnType<typeof getEffectiveAdmin>>;
  try {
    eff = await getEffective();
    admin = await getEffectiveAdmin();
  } catch (err) {
    console.error("[seo] effective catalog unavailable for video page:", err instanceof Error ? err.message : err);
    return null;
  }
  const video = eff.videos.find((v) => v.id === videoId);
  if (!video) return null;
  return { video, brand: admin.texts.siteName || "DESI PORN", tags: eff.tags };
}

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Inject per-video meta into the built index.html shell. Every
    replacement targets the exact baseline tags in client/index.html
    and falls back to inserting before </head> when a tag is missing,
    so a changed baseline can never silently serve generic tags. */
export function injectVideoMeta(indexHtml: string, meta: VideoPageMeta): string {
  let html = indexHtml;
  const replaceOrInsert = (pattern: RegExp, replacement: string) => {
    if (pattern.test(html)) html = html.replace(pattern, replacement);
    else html = html.replace("</head>", `${replacement}\n  </head>`);
  };
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escAttr(meta.title)}</title>`);
  replaceOrInsert(
    /<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${escAttr(meta.description)}" />`,
  );
  /* Per-video keywords (from the video's tags). Non-video pages
     pass "" and keep the shell's site-wide keywords tag. */
  if (meta.keywords) {
    replaceOrInsert(
      /<meta name="keywords" content="[^"]*" \/>/,
      `<meta name="keywords" content="${escAttr(meta.keywords)}" />`,
    );
  }
  replaceOrInsert(
    /<meta property="og:site_name" content="[^"]*" \/>/,
    `<meta property="og:site_name" content="${escAttr(meta.brand)}" />`,
  );
  replaceOrInsert(
    /<meta property="og:type" content="[^"]*" \/>/,
    `<meta property="og:type" content="video.other" />`,
  );
  replaceOrInsert(
    /<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${escAttr(meta.title)}" />`,
  );
  replaceOrInsert(
    /<meta property="og:description" content="[^"]*" \/>/,
    `<meta property="og:description" content="${escAttr(meta.description)}" />`,
  );
  replaceOrInsert(
    /<meta property="og:url" content="[^"]*" \/>/,
    `<meta property="og:url" content="${escAttr(meta.canonical)}" />`,
  );
  if (meta.ogImage) {
    replaceOrInsert(
      /<meta property="og:image" content="[^"]*" \/>/,
      `<meta property="og:image" content="${escAttr(meta.ogImage)}" />`,
    );
    replaceOrInsert(
      /<meta name="twitter:card" content="[^"]*" \/>/,
      `<meta name="twitter:card" content="summary_large_image" />`,
    );
    replaceOrInsert(
      /<meta name="twitter:title" content="[^"]*" \/>/,
      `<meta name="twitter:title" content="${escAttr(meta.title)}" />`,
    );
    replaceOrInsert(
      /<meta name="twitter:description" content="[^"]*" \/>/,
      `<meta name="twitter:description" content="${escAttr(meta.description)}" />`,
    );
    replaceOrInsert(
      /<meta name="twitter:image" content="[^"]*" \/>/,
      `<meta name="twitter:image" content="${escAttr(meta.ogImage)}" />`,
    );
  }
  replaceOrInsert(
    /<link rel="canonical" href="[^"]*" \/>/,
    `<link rel="canonical" href="${escAttr(meta.canonical)}" />`,
  );
  /* Replace the shell's #pv-jsonld block (same id) instead of appending a
     second JSON-LD script: the client effect reuses #pv-jsonld too, so
     there is exactly one structured-data block at every stage. */
  const jsonLd = `<script id="pv-jsonld" type="application/ld+json">\n      ${JSON.stringify(meta.jsonLd)}\n    </script>`;
  const pvRe = /<script id="pv-jsonld" type="application\/ld\+json">[\s\S]*?<\/script>/;
  if (pvRe.test(html)) html = html.replace(pvRe, jsonLd);
  else html = html.replace("</head>", `    ${jsonLd}\n  </head>`);
  return html;
}
