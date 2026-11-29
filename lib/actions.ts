// Action handlers for the Vercel port — the same 9 actions as the Muse
// version's server/src/actions.ts, with the same zod request/response
// contracts. The only differences: Drizzle/SQLite calls are replaced by
// the Blob-backed store (./store), admin auth uses node:crypto (./admin-auth),
// and embed resolution lives in ./resolve-embed. No ctx object: the
// client already invalidates its own React Query caches in onSuccess,
// so there is no server-driven invalidation to replace.

import { z } from "zod";
import { checkAdminCode, issueAdminToken, requireAdmin } from "./admin-auth.js";
import { parseAdminState, toSlimAdminState } from "./catalog.js";
import { resolveEmbedFile, type EmbedFileResult } from "./resolve-embed.js";
import {
  addComment,
  addReport,
  clearHistory,
  deleteComment,
  deleteReport,
  getAdminPayload,
  getEffective,
  invalidateSitemapCache,
  listComments,
  listInteractions,
  listReports,
  recordHistory,
  resetAdminPayload,
  saveAdminPayload,
  toggleInteraction,
  type CommentRow,
  type InteractionKind,
  type ReportRow,
} from "./store.js";
import {
  buildLibraryView,
  buildListingView,
  buildPersonalView,
  type ListingKind,
  type PersonalSignals,
} from "./views.js";

const kindEnum = z.enum(["like", "save", "follow", "history", "dislike"]);

/* Server-side shape validation for the admin payload (A3). Before
   this, saveAdminState stored any string the client sent — a bug,
   a bad merge or a truncated request could silently persist a
   payload that drops the owner's videos (parseAdminState would
   coerce the missing parts to defaults). Invalid payloads are
   rejected with 400 and nothing is stored. The schema mirrors
   AdminState in lib/catalog.ts; unknown extra keys are tolerated
   (forward-compatible) but every known field must have the right
   type. The live payload is tested against this schema locally
   before every deploy. */
const adminVideoSchema = z.object({
  id: z.string().min(1),
  title: z.string().nullable(),
  description: z.string().nullable(),
  embedUrl: z.string().nullable(),
  durationSec: z.number().nullable(),
  views: z.number().nullable(),
  days: z.number().nullable(),
  dateStr: z.string().nullable(),
  creator: z.string().nullable(),
  models: z.array(z.string()),
  channel: z.string().nullable(),
  category: z.string().nullable(),
  tags: z.array(z.string()),
  thumbnailUrl: z.string().nullable(),
  seoTitle: z.string().nullable(),
  seoDescription: z.string().nullable(),
  featured: z.boolean(),
  badgeNew: z.boolean(),
  rating: z.number().nullable(),
  hd: z.boolean(),
});
const taxOpSchema = z.object({
  added: z.array(z.string()),
  renamed: z.record(z.string(), z.string()),
  deleted: z.array(z.string()),
});
const adCreativeSchema = z.object({
  enabled: z.boolean(),
  kind: z.enum(["image", "video", "html"]),
  mediaUrl: z.string(),
  linkUrl: z.string(),
  html: z.string(),
  skipAfterSec: z.number(),
});
const adminStateSchema = z.object({
  texts: z.record(z.string(), z.string()),
  buttons: z.array(z.object({ id: z.string(), name: z.string(), label: z.string(), link: z.string() })),
  seo: z.object({
    siteTitle: z.string(),
    metaDescription: z.string(),
    metaKeywords: z.string(),
    ogTitle: z.string(),
    ogDescription: z.string(),
  }),
  addedVideos: z.array(adminVideoSchema),
  overrides: z.record(z.string(), adminVideoSchema),
  deletedIds: z.array(z.string()),
  modelPhotos: z.record(z.string(), z.string()),
  ads: z.object({
    preroll: adCreativeSchema,
    homeTop: adCreativeSchema,
    homeBottom: adCreativeSchema,
    videoBelow: adCreativeSchema,
    videoBottom: adCreativeSchema,
    videoTop: adCreativeSchema,
    pauseBanner: adCreativeSchema,
    popup: adCreativeSchema,
  }),
  taxonomy: z.object({
    categories: taxOpSchema,
    models: taxOpSchema,
    tags: taxOpSchema,
    channels: taxOpSchema,
    channelsAdded: z.array(z.object({ name: z.string(), creator: z.string() })),
  }),
});

/** Throws a 400-class error when the payload is not a valid
    AdminState. The `status` property is read by the API handler. */
export function assertValidAdminPayload(payload: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw Object.assign(new Error("Invalid admin payload: not valid JSON"), { status: 400 });
  }
  const result = adminStateSchema.safeParse(parsed);
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first ? first.path.join(".") || "(root)" : "(unknown)";
    throw Object.assign(new Error(`Invalid admin payload: ${where} — ${first?.message ?? "bad shape"}`), { status: 400 });
  }
}

const stateResponse = z.object({
  likes: z.array(z.string()),
  saves: z.array(z.string()),
  follows: z.array(z.string()),
  history: z.array(z.string()),
  dislikes: z.array(z.string()),
});

