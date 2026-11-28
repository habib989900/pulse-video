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

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getAdminPayload } from "../lib/store.js";
import { parseAdminState, toSlimAdminState } from "../lib/catalog.js";

export const config = { maxDuration: 10 };

const CACHE_CONTROL = "public, max-age=300, s-maxage=300, stale-while-revalidate=86400";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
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
