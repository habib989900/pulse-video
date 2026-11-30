// GET /api/catalog — the public catalog (slim admin state) as a
// CDN-cached GET, so 50k–100k concurrent readers are served from
// Vercel's edge instead of invoking a serverless function each.
//
// Why this exists: the public site used to load its whole catalog by
// POSTing getAdminState {slim:true} to /api/actions on EVERY page
// load. POSTs are never edge-cached, so every reader paid a full
// function run — read a 4 MB Blob across regions (sin1 -> IAD1),
// parse it, slim it (~4 s on the live 3,673-video catalog). Under
// real traffic that function is the bottleneck and the page sits on
// "Loading..." for seconds; on a slow phone it looks like the
// server crashed. This GET returns the exact same `{ payload }`
// shape, and the edge caches it (`s-maxage=300,
// stale-while-revalidate=86400`): the first reader per edge
// location warms it, everyone else gets an edge HIT in
// milliseconds, and the function only runs on background
// revalidation. New videos appear at most ~5 min after an admin
// save (the admin panel itself still uses the uncached full
// getAdminState, so the admin sees changes immediately). The client
// falls back to the POST on any failure, so this endpoint failing
// never breaks the site.
//
// Per-page views (2026-11-29): `?view=` returns only the slice the
// page needs (home ~40 KB, listing ~5 KB, video ~10 KB), built from
// the warm effective-catalog cache (getEffective, lib/store.ts), so
// a warm view request is a Blob head() + a slice. Bare GET (no
// `view`) keeps returning the full slim catalog exactly as before,
// for visitors with old cached JS.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getAdminPayload, getEffective, getEffectiveAdmin } from "../lib/store.js";
import { parseAdminState, toSlimAdminState } from "../lib/catalog.js";
import {
  buildCategoriesView,
  buildChannelsView,
  buildHomeView,
  buildListingView,
  buildModelsView,
  buildSiteView,
  buildSuggestView,
  buildTagsView,
  buildVideoView,
  type ListingKind,
} from "../lib/views.js";

export const config = { maxDuration: 10 };

const CACHE_CONTROL = "public, max-age=60, s-maxage=60, stale-while-revalidate=86400";

const LISTING_KINDS: ListingKind[] = ["search", "tag", "category", "creator", "channel", "feed"];

function qStr(req: VercelRequest, key: string, fallback = ""): string {
  const v = req.query[key];
  if (Array.isArray(v)) return v[0] ?? fallback;
  return typeof v === "string" ? v : fallback;
}

function qInt(req: VercelRequest, key: string, fallback: number, min: number, max: number): number {
  const n = parseInt(qStr(req, key, ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/* incl/excl arrive as repeated params (?incl=A&incl=B) or one
   comma-separated param (?incl=A,B) — accept both. */
function qArr(req: VercelRequest, key: string): string[] {
  const v = req.query[key];
  const raw = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  return raw.flatMap((s) => s.split(",")).map((s) => s.trim()).filter(Boolean);
}

function sendJson(res: VercelResponse, status: number, body: unknown): void {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", CACHE_CONTROL);
  res.setHeader("CDN-Cache-Control", CACHE_CONTROL);
  res.status(status).json(body);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const view = qStr(req, "view", "");
  if (!view) {
    let payload: string | null = null;
    try {
      const saved = await getAdminPayload();
      if (saved) payload = JSON.stringify(toSlimAdminState(parseAdminState(saved)));
    } catch (err) {
      console.error("[catalog]", err instanceof Error ? err.message : err);
      return res.status(500).json({ error: "Could not load catalog" });
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", CACHE_CONTROL);
    res.setHeader("CDN-Cache-Control", CACHE_CONTROL);
    return res.status(200).json({ payload });
  }

  try {
    switch (view) {
      case "site": {
        const [eff, admin] = await Promise.all([getEffective(), getEffectiveAdmin()]);
        return sendJson(res, 200, buildSiteView(eff, admin));
      }
      case "home": {
        const eff = await getEffective();
        const chip = qStr(req, "chip", "All") || "All";
        const latestCount = qInt(req, "latestCount", 6, 1, 200);
        return sendJson(res, 200, buildHomeView(eff, chip, latestCount));
      }
      case "listing": {
        const kind = qStr(req, "kind", "") as ListingKind;
        if (!LISTING_KINDS.includes(kind)) return sendJson(res, 400, { error: "Unknown listing kind" });
        const eff = await getEffective();
        return sendJson(
          res,
          200,
          buildListingView(eff, {
            kind,
            slug: qStr(req, "slug", ""),
            sort: qStr(req, "sort", ""),
            page: qInt(req, "page", 1, 1, 10000),
            len: qStr(req, "len", ""),
            quality: qStr(req, "quality", ""),
            added: qStr(req, "added", ""),
            incl: qArr(req, "incl"),
            excl: qArr(req, "excl"),
            period: qStr(req, "period", "all"),
          }),
        );
      }
      case "video": {
        const id = qStr(req, "id", "");
        if (!id) return sendJson(res, 400, { error: "Missing video id" });
        /* The video view carries generated SEO (title/description/
           keywords from the video's most popular tag + category +
           model), which needs the admin brand — from the same warm
           cache entry as the catalog, so no second Blob read. */
        const [eff, admin] = await Promise.all([getEffective(), getEffectiveAdmin()]);
        const viewData = buildVideoView(eff, id, admin.texts.siteName || "DESI PORN");
        if (!viewData) return sendJson(res, 404, { error: "Video not found" });
        return sendJson(res, 200, viewData);
      }
      case "models": {
        const eff = await getEffective();
        return sendJson(
          res,
          200,
          buildModelsView(eff, qStr(req, "letter", "Popular") || "Popular", qInt(req, "page", 1, 1, 10000)),
        );
      }
      case "categories": {
        const eff = await getEffective();
        return sendJson(res, 200, buildCategoriesView(eff));
      }
      case "channels": {
        const eff = await getEffective();
        return sendJson(
          res,
          200,
          buildChannelsView(eff, qStr(req, "q", ""), qInt(req, "page", 1, 1, 10000)),
        );
      }
      case "tags": {
        const eff = await getEffective();
        return sendJson(res, 200, buildTagsView(eff, qStr(req, "letter", "Popular") || "Popular"));
      }
      case "suggest": {
        const eff = await getEffective();
        return sendJson(res, 200, buildSuggestView(eff, qStr(req, "q", "")));
      }
      default:
        return sendJson(res, 400, { error: `Unknown view: ${view}` });
    }
  } catch (err) {
    console.error("[catalog]", view, err instanceof Error ? err.message : err);
    return res.status(500).json({ error: "Could not load catalog" });
  }
}