export interface ActionDef {
  request: z.ZodTypeAny;
  handler: (args: never) => Promise<unknown>;
}

export const ACTIONS: Record<string, ActionDef> = {
  getState: {
    request: z.object({ viewer: z.string().max(64).optional() }),
    handler: async (args: { viewer?: string }) => {
      const rows = await listInteractions(args.viewer);
      return stateResponse.parse({
        likes: rows.filter((r) => r.kind === "like").map((r) => r.itemKey),
        saves: rows.filter((r) => r.kind === "save").map((r) => r.itemKey),
        follows: rows.filter((r) => r.kind === "follow").map((r) => r.itemKey),
        history: rows.filter((r) => r.kind === "history").map((r) => r.itemKey),
        dislikes: rows.filter((r) => r.kind === "dislike").map((r) => r.itemKey),
      });
    },
  },

  toggleInteraction: {
    request: z.object({ kind: kindEnum, itemKey: z.string().min(1).max(120), viewer: z.string().max(64).optional() }),
    handler: async (args: { kind: InteractionKind; itemKey: string; viewer?: string }) => {
      const active = await toggleInteraction(args.kind, args.itemKey, args.viewer);
      return { active };
    },
  },

  recordHistory: {
    request: z.object({ itemKey: z.string().min(1).max(120), viewer: z.string().max(64).optional() }),
    handler: async (args: { itemKey: string; viewer?: string }) => {
      await recordHistory(args.itemKey, args.viewer);
      return { ok: true as const };
    },
  },

  clearHistory: {
    /* Per-viewer (2026-11-29): a visitor clears only their OWN history
       (viewer id), so no admin token is needed. An admin token still
       clears everyone's history. */
    request: z.object({ token: z.string().max(500).optional(), viewer: z.string().max(64).optional() }),
    handler: async (args: { token?: string; viewer?: string }) => {
      if (args.token) {
        requireAdmin(args.token);
        await clearHistory();
        return { ok: true as const };
      }
      if (!args.viewer) throw new Error("viewer is required");
      await clearHistory(args.viewer);
      return { ok: true as const };
    },
  },

  /* DMCA / content-removal reports (item 7, 2026-11-29). submitReport
     is public — anyone can file a takedown notice, and it is stored
     (no email is sent) so it works even before the owner sets a
     contact email. listReports / deleteReport are admin-only and
     feed the Reports section in the admin panel. */
  submitReport: {
    request: z.object({
      name: z.string().trim().min(1).max(120),
      email: z.string().trim().email().max(120),
      url: z.string().trim().min(1).max(500),
      work: z.string().trim().min(1).max(2000),
      perjury: z.literal(true),
    }),
    handler: async (args: { name: string; email: string; url: string; work: string; perjury: true }) => {
      await addReport({ name: args.name, email: args.email, url: args.url, work: args.work });
      return { ok: true as const };
    },
  },

  listReports: {
    request: z.object({ token: z.string().max(500) }),
    handler: async (args: { token: string }) => {
      requireAdmin(args.token);
      const reports: ReportRow[] = await listReports();
      return { reports };
    },
  },

  deleteReport: {
    request: z.object({ token: z.string().max(500), id: z.number().int().positive() }),
    handler: async (args: { token: string; id: number }) => {
      requireAdmin(args.token);
      await deleteReport(args.id);
      return { ok: true as const };
    },
  },

  /* Video comments (item 14, 2026-11-29). submitComment / listComments
     are public — anyone can read a video's thread and write a comment.
     deleteComment is admin-only (moderation from the panel). */
  submitComment: {
    request: z.object({
      videoId: z.string().min(1).max(120),
      name: z.string().trim().min(1).max(60),
      text: z.string().trim().min(1).max(1000),
    }),
    handler: async (args: { videoId: string; name: string; text: string }) => {
      const row = await addComment({ videoId: args.videoId, name: args.name, text: args.text });
      return { ok: true as const, id: row.id };
    },
  },

  listComments: {
    request: z.object({ videoId: z.string().min(1).max(120) }),
    handler: async (args: { videoId: string }) => {
      const comments: CommentRow[] = await listComments(args.videoId);
      return { comments };
    },
  },

  deleteComment: {
    request: z.object({ token: z.string().max(500), id: z.number().int().positive() }),
    handler: async (args: { token: string; id: number }) => {
      requireAdmin(args.token);
      await deleteComment(args.id);
      return { ok: true as const };
    },
  },

  getAdminState: {
    request: z.object({ slim: z.boolean().optional() }),
    handler: async (args: { slim?: boolean }) => {
      // Deliberately NO token — same as the Muse version: the payload is
      // exactly the content the public site itself renders.
      const payload = await getAdminPayload();
      /* Speed round, item 4: `slim: true` returns the public-listing
         variant (see toSlimAdminState in lib/catalog.ts) — same
         response shape, `{ payload }`, so existing clients are
         unaffected. The default (no flag) is the full payload the
         admin panel needs. The admin panel must NEVER use the slim
         variant: saving slim state would wipe every description. */
      if (args.slim && payload) {
        return { payload: JSON.stringify(toSlimAdminState(parseAdminState(payload))) };
      }
      return { payload };
    },
  },

  verifyAdminCode: {
    request: z.object({ code: z.string().min(1).max(120) }),
    handler: async (args: { code: string }) => {
      if (!checkAdminCode(args.code)) return { admin: false, token: null };
      return { admin: true, token: issueAdminToken() };
    },
  },

  /* Per-page views (2026-11-29): public reads over the warm
     effective-catalog cache — no admin token needed. Array lengths
     are capped to bound the work per request. */
  getHomePersonal: {
    request: z.object({
      history: z.array(z.string().min(1).max(120)).max(500).default([]),
      likes: z.array(z.string().min(1).max(120)).max(500).default([]),
      saves: z.array(z.string().min(1).max(120)).max(500).default([]),
      follows: z.array(z.string().min(1).max(120)).max(500).default([]),
    }),
    handler: async (args: PersonalSignals) => {
      const eff = await getEffective();
      return buildPersonalView(eff, args);
    },
  },

  getLibrary: {
    request: z.object({
      ids: z.array(z.string().min(1).max(120)).max(500).default([]),
      names: z.array(z.string().min(1).max(120)).max(500).default([]),
    }),
    handler: async (args: { ids: string[]; names: string[] }) => {
      const eff = await getEffective();
      return buildLibraryView(eff, args.ids, args.names);
    },
  },

  getListing: {
    /* Hide-watched variant of the listing GET: same params +
       watchedIds in the body. Used ONLY when Hide watched is ON (the
       common case stays on the cached GET). The optional
       history/likes/saves/follows let the "Recommended" feed stay
       personalised — without them it scores like a fresh viewer's. */
    request: z.object({
      kind: z.string().max(20),
      slug: z.string().max(500),
      sort: z.string().max(30).optional(),
      page: z.number().int().min(1).max(10000).optional(),
      len: z.string().max(30).optional(),
      quality: z.string().max(30).optional(),
      added: z.string().max(30).optional(),
      incl: z.array(z.string().max(120)).max(200).optional(),
      excl: z.array(z.string().max(120)).max(200).optional(),
      period: z.string().max(10).optional(),
      watchedIds: z.array(z.string().min(1).max(120)).max(500).default([]),
      history: z.array(z.string().min(1).max(120)).max(500).default([]),
      likes: z.array(z.string().min(1).max(120)).max(500).default([]),
      saves: z.array(z.string().min(1).max(120)).max(500).default([]),
      follows: z.array(z.string().min(1).max(120)).max(500).default([]),
    }),
    handler: async (args: {
      kind: string;
      slug: string;
      sort?: string;
      page?: number;
      len?: string;
      quality?: string;
      added?: string;
      incl?: string[];
      excl?: string[];
      period?: string;
      watchedIds: string[];
      history: string[];
      likes: string[];
      saves: string[];
      follows: string[];
    }) => {
      const kinds: ListingKind[] = ["search", "tag", "category", "creator", "channel", "feed"];
      if (!(kinds as string[]).includes(args.kind)) {
        throw Object.assign(new Error(`Unknown listing kind: ${args.kind}`), { status: 400 });
      }
      const eff = await getEffective();
      return buildListingView(eff, {
        kind: args.kind as ListingKind,
        slug: args.slug,
        sort: args.sort,
        page: args.page,
        len: args.len,
        quality: args.quality,
        added: args.added,
        incl: args.incl,
        excl: args.excl,
        period: args.period,
        watchedIds: args.watchedIds,
        personal: { history: args.history, likes: args.likes, saves: args.saves, follows: args.follows },
      });
    },
  },

  saveAdminState: {
    request: z.object({ payload: z.string().max(5_000_000), token: z.string().max(500) }),
    handler: async (args: { payload: string; token: string }) => {
      requireAdmin(args.token);
      assertValidAdminPayload(args.payload);
      await saveAdminPayload(args.payload);
      /* Speed round, item 3: the saved catalog changed, so the
         cached sitemap is stale — wipe it; the next /sitemap.xml
         request rebuilds it from the new payload. Best-effort: a
         cache failure must never fail a save that already landed. */
      try {
        await invalidateSitemapCache();
      } catch (err) {
        console.error("[actions] sitemap cache invalidate failed:", err instanceof Error ? err.message : err);
      }
      return { ok: true as const };
    },
  },

  resetAdminState: {
    request: z.object({ token: z.string().max(500) }),
    handler: async (args: { token: string }) => {
      requireAdmin(args.token);
      await resetAdminPayload();
      try {
        await invalidateSitemapCache();
      } catch (err) {
        console.error("[actions] sitemap cache invalidate failed:", err instanceof Error ? err.message : err);
      }
      return { ok: true as const };
    },
  },

  resolveEmbedFile: {
    request: z.object({ embedUrl: z.string().min(1).max(2000) }),
    handler: async (args: { embedUrl: string }): Promise<EmbedFileResult> => {
      return resolveEmbedFile(args.embedUrl);
    },
  },
};
