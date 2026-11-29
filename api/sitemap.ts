// GET /sitemap.xml — the sitemap INDEX — and GET /sitemap-N.xml — one chunk.
//
// The old handler served one 4.1 MB file: the edge would not cache a
// response that large, and the Blob-cache hit path read + JSON-parsed
// a 4.2 MB document on every request (TTFB 2.4-7.4 s). The sitemap is
// now split: /sitemap.xml is a small sitemapindex listing chunk
// files, and each chunk holds 1,000 video URLs (~1 MB, edge-cacheable).
// Chunk 0 also carries the non-video URLs (home, feeds, tabs,
// categories, models, channels, tags ≥2 videos) — exactly the rows
// the single file emitted before the video loop. Chunks 1+ carry
// videos only, so the union of chunk URL sets equals the old file's
// URL set exactly (same <loc>/<lastmod>/<changefreq>/<priority>/
// <video:video> entries — a pure partition).
//
// Each chunk is its OWN raw Blob file (not JSON-wrapped), named with
// the catalog version (the same uploadedAt+size key the effective
// cache uses) AND the request origin: the Blob store is shared across
// this project's deployments, and chunk XML holds absolute origin
// URLs, so an origin-less name would let a Preview build poison
// Production's sitemap. A new payload version → new filenames, so no
// explicit invalidation is needed; old versioned files are orphaned
// (admin saves are infrequent; ~1 MB each). The index references the
// PUBLIC chunk routes (/sitemap-N.xml), never Blob filenames.
// The index itself is built per request from getEffective() (chunk
// count + URLs only — cheap, no video XML) and edge-cached.
//
// Speed round, item 3's old Blob-cache layer (one JSON doc holding
// the built XML per origin, wiped on admin save) is gone with this
// split: versioned filenames make invalidation unnecessary.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { buildSitemapXml, type SitemapData } from "../lib/catalog.js";
import { buildSitemapIndex, siteBaseFromRequest } from "../lib/seo.js";
import { getEffective, getEffectiveVersionKey, readRawText, writeRawText } from "../lib/store.js";

export const config = { maxDuration: 10 };

const CACHE_CONTROL = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";

/* 1,000 video URLs per chunk: 3,672 videos → 4 chunks, each ~1 MB. */
const CHUNK_VIDEOS = 1000;

const chunkCountFor = (videoCount: number): number => Math.max(1, Math.ceil(videoCount / CHUNK_VIDEOS));

/* The chunk XML holds absolute origin URLs, so the Blob filename
   must include the origin (sanitised) as well as the catalog
   version — otherwise a Preview deployment's chunk could be served
   as Production's sitemap (the Blob store is shared). */
const originSlug = (base: string): string => {
  try {
    return new URL(base).host.replace(/[^0-9a-z]/gi, "-");
  } catch {
    return "default";
  }
};

const versionSlug = (version: string): string => version.replace(/[^0-9a-z-]/gi, "-");

async function buildChunk(base: string, n: number): Promise<string> {
  const eff = await getEffective();
  const slice = eff.videos.slice(n * CHUNK_VIDEOS, (n + 1) * CHUNK_VIDEOS);
  const data: SitemapData =
    n === 0
      ? { videos: slice, categories: eff.categories, creators: eff.creators, channels: eff.channels, tags: eff.tags }
      : { videos: slice, categories: [], creators: [], channels: [], tags: [] };
  return buildSitemapXml(base, data, { includeHeader: n === 0 });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const base = siteBaseFromRequest(req);
  const chunkRaw = typeof req.query.chunk === "string" ? req.query.chunk : "";

  if (chunkRaw === "") {
    /* ---- Sitemap index ---- */
    let count: number;
    try {
      count = chunkCountFor((await getEffective()).videos.length);
    } catch (err) {
      console.error("[sitemap] index build failed:", err instanceof Error ? err.message : err);
      return res.status(500).json({ error: "Could not build sitemap index" });
    }
    const xml = buildSitemapIndex(base, count);
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.setHeader("CDN-Cache-Control", CACHE_CONTROL);
    return res.status(200).send(xml);
  }

  /* ---- One chunk ---- */
  const n = Number(chunkRaw);
  if (!Number.isInteger(n) || n < 0) {
    return res.status(400).json({ error: "Invalid chunk" });
  }
  let count: number;
  try {
    count = chunkCountFor((await getEffective()).videos.length);
  } catch (err) {
    console.error("[sitemap] chunk build failed:", err instanceof Error ? err.message : err);
    return res.status(500).json({ error: "Could not build sitemap chunk" });
  }
  if (n >= count) {
    return res.status(404).json({ error: "Chunk not found" });
  }

  const version = getEffectiveVersionKey();
  const blobPath = version ? `data/sitemap-${originSlug(base)}-${versionSlug(version)}-${n}.xml` : null;
  const localFile = version ? `sitemap-${originSlug(base)}-${versionSlug(version)}-${n}.xml` : "";
  let xml: string | null = null;
  let cacheState: "hit" | "miss" = "miss";
  if (blobPath) {
    try {
      xml = await readRawText(blobPath, localFile);
      if (xml !== null) cacheState = "hit";
    } catch (err) {
      console.error("[sitemap] chunk read failed, building live:", err instanceof Error ? err.message : err);
    }
  }
  if (xml === null) {
    try {
      xml = await buildChunk(base, n);
    } catch (err) {
      console.error("[sitemap] chunk build failed:", err instanceof Error ? err.message : err);
      return res.status(500).json({ error: "Could not build sitemap chunk" });
    }
    /* A cache write failure must never fail the response: the XML
       is already built, so log and serve it. */
    if (blobPath) {
      try {
        await writeRawText(blobPath, localFile, xml, "application/xml");
      } catch (err) {
        console.error("[sitemap] chunk write failed:", err instanceof Error ? err.message : err);
      }
    }
  }
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", CACHE_CONTROL);
  res.setHeader("CDN-Cache-Control", CACHE_CONTROL);
  res.setHeader("X-PV-Cache", cacheState);
  return res.status(200).send(xml);
}
