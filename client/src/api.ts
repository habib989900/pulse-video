// Typed RPC client for the Vercel port.
//
// Same action surface as the Muse version (server/src/actions.ts), but
// plain HTTP: POST { action, args } to /api/actions, which dispatches
// to the matching handler in lib/actions.ts and returns its JSON.
// No SDK, no codegen — the method types below are the contract.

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

export const api = {
  getState: (): Promise<ViewerState> => call("getState", { viewer: viewerId() }),
  getAdminState: (_args: Record<string, never>): Promise<{ payload: string | null }> =>
    call("getAdminState", _args),
  /* Slim public-listing variant of getAdminState (speed round,
     item 4): same `{ payload }` shape, but each video keeps only
     what home/list/search pages and the player need — descriptions
     and SEO text are dropped, so the payload is ~13% smaller on the
     live catalog. The admin panel must NEVER use this: saving slim
     state would persist the dropped fields as null and wipe every
     video description. Use getAdminState (full) for the panel and
     for the video page's description. */
  getAdminStateSlim: async (): Promise<{ payload: string | null }> => {
    /* PageSpeed round (2026-11-27): index.html boot-prefetches this
       exact request while the JS bundle is still downloading, so the
       home page's first card does not wait for React to mount. Take
       that stashed promise for the first call only; a rejection (or
       a missing stash) falls through to a normal request. */
    const w = window as unknown as { __pvBootAdmin?: Promise<{ payload: string | null }> };
    if (w.__pvBootAdmin) {
      const boot = w.__pvBootAdmin;
      delete w.__pvBootAdmin;
      try {
        return await boot;
      } catch {
        /* fall through to a normal call below */
      }
    }
    return call("getAdminState", { slim: true });
  },
  /* CDN-cached catalog (scalability, 2026-11-29): GET /api/catalog
     returns the same slim `{ payload }` the public site renders,
     but as a GET the edge CDN caches it (s-maxage=300,
     stale-while-revalidate), so 50k–100k concurrent readers are
     served from the edge instead of invoking a function each. The
     old POST path (getAdminStateSlim) is the fallback on any
     failure, so a catalog-endpoint outage never breaks the site. */
  getCatalog: async (): Promise<{ payload: string | null }> => {
    const w = window as unknown as { __pvBootCatalog?: Promise<{ payload: string | null }> };
    if (w.__pvBootCatalog) {
      const boot = w.__pvBootCatalog;
      delete w.__pvBootCatalog;
      try {
        return await boot;
      } catch {
        /* fall through to a normal fetch below */
      }
    }
    try {
      const res = await fetch("/api/catalog", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`catalog ${res.status}`);
      return (await res.json()) as { payload: string | null };
    } catch {
      return call("getAdminState", { slim: true });
    }
  },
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
