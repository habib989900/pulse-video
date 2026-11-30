// GET /video/:id — the video page with server-injected meta.
//
// The app is hash-routed, so without this the /video/<id> path serves
// the plain shell and every video link unfurls with the generic home
// tags. vercel.json rewrites /video/:id here (before the catch-all);
// this function reads the built index.html, injects the video's
// title/description/OG/canonical/VideoObject JSON-LD from the Blob
// catalog (see lib/seo.ts), and returns it. The client boots normally
// from the injected HTML and routes to the video — only the <head>
// differs. Unknown ids get the plain shell (the client shows its own
// 404); if the shell cannot be read at all, the request falls back to
// fetching the public index.html, then to a redirect home.

import type { VercelRequest, VercelResponse } from "@vercel/node";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildRoutePageMeta, buildVideoPageMeta, getVideoForPage, injectVideoMeta, siteBaseFromRequest } from "../lib/seo.js";
import { getEffective, getEffectiveAdmin } from "../lib/store.js";

export const config = { maxDuration: 10 };

async function readShell(req: VercelRequest): Promise<string | null> {
  // includeFiles (vercel.json) bundles dist/index.html with this
  // function at its project-root relative path.
  const candidates = [
    path.join(process.cwd(), "dist", "index.html"),
    "/var/task/dist/index.html",
  ];
  for (const c of candidates) {
    try {
      return await readFile(c, "utf8");
    } catch {
      /* try the next candidate */
    }
  }
  // Last resort: fetch the public shell from this same deployment.
  try {
    const host = (req.headers.host as string | undefined) || "pulse-video-five.vercel.app";
    const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() || "https";
    const res = await fetch(`${proto}://${host}/index.html`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) return await res.text();
  } catch {
    /* fall through to the redirect */
  }
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const shell = await readShell(req);
  if (!shell) return res.redirect(302, "/");
  const id = typeof req.query.id === "string" ? req.query.id : "";
  const route = typeof req.query.route === "string" ? req.query.route : "";
  const rawPath = typeof req.query.path === "string" ? req.query.path : "";
  /* The catch-all rewrite passes the path (?path=:path*); a literal
     ":path*" (rewrite did not expand) or an empty value means the
     path is unknown to us — serve the shell with 200, never guess. */
  const catchPath = rawPath && !rawPath.startsWith(":") ? rawPath.replace(/^\//, "") : "";
  let html = shell;
  const send404 = () => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).send(html);
  };
  const send200 = () => {
    /* Edge-cache page HTML for an hour (was s-maxage=60): the
       repeat-visit MISS in the baseline came from the 60 s TTL
       expiring between measurements. Meta can be up to 1 h stale at
       the edge after an admin edit; SWR revalidates in the
       background. The catalog is mostly static now, so this is the
       right trade. 404s stay no-store. */
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400");
    res.setHeader("CDN-Cache-Control", "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400");
    return res.status(200).send(html);
  };
  if (route) {
    /* Taxonomy / feed / tab page: inject that page's own meta. An
       unknown slug is a real 404 (status 404, shell content) so the
       client shows its 404 page and crawlers do not see a soft 404. */
    try {
      const eff = await getEffective();
      const admin = await getEffectiveAdmin();
      const brand = admin.texts.siteName || "DESI PORN";
      const meta = buildRoutePageMeta(siteBaseFromRequest(req), route, brand, eff);
      if (!meta) return send404();
      html = injectVideoMeta(html, meta);
    } catch (err) {
      console.error("[page] route meta failed, serving plain shell:", err instanceof Error ? err.message : err);
    }
    return send200();
  }
  if (id) {
    try {
      const found = await getVideoForPage(id);
      if (!found) return send404();
      const meta = buildVideoPageMeta(siteBaseFromRequest(req), found.video, found.brand, found.tags);
      html = injectVideoMeta(shell, meta);
    } catch (err) {
      // Meta injection must never break the page: serve the plain
      // shell and log the failure.
      console.error("[page] meta injection failed, serving plain shell:", err instanceof Error ? err.message : err);
    }
    return send200();
  }
  if (catchPath !== "" || rawPath !== "") {
    /* Catch-all (vercel.json): every path not matched by an earlier
       rewrite lands here. Known app routes get the shell with 200;
       anything else is a real 404. */
    return isKnownAppPath(catchPath) ? send200() : send404();
  }
  return send200();
}

/* Client routes the SPA itself serves (no server meta needed). Dead
   routes that render the client's own 404 page (login, signup,
   premium, membership) are NOT listed here — they 404. */
function isKnownAppPath(path: string): boolean {
  if (path === "") return true;
  const [head = "", ...rest] = path.split("/");
  const slug = rest.join("/");
  if (head === "search") return true;
  if (head === "files" && (slug === "sitemap.xml" || slug === "robots.txt")) return true;
  if (["history", "panel", "terms", "privacy", "dmca", "2257", "about", "contact", "profile", "creators"].includes(head) && !slug) return true;
  if (["categories", "models", "channels", "tags"].includes(head)) return true;
  if (["video"].includes(head) && slug) return true;
  if (["tag"].includes(head) && slug) return true;
  if (["most-popular", "top-rated", "latest-updates", "longest", "recommended"].includes(head) && !slug) return true;
  return false;
}
