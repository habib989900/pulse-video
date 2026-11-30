import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type CardVideo, type CreatorRow, type ViewerState } from "./api";
import { cardThumbUrl, fullThumbUrl, previewUrlFor } from "./thumb";
import {
  cleanDesc, DEFAULT_ADS, DEFAULT_BUTTONS, DEFAULT_SEO, DEFAULT_TEXTS, explicitSeoDescription, explicitSeoTitle, fmtDur, fmtViews, isVideoFileUrl,
  isoDateTimeFromDays, isoDuration, parseAdminState, publicUrl, resolveEmbed, slugify, timeAgo,
} from "../../lib/catalog";
import type { AdCreative, AdminState, Video } from "../../lib/catalog";

/* The admin panel is a separate chunk, loaded only when /panel opens —
   the public site never downloads it. */
const AdminPanel = lazy(() => import("./AdminPanel").then((m) => ({ default: m.AdminPanel })));



const FEED_TABS = ["For you", "Recommended", "Trending", "New", "Top rated", "Longest"] as const;
const LETTERS = ["Popular", "0-9", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z", "#"];

/* ---------------- Icons (inline SVG, Lucide-style paths) ---------------- */

const P: Record<string, string> = {
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3a13.6 13.6 0 0 1 0 18M12 3a13.6 13.6 0 0 0 0 18",
  menu: "M4 6h16M4 12h16M4 18h16",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.3-4.3",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m7 4v5l3 2",
  user: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2m14-16.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  hash: "M9 3 7 21M17 3l-2 18M4 8h17M3 16h17",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  like: "M7 10v12H4a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1h3Zm0 0 4.2-7.5c1.9 0 3.3 1.6 3 3.4L13.5 10H20a2 2 0 0 1 2 2.4l-1.2 7.6a2 2 0 0 1-2 1.7H7",
  dislike: "M17 14V2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3Zm0 0-4.2 7.5c-1.9 0-3.3-1.6-3-3.4L10.5 14H4a2 2 0 0 1-2-2.4L3.2 4A2 2 0 0 1 5.2 2.3H17",
  bookmark: "M6 3h12v18l-6-4-6 4Z",
  share: "M12 3v13m0-13L8 7m4-4 4 4M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
  comment: "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z",
  download: "M12 3v12m0 0 4-4m-4 4-4-4M4 21h16",
  flag: "M5 21V4c4-2 7 2 12 0v9c-5 2-8-2-12 0",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  bell: "M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10.3 21a2 2 0 0 0 3.4 0",
  x: "M6 6l12 12M18 6 6 18",
  volume: "M11 5 6 9H3v6h3l5 4Zm4.5 2.5a5 5 0 0 1 0 9M18.5 5a9 9 0 0 1 0 14",
  mute: "M11 5 6 9H3v6h3l5 4Zm10 0-6 14M15 5l6 14",
  expand: "M8 3H3v5m18-5h-5m5 13v5h-5M3 16v5h5",
  compress: "M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5",
  chevD: "m6 9 6 6 6-6",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2",
  shield: "M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z",
  check: "m4 12.5 5 5L20 6.5",
  trash: "M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13",
  pip: "M3 5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm8 7h9v6h-9z",
  rewind: "M11 17l-5-5 5-5M18 17l-5-5 5-5",
  forward: "m13 17 5-5-5-5M6 17l5-5-5-5",
  theater: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm2 4.5h14",
  funnel: "M4 5h16l-6 7v5l-4 2v-7Z",
  back: "M19 12H5m0 0 6-6m-6 6 6 6",
  sun: "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4",
  settings: "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  moon: "M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5Z",
};

const FILLED: Record<string, string> = {
  play: "M8 5.4v13.2c0 .8.9 1.3 1.6.9l10-6.6c.6-.4.6-1.4 0-1.8l-10-6.6c-.7-.4-1.6.1-1.6.9Z",
  pause: "M7 5h3.4v14H7zM13.6 5H17v14h-3.4z",
  star: "M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9Z",
  crown: "M5.4 18.6h13.2M4.2 8.4l4 3.3L12 6.4l3.8 5.3 4-3.3-1.4 9.2H5.6Z",
  heart: "M12 20.7C6.4 16.9 3 13.6 3 9.9 3 7.2 5 5 7.5 5c1.7 0 3.4.9 4.5 2.4C13.1 5.9 14.8 5 16.5 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7-9 10.8Z",
  home: "M12 3.2 2.8 11h2.7v9h5v-6h3v6h5v-9h2.7Z",
  cat: "M12 3.4c1.9 0 3 .7 3.7 1.5 1.2-.5 2.6-1.2 4-1.5-.2 1.7-.9 3.2-1.9 4.4.6 1.2 1 2.6 1 4.2a7.3 7.3 0 1 1-14.6 0c0-1.6.4-3 1-4.2C4.2 6.6 3.5 5.1 3.3 3.4c1.4.3 2.8 1 4 1.5.7-.8 1.8-1.5 3.7-1.5Z",
};

export function Icon({ n, size = 22, className = "", tone = "default" }: { n: string; size?: number; className?: string; tone?: "default" | "accent" | "gold" }) {
  const glow = tone === "accent" ? "drop-shadow-[0_0_7px_rgba(91,141,239,.55)]" : tone === "gold" ? "drop-shadow-[0_0_7px_rgba(245,158,11,.5)]" : "";
  const f = FILLED[n];
  if (f) {
    const fill = tone === "accent" ? "url(#pg)" : tone === "gold" ? "url(#gg)" : "currentColor";
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} className={`${glow} ${className}`} aria-hidden="true">
        <path d={f} fillRule="evenodd" clipRule="evenodd" />
      </svg>
    );
  }
  const stroke = tone === "accent" ? "url(#pg)" : tone === "gold" ? "url(#gg)" : "currentColor";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={`${glow} ${className}`} aria-hidden="true">
      <path d={P[n] ?? ""} />
    </svg>
  );
}

function GradientDefs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <defs>
        <linearGradient id="pg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="100%" stopColor="#5b8def" />
        </linearGradient>
        <linearGradient id="gg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id="hg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="55%" stopColor="#5b8def" />
          <stop offset="100%" stopColor="#1a56db" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function LogoHeart({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="mx-0.5 shrink-0 drop-shadow-[0_2px_7px_rgba(91,141,239,.65)]" aria-hidden="true">
      <path d="M12 20.7C6.4 16.9 3 13.6 3 9.9 3 7.2 5 5 7.5 5c1.7 0 3.4.9 4.5 2.4C13.1 5.9 14.8 5 16.5 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7-9 10.8Z" fill="url(#hg)" />
      <ellipse cx="8.4" cy="8.4" rx="2.7" ry="1.7" fill="#ffffff" opacity=".55" transform="rotate(-24 8.4 8.4)" />
    </svg>
  );
}

/* ---------------- SVG thumbnail art (no emoji) ---------------- */

const MOTIFS: Record<string, string[]> = {
  Travel: ["M4 19 10 8l4 6 3-4 3 9Z", "M17.5 5.5a2.5 2.5 0 1 0 0 .01Z", "M3 21h18"],
  Cooking: ["M4 15a8 6.5 0 0 1 16 0Z", "M2.5 18.5h19", "M12 8.5V6.8", "M10.5 5.2a1.6 1.6 0 1 1 3 0"],
  Fitness: ["M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"],
  Music: ["M9 18.5V6l10-2v11.5", "M6.5 18.5a2.8 2.5 0 1 0 0 .01ZM16.5 15.5a2.8 2.5 0 1 0 0 .01Z"],
  Documentary: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M3.5 9h17M3.5 15h17", "M9 3.5a13 13 0 0 1 0 17M15 3.5a13 13 0 0 0 0 17"],
  Gaming: ["M6 8h12a5 5 0 0 1 5 5c0 2.8-2.2 5-5 5-1.5 0-2.6-.6-3.6-1.7H9.6C8.6 17.4 7.5 18 6 18a5 5 0 0 1-5-5 5 5 0 0 1 5-5Z", "M7.5 11v4M5.5 13h4", "M16.5 11.5h.01M18.8 14h.01"],
  DIY: ["M14.5 5.5a4 4 0 0 1 5.3 5.3L9 21.6a2 2 0 0 1-2.8 0l-2.4-2.4a2 2 0 0 1 0-2.8L14.5 5.5Z", "M13 7l4 4"],
  Photography: ["M4 8h3l2-2.5h6L17 8h3a1.5 1.5 0 0 1 1.5 1.5V19A1.5 1.5 0 0 1 20 20.5H4A1.5 1.5 0 0 1 2.5 19V9.5A1.5 1.5 0 0 1 4 8Z", "M12 16.5a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6Z"],
  Art: ["M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.8 0-.8-.6-1.3-.6-2.1 0-.9.7-1.6 1.9-1.6H18a3.5 3.5 0 0 0 3.5-3.5C21.5 7 17.2 3.5 12 3.5Z", "M7.5 10.5h.01M10.5 7h.01M15.5 7.5h.01M8 15h.01"],
  Tech: ["M7 7h10v10H7z", "M10 2.5V7M14 2.5V7M10 17v4.5M14 17v4.5M2.5 10H7M2.5 14H7M17 10h4.5M17 14h4.5", "M10.5 10.5h3v3h-3z"],
  Gardening: ["M12 21v-8", "M12 13C12 9 9.5 6.5 5.5 6.5c0 4 2.5 6.5 6.5 6.5Z", "M12 11c0-3.5 2.2-5.7 6-5.7 0 3.8-2.2 6-6 5.7Z", "M5 21h14"],
  Comedy: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M8 14.5c1 1.6 2.4 2.4 4 2.4s3-.8 4-2.4", "M9 9.5h.01M15 9.5h.01"],
};
const MOTIF_FALLBACK = ["M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z", "M10 8.8v6.4L15.5 12Z"];

/* Per-tag glyphs: the scene is chosen by the video's own first tag first, so two
   videos in the same category rarely share a glyph. */
const TAG_GLYPHS: Record<string, string[]> = {
  "seasonal": ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"],
  "zero waste": ["M12 3.5 15 8H9Z", "M15 8a6.5 6.5 0 0 1 1 7.5l2.2-1-1 3.4-3.6-1.4A6.5 6.5 0 0 1 8.5 15L6 16.5l.8-3.6 2.7 1.6A6.5 6.5 0 0 1 9 8"],
  "garden": ["M12 21v-8", "M12 13C12 9 9.5 6.5 5.5 6.5c0 4 2.5 6.5 6.5 6.5Z", "M12 11c0-3.5 2.2-5.7 6-5.7 0 3.8-2.2 6-6 5.7Z"],
  "makeover": ["m3.5 11 8.5-7 8.5 7", "M6 9.5V20h12V9.5", "M10.5 20v-5h3v5"],
  "budget": ["M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z", "M12 6.5v11M15 8.6c-.6-.8-1.7-1.2-3-1.2-1.8 0-3 .9-3 2.2 0 2.9 6.1 1.5 6.1 4.4 0 1.3-1.3 2.2-3.1 2.2-1.3 0-2.5-.5-3.1-1.3"],
  "tutorial": ["M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.7A1.7 1.7 0 0 0 5 19.7Z", "M5 18.5V4.5", "M9 8h6M9 11.5h4"],
  "city guide": ["M5 21V8.5L12 4l7 4.5V21", "M9.5 21v-4h5v4", "M9 10.5h.01M15 10.5h.01M12 13.5h.01"],
  "walking tour": ["M13 3.5a1.8 1.8 0 1 0 0 .01Z", "m10 21 1.2-4.5L9 13l1-4.5 3.5 2L15 14", "m11.2 16.5-2 4.5M13.5 10.5l2.5-1 2 3"],
  "quick meals": ["M12 20.5a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z", "M12 7v5l3.5 2"],
  "baking": ["M4 20.5h16M5 20.5c0-4 3-6 7-6s7 2 7 6", "M12 14.5c0-3 1-5.5 4-7", "M8.5 8.5c1-1.8 4-2.2 5.5-.8"],
  "home workout": ["M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"],
  "strength": ["M7 8.5 4 12l3 3.5M17 8.5 20 12l-3 3.5", "M7 12h10", "m10 5-1.5 7L10 19M14 5l1.5 7L14 19"],
  "lofi": ["M4 15a8 8 0 0 1 16 0Z", "M2.5 18.5h19", "M9 8c0-2 6-2 6 0"],
  "jazz": ["M14 4.5v9.8a3.8 3.8 0 1 1-2-3.2V7L8.5 8.5V16a3.8 3.8 0 1 1-2-3.2V6.8Z"],
  "history": ["M4 21h16M5.5 21v-9M10 21v-9M14 21v-9M18.5 21v-9", "m3 12 9-7.5L21 12Z", "M5 8.8h14"],
  "explained": ["M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z", "M9.5 9.2A2.6 2.6 0 1 1 12 12.5v1", "M12 16.8h.01"],
  "speedrun": ["M5 19.5a9 9 0 1 1 14 0", "M12 12l4.5-4.5", "M12 12h.01", "M9 3.5h6"],
  "live": ["M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z", "M8.2 8.2a5.5 5.5 0 0 0 0 7.6M15.8 8.2a5.5 5.5 0 0 1 0 7.6M5.6 5.6a9.4 9.4 0 0 0 0 12.8M18.4 5.6a9.4 9.4 0 0 1 0 12.8"],
  "woodwork": ["M4 20 14.5 9.5M14.5 9.5 20 4l-1 6.5L12.5 12", "m13 11-2.5 2.5L17 20l2.5-2.5Z"],
  "restoration": ["M14.5 5.5a4 4 0 0 1 5.3 5.3L9 21.6a2 2 0 0 1-2.8 0l-2.4-2.4a2 2 0 0 1 0-2.8L14.5 5.5Z", "M13 7l4 4"],
  "street": ["M4 20.5 9 10l4 6 3-4 4 8.5Z", "M17.5 5.5a2.5 2.5 0 1 0 0 .01Z"],
  "composition": ["M4 4h16v16H4z", "M9.5 4v16M4 9.5h16M4 15h5.5M14.5 15H20M14.5 9.5H20"],
  "digital art": ["M5 19.5 18.5 6a2 2 0 0 0-2.8-2.8L5 16.7Z", "m14 7 3 3", "M4 21.5c1-3.5 1.8-5 3.5-6.5L9 18c-1.5 1.7-3 2.5-5 3.5Z"],
  "portrait": ["M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M5 20.5c.8-3.4 3.6-5 7-5s6.2 1.6 7 5"],
  "desk setup": ["M3.5 5h17v10h-17z", "M9.5 19.5h5M12 15v4.5", "M7 18.8h10"],
  "tech": ["M7 7h10v10H7z", "M10 2.5V7M14 2.5V7M10 17v4.5M14 17v4.5M2.5 10H7M2.5 14H7M17 10h4.5M17 14h4.5"],
  "comedy": ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M8 14.5c1 1.6 2.4 2.4 4 2.4s3-.8 4-2.4", "M9 9.5h.01M15 9.5h.01"],
  "sketch": ["M4.5 6.5h15M4.5 12h15M4.5 17.5h9", "M18.5 15.5 21 18l-2.5 2.5L16 18Z"],
  "documentary": ["M4 5.5h16v13H4z", "M4 9.5h16M8 5.5v13M16 5.5v13"],
  "nature": ["M6 20.5c0-8 5-13.5 13-14.5C18 14.5 13.5 20 6 20.5Z", "M6 20.5C8 15 11.5 11 16 8.5"],
  "science": ["M10 3h4M11 3v6L5.8 18a2 2 0 0 0 1.8 3h8.8a2 2 0 0 0 1.8-3L13 9V3", "M8 15h8"],
  "4k": ["M7 15.5v-7L4 15.5h3Zm0 0h3.5M14 8.5v7m0-3.5 3.5-3.5M14 12l4 3.5"],
  "asmr": ["M4 10v4h3l5 4.5v-13L7 10H4Z", "M15.5 9.5a4 4 0 0 1 0 5M18 7a8 8 0 0 1 0 10"],
  "beginner": ["M12 21v-9", "M12 12C12 8.8 9.8 6.5 6 6.5c0 3.8 2.2 6 6 5.5Z", "M12 10.5c0-3 1.8-4.8 5-4.8 0 3.2-1.8 5-5 4.8Z", "M6 21h12"],
  "vlog": ["M3.5 8.5A1.5 1.5 0 0 1 5 7h9a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 14 17H5a1.5 1.5 0 0 1-1.5-1.5Z", "m15.5 10.5 5-2.5v8l-5-2.5"],
  "workout": ["M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z", "m8.5 12.5 2.5 2.5 4.5-5.5"],
  "gaming": ["M6 8h12a5 5 0 0 1 5 5c0 2.8-2.2 5-5 5-1.5 0-2.6-.6-3.6-1.7H9.6C8.6 17.4 7.5 18 6 18a5 5 0 0 1-5-5 5 5 0 0 1 5-5Z", "M7.5 11v4M5.5 13h4"],
  "yoga": ["M12 5.5a1.9 1.9 0 1 0 0 .01Z", "M12 9.5c-1 2.5-3 4-5.5 4.5 2 1.5 4 2 5.5 2s3.5-.5 5.5-2C15 13.5 13 12 12 9.5Z", "M5 20.5c2.5-1.5 4.5-2 7-2s4.5.5 7 2"],
  "timelapse": ["M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z", "M12 6.5V12l4 2.5", "M18.5 3.5 21 6l-2.5 2.5"],
  "photography": ["M4 8h3l2-2.5h6L17 8h3a1.5 1.5 0 0 1 1.5 1.5V19A1.5 1.5 0 0 1 20 20.5H4A1.5 1.5 0 0 1 2.5 19V9.5A1.5 1.5 0 0 1 4 8Z", "M12 16.5a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6Z"],
};

function Motif({ v, big }: { v: Video; big?: boolean }) {
  const paths = TAG_GLYPHS[(v.tags ?? [])[0] ?? ""] ?? MOTIFS[v.category] ?? MOTIF_FALLBACK;
  const seed = v.id.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
  const cx = 18 + (seed % 60);
  const cy = 14 + (seed % 30);
  /* Per-video variant: rotation, scale, position, stroke and backdrop shapes all
     derive from the video id, so no two cards share the same scene. */
  const rot = (seed % 25) - 12;
  const sw = 1.45 + ((seed >> 9) % 50) / 100;
  const ridge = 34 + (seed % 14);
  const dots = [0, 1, 2, 3].map((i) => ({ x: 8 + ((seed >> (i * 3)) % 84), y: 6 + ((seed >> (i * 4 + 1)) % 12), r: 0.7 + ((seed >> i) % 10) / 12 }));
  /* Three distinct scene layouts rotate per video: centred emblem, left emblem
     with a backdrop ring, or flipped right emblem over diagonal rays. */
  const variant = seed % 3;
  const layout = variant === 0
    ? { dx: 38, dy: 16.1, scale: 1, flip: 1 }
    : variant === 1
      ? { dx: 10, dy: 13.5, scale: 1.3, flip: 1 }
      : { dx: 54, dy: 18.5, scale: 0.92, flip: -1 };
  return (
    <svg viewBox="0 0 100 56.25" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <circle cx={cx} cy={cy} r={big ? 17 : 15} fill="#ffffff" opacity="0.10" />
      <circle cx={100 - cx * 0.7} cy={50 - cy * 0.5} r={big ? 10 : 8} fill="#000000" opacity="0.14" />
      {variant === 1 && <circle cx={76} cy={26} r={15} fill="none" stroke="#ffffff" strokeWidth="1.4" opacity="0.30" />}
      {variant === 2 && <g stroke="#ffffff" strokeWidth="1.1" opacity="0.22"><path d="M6 50 30 6" /><path d="M18 52 40 8" /><path d="M30 54 50 12" /></g>}
      {variant === 0 && <rect x={6} y={7} width={88} height={42} rx={5} fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.16" />}
      {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} fill="#ffffff" opacity="0.35" />)}
      <g transform={`translate(${layout.dx} ${layout.dy}) rotate(${rot} 12 12) scale(${layout.flip * layout.scale} ${layout.scale})`} fill="none" stroke="#ffffff" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" opacity="0.92">
        {paths.map((d, i) => <path key={i} d={d} />)}
      </g>
      <path d={`M0 56.25 30 ${ridge}l22 10 20-12 28 12v8.25Z`} fill="#000000" opacity="0.18" />
    </svg>
  );
}

export function Thumb({ v, rank, wide, badge, priority, forcePreview, alt }: { v: Video; rank?: number; wide?: boolean; badge?: string; priority?: boolean; forcePreview?: boolean; alt?: string }) {
  /* Until the photo arrives, the tile's placeholder is ONLY a plain
     white background with the site logo centered on it — no tile art,
     no gradient, no motif behind the name (the owner asked for the
     pre-load image/art to be removed entirely). The photo fades in
     over it once loaded; a video with no photo, or one whose photo
     fails, keeps the white placeholder with the logo. */
  const [imgState, setImgState] = useState<"loading" | "ok" | "err">("loading");
  /* Double-image / ghosting (item 16): React reuses a Thumb for a
     different video when the list re-renders, and the old thumbnail
     kept showing at full opacity while the new one loaded — the reset
     ran in an effect (after paint), so the stale image was visible.
     The load state now resets DURING render when the video changes
     (before paint), so the old image is hidden at once and the white
     logo placeholder shows instead. */
  const [lastThumbKey, setLastThumbKey] = useState(`${v.id}|${v.thumbnailUrl ?? ""}`);
  const thumbKey = `${v.id}|${v.thumbnailUrl ?? ""}`;
  if (lastThumbKey !== thumbKey) {
    setLastThumbKey(thumbKey);
    setImgState("loading");
  }
  /* White-placeholder flash (item 16): a cached image is already
     complete when it mounts, so it is marked loaded at once instead of
     flashing the white placeholder while the fade runs. */
  const mediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    if (el instanceof HTMLImageElement) {
      if (el.complete && el.naturalWidth > 0) setImgState("ok");
    } else if (el.readyState >= 2) {
      setImgState("ok");
    }
  }, [v.id, v.thumbnailUrl]);
  /* .xxx-style hover preview: for freepornvideos.xxx videos the source
     publishes a short preview clip; hovering the card plays it muted
     over the thumbnail. Other hosts have no preview clip. A touch on
     the card (VideoCard) starts the same clip via forcePreview. */
  const [hovered, setHovered] = useState(false);
  const preview = previewUrlFor(v);
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-xl [container-type:inline-size] ${wide ? "w-[84vw] max-w-[460px] sm:w-[430px]" : "w-full"}`} style={{ aspectRatio: "16/9", background: "#ffffff" }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      {imgState !== "ok" && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-1" aria-hidden="true">
          <span className="font-display thumb-name flex items-center justify-center font-black tracking-tight">
            <span className="text-[var(--accent)]">DESI</span>
            <LogoHeart size={15} />
            <span className="text-black">PORN</span>
          </span>
        </span>
      )}
      {v.thumbnailUrl && imgState !== "err" && (isVideoFileUrl(v.thumbnailUrl) ? (
        /* The "thumbnail" is itself a video file (e.g. an XNXX
           preview.mp4): play it as a muted looping preview — an <img>
           would error and leave the placeholder up forever. */
        <video key={v.thumbnailUrl} ref={(el) => { mediaRef.current = el; }} referrerPolicy="no-referrer" src={v.thumbnailUrl} width={640} height={360} muted loop autoPlay playsInline preload="metadata" onLoadedData={() => setImgState("ok")} onError={() => setImgState("err")} className={`absolute inset-0 h-full w-full object-cover ${priority ? "transition-none" : "transition-opacity duration-300"} ${imgState === "ok" ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
      ) : (
        <img key={v.thumbnailUrl} ref={(el) => { mediaRef.current = el; }} src={cardThumbUrl(v.thumbnailUrl) ?? v.thumbnailUrl} alt={alt ?? v.title} width={392} height={294} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : undefined} onLoad={() => setImgState("ok")} onError={(e) => { const full = fullThumbUrl((e.currentTarget as HTMLImageElement).src); if (full && (e.currentTarget as HTMLImageElement).src !== full) { (e.currentTarget as HTMLImageElement).src = full; return; } setImgState("err"); }} className={`absolute inset-0 h-full w-full object-cover ${priority ? "transition-none" : "transition-opacity duration-300"} ${imgState === "ok" ? "opacity-100" : "opacity-0"}`} />
      ))}
      {(hovered || forcePreview) && preview && imgState === "ok" && (
        <video referrerPolicy="no-referrer" src={preview} muted loop autoPlay playsInline preload="auto" onCanPlay={(e) => { e.currentTarget.style.opacity = "1"; }} style={{ opacity: 0, transition: "opacity .3s" }} className="absolute inset-0 h-full w-full object-cover" aria-hidden="true" />
      )}
      {rank != null && <span className="font-display absolute left-2 top-1 text-[42px] font-black leading-none text-[var(--accent)] drop-shadow-[0_2px_6px_rgba(0,0,0,.6)]">{rank}</span>}
      {badge && <span className={`absolute left-2 rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-black tracking-wide text-white shadow ${rank != null ? "top-[54px]" : "top-2"}`}>{badge}</span>}
      {v.duration && <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold text-white shadow ring-1 ring-white/20">{v.duration}</span>}
    </div>
  );
}

/* Prefetched resolve cache keys, one per video per session: a card
   the viewer lingers on warms its resolve so opening the video
   starts playback instead of waiting on the server round-trip. */
const prefetchedResolveIds = new Set<string>();
/* Only one card previews at a time: touching a card stops the preview
   on any other card first. The stored function just sets that card's
   pressPreview to false, so calling a stale one (after it stopped or
   unmounted) is harmless. */
let stopActivePreview: (() => void) | null = null;
/* Skeleton placeholders for the first load: the same shapes as the
   real cards, so the page looks like the site from the first paint
   instead of flashing empty sections and "0 videos". */
function VideoCardSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="pv-skeleton aspect-video rounded-xl" />
      <div className="mt-3 space-y-2">
        <div className="pv-skeleton h-4 w-11/12 rounded" />
        <div className="pv-skeleton h-3.5 w-2/3 rounded" />
        <div className="pv-skeleton h-3.5 w-1/2 rounded" />
      </div>
    </div>
  );
}
function ModelSkeleton() {
  return (
    <div aria-hidden="true" className="flex w-[160px] shrink-0 snap-start flex-col items-center text-center sm:w-auto">
      <div className="pv-skeleton aspect-square w-full rounded-[12px]" />
      <div className="pv-skeleton mt-2 h-4 w-24 rounded" />
      <div className="pv-skeleton mt-1.5 h-3 w-16 rounded" />
    </div>
  );
}
function ChannelSkeleton() {
  return (
    <div aria-hidden="true" className="flex items-baseline justify-between border-b border-[var(--border)] py-3">
      <div className="pv-skeleton h-4 w-40 rounded" />
      <div className="pv-skeleton h-3 w-16 rounded" />
    </div>
  );
}
/* One home video section's worth of skeletons: the real heading text
   (it never changes while loading) above placeholder cards in the
   exact grid the real videos will take. */
function VideoSectionSkeleton({ title, count, pt }: { title: string | undefined; count: number; pt?: string }) {
  return (
    <section aria-label={`${title ?? "Videos"} (loading)`} className={pt ?? "pt-7"}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-lg font-black text-white sm:text-xl">{title}</h2>
        <div className="pv-skeleton h-4 w-14 rounded" aria-hidden="true" />
      </div>
      <div className="mx-auto mt-3 grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: count }, (_, i) => <VideoCardSkeleton key={i} />)}
      </div>
    </section>
  );
}
function VideoCard({ v, onOpen, wide, rank, badge, hideMeta, priority, liked, onToggleLike, onOpenListing }: { v: Video; onOpen: (v: Video) => void; wide?: boolean; rank?: number; badge?: string; hideMeta?: boolean; priority?: boolean; liked?: boolean; onToggleLike?: () => void; onOpenListing?: (l: Listing) => void }) {
  /* NEW is derived from the video's real age (<= 6 days), never from the
     stored badgeNew flag — that flag is set at import and never expires,
     so an old video kept showing NEW. The home Latest list already used
     days <= 6; every card now uses the same rule. */
  const cardBadge = badge ?? (v.featured ? "FEATURED" : v.days <= 6 ? "NEW" : undefined);
  /* Warm the server-side resolve for this video once the card has
     been on screen for a beat (a fast scroll-past never prefetches,
     so the server only does work for videos the viewer actually
     stops on). The EmbedPlayer then finds the resolve already
     cached and starts the native player at once. */
  const queryClient = useQueryClient();
  const cardRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = cardRef.current;
    if (!el || prefetchedResolveIds.has(v.id)) return;
    let timer: number | null = null;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          if (timer == null) timer = window.setTimeout(() => {
            if (prefetchedResolveIds.has(v.id)) return;
            try {
              const emb = v.embedUrl ? resolveEmbed(v.embedUrl) : null;
              if (!emb || emb.kind !== "iframe") return;
              const u = new URL(emb.src);
              const gated = /(^|\.)freepornvideo\.sex$|(^|\.)xnxx\.com$|(^|\.)freepornvideos\.xxx$|(^|\.)youporn\.com$|(^|\.)perfectgirls\.xxx$|(^|\.)joysporn\.com$/i.test(u.hostname);
              if (!gated) return;
              prefetchedResolveIds.add(v.id);
              void queryClient.prefetchQuery({ queryKey: ["embedFile", v.id], queryFn: () => api.resolveEmbedFile({ embedUrl: emb.src }), staleTime: 5 * 60_000 });
            } catch { /* never break the card */ }
          }, 400);
        } else if (timer != null) {
          window.clearTimeout(timer);
          timer = null;
        }
      }
    }, { threshold: 0.25 });
    io.observe(el);
    return () => { io.disconnect(); if (timer != null) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.id]);
  /* .xxx shows the channel first, then every model, under the title —
     each a link to that model/channel page. */
  const models = [...new Set([v.creator, ...v.models].filter(Boolean))];
  const channel = v.channel;
  const wideCls = wide ? "w-[84vw] max-w-[460px] sm:w-[430px]" : "";
  /* Touch preview: the moment a finger touches the thumbnail the
     preview clip starts (the same clip as the desktop hover preview)
     and it keeps playing (looping) after the finger lifts, until the
     viewer scrolls the list, touches another card, or taps the card
     to open the video. A quick tap still opens the video; the click
     that follows a hold (>= 300 ms) is swallowed so lifting the
     finger never opens the video by accident, and a finger that
     slides (scrolling the list) stops the preview. Only .xxx videos
     have a preview clip, so other cards skip this entirely. */
  const hasPreview = !!previewUrlFor(v);
  const [pressPreview, setPressPreview] = useState(false);
  const longPressed = useRef(false);
  const pressStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const stopPreview = () => { setPressPreview(false); };
  const startPress = (e: React.TouchEvent) => {
    if (!hasPreview) return;
    const t = e.touches[0]; if (!t) return;
    pressStart.current = { x: t.clientX, y: t.clientY, t: Date.now() };
    longPressed.current = false;
    /* The preview starts the moment the finger lands — no hold delay —
       and it keeps playing after the finger lifts. Starting it here
       stops the preview on any other card first. */
    if (stopActivePreview) stopActivePreview();
    stopActivePreview = stopPreview;
    setPressPreview(true);
  };
  const endPress = () => {
    const p = pressStart.current; if (!p) return;
    /* A hold is a preview, not a tap: the click that follows is
       swallowed. A quick tap opens the video as before; the preview
       keeps playing either way — a tap navigates away, a hold leaves
       it looping on the card. */
    if (Date.now() - p.t >= 300) longPressed.current = true;
    pressStart.current = null;
  };
  const cancelPress = () => { setPressPreview(false); pressStart.current = null; };
  const movePress = (e: React.TouchEvent) => {
    const p = pressStart.current; if (!p) return;
    const t = e.touches[0]; if (!t) return;
    if (Math.abs(t.clientX - p.x) > 12 || Math.abs(t.clientY - p.y) > 12) cancelPress();
  };
  return (
    <div ref={cardRef} className="group w-full text-left">
      <div className="relative">
        <a href={routeForVideo(v)} onClick={(e) => { e.preventDefault(); if (longPressed.current) { longPressed.current = false; return; } onOpen(v); }} onTouchStart={startPress} onTouchMove={movePress} onTouchEnd={endPress} onTouchCancel={cancelPress} onContextMenu={(e) => e.preventDefault()} className="block w-full select-none text-left transition duration-150 active:scale-[0.97] active:opacity-75" aria-label={`Watch: ${v.title}`}>
          <Thumb v={v} rank={rank} wide={wide} badge={cardBadge} priority={priority} forcePreview={pressPreview} />
        </a>
        {onToggleLike && (
          <button type="button" aria-label={liked ? "Unlike video" : "Like video"} aria-pressed={!!liked} onClick={(e) => { e.stopPropagation(); onToggleLike(); }} className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white shadow transition active:scale-90">
            <Icon n="heart" size={17} tone={liked ? "accent" : "default"} />
          </button>
        )}
      </div>
      {/* Card info is exactly three lines: title (one line), channel +
          models (one line, cut with an ellipsis when there are too many
          to fit), and the rating/views/age meta below. The channel
          shows even when a video has no models. */}
      <a href={routeForVideo(v)} onClick={(e) => { e.preventDefault(); onOpen(v); }} className={`mt-2 line-clamp-1 text-left text-[13px] font-semibold leading-[1.35] text-white sm:text-sm ${wideCls}`}>{v.title}</a>
      {(channel || models.length > 0) && (
        <div className={`mt-0.5 truncate space-x-2 text-xs sm:text-[13px] ${wideCls}`}>
          {channel && (onOpenListing ? (
            <a href={routeForListing({ kind: "channel", name: channel })} onClick={(e) => { e.preventDefault(); onOpenListing({ kind: "channel", name: channel }); }} className="font-semibold text-[var(--dim)] transition hover:text-[var(--accent)]">{channel}</a>
          ) : (
            <span className="font-semibold text-[var(--dim)]">{channel}</span>
          ))}
          {models.map((m) => (onOpenListing ? (
            <a key={m} href={routeForListing({ kind: "creator", name: m })} onClick={(e) => { e.preventDefault(); onOpenListing({ kind: "creator", name: m }); }} className="font-medium text-[var(--accent)] transition hover:underline">{m}</a>
          ) : (
            <span key={m} className="font-medium text-[var(--accent)]">{m}</span>
          )))}
        </div>
      )}
      {!hideMeta && (v.hasRating || v.hasViews || v.hasDate) && (
        <span className={`mt-0.5 block text-xs text-[var(--dim)] sm:text-[13px] ${wideCls}`}>
          {v.hasRating && <span className="font-bold text-[var(--accent)]">{v.rating}%</span>}
          {v.hasRating && (v.hasViews || v.hasDate) ? " · " : null}
          {v.hasViews && `${fmtViews(v.views)} views`}
          {v.hasViews && v.hasDate ? " · " : null}
          {v.hasDate && v.age}
        </span>
      )}
    </div>
  );
}

/* Fullscreen that also works inside app frames. The site is shown
   inside the Muse app's frame, and a frame that does not grant the
   fullscreen permission makes every requestFullscreen() call reject —
   the button then looks dead and the video never gets big (the native
   controls' own fullscreen button is greyed out by the same policy,
   which is what the owner kept reporting). So the toggle walks a
   ladder: standard requestFullscreen on the player box, the
   webkit-prefixed variant, the iPhone video element's own fullscreen,
   and finally an in-page expanded mode — the box fixed over the whole
   app viewport, which needs no permission and always makes the video
   fill the screen the app gives it. The same button (then showing the
   compress icon) or Esc leaves either mode. Fullscreen shows ONLY the
   player box (the video and its control bar) — the box is the
   fullscreen element, so the title, tags, suggestions and every other
   page element stay out of it. Entering also tries to lock the screen
   to landscape (see lockLandscape); where that is unavailable and the
   expanded mode is what ran, a portrait viewport gets the box rotated
   90° instead (`rotated`), so the video still plays landscape. */
type FsBoxEl = HTMLDivElement & { webkitRequestFullscreen?: () => void | Promise<void> };
type FsVideoEl = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FsRequester = (this: HTMLElement) => Promise<void> | undefined;
type FsOrientation = { lock?: (orientation: string) => Promise<void> | undefined; unlock?: () => void };

/* Auto-rotate on fullscreen (owner's rule, 2026-11-26): entering
   fullscreen tries to lock the screen to landscape, so the video plays
   sideways even while the phone is held portrait. The lock API only
   exists on some browsers (Android Chrome with a fullscreen element
   and a user gesture) and rejects everywhere else — iOS Safari has no
   lock at all — so every failure is swallowed and the in-page expanded
   mode below covers the rest by rotating the player box itself when
   the viewport is portrait. Leaving fullscreen unlocks again. */
function lockLandscape() {
  try {
    const so = (window.screen?.orientation ?? null) as unknown as FsOrientation | null;
    if (so && typeof so.lock === "function") {
      const p = so.lock("landscape");
      if (p && typeof p.catch === "function") p.catch(() => { /* lock not permitted on this device/browser */ });
    }
  } catch { /* orientation lock unavailable here */ }
}
function unlockOrientation() {
  try {
    const so = (window.screen?.orientation ?? null) as unknown as FsOrientation | null;
    if (so && typeof so.unlock === "function") so.unlock();
  } catch { /* nothing was locked */ }
}

function fsActiveElement(): Element | null {
  const doc = document as FsDoc;
  return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function usePlayerFullscreen(boxRef: RefObject<HTMLDivElement | null>, videoRef?: RefObject<HTMLVideoElement | null>) {
  const [nativeFs, setNativeFs] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const onChange = () => {
      const active = fsActiveElement();
      setNativeFs(active === boxRef.current);
      /* Entering this box's fullscreen: try to swing the screen to
         landscape. Leaving fullscreen entirely: release the lock so
         the phone goes back to following how it is held. */
      if (active === boxRef.current) lockLandscape();
      else if (!active) unlockOrientation();
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, [boxRef]);
  useEffect(() => {
    if (!expanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setExpanded(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prevOverflow; document.removeEventListener("keydown", onKey); };
  }, [expanded]);
  /* In-page expanded mode cannot ask the device to rotate, so when
     the viewport is portrait the box itself is rotated 90° instead
     (the caller applies the transform from `rotated`): the video
     still ends up landscape, filling the screen the app gives it.
     Centering is fixed inset-0 + swapped dims + margin:auto — the
     box is centered BEFORE rotation, and rotating about its center
     keeps it centered. (The old translate(-50%,-50%) rotate(90deg)
     translated in the rotated frame and landed the box off-screen:
     black band above, control bar below the viewport.)
     Turning the phone sideways flips this off and the plain
     full-viewport box takes over. */
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    if (!expanded) { setPortrait(false); return; }
    const update = () => setPortrait(window.innerHeight > window.innerWidth);
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("orientationchange", update); };
  }, [expanded]);
  const rotated = expanded && portrait;
  const big = nativeFs || expanded;
  const toggle = async () => {
    if (nativeFs || fsActiveElement()) {
      const doc = document as FsDoc;
      const exit = (document.exitFullscreen ?? doc.webkitExitFullscreen) as ((this: Document) => Promise<void> | undefined) | undefined;
      if (typeof exit === "function") {
        try {
          const p = exit.call(document);
          if (p && typeof p.catch === "function") await p;
        } catch { /* already out of fullscreen */ }
      }
      setNativeFs(false);
      unlockOrientation();
      return;
    }
    if (expanded) { setExpanded(false); return; }
    const box = boxRef.current as FsBoxEl | null;
    if (box) {
      const req = (box.requestFullscreen ?? box.webkitRequestFullscreen) as FsRequester | undefined;
      if (typeof req === "function") {
        try {
          const p = req.call(box);
          if (p && typeof p.catch === "function") await p;
        } catch { /* permission denied by the app frame — fall through */ }
        if (fsActiveElement() === box) { lockLandscape(); return; }
        /* Older webkit builds report fullscreen a beat late. */
        await new Promise((r) => setTimeout(r, 80));
        if (fsActiveElement() === box) { lockLandscape(); return; }
      }
    }
    const vid = videoRef?.current as FsVideoEl | null | undefined;
    if (vid && typeof vid.webkitEnterFullscreen === "function") {
      try { vid.webkitEnterFullscreen(); return; } catch { /* fall through to expanded mode */ }
    }
    setExpanded(true);
  };
  return { big, expanded, rotated, toggle: () => { void toggle(); }, collapse: () => setExpanded(false) };
}

/* Rotating loading spinner shown over the player until playback
   actually starts, and again whenever the video stalls to buffer.
   Pointer-events are off so taps still reach the video / play button
   underneath. */
function PlayerSpinner({ label = "Loading video" }: { label?: string }) {
  return (
    <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center" role="status" aria-label={label}>
      <svg className="pv-spinner" width="52" height="52" viewBox="0 0 50 50" fill="none" aria-hidden="true">
        <circle cx="25" cy="25" r="20" stroke="rgba(255,255,255,.25)" strokeWidth="5" />
        <path d="M45 25a20 20 0 0 0-20-20" style={{ stroke: "var(--accent)" }} strokeWidth="5" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/* Three-dot loading indicator (owner's request, 2026-11-29): shown
   while the player is automatically retrying — one stream failed, so
   it switches to the next, re-resolves and tries again on its own.
   It replaces the manual "Try our player" button: no tap needed. */
function ThreeDotLoader({ label = "Wait loading.." }: { label?: string }) {
  return (
    <span className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2" role="status" aria-label={label}>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-white" />
        <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-white" style={{ animationDelay: "0.15s" }} />
        <span className="h-2.5 w-2.5 animate-bounce rounded-full bg-white" style={{ animationDelay: "0.3s" }} />
      </span>
      <span className="text-xs font-bold text-white/80">{label}</span>
    </span>
  );
}

/* A banner ad slot, driven by the admin Ads config. Renders nothing
   while the slot is off or has no content: an image (linked when the
   admin set a click URL) or raw ad-network HTML pasted by the admin,
   which runs exactly as pasted — that is how networks deliver. */
function AdSlot({ ad, label }: { ad: AdCreative | undefined; label: string }) {
  if (!ad?.enabled) return null;
  if (ad.kind === "html") {
    if (!ad.html.trim()) return null;
    return <div aria-label={label} className="mt-4 overflow-hidden rounded-xl" dangerouslySetInnerHTML={{ __html: ad.html }} />;
  }
  if (ad.kind !== "image" || !ad.mediaUrl.trim()) return null;
  const img = <img src={ad.mediaUrl} alt="Advertisement" loading="lazy" referrerPolicy="no-referrer" className="w-full rounded-xl" />;
  return (
    <div aria-label={label} className="mt-4">
      <span className="mb-1 block text-right text-[10px] font-bold uppercase tracking-wider text-[var(--dim)]">Ad</span>
      {ad.linkUrl.trim() ? <a href={ad.linkUrl} target="_blank" rel="noopener noreferrer sponsored">{img}</a> : img}
    </div>
  );
}

/* The skippable pre-roll ad: image or video, filling the player box.
   The Skip button appears only after the admin's countdown
   (default 5s); a finished video ad also ends the pre-roll. Tapping
   the creative opens its link in a new tab. While this shows, the
   player underneath stays paused — the viewer cannot start the video
   until the ad is skipped or finishes. */
/* Share popup like the reference site's "Share with socials": five
   social links plus a copyable link to the video page. The shared URL
   is the canonical /video/<id> page, which carries server meta. */
/* Feed filter tabs (For you / Recommended / … / Longest). Horizontally
   scrollable on narrow screens. The right-edge fade cue only shows
   while there is more to scroll — it used to fade the last tab
   ("Longest") even when scrolled all the way right, so it always
   looked cut off. A trailing spacer keeps the last tab clear of the
   edge, and the active tab scrolls itself fully into view. */
function FeedTabs({ active, onSelect, chromeHidden, extraClass }: { active: (t: (typeof FEED_TABS)[number]) => boolean; onSelect: (t: (typeof FEED_TABS)[number]) => void; chromeHidden: boolean; extraClass?: string }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const update = useCallback(() => {
    const el = rowRef.current;
    if (el) setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);
  useEffect(() => {
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [update]);
  const activeTab = FEED_TABS.find((t) => active(t));
  useEffect(() => {
    const el = rowRef.current;
    if (!el || !activeTab) return;
    el.querySelector<HTMLButtonElement>(`[data-feed-tab="${activeTab}"]`)?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
  }, [activeTab]);
  return (
    <div ref={rowRef} onScroll={update} className={`no-scrollbar -mx-4 flex gap-6 overflow-x-auto px-4 transition-all duration-300 ${canScrollRight ? "[mask-image:linear-gradient(to_right,black_88%,transparent)]" : ""} ${chromeHidden ? "max-h-0 opacity-0" : "max-h-12 opacity-100"} ${extraClass ?? ""}`} role="tablist" aria-label="Feed filters">
      {FEED_TABS.map((t) => (
        <button key={t} data-feed-tab={t} role="tab" aria-selected={active(t)} type="button" onClick={() => onSelect(t)} className={`relative flex min-h-11 shrink-0 items-start pt-1.5 pb-2 text-sm font-semibold transition active:scale-95 ${active(t) ? "text-white" : "text-[var(--dim)]"}`}>
          {t}
          {active(t) && <span className="absolute inset-x-0 -bottom-px h-[3px] rounded bg-[var(--accent)]" />}
        </button>
      ))}
      <span aria-hidden="true" className="w-1 shrink-0" />
    </div>
  );
}

function ShareModal({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const links = [
    { name: "X", href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { name: "WhatsApp", href: `https://wa.me/?text=${t}%20${u}` },
    { name: "Reddit", href: `https://www.reddit.com/submit?url=${u}&title=${t}` },
    { name: "Telegram", href: `https://t.me/share/url?url=${u}&text=${t}` },
    { name: "Tumblr", href: `https://www.tumblr.com/widgets/share/tool?canonicalUrl=${u}&title=${t}` },
  ];
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard unavailable */ }
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Share with socials" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] p-5 text-white shadow-2xl ring-1 ring-white/10" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-black">Share with socials</h2>
          <button type="button" aria-label="Close share" onClick={onClose} className="p-1.5 transition active:scale-90"><Icon n="x" size={20} /></button>
        </div>
        <div className="mt-4 grid grid-cols-5 gap-2">
          {links.map((l) => (
            <a key={l.name} href={l.href} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-1.5 rounded-xl bg-[var(--surface2)] px-1 py-3 text-xs font-bold transition active:scale-95">{l.name}</a>
          ))}
        </div>
        <p className="mt-5 text-sm font-bold text-[var(--dim)]">Link to this video</p>
        <div className="mt-2 flex items-center gap-2">
          <input readOnly value={url} aria-label="Video link" className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 text-sm text-white focus:outline-none" />
          <button type="button" onClick={copy} className="shrink-0 rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-white transition active:scale-95">{copied ? "Copied" : "Copy"}</button>
        </div>
      </div>
    </div>
  );
}

/* DMCA takedown report form (item 7, 2026-11-29). The notice is
   stored on the server (Reports in the admin panel) — no email is
   sent, so the form works even before the owner sets a contact
   email. The video URL is pre-filled when the visitor came from a
   video's Report button. */
function ReportForm({ initialUrl }: { initialUrl: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [url, setUrl] = useState(initialUrl);
  const [work, setWork] = useState("");
  const [perjury, setPerjury] = useState(false);
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState("");
  const submit = useMutation({
    mutationFn: async () => {
      if (!name.trim() || !email.trim() || !url.trim() || !work.trim()) throw new Error("Please fill in every field.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error("Please enter a valid email address.");
      if (!perjury) throw new Error("Please confirm the statement under penalty of perjury.");
      return api.submitReport({ name: name.trim(), email: email.trim(), url: url.trim(), work: work.trim(), perjury: true });
    },
    onSuccess: () => { setSent(true); setFormError(""); },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Could not send the report — try again."),
  });
  if (sent) {
    return (
      <div className="mt-6 max-w-2xl rounded-2xl bg-[var(--surface)] p-5 ring-1 ring-white/10">
        <p className="font-display text-lg font-black text-white">Report received</p>
        <p className="mt-2 text-sm leading-relaxed text-zinc-200">Thank you. Your takedown notice has been filed and will be reviewed. Infringing content is removed promptly once a notice is confirmed.</p>
      </div>
    );
  }
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm text-white placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none";
  return (
    <form className="mt-6 max-w-2xl rounded-2xl bg-[var(--surface)] p-5 ring-1 ring-white/10" onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
      <h2 className="font-display text-lg font-black text-white">File a takedown report</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">Fill in every field. The notice is filed with the site owner for review.</p>
      <div className="mt-4 space-y-3">
        <input aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className={inputCls} />
        <input aria-label="Your email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email address" className={inputCls} />
        <input aria-label="URL of the video or page" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="URL of the video or page on this site" className={inputCls} />
        <textarea aria-label="The original work that was copied" value={work} onChange={(e) => setWork(e.target.value)} placeholder="The original work that was copied, and where it can be found" rows={3} className={inputCls} />
        <label className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-200">
          <input type="checkbox" checked={perjury} onChange={(e) => setPerjury(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
          <span>I state, under penalty of perjury, that I am the copyright owner (or authorised to act for the owner) and that the use described above is not authorised by the owner, its agent, or the law.</span>
        </label>
      </div>
      {formError && <p role="alert" className="mt-3 rounded-xl bg-red-500/15 px-4 py-2.5 text-sm font-semibold text-red-300">{formError}</p>}
      <button type="submit" disabled={submit.isPending} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-white transition active:scale-95 disabled:opacity-50">{submit.isPending ? "Sending…" : "Send report"}</button>
    </form>
  );
}

/* Popup ad: a modal over the site, once per visit. Shows a few
   seconds after the page opens (only when the admin enabled it and it
   has content). A close button or a tap on the backdrop hides it; it
   never opens a new tab — that is the reference site's popunder
   behaviour, which the owner does not want. */
function PopupAd({ ad }: { ad: AdCreative }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ad?.enabled) return;
    const has = ad.kind === "image" ? ad.mediaUrl.trim() : ad.kind === "html" ? ad.html.trim() : "";
    if (!has) return;
    let seen = false;
    try { seen = sessionStorage.getItem("pv-popup-shown") === "1"; } catch { /* storage unavailable */ }
    if (seen) return;
    const t = window.setTimeout(() => setVisible(true), 3000);
    return () => window.clearTimeout(t);
  }, [ad]);
  if (!visible) return null;
  const dismiss = () => {
    try { sessionStorage.setItem("pv-popup-shown", "1"); } catch { /* storage unavailable */ }
    setVisible(false);
  };
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Advertisement" onClick={dismiss}>
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-white/20" onClick={(e) => e.stopPropagation()}>
        <span className="absolute left-2 top-2 z-10 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Ad</span>
        <button type="button" aria-label="Close ad" onClick={dismiss} className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white transition active:scale-90"><Icon n="x" size={18} /></button>
        {ad.kind === "html" ? (
          <div className="overflow-hidden" dangerouslySetInnerHTML={{ __html: ad.html }} />
        ) : ad.linkUrl.trim() ? (
          <a href={ad.linkUrl} target="_blank" rel="noopener noreferrer sponsored"><img src={ad.mediaUrl} alt="Advertisement" loading="lazy" referrerPolicy="no-referrer" className="max-h-[80vh] w-full object-contain" /></a>
        ) : (
          <img src={ad.mediaUrl} alt="Advertisement" loading="lazy" referrerPolicy="no-referrer" className="max-h-[80vh] w-full object-contain" />
        )}
      </div>
    </div>
  );
}

function PrerollAd({ ad, onDone }: { ad: AdCreative; onDone: () => void }) {
  const total = Math.max(0, Math.min(30, Math.floor(ad.skipAfterSec || 5)));
  const [left, setLeft] = useState(total);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const canSkip = left <= 0;
  const openLink = () => { if (ad.linkUrl.trim()) window.open(ad.linkUrl, "_blank", "noopener"); };
  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-black" role="region" aria-label="Advertisement">
      <button type="button" onClick={openLink} className="relative min-h-0 flex-1 overflow-hidden" aria-label="Advertisement — tap to open">
        {ad.kind === "video" && ad.mediaUrl.trim() ? (
          <video src={ad.mediaUrl} autoPlay muted playsInline onEnded={onDone} onError={() => setLeft(0)} className="h-full w-full object-contain" />
        ) : (
          <img src={ad.mediaUrl} alt="Advertisement" loading="lazy" decoding="async" className="h-full w-full object-contain" />
        )}
      </button>
      <div className="flex shrink-0 items-center justify-between bg-black px-3 py-2.5 text-white">
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">Advertisement</span>
        {canSkip ? (
          <button type="button" onClick={onDone} className="rounded-full bg-white px-4 py-2 text-sm font-black text-black transition active:scale-95">Skip Ad</button>
        ) : (
          <span className="rounded-full bg-white/15 px-4 py-2 text-sm font-bold">Skip in {left}s</span>
        )}
      </div>
    </div>
  );
}

/* Playback speeds offered by the speed menu in both players. */
const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/* A speed menu that looks and feels like the existing quality gear
   menu: same dark popover, same check mark on the active choice. */
function SpeedMenu({ speed, open, onToggle, onSelect }: { speed: number; open: boolean; onToggle: () => void; onSelect: (s: number) => void }) {
  return (
    <span className="relative">
      <button type="button" aria-label={`Playback speed ${speed}x`} aria-haspopup="menu" aria-expanded={open} onClick={onToggle} className="p-1.5 text-sm font-bold">{speed}x</button>
      {open && (
        <span role="menu" aria-label="Playback speed" className="absolute bottom-full right-0 z-20 mb-2 block w-44 overflow-hidden rounded-xl bg-[#17171c] py-1 text-left shadow-xl ring-1 ring-white/15">
          <span className="block px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">Playback speed</span>
          {SPEED_OPTIONS.map((s) => (
            <button key={s} type="button" role="menuitemradio" aria-checked={speed === s} onClick={() => onSelect(s)} className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold transition hover:bg-white/10">
              <span className="flex w-4 shrink-0 justify-center">{speed === s && <Icon n="check" size={15} />}</span>{s === 1 ? "Normal" : `${s}x`}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/* Controls auto-hide (YouTube-style): while playing and no menu is
   open, the control bar fades out ~3s after the last mouse/touch
   activity and comes back on the next movement or tap. Paused, or
   with a menu open, the controls stay visible. `poke` is wired to the
   player box's mousemove/touchstart and also resets the timer. */
function useAutoHideControls(active: boolean, menuOpen: boolean) {
  const [hidden, setHidden] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const poke = useCallback(() => {
    setHidden(false);
    window.clearTimeout(timer.current);
    if (active && !menuOpen) timer.current = window.setTimeout(() => setHidden(true), 3000);
  }, [active, menuOpen]);
  useEffect(() => {
    if (!active || menuOpen) { window.clearTimeout(timer.current); setHidden(false); return; }
    timer.current = window.setTimeout(() => setHidden(true), 3000);
    return () => window.clearTimeout(timer.current);
  }, [active, menuOpen]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { hidden, poke };
}

/* Double-tap / double-click seek: one tap toggles play, but the toggle
   is held ~300ms so a second tap on the same half can seek instead —
   left half -10s, right half +10s — with a brief "-10s"/"+10s" flash.
   A second tap on the other half is treated as a fresh first tap. */
function useTapSeek(onSeek: (seconds: number) => void, onToggle: () => void) {
  const [flash, setFlash] = useState<{ side: "left" | "right"; text: string; key: number } | null>(null);
  const lastTap = useRef<{ t: number; side: "left" | "right" } | null>(null);
  const pending = useRef<number | undefined>(undefined);
  const flashTimer = useRef<number | undefined>(undefined);
  const seekRef = useRef(onSeek);
  seekRef.current = onSeek;
  const toggleRef = useRef(onToggle);
  toggleRef.current = onToggle;
  useEffect(() => () => { window.clearTimeout(pending.current); window.clearTimeout(flashTimer.current); }, []);
  const handleTap = (clientX: number, rect: DOMRect) => {
    const side = clientX - rect.left < rect.width / 2 ? "left" : "right";
    const now = Date.now();
    const last = lastTap.current;
    if (last && now - last.t < 300 && last.side === side) {
      window.clearTimeout(pending.current);
      lastTap.current = null;
      const sec = side === "left" ? -10 : 10;
      seekRef.current(sec);
      setFlash({ side, text: `${sec > 0 ? "+" : "-"}${Math.abs(sec)}s`, key: now });
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlash(null), 700);
      return;
    }
    lastTap.current = { t: now, side };
    window.clearTimeout(pending.current);
    pending.current = window.setTimeout(() => { toggleRef.current(); }, 300);
  };
  return { handleTap, flash };
}

/* The "-10s" / "+10s" flash shown on a double-tap seek. */
function SeekFlash({ flash }: { flash: { side: "left" | "right"; text: string; key: number } | null }) {
  if (!flash) return null;
  return (
    <span key={flash.key} className={`pv-seek-flash pointer-events-none absolute top-1/2 z-30 flex -translate-y-1/2 items-center gap-1 rounded-full bg-black/70 px-3 py-1.5 text-sm font-bold text-white ${flash.side === "left" ? "left-4" : "right-4"}`} aria-hidden="true">
      <Icon n={flash.side === "left" ? "rewind" : "forward"} size={16} />{flash.text}
    </span>
  );
}

/* Keyboard shortcuts must not fire while the viewer is typing, picking
   from a select, or sitting on a control that uses the key itself
   (Space/Enter on a button, arrows on a range slider). */
function shortcutTargetBlocked(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable) return true;
  return false;
}

/* Real 16:9 player for admin-added videos that carry an embed source.
   Catalog videos (no embed) keep the SVG-art player.
   Playback note: freepornvideo.sex (a KVS player) only serves its video
   file to a request carrying the session cookies the embed page set —
   verified directly: the same signed file URL returns 403 without those
   cookies and 302 with them, and the 302 target (a storage URL) then
   plays from any client with no cookies at all. Browsers and app webviews
   that block third-party cookies inside cross-site iframes therefore load
   the embed's player shell but never the video. So for that host the
   resolveEmbedFile action fetches the embed page server-side, follows the
   one gated hop, and hands back the storage URLs, which play here in a
   native <video> player.
   Speed: the embed's main file is the full-quality original (measured at
   260 MB – 3.7 GB per video on the owner's catalog), so playback starts
   on the embed's fast alt stream (480p, ~4–20x smaller).
   Resolutions (owner's rule, 2026-11-26): the quality menu — the gear
   on the player and the pills under it — lists EVERY stream the
   source offers for the video, under the source's own labels, and
   nothing it does not offer. freepornvideo publishes exactly two
   files (480p alt + the "Original" main). XNXX publishes two MP4s
   (240p/360p on the owner's video) plus an HLS master playlist
   (setVideoHLS) whose variants run to 1080p; the resolver merges
   both into one ascending list (MP4 wins at a shared height) and the
   playlist streams play through hls.js where the browser has no
   native HLS. Switching streams keeps the viewer's place.
   Attempt order (owner's rule, 2026-11-28): a video is tried as m3u8
   first, then mp4, and only then the source's embed player — inside
   each format the resolution closest to 480p goes first, so playback
   still starts at the familiar fast quality. A stream that errors
   moves to the next untried stream in that order (proxied, then
   direct); the embed iframe is the last resort, after every stream
   has failed and one re-resolve. A source with no playlists
   (freepornvideo, freepornvideos.xxx) simply starts at its mp4.
   Stability: the playing URL is PINNED in state — every like/save/history
   save invalidates all queries server-side, and each fresh resolve mints
   a new signed URL; feeding that straight into <video src> restarted
   playback from zero mid-watch. A refetch may only replace the pinned
   URL after the viewer switches quality, the chain moves to the next
   stream, or the one re-resolve after the chain is exhausted (a
   signed URL can expire mid-watch): then the player re-resolves once,
   re-arms the chain from its first stream, resumes at the same
   position, and only when the chain is exhausted again falls back to
   the source iframe — sandboxed without top-navigation or popups, so
   the embed's ad scripts cannot throw the viewer off the page. Under
   the iframe a bar opens the same embed in a new tab (first-party
   there, so its cookies work).
   XNXX embeds (added 2026-11-26, after the owner hit its "Blocked
   content. Contact the site owner to fix" refusal on a newly added
   video): that host's player blocks playback inside third-party frames
   outright, but its embed page names the direct MP4 files
   (setVideoUrlLow / setVideoUrlHigh), which answer 206 video/mp4 to a
   cookie-less request — so resolveEmbedFile resolves XNXX embeds the
   same way and they play in this same native player, starting on the
   low file, with every published resolution in the quality menu. */

/* Video proxy (Cloudflare Worker pulse-video-proxy, 2026-11-27):
   resolved streams play through the proxy so privacy browsers
   (DuckDuckGo / Via / Soul) that block the source storage hosts as
   third-party trackers still play them — the video then comes from a
   neutral host, and HLS playlists are rewritten by the proxy so
   masters, variants and segments all flow through it too. Only hosts
   the proxy itself allows are wrapped (mirror of its allowlist);
   anything else plays direct, and a proxied stream that errors falls
   back to its direct URL once (see onVideoError).
   2026-11-29: fpvcdn.com REMOVED from the proxy — the proxy hangs
   (120 s+ timeout) on mid-file Range requests, so seeking 5-10 min
   froze the native player for 60-90 s and then fell back to the
   embed player at 00:00; the same range direct from fpvcdn answers
   206 in ~3 s. .xxx streams now play direct (the no-referrer meta
   already makes fpvcdn work with no Referer). */
const VIDEO_PROXY = "https://pulse-video-proxy.sakibhabib890.workers.dev/";
const PROXY_HOSTS = /\.freepornvideo\.sex$|\.ypncdn\.com$|\.xnxx-cdn\.com$|\.xnxx\.com$/i;
function proxiedStreamUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || !PROXY_HOSTS.test(u.hostname)) return raw;
    return VIDEO_PROXY + "?u=" + encodeURIComponent(raw);
  } catch {
    return raw;
  }
}
/* Resolution height behind a stream label ("480p" → 480, "4k" →
   2160); labels with no height ("Original") sort last. */
function streamHeight(label: string): number {
  const m = label.match(/(\d{3,4})p/);
  if (m && m[1]) return parseInt(m[1], 10);
  if (/4k/i.test(label)) return 2160;
  return Number.POSITIVE_INFINITY;
}
function EmbedPlayer({ v, preroll, pauseBanner }: { v: Video; preroll?: AdCreative; pauseBanner?: AdCreative }) {
  const emb = v.embedUrl ? resolveEmbed(v.embedUrl) : null;
  /* Embeds the resolveEmbedFile action can turn into direct files:
     freepornvideo (/embed/<id>), freepornvideos.xxx (/embed/<id>),
     XNXX (/embedframe/<id>), YouPorn (/embed/<id>) and
     perfectgirls.xxx (/embed/<id> — resolved from its video page:
     the page names the direct get_file links, which 302 to an HLS
     master with 360p/480p/720p; its storage sends ACAO: * and plays
     with no Referer, so it plays direct with no proxy) and joysporn.com
     (/view/<id> — its page carries signed per-quality MP4 URLs on
     vstor.top, 206 with no Referer). XNXX's own
     player refuses playback inside third-party frames ("Blocked
     content. Contact the site owner to fix"), so its videos must go
     through the same server-side resolution as the gated KVS embeds —
     the iframe below is only the fallback when resolution fails.
     freepornvideos.xxx offers 480p/720p/4k direct files; YouPorn
     resolves to HLS 480p/240p only — its direct MP4s demand a
     youporn.com Referer, which this site never sends. */
  const isGatedIframe = !!emb && emb.kind === "iframe" && (() => { try { const u = new URL(emb.src); return /(^|\.)freepornvideo\.sex$/i.test(u.hostname) || (/(^|\.)xnxx\.com$/i.test(u.hostname) && u.pathname.startsWith("/embedframe/")) || (/(^|\.)freepornvideos\.xxx$/i.test(u.hostname) && u.pathname.startsWith("/embed/")) || (/(^|\.)youporn\.com$/i.test(u.hostname) && u.pathname.startsWith("/embed/")) || (/(^|\.)perfectgirls\.xxx$/i.test(u.hostname) && u.pathname.startsWith("/embed/")) || (/(^|\.)joysporn\.com$/i.test(u.hostname) && u.pathname.startsWith("/view/")); } catch { return false; } })();
  const queryClient = useQueryClient();
  const [loaded, setLoaded] = useState(false);
  const [fileFailed, setFileFailed] = useState(false);
  /* The stream the viewer picked, by LABEL: the quality menu offers
     every stream the source actually has (see resolveEmbedFile), and
     labels stay stable across re-resolves while the signed URLs
     behind them rotate. null = the source's default (fast) stream. */
  const [selLabel, setSelLabel] = useState<string | null>(null);
  const [pinned, setPinned] = useState<{ url: string; directUrl: string | null; viaProxy: boolean; label: string; hls: boolean; nonce: number } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [retries, setRetries] = useState(0);
  /* Automatic retry (owner's request, 2026-11-29): when every stream
     has failed and the one re-resolve is spent, the player does NOT
     drop to the embed with a manual button any more — it restarts the
     whole chain by itself (fresh resolve, all streams again) up to
     AUTO_RETRY_MAX_CYCLES times, showing the three-dot loader while
     it tries. Only after those cycles does the source's embed player
     appear, so a video that truly cannot play natively still plays. */
  const AUTO_RETRY_MAX_CYCLES = 2;
  const AUTO_RETRY_DELAY_MS = 2000;
  const autoCyclesRef = useRef(0);
  const autoRetryTimer = useRef<number | undefined>(undefined);
  const [autoRetrying, setAutoRetrying] = useState(false);
  /* Wall-clock give-up (2026-11-29): the auto-retry cycles ride on
     resolve rounds that can each take ~30s when the source is failing
     (the resolve query retries twice at a 9s deadline), so without a
     cap the three-dot loader can spin for minutes before the embed
     appears (Preview test: >180s, no fallback). If the video is not
     PLAYING within NATIVE_GIVEUP_MS of the viewer tapping play, show
     the source's embed player — the video still plays. Cleared only when
     the <video> element actually fires 'playing' (a pinned stream
     can be dead — fpvcdn 403 "Wrong IP" — so pinning alone must not
     clear it), on video change/unmount, and when the retry loop
     itself gives up. 2026-11-30: the owner asked for 5s instead of
     20s, so a dead stream reaches the embed much sooner; a slow but
     working resolve can also be cut off at 5s — the embed still
     plays, so nothing is lost. 2026-11-30 (later): the timer now
     arms on the first play attempt, not on page open — arming on
     open showed the embed 5s after load even when the viewer had
     not tapped play, revealing the embed although the direct link
     was fine. */
  const NATIVE_GIVEUP_MS = 5000;
  const giveupTimer = useRef<number | undefined>(undefined);
  /* Safety net for a resolve that never produces a stream (2026-11-30):
     while no native stream exists there is no play button and no video
     element to tap, so the play-attempt timer can never arm and the
     viewer would sit on "Wait loading.." forever. If there is still no
     <video> element NO_STREAM_GIVEUP_MS after opening the page, show
     the embed. The callback checks videoRef at fire time — if a stream
     is ready by then (element mounted) it does nothing, so a viewer
     who simply has not tapped play yet never sees the embed. */
  const NO_STREAM_GIVEUP_MS = 15000;
  const noStreamTimer = useRef<number | undefined>(undefined);
  /* Skippable pre-roll ad (admin Ads config): shown once per video,
     covering the player box, before the viewer can start playback.
     While it shows, the video underneath stays paused and the iframe
     fallback is not mounted at all (its own player could otherwise
     start audio behind the ad). */
  const [prerollDone, setPrerollDone] = useState(false);
  /* Pause banner: which video the viewer dismissed it for. Per-video,
     so it shows again on the next video (and on the next pause after a
     resume — the banner only renders while paused). */
  const [pauseAdDismissedFor, setPauseAdDismissedFor] = useState<string | null>(null);
  const playAfterPreroll = useRef(false);
  const prerollAd = preroll && preroll.enabled && preroll.mediaUrl.trim() && (preroll.kind === "image" || preroll.kind === "video") ? preroll : null;
  const showPreroll = !!prerollAd && !prerollDone;
  const showPrerollRef = useRef(showPreroll);
  showPrerollRef.current = showPreroll;
  /* Fatal HLS network errors retry the load in place, at most twice —
     the old code retried forever and never reached the fallback. */
  const hlsNetRetries = useRef(0);
  /* Labels already attempted for this video in the m3u8 → mp4 chain:
     a stream that errored is never tried twice in one pass. Reset per
     video (see the v.id effect) and when a re-resolve mints fresh
     signed URLs for every stream. */
  const triedLabelsRef = useRef<Set<string>>(new Set());
  /* A re-resolve mints fresh signed URLs, but the pinned-stream effect
     would otherwise adopt the chain's first stream from the STALE data
     the moment the retry nonce changes (a background refetch keeps the
     old data until it lands). While armed, adoption waits until the
     query's data is actually newer than the data the failure came
     from; if the re-resolve itself fails, the player goes to the
     embed instead of waiting forever. */
  const freshAdoptRef = useRef<{ armed: boolean; dataAt: number }>({ armed: false, dataAt: 0 });
  /* Custom control-bar state for the native player. The video element
     no longer uses the browser's built-in controls: their fullscreen
     button (bottom-right of the bar, next to the volume icon — the one
     the owner circled in his screenshot) is greyed out by the app
     frame's fullscreen policy and cannot be wired to anything. Our own
     bar puts a working fullscreen button in that exact spot instead. */
  const [playing, setPlaying] = useState(false);
  const [curTime, setCurTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(80);
  /* Loading spinner state: `waiting` tracks the video element's own
     buffering (waiting/playing events); `started` keeps the spinner
     off the untouched poster + play button — it appears once playback
     has been asked for, stays until frames actually play, and returns
     whenever playback stalls mid-watch. */
  const [started, setStarted] = useState(false);
  const [waiting, setWaiting] = useState(true);
  /* On-screen quality settings menu (gear in the control bar). It
     drives the same selected-stream state as the quality pills under
     the player, so both controls always agree. */
  const [qMenuOpen, setQMenuOpen] = useState(false);
  /* Playback speed (same menu as the catalog player): applied to the
     element's playbackRate, re-applied on metadata load in case the
     element reloaded. */
  const [speed, setSpeed] = useState(1);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  /* Picture-in-Picture (native player only): tracked from the
     element's enter/leavepictureinpicture events; the button is
     hidden entirely where the browser has no PiP. */
  const [pipActive, setPipActive] = useState(false);
  const pipSupported = useMemo(() => { try { return !!document.pictureInPictureEnabled && typeof document.createElement("video").requestPictureInPicture === "function"; } catch { return false; } }, []);
  /* Theater mode (desktop only): full-viewport-width 16:9 player. */
  const [theater, setTheater] = useState(false);
  /* Seek bar: buffered ranges (fractions of duration) and the hover
     position/time for the tooltip. */
  const [buffered, setBuffered] = useState<{ s: number; e: number }[]>([]);
  const [seekHover, setSeekHover] = useState<{ pct: number; time: number } | null>(null);
  const seekBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  /* HLS streams (the extra resolutions some sources publish as
     playlists) play natively in Safari; everywhere else the hls.js
     attach effect below drives the same <video> element. The
     playlists and their segments are served with
     Access-Control-Allow-Origin: * (verified against the live CDN),
     and the pinned master URL runs through the video proxy, which
     rewrites the playlist so every segment flows through it too. */
  const nativeHls = useMemo(() => { try { return document.createElement("video").canPlayType("application/vnd.apple.mpegurl") !== ""; } catch { return false; } }, []);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resumeRef = useRef<{ t: number; playing: boolean } | null>(null);
  useEffect(() => {
    setLoaded(false); setFileFailed(false); setSelLabel(null);
    setPinned(null); setRetryNonce(0); setRetries(0); resumeRef.current = null;
    autoCyclesRef.current = 0; setAutoRetrying(false); window.clearTimeout(autoRetryTimer.current);
    window.clearTimeout(giveupTimer.current);
    window.clearTimeout(noStreamTimer.current);
    if (isGatedIframe) {
      noStreamTimer.current = window.setTimeout(() => {
        /* No playable stream after NO_STREAM_GIVEUP_MS and no <video>
           element to tap — show the source's embed player instead of
           spinning forever. If a stream is ready by now the element
           exists and this does nothing. */
        if (videoRef.current) return;
        setAutoRetrying(false);
        setFileFailed(true);
      }, NO_STREAM_GIVEUP_MS);
    }
    hlsNetRetries.current = 0;
    triedLabelsRef.current = new Set();
    freshAdoptRef.current = { armed: false, dataAt: 0 };
    setPrerollDone(false); playAfterPreroll.current = false;
    /* A18: leaving a video always leaves in-page expanded fullscreen,
       so the next video never starts with the player covering it. */
    collapseFullscreen();
    setPlaying(false); setCurTime(0); setDuration(0);
    setStarted(false); setWaiting(true); setQMenuOpen(false);
    setSpeed(1); setSpeedMenuOpen(false); setPipActive(false); setTheater(false);
    setBuffered([]); setSeekHover(null);
    return () => { window.clearTimeout(autoRetryTimer.current); window.clearTimeout(giveupTimer.current); window.clearTimeout(noStreamTimer.current); };
  }, [v.id]);
  /* Give-up only after the viewer asks to play (2026-11-30): arming
     the timer on page open switched to the embed 5s after load even
     when the viewer had not tapped play yet — so the viewer saw the
     source's player although the direct link was fine, and could tell
     the video is an embed. Now the clock starts on the first play
     attempt; if the direct stream is not PLAYING within
     NATIVE_GIVEUP_MS of that tap, show the embed. Cleared by the
     <video> onPlaying handler; a pause/resume does not re-arm it
     (the 20s stall watchdog covers a stall mid-play). */
  useEffect(() => {
    if (!started || !isGatedIframe || fileFailed) return;
    window.clearTimeout(giveupTimer.current);
    giveupTimer.current = window.setTimeout(() => {
      /* Still no native stream after NATIVE_GIVEUP_MS of trying to
         play — stop retrying and show the source's embed player. */
      setAutoRetrying(false);
      setFileFailed(true);
    }, NATIVE_GIVEUP_MS);
    return () => window.clearTimeout(giveupTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);
  useEffect(() => {
    const el = videoRef.current;
    if (el) { el.volume = volume / 100; el.muted = muted; }
  }, [volume, muted]);
  /* Fullscreen is ours, not the embed's — see usePlayerFullscreen:
     the control-bar button grows the player box itself (real fullscreen
     where the app frame allows it, in-page expanded mode where it does
     not). There is deliberately no floating overlay button: the
     control bar's button is the only fullscreen control. */
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { big: isFs, expanded, rotated, toggle: toggleFullscreen, collapse: collapseFullscreen } = usePlayerFullscreen(boxRef, videoRef);
  /* Controls auto-hide: bar fades ~3s after the last activity while
     playing, never while paused or while the quality/speed menu is open. */
  const hide = useAutoHideControls(playing, qMenuOpen || speedMenuOpen);
  /* Seek-bar hover tooltip: the state used to update only on the seek
     button's own mousemove — but the control bar is pointer-events-none
     while auto-hidden, so a pointer already sitting over the button
     when the bar fades back in never fires a mousemove on it (the live
     test hovered three times and saw no tooltip). The hover is now
     tracked from the player box's own mousemove (which always fires)
     against the button's rect, and re-checked from the last known
     pointer position whenever the bar becomes visible again. */
  const updateSeekHover = useCallback((clientX: number, clientY: number) => {
    if (!(duration > 0)) { setSeekHover(null); return; }
    const r = seekBtnRef.current?.getBoundingClientRect();
    if (!r) { setSeekHover(null); return; }
    if (clientX < r.left || clientX > r.right || clientY < r.top - 8 || clientY > r.bottom + 8) { setSeekHover(null); return; }
    const pct = Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100));
    setSeekHover({ pct, time: (pct / 100) * duration });
  }, [duration]);
  useEffect(() => {
    if (hide.hidden) return;
    const p = lastPointer.current;
    if (p) updateSeekHover(p.x, p.y);
  }, [hide.hidden, updateSeekHover]);
  const fileQ = useQuery({
    queryKey: ["embedFile", v.id],
    queryFn: () => api.resolveEmbedFile({ embedUrl: emb ? emb.src : "" }),
    enabled: isGatedIframe,
    staleTime: 5 * 60_000,
    /* A single blip on a flaky mobile connection used to drop the
       viewer straight into the source's embed player: the resolve
       never retried. Two retries (a few seconds) ride out a stall;
       a genuinely unresolvable embed still falls back after them. */
    retry: 2,
  });
  /* Attempt order (owner's rule, 2026-11-28): a video is tried as
     m3u8 first, then mp4, and only then the source's embed player.
     Inside each format the resolution closest to 480p goes first, so
     playback still starts at the familiar fast quality. This order
     drives only the automatic chain (first stream + what an error
     moves to next); the quality menu still lists every stream the
     source offers, in the source's own order. */
  const attemptOrder = useMemo(() => {
    const list = fileQ.data?.streams ?? [];
    const byFormat = (a: (typeof list)[number], b: (typeof list)[number]) =>
      (a.hls === b.hls ? 0 : a.hls ? -1 : 1) ||
      Math.abs(streamHeight(a.label) - 480) - Math.abs(streamHeight(b.label) - 480) ||
      streamHeight(a.label) - streamHeight(b.label);
    return [...list].sort(byFormat);
  }, [fileQ.data]);
  /* Pin the stream the viewer actually watches. A background refetch
     (likes, saves and history all invalidate every query) returns a
     freshly signed URL for the same file — swapping it in would restart
     playback, so a new URL is adopted only for a quality switch, for
     the next stream in the m3u8 → mp4 chain after an error, or for the
     one re-resolve after the chain is exhausted (whose fresh URLs are
     adopted only once the new data has actually landed — see
     freshAdoptRef). */
  useEffect(() => {
    if (!isGatedIframe || fileFailed || autoRetrying) return;
    /* A re-resolve that itself failed leaves no fresh data to adopt:
       start an automatic retry cycle (bounded — see giveUpOrRetry);
       the embed player is the last resort, not an endless wait. */
    if (fileQ.isError) {
      if (freshAdoptRef.current.armed) {
        freshAdoptRef.current = { armed: false, dataAt: 0 };
        giveUpOrRetry();
        return;
      }
      if (!fileQ.data) {
        /* The first resolve failed after its retries and left no
           usable data at all: the old code just returned here, so
           the player sat on the poster/spinner with no way forward
           (the "sometimes plays, sometimes doesn't" the owner
           reported). Spend the one re-resolve; a second failure
           starts an automatic retry cycle (see giveUpOrRetry). */
        if (retries < 1) {
          freshAdoptRef.current = { armed: true, dataAt: fileQ.dataUpdatedAt ?? 0 };
          setRetries(1);
          setRetryNonce((n) => n + 1);
          void queryClient.invalidateQueries({ queryKey: ["embedFile", v.id] });
        } else {
          giveUpOrRetry();
        }
        return;
      }
      /* Stale data exists from an earlier visit: fall through and
         play from it instead of failing. */
    }
    const d = fileQ.data;
    if (!d) return;
    /* While a re-resolve is in flight, do not adopt from the stale
       data the nonce bump just exposed — wait for the fresh data. */
    if (freshAdoptRef.current.armed && !(fileQ.dataUpdatedAt > freshAdoptRef.current.dataAt)) return;
    if (freshAdoptRef.current.armed) {
      /* Fresh data landed after the re-resolve: the chain restarts
         from its first stream with the fresh URLs. */
      freshAdoptRef.current = { armed: false, dataAt: 0 };
      triedLabelsRef.current = new Set();
    }
    const list = d.streams.length > 0 ? d.streams : d.fileUrl ? [{ url: d.fileUrl, label: d.fastLabel ?? "Video", hls: false }] : [];
    if (list.length === 0) {
      /* The resolve came back with no playable file (a transient
         server-side failure): the native player has not had a real
         chance yet, so spend the one re-resolve before the embed.
         A second empty answer starts an automatic retry cycle; only
         after those cycles does the embed player appear. */
      if (retries < 1) {
        freshAdoptRef.current = { armed: true, dataAt: fileQ.dataUpdatedAt ?? 0 };
        setRetries(1);
        setRetryNonce((n) => n + 1);
        void queryClient.invalidateQueries({ queryKey: ["embedFile", v.id] });
      } else {
        giveUpOrRetry();
      }
      return;
    }
    const order = attemptOrder.length > 0 ? attemptOrder : list;
    const chosen = list.find((s) => s.label === selLabel) ?? order.find((s) => !triedLabelsRef.current.has(s.label)) ?? order[0];
    if (!chosen) return;
    /* Adopt the pin when the retry nonce changed even if the URL is
       identical (a re-resolve mints a fresh signed URL for the same
       file): the resume position is preserved via resumeRef. */
    if (!pinned || pinned.label !== chosen.label || pinned.nonce !== retryNonce) {
      const el = videoRef.current;
      if (el && pinned) resumeRef.current = { t: el.currentTime || 0, playing: !el.paused };
      triedLabelsRef.current.add(chosen.label);
      /* Play through the video proxy where the host allows it (see
         proxiedStreamUrl); directUrl is kept so a proxy failure can
         fall back to the direct file at the same position. */
      const proxied = proxiedStreamUrl(chosen.url);
      setPinned({ url: proxied, directUrl: chosen.url, viaProxy: proxied !== chosen.url, label: chosen.label, hls: chosen.hls, nonce: retryNonce });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileQ.data, fileQ.isError, selLabel, retryNonce, fileFailed, isGatedIframe, attemptOrder, retries, autoRetrying]);
  if (!emb) return null;
  /* A video-file "thumbnail" (XNXX preview.mp4) is not a usable poster
     or <img> — browsers reject it as a poster and error it as an image.
     The native player's own first frame covers that case instead. */
  const posterUrl = v.thumbnailUrl && !isVideoFileUrl(v.thumbnailUrl) ? v.thumbnailUrl : undefined;
  const nativeSrc = emb.kind === "file" ? emb.src : !fileFailed && pinned ? pinned.url : null;
  /* Also true while an automatic retry cycle is waiting or its fresh
     resolve is in flight — otherwise the player would flash the
     source's iframe between cycles instead of the three-dot loader. */
  const resolving = isGatedIframe && !nativeSrc && !fileFailed && (autoRetrying || fileQ.isPending || fileQ.isFetching || freshAdoptRef.current.armed);
  /* Every stream the source offers for this video, lowest first.
     The gear menu and the pills under the player list exactly these
     — a resolution the source does not publish never appears. */
  const streams = isGatedIframe ? (fileQ.data?.streams ?? []) : [];
  const multiStream = streams.length > 1;
  /* CLS: the quality pills under the player appear only once the
     resolve pins a native stream — the grid below would jump down
     when they arrive. pillsSlot is true while a native attempt is
     in flight or has produced several streams, so the row's space
     is reserved from the first paint (an invisible skeleton in the
     same layout) and the real pills fill the exact space. It goes
     away only once the resolve is known to have 0–1 streams, or
     the player has given up to the embed fallback. */
  const pillsSlot = isGatedIframe && !fileFailed && (resolving || streams.length > 1);
  const activeLabel = pinned?.label ?? null;
  /* With hls.js driving the element, the .m3u8 URL must NOT sit in
     the src attribute (the browser would fail it as a media file) —
     the attach effect below owns the element instead. */
  const useHlsJs = !!pinned?.hls && !nativeHls;
  const onVideoError = () => {
    if (emb.kind === "file" || !isGatedIframe) return;
    /* The proxy sits between the viewer and the storage host: if the
       proxied stream itself errors, try the direct file once at the
       same position before moving on to the next format. */
    if (pinned?.viaProxy && pinned.directUrl && pinned.url !== pinned.directUrl) {
      const el = videoRef.current;
      if (el) resumeRef.current = { t: el.currentTime || 0, playing: !el.paused };
      setPinned({ ...pinned, url: pinned.directUrl, viaProxy: false });
      return;
    }
    /* m3u8 → mp4 → embed (owner's rule, 2026-11-28): the pinned
       stream failed, so move to the next stream the source offers
       that has not been tried yet — every playlist first, then every
       file — resuming at the same position. Only when every stream
       has failed does the player spend its one re-resolve, and only
       after that the source's embed player. */
    if (pinned) triedLabelsRef.current.add(pinned.label);
    const next = attemptOrder.find((s) => !triedLabelsRef.current.has(s.label));
    if (next) {
      const el = videoRef.current;
      if (el) resumeRef.current = { t: el.currentTime || 0, playing: !el.paused };
      setSelLabel(next.label);
      return;
    }
    if (retries >= 1) { giveUpOrRetry(); return; }
    /* The signed storage URL most likely expired — re-resolve once and
       resume where the viewer was instead of dumping them into the
       iframe (or worse, restarting the video from the beginning). The
       fresh resolve re-arms the whole chain from its first stream. */
    const el = videoRef.current;
    if (el) resumeRef.current = { t: el.currentTime || 0, playing: !el.paused };
    freshAdoptRef.current = { armed: true, dataAt: fileQ.dataUpdatedAt ?? 0 };
    setSelLabel(null);
    setRetries(1);
    setRetryNonce((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: ["embedFile", v.id] });
  };
  /* A stalled stream used to spin forever: no error event fires when
     the network just stops delivering. If the player has been asked
     to play and sits buffering for 20 s straight, treat it as a
     failure — a fresh resolve (fresh signed URLs), then the embed.
     Other streams from the same resolve share the session, so the
     stall skips straight to the re-resolve instead of trying them. */
  useEffect(() => {
    if (!nativeSrc || fileFailed || !waiting || !started) return;
    const t = window.setTimeout(() => {
      const el = videoRef.current;
      if (el) resumeRef.current = { t: el.currentTime || 0, playing: !el.paused };
      if (retries < 1) {
        freshAdoptRef.current = { armed: true, dataAt: fileQ.dataUpdatedAt ?? 0 };
        setSelLabel(null);
        setRetries(1);
        setRetryNonce((n) => n + 1);
        void queryClient.invalidateQueries({ queryKey: ["embedFile", v.id] });
      } else {
        giveUpOrRetry();
      }
    }, 20000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, started, nativeSrc, fileFailed]);
  /* Retry the native player from the iframe fallback: the source's
     embed sometimes answers "video not found" on a transient failure,
     and the viewer had no way back to our own player except leaving
     the page. Resets the chain and re-resolves from scratch. */
  const retryNative = () => {
    setFileFailed(false);
    setRetries(0);
    setSelLabel(null);
    setPinned(null);
    triedLabelsRef.current = new Set();
    /* Arm the fresh-adopt gate: the pin effect must wait for the NEW
       resolve's data instead of adopting the STALE (expired) URLs the
       query still holds — adopting stale URLs just errors again and
       the button looks dead (the Preview re-test clicked it twice
       and saw no switch). */
    freshAdoptRef.current = { armed: true, dataAt: fileQ.dataUpdatedAt ?? 0 };
    setRetryNonce((n) => n + 1);
    void queryClient.invalidateQueries({ queryKey: ["embedFile", v.id] });
  };
  /* Automatic retry (owner's request, 2026-11-29): instead of giving
     up to the embed player with a manual "Try our player" button, the
     player restarts the whole chain by itself — fresh resolve, all
     streams again — up to AUTO_RETRY_MAX_CYCLES times. The three-dot
     loader shows while it tries (the pin is cleared at once so the
     resolving branch renders instead of the failed frame). Only after
     those cycles does the source's embed player appear, so a video
     that truly cannot play natively still plays instead of spinning
     forever. */
  const giveUpOrRetry = () => {
    const el = videoRef.current;
    if (el) resumeRef.current = { t: el.currentTime || 0, playing: !el.paused };
    if (autoCyclesRef.current < AUTO_RETRY_MAX_CYCLES) {
      autoCyclesRef.current += 1;
      setPinned(null);
      setAutoRetrying(true);
      autoRetryTimer.current = window.setTimeout(() => {
        setAutoRetrying(false);
        retryNative();
      }, AUTO_RETRY_DELAY_MS);
    } else {
      window.clearTimeout(giveupTimer.current);
      setAutoRetrying(false);
      setFileFailed(true);
    }
  };
  /* Attach hls.js whenever the pinned stream is a playlist and the
     browser cannot play HLS itself. A fatal network error retries
     the load once in place; anything else fatal takes the player's
     normal path (one re-resolve, then the iframe fallback). */
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !pinned || !pinned.hls || nativeHls) return;
    let hls: import("hls.js").default | null = null;
    let cancelled = false;
    void import("hls.js").then((mod) => {
      if (cancelled || !videoRef.current) return;
      const Hls = mod.default;
      if (!Hls.isSupported()) { onVideoError(); return; }
      hls = new Hls();
      hls.loadSource(pinned.url);
      hls.attachMedia(videoRef.current);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (hlsNetRetries.current < 2) { hlsNetRetries.current += 1; hls?.startLoad(); return; }
        }
        onVideoError();
      });
    }).catch(() => onVideoError());
    hlsNetRetries.current = 0;
    return () => { cancelled = true; if (hls) hls.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned?.url, pinned?.hls, nativeHls]);
  const onLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = volume / 100; el.muted = muted; el.playbackRate = speed;
    if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
    setCurTime(el.currentTime || 0);
    if (playAfterPreroll.current) {
      /* Skipped the pre-roll before the stream had resolved: start
         the video now that it can play, instead of leaving the viewer
         on a paused poster with one more tap to go. */
      playAfterPreroll.current = false;
      resumeRef.current = null;
      setStarted(true);
      void el.play().catch(() => { /* autoplay policy — viewer taps play */ });
      return;
    }
    const r = resumeRef.current;
    if (!r) { setPlaying(!el.paused); return; }
    resumeRef.current = null;
    if (r.t > 0) { try { el.currentTime = r.t; } catch { /* position not seekable yet */ } }
    if (r.playing) void el.play().catch(() => { /* autoplay policy — viewer taps play */ });
    else setPlaying(false);
  };
  const togglePlay = () => {
    /* The pre-roll owns the screen while it shows: no play/pause
       behind it (keyboard Space/K reaches here even though the
       overlay covers the buttons). */
    if (showPrerollRef.current) return;
    const el = videoRef.current;
    if (!el) return;
    setQMenuOpen(false);
    if (el.paused || el.ended) { setStarted(true); void el.play().catch(() => { /* autoplay policy — viewer taps again */ }); }
    else el.pause();
  };
  /* Skipping the pre-roll starts the video: immediately when the
     element already exists, or as soon as it can play when the stream
     is still resolving (see onLoadedMetadata). */
  const skipPreroll = () => {
    setPrerollDone(true);
    const el = videoRef.current;
    if (el && nativeSrc) { setStarted(true); void el.play().catch(() => { /* autoplay policy — viewer taps play */ }); }
    else playAfterPreroll.current = true;
  };
  const seekTo = (clientX: number, bar: HTMLElement) => {
    const el = videoRef.current;
    if (!el || !(duration > 0)) return;
    const r = bar.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration;
    try { el.currentTime = t; } catch { /* position not seekable yet */ }
    setCurTime(t);
  };
  /* Relative seek (double-tap, keyboard) and volume step, both
     clamped to the media's own bounds. */
  const seekBy = (sec: number) => {
    const el = videoRef.current;
    if (!el) return;
    const base = Number.isFinite(el.currentTime) ? el.currentTime : curTime;
    const d = el.duration;
    const t = Math.min(Math.max(0, base + sec), Number.isFinite(d) && d > 0 ? d : base + sec);
    try { el.currentTime = t; } catch { /* position not seekable yet */ }
    setCurTime(t);
  };
  const changeVolume = (delta: number) => {
    setVolume((vol) => Math.min(100, Math.max(0, vol + delta)));
    setMuted(false);
  };
  const togglePip = async () => {
    const el = videoRef.current;
    if (!el) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await el.requestPictureInPicture();
    } catch { /* PiP denied or unavailable — the button just does nothing */ }
  };
  const updateBuffered = () => {
    const el = videoRef.current;
    if (!el || !(duration > 0)) return;
    try {
      const out: { s: number; e: number }[] = [];
      for (let i = 0; i < el.buffered.length; i++) out.push({ s: el.buffered.start(i) / duration, e: el.buffered.end(i) / duration });
      setBuffered(out);
    } catch { /* buffered ranges unreadable here */ }
  };
  /* Double-tap left/right halves to seek ∓10s; a single tap still
     toggles play (held ~300ms so the second tap can win). */
  const tap = useTapSeek(seekBy, togglePlay);
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (curTime / duration) * 100)) : 0;
  /* The spinner means "playback was asked for and frames are not
     moving yet" — never "paused". It used to be `waiting && started`
     with the center button suppressed while it showed: pausing during
     a stall left `waiting` set, so the big center button never came
     back and tapping it could not resume (the owner's report). Now a
     pause clears `waiting`, the spinner requires the element to be in
     a playing state, and the center button renders whenever the video
     is paused, above the spinner — one tap on it (or on the video, or
     on the control bar's play button) calls play() on the element and
     playback continues from the same position. */
  const showSpinner = waiting && started && playing;
  /* Keep the element's rate in step with the speed menu, including
     after a stream switch remounts the element. */
  useEffect(() => { const el = videoRef.current; if (el) el.playbackRate = speed; }, [speed, nativeSrc]);
  const togglePlayRef = useRef<() => void>(() => {});
  useEffect(() => { togglePlayRef.current = togglePlay; });
  const fsRef = useRef<() => void>(() => {});
  useEffect(() => { fsRef.current = toggleFullscreen; });
  /* PiP button state follows the element's own events (the viewer can
     also leave PiP from the floating window itself). */
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const onEnter = () => setPipActive(true);
    const onLeave = () => setPipActive(false);
    el.addEventListener("enterpictureinpicture", onEnter);
    el.addEventListener("leavepictureinpicture", onLeave);
    return () => { el.removeEventListener("enterpictureinpicture", onEnter); el.removeEventListener("leavepictureinpicture", onLeave); };
  }, [nativeSrc]);
  /* Esc leaves theater mode (fullscreen's own Esc is handled by
     usePlayerFullscreen). */
  useEffect(() => {
    if (!theater) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !expanded) setTheater(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [theater, expanded]);
  /* Theater is 100vw wide — and 100vw includes the vertical
     scrollbar's width, so the page overflowed horizontally and showed
     a bottom scrollbar (verified live). While theater is on, lock
     horizontal overflow on the document and restore it on exit. */
  useEffect(() => {
    if (!theater) return;
    const de = document.documentElement;
    const b = document.body;
    const prevDe = de.style.overflowX;
    const prevB = b.style.overflowX;
    de.style.overflowX = "hidden";
    b.style.overflowX = "hidden";
    return () => { de.style.overflowX = prevDe; b.style.overflowX = prevB; };
  }, [theater]);
  /* Keyboard shortcuts — native player only; the sandboxed iframe
     fallback cannot be driven from here, so shortcuts stay inert
     there (its own fullscreen button still works). Space/K play-pause,
     arrows ∓5s, J/L ∓10s, arrows up/down volume, F fullscreen, M mute,
     digits 0-9 jump to 0-90% of duration. */
  useEffect(() => {
    if (!nativeSrc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (shortcutTargetBlocked(e)) return;
      const el = videoRef.current;
      if (!el) return;
      const k = e.key;
      if (k === "Escape") {
        if (qMenuOpen) { setQMenuOpen(false); return; }
        if (speedMenuOpen) { setSpeedMenuOpen(false); return; }
        return;
      }
      if (k === " " || k === "k" || k === "K") {
        if (k === " " && (e.target as HTMLElement | null)?.tagName === "BUTTON") return;
        e.preventDefault();
        togglePlayRef.current();
      } else if (k === "ArrowLeft") { e.preventDefault(); seekBy(-5); }
      else if (k === "ArrowRight") { e.preventDefault(); seekBy(5); }
      else if (k === "j" || k === "J") seekBy(-10);
      else if (k === "l" || k === "L") seekBy(10);
      else if (k === "ArrowUp") { e.preventDefault(); changeVolume(10); }
      else if (k === "ArrowDown") { e.preventDefault(); changeVolume(-10); }
      else if (k === "f" || k === "F") fsRef.current();
      else if (k === "m" || k === "M") setMuted((m) => !m);
      else if (/^[0-9]$/.test(k)) {
        const d = el.duration;
        if (Number.isFinite(d) && d > 0) {
          try { el.currentTime = (Number(k) / 10) * d; } catch { /* position not seekable yet */ }
          setCurTime(el.currentTime || 0);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeSrc, qMenuOpen, speedMenuOpen]);
  return (
    <>
      <div ref={boxRef} onMouseMove={(e) => { hide.poke(); lastPointer.current = { x: e.clientX, y: e.clientY }; updateSeekHover(e.clientX, e.clientY); }} onTouchStart={hide.poke} className={`pv-darkzone pv-fs overflow-hidden bg-black ${expanded ? "fixed inset-0 z-[85] m-0 h-[100dvh] w-full" : theater ? "relative mt-3 rounded-none" : "relative -mx-4 mt-3 sm:mx-0 sm:rounded-xl"}`} style={expanded ? (rotated ? { width: "100dvh", height: "100dvw", margin: "auto", transform: "rotate(90deg)" } : undefined) : theater ? { aspectRatio: "16/9", width: "100vw", marginLeft: "calc(50% - 50vw)", marginRight: "calc(50% - 50vw)" } : { aspectRatio: "16/9" }}>
        {nativeSrc ? (
          <>
            <video key={`${nativeSrc}:${pinned?.nonce ?? 0}`} ref={videoRef} referrerPolicy="no-referrer" src={useHlsJs ? undefined : nativeSrc} playsInline preload="auto" poster={posterUrl} onClick={(e) => tap.handleTap(e.clientX, e.currentTarget.getBoundingClientRect())} onPlay={() => { setPlaying(true); setStarted(true); }} onPause={() => { setPlaying(false); setWaiting(false); }} onEnded={() => { setPlaying(false); setWaiting(false); }} onWaiting={() => setWaiting(true)} onPlaying={() => { setPlaying(true); setWaiting(false); autoCyclesRef.current = 0; window.clearTimeout(giveupTimer.current); }} onCanPlay={() => { const el = videoRef.current; if (el && !el.paused) setWaiting(false); }} onProgress={updateBuffered} onTimeUpdate={() => { const el = videoRef.current; if (el) setCurTime(el.currentTime || 0); updateBuffered(); }} onDurationChange={() => { const el = videoRef.current; if (el && Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration); }} onError={onVideoError} onLoadedMetadata={onLoadedMetadata} className="absolute inset-0 h-full w-full" aria-label={v.title} />
            {showSpinner && <PlayerSpinner />}
            <SeekFlash flash={tap.flash} />
            {!playing && (
              <button type="button" aria-label={curTime > 0 ? "Resume video" : "Play video"} onClick={togglePlay} className="absolute left-1/2 top-1/2 z-30 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-black shadow-lg ring-1 ring-black/10 transition active:scale-90">
                <Icon n="play" size={28} />
              </button>
            )}
            {/* Pause banner ad, like the reference site's pause overlay:
                shows over the player while paused (never before the
                first play, never during the pre-roll), with a close
                button; closing it reveals the resume button. */}
            {!playing && started && pauseBanner?.enabled && pauseAdDismissedFor !== v.id && (pauseBanner.kind === "image" ? pauseBanner.mediaUrl.trim() : pauseBanner.kind === "html" ? pauseBanner.html.trim() : "") && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-label="Advertisement" onClick={() => setPauseAdDismissedFor(v.id)}>
                <div className="relative w-full max-w-md overflow-hidden rounded-xl bg-black ring-1 ring-white/20" onClick={(e) => e.stopPropagation()}>
                  <span className="absolute left-2 top-2 z-10 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Ad</span>
                  <button type="button" aria-label="Close ad" onClick={() => setPauseAdDismissedFor(v.id)} className="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white transition active:scale-90"><Icon n="x" size={18} /></button>
                  {pauseBanner.kind === "html" ? (
                    <div className="overflow-hidden" dangerouslySetInnerHTML={{ __html: pauseBanner.html }} />
                  ) : pauseBanner.linkUrl.trim() ? (
                    <a href={pauseBanner.linkUrl} target="_blank" rel="noopener noreferrer sponsored"><img src={pauseBanner.mediaUrl} alt="Advertisement" loading="lazy" referrerPolicy="no-referrer" className="max-h-[60vh] w-full object-contain" /></a>
                  ) : (
                    <img src={pauseBanner.mediaUrl} alt="Advertisement" loading="lazy" referrerPolicy="no-referrer" className="max-h-[60vh] w-full object-contain" />
                  )}
                </div>
              </div>
            )}
            {/* The site's own control bar. Its fullscreen button sits at
                the bar's right end, next to the volume control — exactly
                where the browser's (policy-greyed) button used to be —
                and is the player's only fullscreen control. */}
            <div className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-8 text-white transition-opacity duration-300 ${hide.hidden ? "pointer-events-none opacity-0" : "opacity-100"}`}>
              <div className="flex items-center gap-3 [&_button]:transition [&_button]:active:scale-90">
                <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={togglePlay} className="p-1"><Icon n={playing ? "pause" : "play"} size={20} /></button>
                <span className="text-sm font-medium tabular-nums">{fmtDur(Math.floor(curTime))} / {fmtDur(Math.floor(duration > 0 ? duration : v.durationSec))}</span>
                <span className="ml-auto flex items-center gap-1">
                  <button type="button" aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)} className="p-1.5"><Icon n={muted || volume === 0 ? "mute" : "volume"} size={20} /></button>
                  <input aria-label="Volume" type="range" min={0} max={100} value={muted ? 0 : volume} onChange={(e) => { setVolume(Number(e.target.value)); setMuted(false); }} className="hidden w-16 accent-[var(--accent)] sm:block" />
                  {/* Playback speed, same menu style as the quality gear. */}
                  <SpeedMenu speed={speed} open={speedMenuOpen} onToggle={() => { setSpeedMenuOpen((o) => !o); setQMenuOpen(false); }} onSelect={(s) => { setSpeed(s); setSpeedMenuOpen(false); }} />
                  {/* Quality settings, on the video screen itself: the
                      gear opens a small menu over the player listing
                      every stream the source offers for this video;
                      picking one flips the same state as the pills
                      under the player, and the switch keeps the
                      viewer's place (see the pinned-stream effect). */}
                  {multiStream && (
                    <span className="relative">
                      <button type="button" aria-label="Quality settings" aria-haspopup="menu" aria-expanded={qMenuOpen} onClick={() => { setQMenuOpen((o) => !o); setSpeedMenuOpen(false); }} className="p-1.5"><Icon n="settings" size={20} /></button>
                      {qMenuOpen && (
                        <span role="menu" aria-label="Playback quality" className="absolute bottom-full right-0 z-20 mb-2 block w-48 overflow-hidden rounded-xl bg-[#17171c] py-1 text-left shadow-xl ring-1 ring-white/15">
                          <span className="block px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">Quality</span>
                          {streams.map((s) => (
                            <button key={s.label} type="button" role="menuitemradio" aria-checked={activeLabel === s.label} onClick={() => { setSelLabel(s.label); setQMenuOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm font-semibold transition hover:bg-white/10">
                              <span className="flex w-4 shrink-0 justify-center">{activeLabel === s.label && <Icon n="check" size={15} />}</span>{s.label}
                            </button>
                          ))}
                        </span>
                      )}
                    </span>
                  )}
                  {/* Picture-in-Picture (native player only, hidden
                      where the browser has no PiP). */}
                  {pipSupported && (
                    <button type="button" aria-label={pipActive ? "Exit picture-in-picture" : "Picture-in-picture"} aria-pressed={pipActive} onClick={() => { void togglePip(); }} className="p-1.5"><Icon n="pip" size={20} /></button>
                  )}
                  {/* Theater mode, desktop only; Esc (or the button)
                      returns to normal. Fullscreen from theater is fine. */}
                  <button type="button" aria-label={theater ? "Exit theater mode" : "Theater mode"} aria-pressed={theater} onClick={() => setTheater((t) => !t)} className="hidden p-1.5 md:block"><Icon n="theater" size={20} /></button>
                  <button type="button" aria-label={isFs ? "Exit fullscreen" : "Fullscreen"} aria-pressed={isFs} onClick={toggleFullscreen} className="p-1.5"><Icon n={isFs ? "compress" : "expand"} size={20} /></button>
                </span>
              </div>
              <button type="button" aria-label="Seek" ref={seekBtnRef} onClick={(e) => seekTo(e.clientX, e.currentTarget)} onMouseEnter={(e) => updateSeekHover(e.clientX, e.clientY)} onMouseMove={(e) => { if (!(duration > 0)) return; const r = e.currentTarget.getBoundingClientRect(); const pct = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)); setSeekHover({ pct, time: (pct / 100) * duration }); }} onMouseLeave={() => setSeekHover(null)} className="group/seek relative mt-1 block h-4 w-full">
                {seekHover && (
                  <span className="pointer-events-none absolute -top-9 z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/90 px-2 py-1 text-xs font-bold text-white shadow" style={{ left: `${Math.min(96, Math.max(4, seekHover.pct))}%` }}>{fmtDur(Math.floor(seekHover.time))}</span>
                )}
                <span className="relative block h-1 w-full rounded bg-white/30 transition-all group-hover/seek:h-2">
                  <span className="absolute inset-0 overflow-hidden rounded" aria-hidden="true">
                    {buffered.map((b, i) => (
                      <span key={i} className="absolute top-0 h-full rounded bg-white/45" style={{ left: `${b.s * 100}%`, width: `${Math.max(0, (b.e - b.s) * 100)}%` }} />
                    ))}
                    <span className="block h-full rounded bg-[var(--accent)]" style={{ width: `${progressPct}%` }} />
                  </span>
                  <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow" style={{ left: `${progressPct}%` }} aria-hidden="true" />
                </span>
              </button>
            </div>
          </>
        ) : resolving ? (
          <>
            {posterUrl && <img src={posterUrl} alt="" referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-50" />}
            <ThreeDotLoader />
          </>
        ) : showPreroll ? null : (
          <>
            {/* The pre-load poster is decoration only: it must never
                take clicks meant for the embed's own play/pause
                buttons inside the iframe (it covers the whole frame
                until the iframe reports loaded, and a missed load
                event would otherwise leave every tap dead). */}
            {!loaded && posterUrl && <img src={posterUrl} alt="" referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-50" />}
            {!loaded && <PlayerSpinner />}
            <iframe src={emb.src} title={v.title} onLoad={() => setLoaded(true)} className="absolute inset-0 h-full w-full" allow="accelerometer; autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" {...(isGatedIframe ? { sandbox: "allow-scripts allow-same-origin allow-presentation" } : {})} />
            {/* Same treatment as the native player: no floating button —
                a bottom control bar whose only control is the fullscreen
                toggle at its right end (the embed's own play/volume
                controls stay inside the iframe). The bar itself lets
                clicks through to the iframe; only the button takes them. */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center justify-end gap-1 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-8 text-white">
              <button type="button" aria-label={isFs ? "Exit fullscreen" : "Fullscreen"} aria-pressed={isFs} onClick={toggleFullscreen} className="pointer-events-auto p-1.5 transition active:scale-90"><Icon n={isFs ? "compress" : "expand"} size={20} /></button>
            </div>
          </>
        )}
        {showPreroll && prerollAd && <PrerollAd ad={prerollAd} onDone={skipPreroll} />}
      </div>
      {pillsSlot && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-[var(--dim)]" role="group" aria-label="Playback quality">
          {nativeSrc && multiStream ? (
            <>
              <span>Quality:</span>
              {streams.map((s) => (
                <button key={s.label} type="button" aria-pressed={activeLabel === s.label} onClick={() => setSelLabel(s.label)} className={`rounded-full px-3.5 py-1.5 font-bold transition active:scale-95 ${activeLabel === s.label ? "bg-[var(--accent)] text-white" : "bg-[var(--surface2)] text-[var(--text)]"}`}>{s.label}</button>
              ))}
              <span>Every resolution this video's source offers. Switching keeps your place.</span>
            </>
          ) : (
            /* Skeleton in the exact pills layout (same labels once the
               streams are known, else the usual 480p/720p/4K): it
               reserves the row's height while the resolve runs, so
               the real pills fill the same space and the grid below
               does not move. Invisible + aria-hidden, so it is
               never seen or read out. */
            <>
              <span aria-hidden="true" className="invisible">Quality:</span>
              {(streams.length > 1 ? streams.map((s) => s.label) : ["480p", "720p", "4K"]).map((label) => (
                <span key={label} aria-hidden="true" className="invisible inline-block rounded-full bg-[var(--surface2)] px-3.5 py-1.5 font-bold">{label}</span>
              ))}
              <span aria-hidden="true" className="invisible">Every resolution this video's source offers. Switching keeps your place.</span>
            </>
          )}
        </div>
      )}
      {/* No note under the iframe fallback (owner's rule, 2026-11-28):
          the embed player is the last resort and shows on its own. */}
    </>
  );
}

/* Logo rendered from the editable logo text: first word in accent pink,
   the heart mark, then the rest in white — identical to the built-in logo
   while the text is the default "DESI PORN". */
function LogoText({ text, size = 19 }: { text: string; size?: number }) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const first = words[0] ?? "DESI";
  const rest = words.slice(1).join(" ");
  return (
    <span className="font-display flex items-center font-black tracking-tight" style={{ fontSize: size }}>
      <span className="text-[var(--accent)]">{first}</span>
      {rest && (<><LogoHeart size={size + 2} /><span className="text-white">{rest}</span></>)}
    </span>
  );
}

function Avatar({ size = 112, photo, alt }: { size?: number; photo?: string | null; alt?: string }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  /* A new photo URL resets the failure flag, so a tile never gets
     stuck on the logo after its photo is replaced. */
  useEffect(() => { setPhotoFailed(false); }, [photo]);
  /* A real model photo shows here — square with 4 visible corners,
     like the rest of the site's model photos. A model with no photo,
     or one whose photo fails to load, gets the site logo on a plain
     white tile — the same logo placeholder video thumbnails use.
     It is pure text + inline SVG, so a missing photo costs zero
     network: no image is requested, retried or 404'd. Large tiles
     get the full DESI♥PORN wordmark; small chips get just the heart
     mark, which stays legible at that size. */
  if (photo && !photoFailed) return <img src={photo} alt={alt ?? ""} loading="lazy" onError={() => setPhotoFailed(true)} className="shrink-0 rounded-[12px] object-cover ring-1 ring-white/15" style={{ width: `min(${size}px, 40vw)`, height: `min(${size}px, 40vw)` }} />;
  const tile = `min(${size}px, 40vw)`;
  if (size >= 100) {
    const fs = Math.min(22, Math.max(10, Math.round(size * 0.09)));
    return (
      <span className="flex shrink-0 items-center justify-center rounded-[12px] bg-white ring-1 ring-white/15" style={{ width: tile, height: tile }} aria-hidden="true">
        <span className="font-display flex items-center justify-center font-black tracking-tight" style={{ fontSize: fs }}>
          <span className="text-[var(--accent)]">DESI</span>
          <LogoHeart size={Math.max(10, Math.round(size * 0.075))} />
          <span className="text-black">PORN</span>
        </span>
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[12px] bg-white ring-1 ring-white/15" style={{ width: tile, height: tile }} aria-hidden="true">
      <LogoHeart size={Math.max(14, Math.round(size * 0.45))} />
    </span>
  );
}

function Pagination({ page, total, onChange, nextLabel = "Next", hideNext = false }: { page: number; total: number; onChange: (p: number) => void; nextLabel?: string; hideNext?: boolean }) {
  if (total <= 1) return null;
  const nums: (number | "…")[] = [];
  const win = [1, page - 1, page, page + 1, total].filter((v, i, a) => v >= 1 && v <= total && a.indexOf(v) === i).sort((a, b) => a - b);
  win.forEach((v, i) => { if (i > 0 && v - (win[i - 1] as number) > 1) nums.push("…"); nums.push(v); });
  return (
    <nav className="mt-9 flex flex-wrap items-center justify-center gap-2.5" aria-label="Pages">
      {nums.map((p, i) => p === "…" ? (
        <span key={`e${i}`} className="px-1 text-[var(--dim)]">…</span>
      ) : (
        <a key={p} href={pageHref(p)} aria-label={`Page ${p}`} aria-current={page === p ? "page" : undefined} onClick={(e) => { e.preventDefault(); onChange(p); }} className={`flex h-10 min-w-10 items-center justify-center rounded-xl px-2 text-sm font-bold transition active:scale-95 ${page === p ? "bg-white text-black" : "bg-[var(--surface2)] text-white"}`}>{p}</a>
      ))}
      {!hideNext && (page >= total ? (
        <span aria-label="Next page" className="flex h-10 cursor-not-allowed items-center rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-white opacity-40">{nextLabel}</span>
      ) : (
        <a href={pageHref(Math.min(total, page + 1))} aria-label="Next page" onClick={(e) => { e.preventDefault(); onChange(Math.min(total, page + 1)); }} className="flex h-10 items-center rounded-xl bg-[var(--accent)] px-5 text-sm font-bold text-white transition active:scale-95">{nextLabel}</a>
      ))}
    </nav>
  );
}

function NextButton({ onClick, disabled, label = "Next", href }: { onClick: () => void; disabled?: boolean; label?: string; href?: string }) {
  if (disabled) return null;
  return (
    <div className="mx-auto w-full max-w-[760px]">
      {href ? (
        <a href={href} onClick={(e) => { e.preventDefault(); onClick(); }} aria-label={label === "Next" ? "Next page" : label} className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] py-4 font-display text-base font-black text-white shadow-[0_8px_24px_rgba(244,63,94,.35)] transition active:scale-[0.98] sm:mx-auto sm:max-w-[440px]">
          {label} <span aria-hidden="true">→</span>
        </a>
      ) : (
        <button type="button" onClick={onClick} aria-label={label === "Next" ? "Next page" : label} className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] py-4 font-display text-base font-black text-white shadow-[0_8px_24px_rgba(244,63,94,.35)] transition active:scale-[0.98] sm:mx-auto sm:max-w-[440px]">
          {label} <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}

/* ---------------- Main App ---------------- */

type Tab = "home" | "categories" | "tags" | "creators" | "profile" | "channels";
type Listing = { kind: "tag" | "category" | "creator" | "channel" | "feed" | "search"; name: string };

/* Real links for crawlers (2026-11-29): every in-app navigation renders
   as an <a> with the clean URL it opens. A plain click still runs the
   SPA nav (preventDefault + the same handler), while middle-click /
   long-press / "open in new tab" follow the href natively — and a
   crawler that never runs JS still finds every page. */
const routeForTab = (t: Tab): string => t === "home" ? "/" : t === "creators" ? "/models" : `/${t}`;
const routeForListing = (l: Listing): string => {
  const feedRoutes: Record<string, string> = { Trending: "/most-popular", "Top rated": "/top-rated", New: "/latest-updates", Longest: "/longest", Recommended: "/recommended" };
  return l.kind === "feed" ? (feedRoutes[l.name] ?? "/") : l.kind === "category" ? `/categories/${slugify(l.name)}` : l.kind === "creator" ? `/models/${slugify(l.name)}` : l.kind === "channel" ? `/channels/${slugify(l.name)}` : l.kind === "search" ? `/search/${slugify(l.name)}` : `/tag/${slugify(l.name)}`;
};
const routeForVideo = (v: Video): string => `/video/${v.id}`;
const pageHref = (p: number): string => p <= 1 ? window.location.pathname : `${window.location.pathname}?page=${p}`;
type Filters = { len: string; quality: string; added: string; incl: string[]; excl: string[] };
const NO_FILTERS: Filters = { len: "Any", quality: "Any", added: "Any time", incl: [], excl: [] };

/* Per-page loading (2026-11-29): the client no longer downloads the
   whole catalog. Each view fetches only its own rows as CardVideo and
   converts them here to the full Video the cards/player already render.
   ageFromDays and gradientFor are verbatim copies of the (unexported)
   helpers in lib/catalog.ts — lib/ is owned by the server side of this
   refactor, and the client needs them to rebuild the derived fields. */
const CARD_GRADIENTS: [string, string][] = [
  ["#0ea5e9", "#6366f1"], ["#f59e0b", "#ef4444"], ["#10b981", "#0ea5e9"], ["#8b5cf6", "#ec4899"],
  ["#f97316", "#facc15"], ["#06b6d4", "#22c55e"], ["#e11d48", "#7c3aed"], ["#334155", "#0ea5e9"],
];
const cardGradientFor = (seed: string): [string, string] => {
  let h = 7;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return CARD_GRADIENTS[Math.abs(h) % CARD_GRADIENTS.length] as [string, string];
};
const ageFromDays = (d: number) =>
  d <= 0 ? "12 hours ago" : d === 1 ? "1 day ago" : d < 30 ? `${d} days ago` : d < 60 ? "1 month ago" : d < 365 ? `${Math.floor(d / 30)} months ago` : d < 730 ? "1 year ago" : `${Math.floor(d / 365)} years ago`;
/* A server CardVideo row -> the full Video the cards, player and SEO
   effects render. Numeric fields are always numbers on the wire (the
   server coerces a missing value to 0 / 9999 / 0), so the
   hasViews/hasDate/hasRating flags are what hide a missing rating
   instead of showing "0%". A stale edge-cached response without the
   flags falls back to the old null checks. */
function toVideo(c: CardVideo): Video {
  const hasViews = c.hasViews ?? c.views != null;
  const hasDate = c.hasDate ?? c.days != null;
  const hasRating = c.hasRating ?? c.rating != null;
  const views = c.views ?? 0;
  const days = c.days ?? 9999;
  const rating = c.rating ?? 0;
  return {
    id: c.id,
    title: c.title,
    duration: fmtDur(c.durationSec ?? 0),
    durationSec: c.durationSec ?? 0,
    views,
    age: hasDate ? ageFromDays(days) : "",
    days,
    rating,
    hd: !!c.hd,
    category: c.category || "Uncategorized",
    tags: c.tags ?? [],
    creator: c.creator || "",
    models: c.models ?? [],
    g: cardGradientFor(c.id + (c.title ?? "")),
    embedUrl: c.embedUrl ?? null,
    description: null,
    thumbnailUrl: c.thumbnailUrl ?? null,
    seoTitle: null,
    seoDescription: null,
    featured: !!c.featured,
    badgeNew: false,
    channel: c.channel ?? null,
    custom: true,
    hasViews,
    hasDate,
    hasRating,
  };
}
/* The video page's FullVideo carries the description/SEO text too. */
function toFullVideo(c: CardVideo & { description?: string | null; seoDescription?: string | null; seoTitle?: string | null; genTitle?: string | null; genDescription?: string | null; genKeywords?: string | null }): Video {
  const v = toVideo(c);
  v.description = c.description ?? null;
  v.seoDescription = c.seoDescription ?? null;
  v.seoTitle = c.seoTitle ?? null;
  v.genTitle = c.genTitle ?? null;
  v.genDescription = c.genDescription ?? null;
  v.genKeywords = c.genKeywords ?? null;
  return v;
}



/* Admin tokens are `exp.signature` with exp a plain ms timestamp.
   A token whose exp already passed is dead — the server refuses it. */
function tokenExpired(t: string | null): boolean {
  if (!t) return true;
  const exp = Number(t.split(".")[0]);
  return !Number.isFinite(exp) || exp <= Date.now();
}
function isAdminSessionError(msg: string): boolean {
  return msg.includes("Admin session");
}

export function App() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("home");
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  /* Debounced search text for the suggestions query (200 ms): the
     650 ms auto-navigation below still reads the raw query. */
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [suggOpen, setSuggOpen] = useState(false);
  /* Search bar: collapsed on phones until the search icon is tapped
     (like the reference site's mobile header); always visible on
     desktop. chromeHidden auto-hides the header + bottom tab bar
     while scrolling down, and shows them again on scroll up. */
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [chromeHidden, setChromeHidden] = useState(false);
  const chromeHiddenRef = useRef(false);
  const lastScrollYRef = useRef(0);
  useEffect(() => { if (searchOpen) searchInputRef.current?.focus(); }, [searchOpen]);
  /* Direction-accumulation hysteresis for the scroll hide: the old
     4 px threshold flipped on every tiny scroll jitter (momentum,
     bounce, touch noise), so the menu popped up again and again
     while scrolling. Now a direction must be sustained — 12 px down
     to hide, 20 px up to show — and the accumulator resets when the
     direction flips, so small wobbles never toggle anything. The
     bars also force-show near the top and near the page bottom
     (the footer needs its navigation). */
  const scrollDirRef = useRef<"up" | "down" | null>(null);
  const scrollAccumRef = useRef(0);
  useEffect(() => {
    const setHidden = (v: boolean) => { if (chromeHiddenRef.current !== v) { chromeHiddenRef.current = v; setChromeHidden(v); } };
    const onScroll = () => {
      const y = window.scrollY;
      const last = lastScrollYRef.current;
      lastScrollYRef.current = y;
      /* Never hide while the user is actively typing in search (the
         input has focus) or the menu drawer is open. (The old guard
         also blocked on suggOpen, but suggestions stay open after the
         auto-navigation to the results page, so the chrome never hid.) */
      if (drawer || document.activeElement === searchInputRef.current) { setHidden(false); return; }
      if (y <= 0) { setHidden(false); scrollDirRef.current = null; scrollAccumRef.current = 0; return; }
      /* Near the very top, or near the page bottom (footer), the
         navigation must be visible — never leave the user stranded
         without the header or the tab bar. */
      if (y < 80 || window.innerHeight + y >= document.documentElement.scrollHeight - 80) { setHidden(false); scrollDirRef.current = null; scrollAccumRef.current = 0; return; }
      const dy = y - last;
      if (dy === 0) return;
      const dir = dy > 0 ? "down" : "up";
      if (scrollDirRef.current !== dir) { scrollDirRef.current = dir; scrollAccumRef.current = 0; }
      scrollAccumRef.current += Math.abs(dy);
      if (dir === "down") {
        if (scrollAccumRef.current > 12 && y > 120) setHidden(true);
      } else if (scrollAccumRef.current > 20) {
        setHidden(false);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [drawer]);
  const [shareOpen, setShareOpen] = useState(false);
  const [dlBusy, setDlBusy] = useState(false);
  /* Feed-listing period filter, like the reference site's period
     dropdowns (All Time / This Week / Today). Resets on navigation. */
  const [listPeriod, setListPeriod] = useState<"all" | "today" | "week" | "month">("all");
  const queryRef = useRef(query);
  queryRef.current = query;
  const [, setFeed] = useState<(typeof FEED_TABS)[number]>("For you");
  const [chip, setChip] = useState("All");
  const [letter, setLetter] = useState("Popular");
  const [modelLetter, setModelLetter] = useState("Popular");
  const [modelPage, setModelPage] = useState(1);
  const [channelPage, setChannelPage] = useState(1);
  const [channelQuery, setChannelQuery] = useState("");
  /* Debounced channels search text (200 ms, same as the search
     suggestions): without this every keystroke fires a request. */
  const [debouncedChannelQuery, setDebouncedChannelQuery] = useState("");
  const [latestCount, setLatestCount] = useState(6);
  const [current, setCurrent] = useState<Video | null>(null);
  /* Direct /video/<id> load: the id comes from the URL before any card
     was clicked, so videoQ (below) fetches it and current is set from
     the response. Read it from the URL up front (clean path, or the
     legacy #/video/<id> hash): the loading state's breadcrumb +
     WATCH MORE placeholders are gated on videoId, so starting null
     would pop them in when applyRoute sets it and push the player
     box down ~88px. applyRoute re-sets the same id; the fetch also
     starts a frame earlier. */
  const [videoId, setVideoId] = useState<string | null>(() => {
    const raw = window.location.pathname.replace(/^\//, "");
    const [head = "", ...rest] = raw.split("/");
    if (head === "video" && rest.join("/")) return decodeURIComponent(rest.join("/"));
    const legacy = window.location.hash.replace(/^#\/?/, "");
    const m = legacy.match(/^video\/([^?]+)/);
    return m && m[1] ? decodeURIComponent(m[1]) : null;
  });
  /* First home reveal only: once the staggered pv-reveal has played
     through, later returns to home render the sections plain. */
  const [hasRevealed, setHasRevealed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(80);
  const [speed, setSpeed] = useState(1);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [artTheater, setArtTheater] = useState(false);
  /* Skippable pre-roll for the catalog (non-embed) player: the ad
     overlay shows on the first play tap; its Skip button starts the
     video for real. Reset whenever another video opens. */
  const [artPrerollShown, setArtPrerollShown] = useState(false);
  const [artPrerollDone, setArtPrerollDone] = useState(false);
  const [artSeekHover, setArtSeekHover] = useState<{ pct: number; time: number } | null>(null);
  const artSeekBtnRef = useRef<HTMLButtonElement | null>(null);
  const artLastPointer = useRef<{ x: number; y: number } | null>(null);
  const [notice, setNotice] = useState("");
  const [autoplay, setAutoplay] = useState(true);
  const [cookieChoice, setCookieChoice] = useState<string | null>(() => { try { return window.localStorage.getItem("pv-cookie"); } catch { return null; } });
  /* Age gate (item 22): an 18+ confirmation overlay on first entry.
     Remembered in localStorage, like the theme and cookie choices, so
     a returning visitor is not asked again. It is a client overlay
     only — it never blocks the server-rendered meta crawlers read. */
  const [ageOk, setAgeOk] = useState(() => { try { return window.localStorage.getItem("pv-age") === "ok"; } catch { return false; } });
  const confirmAge = () => { try { window.localStorage.setItem("pv-age", "ok"); } catch { /* storage unavailable */ } setAgeOk(true); };
  /* Light/dark theme: dark is the default; the choice persists in
     localStorage and is re-applied to <html data-theme> on every change
     (an inline script in index.html applies it before first paint). */
  const [theme, setTheme] = useState<"dark" | "light">(() => { try { return window.localStorage.getItem("pv-theme") === "light" ? "light" : "dark"; } catch { return "dark"; } });
  useEffect(() => {
    if (theme === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    try { window.localStorage.setItem("pv-theme", theme); } catch { /* storage unavailable */ }
  }, [theme]);
  const [descOpen, setDescOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [tagsOverflow, setTagsOverflow] = useState(false);
  const tagsRef = useRef<HTMLDivElement>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentFormOpen, setCommentFormOpen] = useState(false);
  const [listing, setListing] = useState<Listing | null>(null);
  const [navLoading, setNavLoading] = useState(false);
  const [sortBy, setSortBy] = useState("Newest");
  const [hideWatched, setHideWatched] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /* Filters drawer: Escape closes it, same as the close button and the
     backdrop — before this, Escape did nothing while the drawer was open. */
  useEffect(() => {
    if (!filtersOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFiltersOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filtersOpen]);
  const [draftFilters, setDraftFilters] = useState<Filters>(NO_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<Filters>(NO_FILTERS);
  const [listPage, setListPage] = useState(1);
  useEffect(() => { setListPeriod("all"); }, [listing]);
  const [searchDraft, setSearchDraft] = useState("");
  const [notFound, setNotFound] = useState(false);
  /* Route waiting on its view query: a direct link to a video or a
     taxonomy page cannot resolve until videoQ / listingQ answers.
     While it is still loading the page shows a spinner instead of a
     404 — the old behaviour flashed "Page not found" for ~15–20 s on
     cold starts before the re-resolve landed. */
  /* CLS: a deep link's first paint used to render the home page (tab
     starts "home", routePending false) until the mount effect ran
     applyRoute — the home skeletons flashed, then the loading state
     pushed them down (desktop video CLS 0.449, all from the
     "Trending now (loading)" skeleton). Start pending when the URL
     is not the home path, so the first paint already shows the
     route-loading state. A legacy hash deep link (#/video/<id> …)
     counts too: the path is "/" but the hash names a real route. */
  const [routePending, setRoutePending] = useState(() => {
    const raw = window.location.pathname.replace(/^\//, "");
    if (raw.split("/")[0]) return true;
    const legacy = window.location.hash.replace(/^#\/?/, "");
    return /^(video|categories|models|channels|tags?|creators|profile|history|most-popular|top-rated|latest-updates|longest|recommended|search|terms|privacy|dmca|2257|about|contact|panel|login|signup|membership|files)(\/|$|\?)/.test(legacy);
  });
  const [historyView, setHistoryView] = useState(false);
  const [adminView, setAdminView] = useState(false);
  const [legalView, setLegalView] = useState<"terms" | "privacy" | "dmca" | "2257" | "about" | "contact" | null>(null);
  /* URL pre-filled into the DMCA report form when the visitor came
     from a video's Report button (empty when they came from the
     footer / profile, so no stale video URL lingers). */
  const [reportUrl, setReportUrl] = useState("");
  const [fileView, setFileView] = useState<"sitemap" | "robots" | null>(null);
  const [adminMountKey, setAdminMountKey] = useState(0);
  /* Admin session token: issued by the server (verifyAdminCode) when
     the admin code typed into the search box matches the code the
     server holds — the code itself is never in this bundle. The token
     rides in sessionStorage so a reload keeps the session, and every
     admin save/reset presents it; the server re-checks it on each
     call, so the panel route alone can change nothing. */
  const [adminToken, setAdminTokenState] = useState<string | null>(() => { try { const t = window.sessionStorage.getItem("pv-admin-token"); if (t && tokenExpired(t)) { window.sessionStorage.removeItem("pv-admin-token"); return null; } return t; } catch { return null; } });
  const adminTokenRef = useRef<string | null>(adminToken);
  const setAdminToken = (t: string | null) => {
    adminTokenRef.current = t;
    setAdminTokenState(t);
    try { if (t) window.sessionStorage.setItem("pv-admin-token", t); else window.sessionStorage.removeItem("pv-admin-token"); } catch { /* storage unavailable */ }
  };
  const playerRef = useRef<HTMLDivElement>(null);
  const artFs = usePlayerFullscreen(playerRef);
  /* Catalog player controls auto-hide: same 3s rule as the native
     player, never while paused or while the speed menu is open. */
  const artHide = useAutoHideControls(playing, speedMenuOpen);
  /* Art-player seek tooltip: same fix as the native player — the bar
     is pointer-events-none while auto-hidden, so the hover is tracked
     from the player box's own mousemove against the button's rect and
     re-checked from the last known pointer position whenever the bar
     becomes visible again. */
  const artDurSec = current?.durationSec ?? 0;
  const updateArtSeekHover = useCallback((clientX: number, clientY: number) => {
    if (!(artDurSec > 0)) { setArtSeekHover(null); return; }
    const r = artSeekBtnRef.current?.getBoundingClientRect();
    if (!r) { setArtSeekHover(null); return; }
    if (clientX < r.left || clientX > r.right || clientY < r.top - 8 || clientY > r.bottom + 8) { setArtSeekHover(null); return; }
    const pct = Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100));
    setArtSeekHover({ pct, time: (pct / 100) * artDurSec });
  }, [artDurSec]);
  useEffect(() => {
    if (artHide.hidden) return;
    const p = artLastPointer.current;
    if (p) updateArtSeekHover(p.x, p.y);
  }, [artHide.hidden, updateArtSeekHover]);
  /* Leaving a video (or opening another) always leaves expanded mode,
     so the next page never starts with the player covering it. */
  useEffect(() => { artFs.collapse(); setArtTheater(false); setSpeedMenuOpen(false); setArtSeekHover(null); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);
  const scrollMem = useRef(new Map<string, number>());
  const wantRestore = useRef(false);
  const loadTimer = useRef<number | undefined>(undefined);
  const searchTimer = useRef<number | undefined>(undefined);

  /* Live current/listing for applyRoute (below): the mount effect's
     closure is the first render's, and nav() calls applyRoute in the
     same tick as the state setters — so the navigation functions also
     write these refs synchronously (openVideo/openListing/goTab), and
     every render re-syncs them from state. Declared here, after the
     current/listing state above (a const read before its declaration
     would crash the render — tsc does not catch that). */
  const currentIdRef = useRef<string | null>(null);
  currentIdRef.current = current?.id ?? null;
  const listingRef = useRef<Listing | null>(null);
  listingRef.current = listing;

  const stateQ = useQuery({ queryKey: ["state"], queryFn: () => api.getState(), staleTime: 5 * 60_000, refetchOnWindowFocus: false });

  /* Per-page loading (2026-11-29): the public site no longer downloads
     the whole catalog. Site-wide text/ads/SEO come from siteQ; every
     view fetches only its own rows (homeQ, listingQ, videoQ, … below).
     The admin panel alone still loads the full state (adminFullQ), and
     only when it is open. */
  const siteQ = useQuery({
    queryKey: ["site"],
    queryFn: () => api.getSite(),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  /* The admin panel (and only the panel) needs the FULL payload:
     slim drops descriptions, so saving from slim state would persist
     them as null. It loads lazily, only when the panel is open. */
  const adminFullQ = useQuery({ queryKey: ["admin-full"], queryFn: () => api.getAdminState({}), enabled: adminView, staleTime: 10 * 60_000, refetchOnWindowFocus: false });
  /* parseAdminState(null) is the built-in defaults — fine here: the
     panel gates on adminFullQ.isSuccess, so these defaults are never
     rendered or saved from. */
  const adminState = useMemo(() => parseAdminState(adminFullQ.data?.payload ?? null), [adminFullQ.data]);
  const texts = siteQ.data?.texts ?? DEFAULT_TEXTS;
  const ads = siteQ.data?.ads ?? DEFAULT_ADS;
  const seo = siteQ.data?.seo ?? DEFAULT_SEO;
  const siteButtons = siteQ.data?.buttons ?? DEFAULT_BUTTONS;
  const btnLabel = (id: string, fallback: string) => siteButtons.find((b) => b.id === id)?.label || fallback;
  /* Category names/counts for the drawer, the filters drawer, the 404
     page and the home "All N" link. */
  const siteCategories = siteQ.data?.categories ?? [];
  const likes = stateQ.data?.likes ?? [];
  const saves = stateQ.data?.saves ?? [];
  const follows = stateQ.data?.follows ?? [];
  const history = stateQ.data?.history ?? [];
  const dislikes = stateQ.data?.dislikes ?? [];

  /* ---- Per-view queries (all staleTime 10 min, no refetch on focus).
     placeholderData keeps the previous page/chip/letter visible while
     the next one loads, instead of flashing the skeleton. ---- */
  const homeQ = useQuery({
    queryKey: ["home", chip, latestCount],
    queryFn: () => api.getHome({ chip, latestCount }),
    enabled: tab === "home" && !listing && !current,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
  });
  const personalQ = useQuery({
    queryKey: ["personal", history, likes, saves, follows],
    queryFn: () => api.getHomePersonal({ history, likes, saves, follows }),
    enabled: tab === "home" && !listing && !current && !!stateQ.data,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  /* The slug the listing query carries: the URL slug for taxonomy
     (slugify round-trips the fromSlug name), the raw query for search. */
  const listingSlug = (l: Listing) => (l.kind === "search" ? l.name : slugify(l.name));
  /* The Recommended feed is scored from this browser's own signals,
     so its query key carries them — a like/follow must refetch it. */
  const isRecommendedFeed = listing?.kind === "feed" && listing?.name === "Recommended";
  const listingQ = useQuery({
    queryKey: ["listing", listing?.kind ?? "", listing ? listingSlug(listing) : "", sortBy, listPage, appliedFilters, listPeriod, hideWatched, hideWatched ? history : [], isRecommendedFeed ? [history, likes, saves, follows] : []],
    queryFn: () => {
      const l = listing;
      if (!l) throw new Error("No listing");
      const base = { kind: l.kind, slug: listingSlug(l), sort: sortBy, page: listPage, len: appliedFilters.len, quality: appliedFilters.quality, added: appliedFilters.added, incl: appliedFilters.incl, excl: appliedFilters.excl, period: listPeriod };
      /* Hide watched is per-viewer, and the Recommended feed is scored
         from this browser's signals — neither can ride a cached GET,
         so both use the POST variant with the same params. */
      const personal = l.kind === "feed" && l.name === "Recommended";
      return hideWatched || personal
        ? api.getListingPost({ ...base, watchedIds: hideWatched ? history : [], ...(personal ? { history, likes, saves, follows } : {}) })
        : api.getListing(base);
    },
    enabled: !!listing && !current,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    /* Keep the previous listing visible while the next one loads —
       but ONLY when the listing itself is the same (a page/sort/
       filter change). Navigating category A -> B must not briefly
       show A's videos/total under B's heading, so a different
       kind+slug gets no placeholder (the skeleton shows instead). */
    placeholderData: (prev, prevQuery) => {
      const k = prevQuery?.queryKey;
      return Array.isArray(k) && k[1] === listing?.kind && k[2] === (listing ? listingSlug(listing) : "") ? prev : undefined;
    },
  });
  const videoQ = useQuery({
    queryKey: ["video", videoId ?? ""],
    queryFn: () => {
      if (!videoId) throw new Error("No video");
      return api.getVideo({ id: videoId });
    },
    enabled: videoId !== null,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  /* Direct load (/video/<id>): current arrives from videoQ. In-app
     navigation already set current from the clicked card, so the
     response only merges the full details (description/tags/seo),
     guarded by id so a late response never overwrites another video. */
  useEffect(() => {
    const d = videoQ.data;
    if (!d || !d.video || d.video.id !== videoId) return;
    const full = d.video;
    setCurrent((prev) => {
      if (prev && prev.id === full.id) {
        return { ...prev, description: full.description ?? prev.description, seoDescription: full.seoDescription ?? prev.seoDescription, seoTitle: full.seoTitle ?? prev.seoTitle, genTitle: full.genTitle ?? prev.genTitle, genDescription: full.genDescription ?? prev.genDescription, genKeywords: full.genKeywords ?? prev.genKeywords, tags: full.tags.length ? full.tags : prev.tags };
      }
      return toFullVideo(full);
    });
    setRoutePending(false);
  }, [videoQ.data, videoId]);
  /* A video id the server does not know is a real 404 (unknown id
     answers 404, or a 200 with no video). Any other failure keeps the
     route-loading screen, whose Retry refetches videoQ. */
  useEffect(() => {
    if (!videoId) return;
    if (videoQ.isError) {
      const msg = videoQ.error instanceof Error ? videoQ.error.message : "";
      if (/404/.test(msg)) { setNotFound(true); setRoutePending(false); }
    } else if (videoQ.isSuccess && !videoQ.data?.video) {
      setNotFound(true); setRoutePending(false);
    }
  }, [videoQ.isError, videoQ.isSuccess, videoQ.data, videoQ.error, videoId]);
  /* A listing slug the server cannot resolve (exists:false) is a real
     404; otherwise the canonical name from the server replaces the
     fromSlug name (shown briefly on direct loads only; search keeps
     the typed query). The slugify guard keeps a late response for one
     listing from renaming another. The effect skips placeholder data:
     on navigation the previous listing's {exists:false} would 404 the
     current listing, so the exists check runs only on fresh data — and
     it runs BEFORE the slugify guard, so a listing whose canonical
     name slugifies differently from the fromSlug name (notably
     non-Latin names) cannot hang on the route-loading screen. */
  useEffect(() => {
    const d = listingQ.data;
    if (!d || !listing || listingQ.isPlaceholderData) return;
    if (d.exists === false) { setNotFound(true); setRoutePending(false); return; }
    if (slugify(d.name) !== slugify(listing.name)) return;
    setRoutePending(false);
    if (listing.kind !== "search" && d.name !== listing.name) setListing((prev) => (prev ? { ...prev, name: d.name } : prev));
  }, [listingQ.data, listingQ.isPlaceholderData]);
  const modelsQ = useQuery({
    queryKey: ["models", modelLetter, modelPage],
    queryFn: () => api.getModels({ letter: modelLetter, page: modelPage }),
    enabled: tab === "creators",
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
  });
  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.getCategories(),
    enabled: tab === "categories",
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  const channelsQ = useQuery({
    queryKey: ["channels", debouncedChannelQuery, channelPage],
    queryFn: () => api.getChannels({ q: debouncedChannelQuery, page: channelPage }),
    enabled: tab === "channels",
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
  });
  const tagsQ = useQuery({
    queryKey: ["tags", letter],
    queryFn: () => api.getTags({ letter }),
    enabled: tab === "tags",
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => prev,
  });
  /* Search suggestions, debounced 200 ms so each keystroke does not
     fire a request; the 650 ms auto-navigation below still reads the
     raw query and is unchanged. No placeholderData: typing a new
     search must not keep showing the previous query's suggestions. */
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setDebouncedQuery(""); return; }
    const t = window.setTimeout(() => setDebouncedQuery(q), 200);
    return () => window.clearTimeout(t);
  }, [query]);
  /* Channels search, debounced the same 200 ms (fix 14). */
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedChannelQuery(channelQuery), 200);
    return () => window.clearTimeout(t);
  }, [channelQuery]);
  const suggestQ = useQuery({
    queryKey: ["suggest", debouncedQuery],
    queryFn: () => api.getSuggest({ q: debouncedQuery }),
    enabled: debouncedQuery.length >= 2 && suggOpen,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  /* Profile / History rows + creator photos, by id and by name. The
     video page enables it too, for the open video's creator photo.
     ids/names are memoised so the key is stable. */
  const libraryIds = useMemo(() => Array.from(new Set([...history, ...likes, ...saves])), [history, likes, saves]);
  const libraryNames = useMemo(() => Array.from(new Set([...follows, ...(current ? [current.creator] : [])].filter(Boolean))), [follows, current]);
  const libraryQ = useQuery({
    queryKey: ["library", libraryIds, libraryNames],
    queryFn: () => api.getLibrary({ ids: libraryIds, names: libraryNames }),
    enabled: (tab === "profile" || historyView || current !== null) && !!stateQ.data,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  const libraryById = useMemo(() => {
    const m = new Map<string, Video>();
    for (const c of libraryQ.data?.videos ?? []) m.set(c.id, toVideo(c));
    return m;
  }, [libraryQ.data]);
  const libraryCreators = useMemo(() => {
    const m = new Map<string, CreatorRow>();
    for (const c of libraryQ.data?.creators ?? []) m.set(c.name, c);
    return m;
  }, [libraryQ.data]);
  /* File preview (/files/sitemap.xml, /files/robots.txt): the real
     files from the server, fetched as text — the client no longer
     holds the catalog to build them from. */
  const fileTextQ = useQuery({
    queryKey: ["siteFile", fileView],
    queryFn: async () => {
      const path = fileView === "sitemap" ? "/sitemap.xml" : "/robots.txt";
      const res = await fetch(path);
      if (!res.ok) throw new Error(`file ${res.status}`);
      return res.text();
    },
    enabled: fileView !== null,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  /* URL counts for the sitemap preview, counted from the XML itself. */
  const fileCounts = useMemo(() => {
    const text = fileTextQ.data ?? "";
    if (fileView !== "sitemap" || !text) return null;
    const locs = [...text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1] ?? "");
    /* The live sitemap is now an index listing chunk files
       (sitemap-0.xml, …), not the full URL list — counting its
       <loc> rows as videos/categories would read "4 URLs, 0 videos"
       for a 6,507-URL sitemap. Report the chunk count instead. */
    if (text.includes("<sitemapindex")) {
      return {
        isIndex: true,
        total: locs.length,
        videos: 0,
        categories: 0,
        creators: 0,
        channels: 0,
        tags: 0,
      };
    }
    const has = (re: RegExp) => (u: string) => re.test(u);
    return {
      isIndex: false,
      total: locs.length,
      videos: locs.filter(has(/\/video\//)).length,
      categories: locs.filter(has(/\/categories\//)).length,
      creators: locs.filter(has(/\/models\//)).length,
      channels: locs.filter(has(/\/channels\//)).length,
      tags: locs.filter(has(/\/tag\//)).length,
    };
  }, [fileTextQ.data, fileView]);
  /* pv-reveal plays once: when the home data first loads, the
     staggered fade (longest delay 720 ms + 500 ms duration) runs;
     ~1.25 s later the flag clears the animation so every later
     return to home is instant. */
  const revealedRef = useRef(false);
  useEffect(() => {
    if (!homeQ.isSuccess || revealedRef.current) return;
    /* The ref is set inside the timer, not before it: if isSuccess
       flips true -> false inside the 1,250 ms window (e.g. an
       admin-save refetch errors), the cleanup kills the timer and the
       effect must be able to re-arm — setting the ref early would
       leave hasRevealed false forever and replay the animation on
       every return home. */
    const t = window.setTimeout(() => { revealedRef.current = true; setHasRevealed(true); }, 1250);
    return () => window.clearTimeout(t);
  }, [homeQ.isSuccess]);
  /* ---- Admin save honesty + stale-panel tracking (A4/A23/A1/A12) ---- */
  const [saveError, setSaveError] = useState("");
  const [staleBanner, setStaleBanner] = useState(false);
  const [otherTabOpen, setOtherTabOpen] = useState(false);
  /* The server payload the panel last loaded from or saved: a refetch
     that returns something else while the panel holds unsaved edits
     means the data changed elsewhere (another tab, another device). */
  const panelPayloadRef = useRef<string | null | undefined>(undefined);
  const panelDirtyRef = useRef(false);
  const handlePanelDirty = useCallback((d: boolean) => { panelDirtyRef.current = d; }, []);
  /* A dead session drops back to the code entry (the search box) — the
     panel route alone must never open anything. */
  const expireAdminSession = () => {
    setAdminToken(null);
    setAdminView(false);
    setSaveError("");
    flash("Admin session expired — type the admin code in the search box to open the panel again");
    nav("/");
  };
  const reloadPanel = () => {
    void adminFullQ.refetch().then((r) => {
      panelPayloadRef.current = r.data?.payload ?? null;
      setStaleBanner(false);
      setAdminMountKey((k) => k + 1);
    });
  };
  const keepPanelEdits = () => {
    setStaleBanner(false);
    panelPayloadRef.current = adminFullQ.data?.payload ?? null;
  };
  useEffect(() => {
    if (!adminView) { panelPayloadRef.current = undefined; setStaleBanner(false); return; }
    const p = adminFullQ.data?.payload ?? null;
    if (panelPayloadRef.current === undefined) { panelPayloadRef.current = p; return; }
    if (p === panelPayloadRef.current) return;
    if (panelDirtyRef.current) { setStaleBanner(true); return; }
    /* No unsaved edits — the panel can adopt the new data. */
    panelPayloadRef.current = p;
    setAdminMountKey((k) => k + 1);
  }, [adminFullQ.data, adminView]);
  /* Two open admin tabs can silently overwrite each other (last save
     wins): when this panel opens it pings, and any other open panel
     answers — an answer within ~500ms raises the warning. */
  useEffect(() => {
    if (!adminView) { setOtherTabOpen(false); return; }
    const openedAt = Date.now();
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel("pv-admin-tab");
      ch.onmessage = (e) => {
        if (e.data === "ping") { ch?.postMessage("pong"); setOtherTabOpen(true); }
        else if (e.data === "pong" && Date.now() - openedAt < 500) setOtherTabOpen(true);
      };
      ch.postMessage("ping");
    } catch { /* BroadcastChannel unavailable — no cross-tab warning */ }
    return () => { try { ch?.close(); } catch { /* already closed */ } };
  }, [adminView]);

  const toggle = useMutation({
    mutationFn: async (a: { kind: "like" | "save" | "follow" | "dislike"; itemKey: string }) => await api.toggleInteraction(a),
    onMutate: async (a) => {
      /* Optimistic update (2026-11-29): the heart fills the instant
         the viewer taps. Without it the button looked dead until the
         POST plus state refetch round-tripped (seconds on a cold
         function) — the "clicking Like changes nothing" the owner
         reported. The paired like/dislike tap fires two mutations;
         each onMutate flips only its own kind, so they compose. */
      await qc.cancelQueries({ queryKey: ["state"] });
      const prev = qc.getQueryData<ViewerState>(["state"]);
      qc.setQueryData<ViewerState>(["state"], (old) => {
        if (!old) return old;
        const key = a.kind === "like" ? "likes" : a.kind === "save" ? "saves" : a.kind === "follow" ? "follows" : "dislikes";
        const list = old[key] ?? [];
        const next = list.includes(a.itemKey) ? list.filter((x) => x !== a.itemKey) : [...list, a.itemKey];
        return { ...old, [key]: next };
      });
      return { prev };
    },
    onError: (e, _a, ctx) => {
      if (ctx?.prev) qc.setQueryData(["state"], ctx.prev);
      setNotice(e instanceof Error ? e.message : "Something went wrong");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["state"] }),
  });
  /* Download the current video's file: the resolve is shared with the
     player's own query (same key), so this costs no extra fetch once
     the player has resolved. Prefers 720p, else the highest MP4. The
     file opens in a new tab — Vercel cannot force a download, so the
     browser's own player there is where the viewer saves it. */
  const downloadCurrent = async () => {
    if (!current?.embedUrl || dlBusy) return;
    setDlBusy(true);
    try {
      const emb = resolveEmbed(current.embedUrl);
      const fetchResolve = () => qc.fetchQuery({ queryKey: ["embedFile", current.id], queryFn: () => api.resolveEmbedFile({ embedUrl: emb ? emb.src : "" }), retry: 2 });
      let res = await fetchResolve();
      /* The player caches an empty resolve when its own attempt hit a
         transient failure (Preview cold start / blocked function IP):
         that empty result is fresh for 5 min, so a plain fetch would
         return it again. One forced re-resolve gives it a second shot. */
      if (!(res.streams ?? []).length && !res.fileUrl) {
        await qc.invalidateQueries({ queryKey: ["embedFile", current.id] });
        res = await fetchResolve();
      }
      const mp4s = (res.streams ?? []).filter((st) => !st.hls);
      const pick = mp4s.find((st) => st.label === "720p") ?? [...mp4s].sort((a, b) => streamHeight(b.label) - streamHeight(a.label))[0];
      const url = pick?.url ?? res.fileUrl;
      if (!url) { flash("No downloadable file for this video"); return; }
      const a = document.createElement("a");
      a.href = url; a.target = "_blank"; a.rel = "noopener";
      a.download = `${slugify(current.title)}-${pick?.label ?? "video"}.mp4`;
      document.body.appendChild(a); a.click(); a.remove();
    } catch { flash("Could not get the download link — try again"); }
    finally { setDlBusy(false); }
  };
  const record = useMutation({
    mutationFn: async (itemKey: string) => await api.recordHistory({ itemKey }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["state"] }),
  });
  const clearHist = useMutation({
    mutationFn: async () => await api.clearHistory(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["state"] }),
  });
  /* Real video comments (item 14): the thread for the open video,
     newest first. The fake seeded comments are gone — every comment
     shown here was written by a visitor and stored on the server. */
  const commentsQ = useQuery({
    queryKey: ["comments", current?.id ?? ""],
    queryFn: () => api.listComments({ videoId: current!.id }),
    enabled: !!current,
    staleTime: 30_000,
  });
  const commentCount = commentsQ.data?.comments.length ?? 0;
  const [commentName, setCommentName] = useState("");
  const [commentText, setCommentText] = useState("");
  const [commentError, setCommentError] = useState("");
  const submitComment = useMutation({
    mutationFn: async () => {
      if (!current) throw new Error("No video open.");
      if (!commentName.trim() || !commentText.trim()) throw new Error("Write your name and a comment first.");
      return api.submitComment({ videoId: current.id, name: commentName.trim(), text: commentText.trim() });
    },
    onSuccess: () => {
      setCommentText("");
      setCommentError("");
      setCommentFormOpen(false);
      setCommentsOpen(true);
      qc.invalidateQueries({ queryKey: ["comments", current?.id ?? ""] });
    },
    onError: (e) => setCommentError(e instanceof Error ? e.message : "Could not post the comment — try again."),
  });
  const saveAdmin = useMutation({
    mutationFn: async (st: AdminState) => await api.saveAdminState({ payload: JSON.stringify(st), token: adminTokenRef.current ?? "" }),
    onSuccess: (_d, st) => {
      /* Success is announced only here, after the server confirmed the
         write — never at the call site. */
      panelPayloadRef.current = JSON.stringify(st);
      setSaveError("");
      flash("Admin changes saved");
      /* Panel saves are rare: invalidate every view query so the
         public site re-reads the saved state (site + all views). */
      qc.invalidateQueries();
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : "Could not save admin changes";
      if (isAdminSessionError(msg)) { expireAdminSession(); return; }
      /* The failed edits must not linger as if saved: remounting the
         panel from the last server-confirmed state drops them. */
      setSaveError(msg);
      setAdminMountKey((k) => k + 1);
    },
  });
  const resetAdmin = useMutation({
    mutationFn: async () => await api.resetAdminState({ token: adminTokenRef.current ?? "" }),
    onSuccess: () => {
      /* Reset deletes the stored payload, so the next fetch is null. */
      panelPayloadRef.current = null;
      setSaveError("");
      qc.invalidateQueries();
      flash("All admin changes reset — defaults restored");
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : "Could not reset admin changes";
      if (isAdminSessionError(msg)) { expireAdminSession(); return; }
      setSaveError(msg);
      setAdminMountKey((k) => k + 1);
    },
  });

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(""), 2600); };

  const downloadTextFile = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  /* The app does NOT scroll the window: the SDK shell scrolls the
     [data-generated-space-root] container (position: fixed; overflow: auto).
     window.scrollTo alone therefore never moved the page — every scroll
     helper must target that container first. */
  const getScroller = (): HTMLElement | null =>
    document.querySelector<HTMLElement>("[data-generated-space-root]") ??
    (document.scrollingElement as HTMLElement | null);
  const readScroll = (): number => getScroller()?.scrollTop ?? window.scrollY;
  const scrollToY = (y: number, instant: boolean) => {
    const sc = getScroller();
    if (sc) {
      if (instant) { try { sc.scrollTo({ top: y, left: 0, behavior: "instant" as ScrollBehavior }); } catch { /* older browser */ } }
      sc.scrollTop = y;
    }
    window.scrollTo(0, y);
  };

  /* Instant jump to the very top: the real scroll container, the window, the
     document and the main page container all reset, with no smooth animation
     that could be interrupted. Forward navigation ALWAYS uses this; only
     browser Back restores scroll. */
  const scrollTopInstant = () => {
    scrollToY(0, true);
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const mainEl = document.getElementById("main");
    if (mainEl) mainEl.scrollTop = 0;
  };

  const nav = (path: string) => {
    /* An explicit click navigation always starts at the top — cancel any
       pending back-scroll restore so it cannot override this navigation. */
    wantRestore.current = false;
    scrollTopInstant();
    setNavLoading(true);
    window.clearTimeout(loadTimer.current);
    loadTimer.current = window.setTimeout(() => setNavLoading(false), 450);
    /* Clean-URL routing (2026-11-29): the address is a real path
       (/video/<id>), updated with pushState — the hash is never
       written, so a clean URL can no longer double into
       /video/<id>#/video/<id>. pushState fires no event, so the route
       is applied synchronously here. */
    const url = path.startsWith("/") ? path : `/${path}`;
    if (window.location.pathname + window.location.search !== url) window.history.pushState(null, "", url);
    applyRoute();
    /* The route change renders the new view a beat later — land on its top. */
    requestAnimationFrame(() => scrollTopInstant());
    window.setTimeout(() => scrollTopInstant(), 60);
  };
  const resetViews = () => { setNotFound(false); setRoutePending(false); setHistoryView(false); setAdminView(false); setFileView(null); setLegalView(null); setVideoId(null); };
  /* Pagination navigation: rewrite only the ?page= of the current URL
     (route untouched). Page 1 omits the param. The route is applied
     synchronously after pushState, which sets listPage. */
  const goPage = (p: number) => {
    const url = new URL(window.location.href);
    if (p > 1) url.searchParams.set("page", String(p));
    else url.searchParams.delete("page");
    const next = `${url.pathname}${url.search}`;
    if (next === window.location.pathname + window.location.search) return;
    window.history.pushState(null, "", next);
    applyRoute();
  };
  const openVideo = (v: Video) => {
    resetViews();
    setCurrent(v);
    currentIdRef.current = v.id;
    setVideoId(v.id);
    /* Embed videos start playing as soon as their page opens (the iframe
       or <video> element is the player), so opening one counts as a watch. */
    if (v.embedUrl) record.mutate(v.id);
    setPlaying(false);
    setProgress(0);
    setDescOpen(false);
    setCommentsOpen(false);
    nav(`/video/${v.id}`);
    scrollTopInstant();
  };
  const startPlayback = () => {
    if (!current) return;
    /* The pre-roll owns the first play: show the ad instead of
       starting the video; its Skip button starts playback for real. */
    if (artPrerollPending) { if (!artPrerollShown) setArtPrerollShown(true); return; }
    /* Resuming at the very end restarts from the beginning — with the
       progress left at 100 the ticker would end playback again within
       a frame, which reads as "the resume button does nothing". */
    if (!playing && progress >= 100) setProgress(0);
    if (!playing) record.mutate(current.id);
    setPlaying(!playing);
  };
  const skipArtPreroll = () => {
    if (!current) return;
    setArtPrerollDone(true);
    setArtPrerollShown(false);
    if (!playing && progress >= 100) setProgress(0);
    if (!playing) record.mutate(current.id);
    setPlaying(true);
  };
  /* A new video gets a fresh pre-roll. */
  const artPrerollAd = ads.preroll && ads.preroll.enabled && ads.preroll.mediaUrl.trim() && (ads.preroll.kind === "image" || ads.preroll.kind === "video") ? ads.preroll : null;
  const artPrerollPending = !!artPrerollAd && !artPrerollDone;
  useEffect(() => { setArtPrerollShown(false); setArtPrerollDone(false); }, [current?.id]);
  /* Relative seek for the catalog (fake) player: double-tap and
     keyboard J/L and arrows. */
  const seekArtBy = (sec: number) => {
    if (!current) return;
    setProgress((p) => Math.min(100, Math.max(0, p + (sec / current.durationSec) * 100)));
  };
  /* Double-tap left/right halves to seek ∓10s on the catalog player;
     a single tap still toggles play (held ~300ms so the second tap
     can win). The center button keeps its instant resume. */
  const artTap = useTapSeek(seekArtBy, startPlayback);
  const goTab = (t: Tab) => {
    setPlaying(false);
    resetViews();
    setTab(t);
    setCurrent(null);
    currentIdRef.current = null;
    setListing(null);
    listingRef.current = null;
    setDrawer(false);
    setQuery("");
    if (t === "home") setFeed("For you");
    nav(t === "home" ? "/" : t === "creators" ? "/models" : `/${t}`);
    scrollTopInstant();
  };
  const openListing = (l: Listing) => {
    setPlaying(false);
    resetViews();
    setListing(l);
    listingRef.current = l;
    setCurrent(null);
    setTab("home");
    setDrawer(false);
    if (l.kind === "search") setQuery(l.name);
    const feedRoutes: Record<string, string> = { Trending: "/most-popular", "Top rated": "/top-rated", New: "/latest-updates", Longest: "/longest", Recommended: "/recommended" };
    const route = l.kind === "feed" ? (feedRoutes[l.name] ?? "/") : l.kind === "category" ? `/categories/${slugify(l.name)}` : l.kind === "creator" ? `/models/${slugify(l.name)}` : l.kind === "channel" ? `/channels/${slugify(l.name)}` : l.kind === "search" ? `/search/${slugify(l.name)}` : `/tag/${slugify(l.name)}`;
    nav(route);
    scrollTopInstant();
  };
  const openHistory = () => { resetViews(); setHistoryView(true); setCurrent(null); currentIdRef.current = null; setListing(null); listingRef.current = null; setDrawer(false); nav("/history"); scrollTopInstant(); };
  const openLegal = (v: "terms" | "privacy" | "dmca" | "2257" | "about" | "contact") => { resetViews(); setLegalView(v); setCurrent(null); currentIdRef.current = null; setListing(null); listingRef.current = null; setTab("home"); setDrawer(false); nav(v === "terms" ? "/terms" : v === "privacy" ? "/privacy" : v === "dmca" ? "/dmca" : v === "2257" ? "/2257" : v === "about" ? "/about" : "/contact"); scrollTopInstant(); };

  /* The admin panel's only door: typing the admin code into the site's
     search box. The code lives only on the server — the client sends
     what was typed to verifyAdminCode and opens the panel only when
     the server confirms the match and issues a session token; every
     save/reset then presents that token and is re-checked server-side.
     There is no admin link anywhere on the public site, and the
     #/panel hash (handled in applyRoute below) merely restores a panel
     whose token this browser already holds — the route alone opens
     nothing and changes nothing. */
  /* The panel route is determined (not pending) once the token is
     verified — clear routePending here, or a /panel deep link would
     leave the route-loading state over the panel (routePending starts
     true for any non-home path) and hold the title/SEO effects. */
  const showAdmin = () => { setAdminView(true); setNotFound(false); setRoutePending(false); setHistoryView(false); setCurrent(null); currentIdRef.current = null; setListing(null); listingRef.current = null; setAdminMountKey((k) => k + 1); };
  const goAdmin = () => {
    showAdmin();
    /* Push the clean /panel URL without routing synchronously: the
       token state may not have synced to adminTokenRef yet, and a
       synchronous route check would see the old (empty) token and
       close the panel again. The panel state is already set above;
       the route is re-checked on the next navigation or reload. */
    if (window.location.pathname !== "/panel") window.history.pushState(null, "", "/panel");
    scrollTopInstant();
  };
  const tryAdminCode = async (raw: string): Promise<boolean> => {
    try {
      const r = await api.verifyAdminCode({ code: raw });
      if (r.admin && r.token) { setAdminToken(r.token); return true; }
    } catch { /* server unreachable — treat the text as a normal search */ }
    return false;
  };

  const titleCase = (s: string) => s.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  /* Clean-URL router (2026-11-29): the route is the real path
     (/video/<id>, /categories/<slug>, /most-popular …), read from
     location.pathname — the hash is never read or written any more,
     except for the one-time legacy redirect in the mount effect.
     Pagination lives in the query (?page=N) so a page is a real route:
     Back works, pages are shareable, and listPage can never be lost
     to a state reset — the router sets it on every navigation. */
  const applyRoute = () => {
    const raw = window.location.pathname.replace(/^\//, "");
    const pageM = window.location.search.match(/[?&]page=(\d+)/);
    const hashPage = pageM ? Math.max(1, parseInt(pageM[1] ?? "1", 10)) : 1;
    setListPage(hashPage);
    const [head = "", ...rest] = raw.split("/");
    const slug = decodeURIComponent(rest.join("/") || "");
    /* The header search box must not keep an old query after leaving
       the search results (it stayed filled on every other page). */
    if (head !== "search") setSearchDraft("");
    /* Search suggestions must never stick after a navigation: they stayed
       open on the results page (and on every page after it) because
       nothing closed them when the hash changed — only a suggestion tap
       or Escape did. Typing reopens them via onChange/onFocus. */
    setSuggOpen(false);
    const fromSlug = (s: string) => titleCase(s.replace(/-/g, " "));
    const clear = () => { setNotFound(false); setRoutePending(false); setHistoryView(false); setAdminView(false); setFileView(null); setLegalView(null); setCurrent(null); currentIdRef.current = null; setVideoId(null); setListing(null); listingRef.current = null; setTab("home"); };
    /* Taxonomy/video slugs are resolved by their view queries now, not
       from a global catalog: a direct load sets the listing from the
       slug (the fromSlug name shows briefly) and waits on listingQ,
       which returns the canonical name — or exists:false, which
       becomes the 404. When the page is already open (in-app
       navigation, or Back/Forward to it), the refs say so and nothing
       is cleared or waited on. Route heads that can never come from
       server data (membership, unknown heads) 404 at once. */
    const openTaxonomy = (kind: Listing["kind"], name: string) => {
      const cur = listingRef.current;
      if (cur && cur.kind === kind && slugify(cur.name) === slugify(name)) return;
      clear(); setListing({ kind, name }); listingRef.current = { kind, name }; setCurrent(null); currentIdRef.current = null; setTab("home"); setRoutePending(true);
    };
    /* The /panel route only restores a panel session this browser has
       already verified with the server (its token sits in
       sessionStorage). There is deliberately no /admin route and no
       link to the panel anywhere on the public site. */
    if (head === "panel") {
      const t = adminTokenRef.current;
      if (t && tokenExpired(t)) {
        setAdminToken(null);
        flash("Admin session expired — type the admin code in the search box to open the panel again");
        clear();
        return;
      }
      if (t) { showAdmin(); return; }
      clear();
      return;
    }
    if (head === "") { clear(); setListing(null); setCurrent(null); setTab("home"); setFeed("For you"); return; }
    /* No accounts on this site (owner's rule: everything plays free,
       no sign-in) — the old auth routes are plain 404s. */
    if (head === "login" || head === "signup") { clear(); setNotFound(true); setCurrent(null); setListing(null); return; }
    /* Premium/membership is gone (owner's rule: everything plays
       free) — the old route is a plain 404 like any unknown page. */
    if (head === "membership") { clear(); setNotFound(true); setCurrent(null); setListing(null); return; }
    if (head === "terms" || head === "privacy" || head === "dmca" || head === "2257" || head === "about" || head === "contact") { clear(); setLegalView(head); return; }
    if (head === "history") { clear(); setHistoryView(true); setCurrent(null); setListing(null); return; }
    if (head === "categories" && !slug) { clear(); setTab("categories"); setListing(null); setCurrent(null); return; }
    if (head === "categories" && slug) { openTaxonomy("category", fromSlug(slug)); return; }
    if (head === "models" && !slug) { clear(); setTab("creators"); setListing(null); setCurrent(null); return; }
    if (head === "models" && slug) { openTaxonomy("creator", fromSlug(slug)); return; }
    if (head === "channels" && !slug) { clear(); setTab("channels"); setListing(null); setCurrent(null); return; }
    if (head === "channels" && slug) { openTaxonomy("channel", fromSlug(slug)); return; }
    if (head === "tags" || head === "creators" || head === "profile") { clear(); setTab(head === "creators" ? "creators" : head); setListing(null); setCurrent(null); return; }
    if (head === "video") { if (!slug) { clear(); setNotFound(true); return; } if (currentIdRef.current === slug) return; clear(); setVideoId(slug); setRoutePending(true); return; }
    if (head === "most-popular" || head === "top-rated" || head === "latest-updates" || head === "longest" || head === "recommended") { clear(); const f = head === "most-popular" ? "Trending" : head === "top-rated" ? "Top rated" : head === "latest-updates" ? "New" : head === "recommended" ? "Recommended" : "Longest"; setFeed(f); setListing({ kind: "feed", name: f }); listingRef.current = { kind: "feed", name: f }; setCurrent(null); setTab("home"); return; }
    if (head === "search") { clear(); if (slug) { const q = fromSlug(slug); setListing({ kind: "search", name: q }); listingRef.current = { kind: "search", name: q }; setQuery(q); setCurrent(null); setTab("home"); } return; }
    if (head === "tag") { if (slug) openTaxonomy("tag", fromSlug(slug)); else clear(); return; }
    /* Generated SEO files, rendered as pages so the owner can open,
       copy or download them: /files/sitemap.xml and /files/robots.txt
       (NOT /sitemap.xml — that is the real file for crawlers). */
    if (head === "files" && (slug === "sitemap.xml" || slug === "robots.txt")) { clear(); setFileView(slug === "sitemap.xml" ? "sitemap" : "robots"); setCurrent(null); setListing(null); setTab("home"); return; }
    setNotFound(true);
  };

  /* Tags under the player: collapsed to a single line, with a See more
     toggle shown only when the tags actually overflow that line. */
  useEffect(() => { setTagsOpen(false); }, [current?.id]);
  useEffect(() => {
    if (tagsOpen) return;
    const measure = () => { const el = tagsRef.current; if (el) setTagsOverflow(el.scrollHeight > el.clientHeight + 4); };
    const raf = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", measure); };
  }, [current?.id, tagsOpen]);

  useEffect(() => {
    /* We manage scroll ourselves: forward navigation goes to the top,
       browser Back restores. The browser must not restore on its own. */
    try { window.history.scrollRestoration = "manual"; } catch { /* older browser */ }
    /* A stored admin token whose exp already passed is dead — drop it
       (sessionStorage + state) so /panel cannot restore a session
       the server would refuse. */
    if (adminTokenRef.current && tokenExpired(adminTokenRef.current)) setAdminToken(null);
    /* Legacy hash URLs (#/video/<id>, #/most-popular …) from before
       the clean-URL migration: replace the address with the clean
       path (no extra history entry) and route from it. The hash is
       never written again, so a clean URL can no longer double into
       /video/<id>#/video/<id>. A ?page= inside the old hash is
       carried over to the clean query. Only a hash that names a real
       route is redirected — any other fragment (an in-page anchor)
       is left alone. */
    const legacy = window.location.hash.replace(/^#\/?/, "");
    if (legacy && /^(video|categories|models|channels|tags?|creators|profile|history|most-popular|top-rated|latest-updates|longest|recommended|search|terms|privacy|dmca|2257|about|contact|panel|login|signup|membership|files|sitemap\.xml|robots\.txt)(\/|$|\?)/.test(legacy)) {
      const [lp, lq] = legacy.split("?");
      window.history.replaceState(null, "", `/${lp}${lq ? `?${lq}` : window.location.search}`);
    }
    applyRoute();
    /* If the shell kept the admin fragment on the outer page's address
       instead of this page's own hash, a same-origin parent still lets
       us read it — send it to the server for verification like any
       typed code, and open the panel only on a confirmed match. A
       cross-origin parent throws on access; that case is covered by
       typing the code into the site's search box instead. */
    try {
      if (window.parent !== window && window.parent.location.hash) {
        const frag = window.parent.location.hash;
        void tryAdminCode(frag).then((ok) => { if (ok) goAdmin(); });
      }
    } catch { /* cross-origin parent — nothing to read */ }
    scrollTopInstant();
    /* Back/Forward only: pushState (nav) fires no event, so every
       popstate here is a real browser Back/Forward — route from the
       URL and let the viewKey effect restore the saved scroll
       position (wantRestore), never force the top. */
    const onPop = () => { wantRestore.current = true; applyRoute(); };
    window.addEventListener("popstate", onPop);
    return () => { window.removeEventListener("popstate", onPop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* No re-resolve effect any more: a deep link sets routePending in
     applyRoute, and the view query's own effect (videoQ/listingQ
     above) clears it, sets the canonical name, or turns it into a
     real 404 when the data arrives or errors. routePending can never
     hang on a query that already settled. */

  useEffect(() => {
    if (!playing || !current) return;
    const t = setInterval(() => {
      setProgress((p) => {
        const next = p + (speed * 100) / current.durationSec / 4;
        if (next >= 100) { setPlaying(false); return 100; }
        return next;
      });
    }, 250);
    return () => clearInterval(t);
  }, [playing, current, speed]);

  /* Esc leaves theater mode on the catalog player (fullscreen's own
     Esc is handled by usePlayerFullscreen). */
  useEffect(() => {
    if (!artTheater) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !artFs.expanded) setArtTheater(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [artTheater, artFs.expanded]);
  /* Same 100vw overflow lock as the native player while the art
     player's theater mode is on (see above). */
  useEffect(() => {
    if (!artTheater) return;
    const de = document.documentElement;
    const b = document.body;
    const prevDe = de.style.overflowX;
    const prevB = b.style.overflowX;
    de.style.overflowX = "hidden";
    b.style.overflowX = "hidden";
    return () => { de.style.overflowX = prevDe; b.style.overflowX = prevB; };
  }, [artTheater]);
  /* Keyboard shortcuts for the catalog (art) player — same set as the
     native player. The embed player registers its own; only one player
     is ever mounted, so they never double-fire. The listener is
     registered once: everything it reads goes through refs, so it
     never re-binds when play state, progress or theater mode change. */
  const artKeyCurrentRef = useRef(current);
  artKeyCurrentRef.current = current;
  const artKeySpeedMenuRef = useRef(speedMenuOpen);
  artKeySpeedMenuRef.current = speedMenuOpen;
  const artKeyTheaterRef = useRef(artTheater);
  artKeyTheaterRef.current = artTheater;
  const artKeyFsRef = useRef(artFs);
  artKeyFsRef.current = artFs;
  const startPlaybackRef = useRef(startPlayback);
  startPlaybackRef.current = startPlayback;
  const seekArtByRef = useRef(seekArtBy);
  seekArtByRef.current = seekArtBy;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const cur = artKeyCurrentRef.current;
      if (!cur || cur.embedUrl) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (shortcutTargetBlocked(e)) return;
      const k = e.key;
      if (k === "Escape") {
        if (artKeySpeedMenuRef.current) { setSpeedMenuOpen(false); return; }
        if (artKeyTheaterRef.current) { setArtTheater(false); return; }
        return;
      }
      if (k === " " || k === "k" || k === "K") {
        if (k === " " && (e.target as HTMLElement | null)?.tagName === "BUTTON") return;
        e.preventDefault();
        startPlaybackRef.current();
      } else if (k === "ArrowLeft") { e.preventDefault(); seekArtByRef.current(-5); }
      else if (k === "ArrowRight") { e.preventDefault(); seekArtByRef.current(5); }
      else if (k === "j" || k === "J") seekArtByRef.current(-10);
      else if (k === "l" || k === "L") seekArtByRef.current(10);
      else if (k === "ArrowUp") { e.preventDefault(); setVolume((vol) => Math.min(100, vol + 10)); setMuted(false); }
      else if (k === "ArrowDown") { e.preventDefault(); setVolume((vol) => Math.max(0, vol - 10)); setMuted(false); }
      else if (k === "f" || k === "F") artKeyFsRef.current.toggle();
      else if (k === "m" || k === "M") setMuted((m) => !m);
      else if (/^[0-9]$/.test(k)) setProgress(Number(k) * 10);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* Typing in the header search creates a real history entry (hash push) + loading bar + title change. */
  useEffect(() => {
    window.clearTimeout(searchTimer.current);
    const q = query.trim();
    if (!q) return;
    /* The admin code typed into search opens the panel instead of a
       search — the owner's way in when the shell's address bar cannot
       set this page's hash. The check runs on the server (the code is
       not in this bundle): once typing settles, the text goes to
       verifyAdminCode, and only a server-confirmed match opens the
       panel; the text is cleared at once so it never lingers in the
       box or becomes a search history entry. A non-match falls through
       to the normal search. Only a plausible code is ever checked
       (one token, 6+ chars), so half-typed text never burns the
       server's per-minute code-attempt budget; retyping the same text
       while already on its search page still re-checks it; and a
       confirmed match opens the panel whenever the box still holds
       that same text, even if more typing happened meanwhile. */
    const plausible = q.length >= 6 && !/\s/.test(q);
    const alreadyThere = listing?.kind === "search" && listing.name.toLowerCase() === q.toLowerCase();
    searchTimer.current = window.setTimeout(() => {
      /* The search navigates at once; the admin-code check runs in
         parallel and only a confirmed match diverts to the panel. */
      if (!alreadyThere) { setSuggOpen(false); openListing({ kind: "search", name: q }); }
      if (plausible) void tryAdminCode(q).then((ok) => { if (ok && queryRef.current.trim() === q) { setQuery(""); setSearchDraft(""); goAdmin(); } });
    }, 650);
    return () => { window.clearTimeout(searchTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  /* ---- Rows, all from the per-view queries above (the server ports
     the old client-side scoring/diversification exactly, so the picks
     are the same — the client only converts CardVideo rows). ---- */
  const trending = useMemo(() => (homeQ.data?.trending ?? []).map(toVideo), [homeQ.data]);
  const latestHome = useMemo(() => (homeQ.data?.latest ?? []).map(toVideo), [homeQ.data]);
  const latestTotal = homeQ.data?.latestTotal ?? 0;
  const chipNames = homeQ.data?.chipNames ?? ["All"];
  const topRated = useMemo(() => (homeQ.data?.topRated ?? []).map(toVideo), [homeQ.data]);
  const homeModels = homeQ.data?.models ?? [];
  const homeChannels = homeQ.data?.channels ?? [];
  const upNext = useMemo(() => (videoQ.data?.upNext ?? []).map(toVideo), [videoQ.data]);
  const moreLikeThis = useMemo(() => (videoQ.data?.moreLikeThis ?? []).map(toVideo), [videoQ.data]);
  const tagTitleMatches = useMemo(() => (videoQ.data?.tagTitleMatches ?? []).map(toVideo), [videoQ.data]);
  const suggested = useMemo(() => (videoQ.data?.suggested ?? []).map(toVideo), [videoQ.data]);
  const becauseVideoList = useMemo(() => (videoQ.data?.because ?? []).map(toVideo), [videoQ.data]);
  /* The video page's "Trending now" row comes from videoQ too; the
     section hides when the server does not send it. */
  const videoTrending = useMemo(() => (videoQ.data?.trending ?? []).map(toVideo), [videoQ.data]);
  /* "Because you watch" follows the last watched video's category —
     unless that video has no real category (imports land in
     "Uncategorized"), where its first tag names the section instead,
     so the heading never reads "Because you watch Uncategorized".
     The home section's category comes from personalQ instead. */
  const histVid = history[0] ? libraryById.get(history[0]) : undefined;
  const becauseCat = histVid ? (histVid.category !== "Uncategorized" ? histVid.category : (histVid.tags[0] ? titleCase(histVid.tags[0]) : "Travel")) : "Travel";
  const becauseCatHome = personalQ.data?.becauseCat ?? becauseCat;
  const becauseList = useMemo(() => (personalQ.data?.because ?? []).map(toVideo), [personalQ.data]);
  const becauseTag = current?.tags[0] ?? becauseCat;

  /* Smart search: live suggestions under the header box while typing —
     from suggestQ (debounced); same shape as before, so the dropdown
     below is unchanged. */
  const suggestions = {
    videos: (suggestQ.data?.videos ?? []).map(toVideo),
    models: suggestQ.data?.models ?? [],
    tags: suggestQ.data?.tags ?? [],
  };
  const suggCount = suggestions.videos.length + suggestions.models.length + suggestions.tags.length;

  /* "Recommended for you" comes from personalQ (scored server-side
     from this viewer's own signals); the section hides when it is
     empty, as before. */
  const recommendedList = useMemo(() => (personalQ.data?.recommended ?? []).map(toVideo), [personalQ.data]);

  /* The listing view reads listingQ.data (videos/total/totalPages/
     related/creatorInfo/fallback) — the sort, filters, period and
     hide-watched are query params, applied server-side. The count
     below is the server's filtered total, as the old list length was. */
  const listingCount = (total: number): string => `${total} video${total === 1 ? "" : "s"}`;
  const listingHeading = (l: Listing): string => {
    if (l.kind === "feed") return l.name === "Trending" ? "Top Trending Videos" : l.name === "Top rated" ? "Top Rated Collection" : l.name === "New" ? "Just Added Videos" : l.name === "Recommended" ? "Recommended Videos" : "Longest Videos";
    if (l.kind === "tag") return `Videos tagged “${l.name}”`;
    if (l.kind === "search") return `${l.name} Videos`;
    if (l.kind === "creator" || l.kind === "channel") return l.name;
    return `${l.name} Videos`;
  };
  const listingSegment = (l: Listing): string => l.kind === "search" ? "Search" : l.kind === "tag" ? "Tags" : l.kind === "category" ? "Categories" : l.kind === "creator" ? "Models" : l.kind === "channel" ? "Channels" : "Browse";
  const listingBack = (l: Listing) => { if (l.kind === "search" || l.kind === "tag") goTab("tags"); else if (l.kind === "creator") goTab("creators"); else if (l.kind === "category") goTab("categories"); else if (l.kind === "channel") goTab("channels"); else goTab("home"); };
  const sortOptionsFor = (l: Listing): string[] => {
    if (l.kind === "feed" && l.name !== "Longest") return ["Newest", "Top rated", "Popular"];
    if (l.kind === "search") return ["Most relevant", "Newest", "Trending", "Top rated", "Longest"];
    return ["Newest", "Popular", "Trending", "Top rated", "Longest"];
  };
  const defaultSortFor = (l: Listing): string => {
    if (l.kind === "search") return "Most relevant";
    if (l.kind === "feed") return l.name === "Trending" ? "Popular" : l.name === "Top rated" ? "Top rated" : l.name === "Longest" ? "Longest" : "Newest";
    return "Newest";
  };

  useEffect(() => {
    if (listing) setSortBy(defaultSortFor(listing));
    setHideWatched(false); setFiltersOpen(false); setDraftFilters(NO_FILTERS); setAppliedFilters(NO_FILTERS);
    if (listing?.kind === "search") setSearchDraft(listing.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.kind, listing?.name]);

  const viewKey = adminView ? "admin" : legalView ? `legal:${legalView}` : notFound ? "404" : historyView ? "history" : current ? `video:${current.id}` : listing ? `list:${listing.kind}:${listing.name}:${listPage}` : `tab:${tab}`;
  /* Scroll lock while the menu drawer is open: without it, scrolling
     inside the drawer first scrolled the page behind it. */
  useEffect(() => {
    if (!drawer) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [drawer]);
  useEffect(() => {
    const onScroll = () => scrollMem.current.set(viewKey, readScroll());
    const sc = getScroller();
    if (sc) sc.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { if (sc) sc.removeEventListener("scroll", onScroll); window.removeEventListener("scroll", onScroll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey]);
  useEffect(() => {
    if (wantRestore.current) {
      /* Browser Back only: return to where the previous list was scrolled. */
      wantRestore.current = false;
      const y = scrollMem.current.get(viewKey);
      if (y) { requestAnimationFrame(() => scrollToY(y, false)); return; }
    }
    /* Every forward view change — tab, listing, video, page number — opens
       at the very top, instantly. */
    scrollTopInstant();
    const r = requestAnimationFrame(() => scrollTopInstant());
    return () => cancelAnimationFrame(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey]);

  useEffect(() => {
    /* While a deep-linked route is still loading, leave the title
       alone: the server already set the correct title for this URL,
       and overwriting it with "Loading…" lets a crawler snapshot the
       wrong title. The effect re-runs when routePending clears. */
    if (routePending) return;
    const brand = texts.siteName || "DESI PORN";
    document.title =
      adminView ? `Admin Panel | ${brand}` :
      legalView ? `${legalView === "terms" ? "Terms of Use" : legalView === "privacy" ? "Privacy Policy" : legalView === "dmca" ? "DMCA — Copyright Takedown" : legalView === "about" ? "About" : legalView === "contact" ? "Contact" : "2257 Records"} — ${brand}` :
      notFound ? `Page not found — ${brand}` :
      historyView ? `History | ${brand}` :
      current ? (explicitSeoTitle(current) || current.genTitle || `${current.title} | ${brand}`) :
      listing ? (listing.kind === "feed"
        ? `${listing.name === "Trending" ? "Top Trending Videos" : listing.name === "Top rated" ? "Top Rated Collection" : listing.name === "New" ? "Just Added Videos" : listing.name === "Recommended" ? "Recommended Videos" : "Longest Videos"} | ${brand}`
        : listing.kind === "tag" ? `Tag: ${listing.name} — Videos | ${brand}`
        : listing.kind === "search" ? `Search: ${listing.name} | ${brand}`
        : listing.kind === "creator" ? `${listing.name} Videos — Model | ${brand}`
        : listing.kind === "channel" ? `${listing.name} — Channel | ${brand}`
        : `${listing.name} Videos — Category | ${brand}`) :
      fileView === "sitemap" ? `Sitemap | ${brand}` :
      fileView === "robots" ? `robots.txt | ${brand}` :
      tab === "home" ? (seo.siteTitle || `${brand} | Stream Free Videos in HD`) :
      tab === "categories" ? `Explore Video Categories | ${brand}` :
      tab === "tags" ? `Browse Tags A–Z | ${brand}` :
      tab === "creators" ? `Models with the Most Videos | ${brand}` :
      tab === "channels" ? `Top Rated Channels | ${brand}` :
      `Your Library | ${brand}`;
  }, [current, listing, tab, notFound, routePending, historyView, adminView, fileView, legalView, texts.siteName, seo.siteTitle]);

  /* Dynamic SEO: every view gets its own meta description, Open Graph
     and Twitter cards, canonical URL, robots directive and JSON-LD
     structured data, all derived from that view's own data. A video's
     own SEO fields (set in the admin panel) win on its page; listing
     pages describe themselves from their name and live video count;
     the admin SEO settings remain the site-wide fallback. Private
     views (admin, auth, history, profile, search results, 404 and the
     generated SEO files) are noindexed and carry no canonical. */
  useEffect(() => {
    /* While a deep-linked route is still loading, do not touch any
       SEO meta: the server already rendered the correct robots /
       canonical / OG / JSON-LD for this URL. Overwriting robots to
       noindex (and removing the canonical) while pending is what got
       real video pages excluded from Google's index — a crawler can
       snapshot the page in that window. The effect re-runs when
       routePending clears (it is in the dep array). */
    if (routePending) return;
    const brand = texts.siteName || "DESI PORN";
    const setMeta = (attr: string, key: string, content: string | null) => {
      let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (content == null || content === "") { if (el) el.remove(); return; }
      if (!el) { el = document.createElement("meta"); el.setAttribute(attr, key); document.head.appendChild(el); }
      el.setAttribute("content", content);
    };
    const feedRoutes: Record<string, string> = { Trending: "/most-popular", "Top rated": "/top-rated", New: "/latest-updates", Longest: "/longest", Recommended: "/recommended" };
    const route =
      legalView ? (legalView === "terms" ? "/terms" : legalView === "privacy" ? "/privacy" : legalView === "dmca" ? "/dmca" : legalView === "about" ? "/about" : legalView === "contact" ? "/contact" : "/2257") :
      adminView ? "/panel" :
      historyView ? "/history" :
      fileView ? (fileView === "sitemap" ? "/files/sitemap.xml" : "/files/robots.txt") :
      current ? `/video/${current.id}` :
      listing ? (listing.kind === "feed" ? (feedRoutes[listing.name] ?? "/") : listing.kind === "category" ? `/categories/${slugify(listing.name)}` : listing.kind === "creator" ? `/models/${slugify(listing.name)}` : listing.kind === "channel" ? `/channels/${slugify(listing.name)}` : listing.kind === "search" ? `/search/${slugify(listing.name)}` : `/tag/${slugify(listing.name)}`) :
      tab === "home" ? "/" : tab === "creators" ? "/models" : `/${tab}`;
    const origin = window.location.origin && window.location.origin !== "null" ? window.location.origin : "";
    /* Canonical/OG/JSON-LD base is the origin ONLY: the pathname already
       holds the route on a direct path-URL load (/video/<id>), and
       joining it again doubled every canonical (.../video/<id>/video/<id>).
       publicUrl() appends the route itself. */
    const base = origin;
    /* Canonical/OG/JSON-LD URLs use the same fragment-free path form
       as the sitemap: a "#" URL is stripped by crawlers and would
       point every page's canonical at the home page. */
    const pageUrl = publicUrl(base, route);
    const noindex = adminView || historyView || notFound || !!fileView || tab === "profile" || listing?.kind === "search";

    let desc = seo.metaDescription;
    if (current) {
      desc = explicitSeoDescription(current) || current.genDescription || cleanDesc(current.description) ||
        `${current.title} — watch in HD on ${brand}. ${current.category} video${current.creator ? ` featuring ${current.creator}` : ""}${current.tags.length ? `. Tags: ${current.tags.slice(0, 6).join(", ")}` : ""}.`;
    } else if (listing) {
      const n = listingQ.data?.total ?? 0;
      desc =
        listing.kind === "category" ? `${listing.name} videos — watch ${n} free ${listing.name} videos in HD on ${brand}, updated daily.` :
        listing.kind === "creator" ? `${listing.name} videos — watch ${n} videos featuring model ${listing.name} in HD on ${brand}.` :
        listing.kind === "channel" ? `${listing.name} channel — watch ${n} videos from ${listing.name} in HD on ${brand}.` :
        listing.kind === "tag" ? `Videos tagged "${listing.name}" — ${n} free videos in HD on ${brand}.` :
        listing.kind === "search" ? `Search results for "${listing.name}" on ${brand}.` :
        `${listing.name} videos — watch free videos in HD on ${brand}, updated daily.`;
    } else if (!notFound && !adminView && !historyView) {
      const catTotal = siteQ.data?.categories.length ?? 0;
      const tagTotal = siteQ.data?.tagCount;
      const modelTotal = siteQ.data?.modelCount;
      const channelTotal = siteQ.data?.channelCount;
      if (tab === "categories") desc = `Browse all video categories on ${brand} — ${catTotal} categories of free HD videos.`;
      else if (tab === "tags") desc = tagTotal ? `Browse videos by tag on ${brand} — ${tagTotal} tags from A to Z.` : `Browse videos by tag on ${brand}.`;
      else if (tab === "creators") desc = modelTotal ? `Models on ${brand} — ${modelTotal} models with free HD videos.` : `Models on ${brand} — models with free HD videos.`;
      else if (tab === "channels") desc = channelTotal ? `Channels on ${brand} — ${channelTotal} channels of free HD videos.` : `Channels on ${brand} — channels of free HD videos.`;
      else if (tab === "profile") desc = `Your library on ${brand} — your liked, saved and followed videos.`;
    }

    /* Meta descriptions are capped at ~160 chars (Google truncates longer
       ones); the full text still feeds the JSON-LD description below. */
    const metaDesc = desc.length > 160 ? `${desc.slice(0, 157).trimEnd()}…` : desc;
    const ogTitle = current ? (explicitSeoTitle(current) || current.genTitle || current.title) : (seo.ogTitle || document.title);
    const ogDesc = current ? desc : (seo.ogDescription || desc);
    /* A video-file thumbnail (preview.mp4) is not a share image —
       social crawlers reject it — so it is left out of og:image and
       the JSON-LD thumbnail list rather than pointing them at a movie. */
    /* No video image: fall back to the branded share image, so the
       static og:image in index.html survives this effect's rewrite. */
    const ogImage = current?.thumbnailUrl && !isVideoFileUrl(current.thumbnailUrl) ? current.thumbnailUrl : publicUrl(base, "/og-image.png");
    setMeta("name", "description", metaDesc);
    /* Per-video keywords (from the video's tags); every other view
       keeps the admin site-wide keywords. */
    setMeta("name", "keywords", current ? (current.genKeywords || seo.metaKeywords) : seo.metaKeywords);
    setMeta("name", "robots", noindex ? "noindex, nofollow" : "index, follow, max-image-preview:large");
    setMeta("property", "og:type", current ? "video.other" : "website");
    setMeta("property", "og:site_name", brand);
    setMeta("property", "og:title", ogTitle);
    setMeta("property", "og:description", ogDesc);
    setMeta("property", "og:url", noindex ? null : pageUrl);
    setMeta("property", "og:image", ogImage);
    setMeta("name", "twitter:card", ogImage ? "summary_large_image" : "summary");
    setMeta("name", "twitter:title", ogTitle);
    setMeta("name", "twitter:description", ogDesc);
    setMeta("name", "twitter:image", ogImage);

    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (noindex) { if (link) link.remove(); }
    else {
      if (!link) { link = document.createElement("link"); link.setAttribute("rel", "canonical"); document.head.appendChild(link); }
      link.setAttribute("href", pageUrl);
    }

    /* JSON-LD structured data for this view. */
    type JsonLd = Record<string, unknown>;
    const graph: JsonLd[] = [];
    if (current) {
      const dur = isoDuration(current.durationSec);
      /* contentUrl goes in only for a stable direct media file (an
         admin-pasted .mp4/.webm link): an imported embed's resolved
         file is a signed, expiring URL, so it never belongs in
         structured data — the embedUrl below is the stable reference
         there, and the video sitemap carries player_loc instead. */
      const embSrc = current.embedUrl ? resolveEmbed(current.embedUrl) : null;
      graph.push({
        "@type": "VideoObject",
        /* Same generated title/description the server serves (the
           JSON-LD name is the page title, not the raw video title). */
        name: explicitSeoTitle(current) || current.genTitle || current.title,
        description: desc,
        url: pageUrl,
        inLanguage: "en",
        isFamilyFriendly: false,
        genre: current.category,
        ...(ogImage ? { thumbnailUrl: [ogImage] } : {}),
        ...(current.hasDate ? { uploadDate: isoDateTimeFromDays(current.days) } : {}),
        ...(dur ? { duration: dur } : {}),
        ...(embSrc ? { embedUrl: embSrc.src } : {}),
        ...(embSrc && embSrc.kind === "file" ? { contentUrl: embSrc.src } : {}),
        ...(current.hasViews ? { interactionStatistic: { "@type": "InteractionCounter", interactionType: { "@type": "WatchAction" }, userInteractionCount: current.views } } : {}),
        ...(current.creator ? { actor: { "@type": "Person", name: current.creator } } : {}),
      });
      graph.push({
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: publicUrl(base, "/") },
          { "@type": "ListItem", position: 2, name: current.category, item: publicUrl(base, `/categories/${slugify(current.category)}`) },
          { "@type": "ListItem", position: 3, name: current.title, item: pageUrl },
        ],
      });
    } else if (listing && listing.kind !== "search") {
      const all = (listingQ.data?.videos ?? []).map(toVideo);
      graph.push({
        "@type": "ItemList",
        name: document.title,
        numberOfItems: listingQ.data?.total ?? 0,
        itemListElement: all.slice(0, 20).map((v, i) => ({ "@type": "ListItem", position: i + 1, name: v.title, url: publicUrl(base, `/video/${v.id}`) })),
      });
      graph.push({
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: publicUrl(base, "/") },
          { "@type": "ListItem", position: 2, name: listing.name, item: pageUrl },
        ],
      });
    } else if (!notFound && !adminView && !historyView && !fileView && tab === "home") {
      graph.push({
        "@type": "WebSite",
        name: brand,
        url: publicUrl(base, "/"),
        potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: publicUrl(base, "/search/{search_term_string}") }, "query-input": "required name=search_term_string" },
      });
      graph.push({ "@type": "Organization", name: brand, url: publicUrl(base, "/") });
    }
    let script = document.head.querySelector<HTMLScriptElement>("#pv-jsonld");
    if (graph.length) {
      if (!script) { script = document.createElement("script"); script.id = "pv-jsonld"; script.type = "application/ld+json"; document.head.appendChild(script); }
      script.textContent = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
    } else if (script) {
      script.remove();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, listing, tab, notFound, routePending, historyView, adminView, fileView, legalView, seo, texts.siteName, listingQ.data, siteQ.data]);

  /* Bottom-nav highlight: only a tab that actually matches the open
     page lights up. Search, legal pages (Terms/Privacy/DMCA/2257),
     404s and the admin panel match no tab, so nothing highlights
     there. Before this, Search lit up Tags and Privacy lit up Home,
     because the fallback was the home tab. (Models is the Creators
     tab, so it still lights up Creators — that one was correct.) */
  const navActive: Tab | null = current ? "home" : listing ? (listing.kind === "tag" ? "tags" : listing.kind === "search" ? null : listing.kind === "creator" ? "creators" : listing.kind === "category" || listing.kind === "channel" ? "categories" : "home") : legalView || notFound || adminView ? null : historyView ? "profile" : tab === "channels" ? "categories" : tab;

  useEffect(() => {
    if (!current || !autoplay || progress < 100) return;
    const next = upNext[0];
    if (!next) return;
    const t = setTimeout(() => openVideo(next), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, autoplay, current]);

  /* Tabs read their own queries; the letter/search/page state stays
     client-side (same UX) but the filtering and paging happen
     server-side. The server only returns entries that have videos. */
  const shownTags = tagsQ.data?.tags ?? [];
  const shownModels = modelsQ.data?.models ?? [];
  const modelsTotal = modelsQ.data?.total ?? 0;
  const totalModelPages = modelsQ.data?.totalPages ?? 1;
  /* Clamp the page like listings do: if the catalog shrank (admin
     deletes) the stored page can point past the end and would render
     an empty Models page. */
  const safeModelPage = Math.min(modelPage, totalModelPages);
  const modelSlice = shownModels;
  const channelsTotal = channelsQ.data?.total ?? 0;
  const totalChannelPages = channelsQ.data?.totalPages ?? 1;
  const safeChannelPage = Math.min(channelPage, totalChannelPages);
  const channelSlice = channelsQ.data?.channels ?? [];
  const categories = categoriesQ.data?.categories ?? [];

  const fmtTime = (sec: number) => fmtDur(Math.floor(sec));
  const chooseCookie = (v: string) => { setCookieChoice(v); try { window.localStorage.setItem("pv-cookie", v); } catch { /* storage unavailable */ } };

  const bottomTabs: { key: Tab; label: string; icon: string }[] = [
    { key: "home", label: "Home", icon: "home" },
    { key: "categories", label: "Categories", icon: "grid" },
    { key: "tags", label: "Tags", icon: "hash" },
    { key: "creators", label: "Creators", icon: "users" },
    { key: "profile", label: "Profile", icon: "user" },
  ];

  const drawerCats = siteCategories.slice(0, 24);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <GradientDefs />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[90] focus:rounded-full focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:font-bold focus:text-white">Skip to content</a>
      {navLoading && <div className="loadbar fixed inset-x-0 top-0 z-[80] h-[3px] bg-[var(--accent)]" aria-hidden="true" />}

      {/* ===== ADMIN PANEL (standalone; opens only after the server verifies the admin code) =====
          The panel mounts only once the saved admin state has actually
          loaded: mounting it on the built-in defaults and letting a
          save land before getAdminState returned would overwrite the
          owner's real saved state (their whole imported catalog) with
          those defaults. Until the query settles, a plain loading /
          error screen stands in. */}
      {adminView && !adminFullQ.isSuccess ? (
        <div className="mx-auto max-w-xl px-4 pb-24 pt-16 text-center">
          <h1 className="font-display text-xl font-black text-white">Admin Panel</h1>
          {adminFullQ.isError ? (
            <>
              <p className="mt-2 text-sm text-[var(--dim)]">The saved site data could not be loaded, so the panel stays closed — opening it now could overwrite your videos and settings.</p>
              <button type="button" onClick={() => { void adminFullQ.refetch(); }} className="mt-5 rounded-full bg-[var(--accent)] px-7 py-3 font-display text-sm font-black text-white transition active:scale-95">Try again</button>
            </>
          ) : (
            <p className="mt-2 text-sm text-[var(--dim)]">Loading your site data…</p>
          )}
        </div>
      ) : adminView ? (
        <Suspense fallback={<div className="mx-auto max-w-xl px-4 pb-24 pt-16 text-center"><h1 className="font-display text-xl font-black text-white">Admin Panel</h1><p className="mt-2 text-sm text-[var(--dim)]">Loading your site data…</p></div>}>
        <AdminPanel
          key={adminMountKey}
          initial={adminState}
          onSave={(st) => { if (saveAdmin.isPending || resetAdmin.isPending) return; saveAdmin.mutate(st); }}
          onReset={() => { if (saveAdmin.isPending || resetAdmin.isPending) return; resetAdmin.mutate(); }}
          onExit={() => goTab("home")}
          onOpenVideo={openVideo}
          onOpenFile={(k) => nav(k === "sitemap" ? "/files/sitemap.xml" : "/files/robots.txt")}
          flash={flash}
          theme={theme}
          onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
          saveDisabled={saveAdmin.isPending || resetAdmin.isPending || staleBanner}
          saveError={saveError}
          onDismissSaveError={() => setSaveError("")}
          adminToken={adminTokenRef.current ?? ""}
          staleBanner={staleBanner}
          onReloadPanel={reloadPanel}
          onKeepEdits={keepPanelEdits}
          onDirtyChange={handlePanelDirty}
          otherTabOpen={otherTabOpen}
        />
        </Suspense>
      ) : (
      <>
      {/* ===== Header ===== */}
      {/* CLS: reserve the header's height up front so the page below
          does not jump while the webfont swaps in. Measured from the
          three fixed rows (nav row ~54px + search row ~56px + partner
          strip ~40px); a floor only — the header still grows if its
          content ever needs more room. */}
      <header className={`sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 pt-safe backdrop-blur transition-transform duration-300 ${chromeHidden ? "-translate-y-full" : ""} ${searchOpen ? "min-h-[150px]" : "min-h-[92px] md:min-h-[150px]"}`}>
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
          <button type="button" aria-label="Open menu" onClick={() => setDrawer(true)} className="p-1.5 text-white transition active:scale-90"><Icon n="menu" size={28} tone="accent" /></button>
          <a  href={routeForTab("home")} aria-label="DESI PORN home"  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="flex shrink-0 items-center transition active:scale-[0.97]">
            <LogoText text={texts.logoText ?? "DESI PORN"} />
          </a>
          <nav className="ml-3 hidden items-center gap-4 text-sm font-semibold text-zinc-200 xl:flex" aria-label="Sections">
            <a  href={routeForListing({ kind: "feed", name: "New" })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "feed", name: "New" }); }} className="py-1 hover:text-white">Videos</a>
            <a  href={routeForTab("categories")}  onClick={(e) => { e.preventDefault(); goTab("categories"); }} className="py-1 hover:text-white">Categories</a>
            <a  href={routeForTab("creators")}  onClick={(e) => { e.preventDefault(); goTab("creators"); }} className="py-1 hover:text-white">Models</a>
            <a  href={routeForTab("channels")}  onClick={(e) => { e.preventDefault(); goTab("channels"); }} className="py-1 hover:text-white">Channels</a>
            <a href="/history" onClick={(e) => { e.preventDefault(); openHistory(); }} className="py-1 hover:text-white">History</a>
          </nav>
          <div className="ml-auto flex items-center gap-1 md:gap-3">
            <button type="button" aria-label={searchOpen ? "Close search" : "Search"} aria-expanded={searchOpen} onClick={() => { if (searchOpen) { setQuery(""); setSuggOpen(false); } setSearchOpen(!searchOpen); }} className="p-1.5 text-white transition active:scale-90 md:hidden"><Icon n="search" size={21} tone="accent" /></button>
            <button type="button" aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} aria-pressed={theme === "light"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")} className="p-1.5 text-white transition active:scale-90"><Icon n={theme === "dark" ? "sun" : "moon"} size={21} tone="accent" /></button>
            <a href="/history" aria-label="Watch history" onClick={(e) => { e.preventDefault(); openHistory(); }} className="p-1.5 text-white transition active:scale-90"><Icon n="history" tone="accent" /></a>
            <a  href={routeForTab("profile")} aria-label="Your profile"  onClick={(e) => { e.preventDefault(); goTab("profile"); }} className="p-1.5 text-white transition active:scale-90"><Icon n="user" tone="accent" /></a>
          </div>
        </div>
        <div className={`mx-auto max-w-6xl px-4 pb-3 ${searchOpen ? "block" : "hidden md:block"}`}>
          {suggOpen && suggCount > 0 && (
            <button type="button" aria-label="Close search suggestions" tabIndex={-1} onClick={() => setSuggOpen(false)} className="fixed inset-0 z-40 cursor-default" />
          )}
          <label className="relative z-50 block">
            <input ref={searchInputRef} aria-label="Search videos, models, tags" value={query} onChange={(e) => { setQuery(e.target.value); setSuggOpen(e.target.value.trim().length >= 2); }} onFocus={() => { if (query.trim().length >= 2) setSuggOpen(true); }} onKeyDown={(e) => { if (e.key === "Escape") { setSuggOpen(false); if (!e.currentTarget.value.trim()) setSearchOpen(false); } }} placeholder={texts.searchPlaceholder} className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-3 pl-4 pr-11 text-sm text-white placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none" />
            {query
              ? <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); setSuggOpen(false); if (listing?.kind === "search") goTab("home"); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[var(--accent)]"><Icon n="x" size={18} tone="accent" /></button>
              : <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[var(--accent)]"><Icon n="search" size={19} tone="accent" /></span>}
            {suggOpen && suggCount > 0 && (
              <div className="absolute left-0 right-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-2 shadow-2xl" role="listbox" aria-label="Search suggestions">
                {suggestions.videos.length > 0 && (
                  <div>
                    <p className="px-4 pb-1 pt-1 text-[11px] font-black uppercase tracking-wider text-[var(--dim)]">Videos</p>
                    {suggestions.videos.map((v) => (
                      <a key={v.id} href={routeForVideo(v)} onClick={(e) => { e.preventDefault(); setSuggOpen(false); setQuery(""); openVideo(v); }} className="flex w-full items-center gap-3 px-4 py-2 text-left transition active:bg-[var(--surface2)]">
                        {cardThumbUrl(v.thumbnailUrl) ? <img src={cardThumbUrl(v.thumbnailUrl) ?? undefined} alt={v.title} className="h-10 w-14 shrink-0 rounded-lg object-cover" loading="lazy" /> : <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg bg-[var(--surface2)] text-[10px] font-black text-white">PULSE</span>}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-white">{v.title}</span>
                          <span className="block text-xs text-[var(--dim)]">{fmtViews(v.views)} views · {fmtDur(v.durationSec)}</span>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
                {suggestions.models.length > 0 && (
                  <div>
                    <p className="px-4 pb-1 pt-2 text-[11px] font-black uppercase tracking-wider text-[var(--dim)]">Models</p>
                    {suggestions.models.map((c) => (
                      <a key={c.name} href={routeForListing({ kind: "creator", name: c.name })} onClick={(e) => { e.preventDefault(); setSuggOpen(false); setQuery(""); openListing({ kind: "creator", name: c.name }); }} className="flex w-full items-center gap-3 px-4 py-2 text-left transition active:bg-[var(--surface2)]">
                        <Avatar size={32} photo={c.photo} alt={c.name} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-white">{c.name}</span>
                          <span className="block text-xs text-[var(--dim)]">{c.videos} videos</span>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
                {suggestions.tags.length > 0 && (
                  <div>
                    <p className="px-4 pb-1 pt-2 text-[11px] font-black uppercase tracking-wider text-[var(--dim)]">Tags</p>
                    {suggestions.tags.map((t) => (
                      <a key={t} href={routeForListing({ kind: "tag", name: t })} onClick={(e) => { e.preventDefault(); setSuggOpen(false); setQuery(""); openListing({ kind: "tag", name: t }); }} className="flex w-full items-center gap-3 px-4 py-2 text-left transition active:bg-[var(--surface2)]">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] text-sm font-black text-[var(--accent)]">#</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold capitalize text-white">{t}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </label>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-6xl px-4 pb-32 md:pb-10">

        {/* ===== ROUTE LOADING (direct deep link, admin catalog still arriving) ===== */}
        {routePending && !notFound && (
          <section className={videoId ? "pt-4 text-center" : "text-center"} aria-label="Loading page">
            {/* CLS: reserve the exact 16:9 player box (same -mx-4/mt-3
                geometry as the player) so the title, tags and lists
                below do not jump down when the video mounts. On a
                video deep link, also reserve the breadcrumb + WATCH
                MORE rows above the player (same pt-4 section padding
                as the real video page) so the player box sits at the
                same height it will have once the video mounts. */}
            {videoId && (
              <>
                <div className="h-8" aria-hidden="true" />
                <div className="h-10 rounded-xl bg-[var(--surface)]" aria-hidden="true" />
              </>
            )}
            <div className="-mx-4 mt-3 aspect-video bg-[var(--surface)] sm:mx-0 sm:rounded-xl" aria-hidden="true" />
            <span className="mx-auto mt-8 flex items-center justify-center" role="status" aria-label="Loading">
              <svg className="pv-spinner" width="44" height="44" viewBox="0 0 50 50" fill="none" aria-hidden="true">
                <circle cx="25" cy="25" r="20" stroke="rgba(255,255,255,.25)" strokeWidth="5" />
                <path d="M45 25a20 20 0 0 0-20-20" style={{ stroke: "var(--accent)" }} strokeWidth="5" strokeLinecap="round" />
              </svg>
            </span>
            {videoQ.isError || listingQ.isError ? (
              <>
                <p className="mt-4 text-[var(--dim)]">The site data could not be loaded.</p>
                <button type="button" onClick={() => { if (videoId) void videoQ.refetch(); if (listing) void listingQ.refetch(); }} className="mt-5 rounded-full bg-[var(--accent)] px-7 py-3 font-display text-sm font-black text-white transition active:scale-95">Retry</button>
              </>
            ) : (
              <p className="mt-4 text-[var(--dim)]">Loading…</p>
            )}
          </section>
        )}

        {/* ===== 404 ===== */}
        {notFound && (
          <section className="pt-10 text-center" aria-label="Page not found">
            <h1 className="font-display text-2xl font-black text-white">Page not found</h1>
            <p className="mt-2 text-[var(--dim)]">This page does not exist or was removed.</p>
            <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="mt-5 rounded-full bg-[var(--accent)] px-8 py-3 font-bold text-white transition active:scale-95">Home</a>
            <nav className="mx-auto mt-9 flex max-w-lg flex-wrap justify-center gap-x-5 gap-y-2.5" aria-label="Categories">
              {siteCategories.slice(0, 12).map((c) => (
                <a key={c.name}  href={routeForListing({ kind: "category", name: c.name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: c.name }); }} className="py-1 text-sm text-zinc-300">{c.name}</a>
              ))}
            </nav>
          </section>
        )}

        {/* ===== TERMS / PRIVACY (real pages from the admin Site Text) ===== */}
        {!notFound && legalView && (
          <section className="pt-5" aria-label={legalView === "terms" ? "Terms of use" : legalView === "privacy" ? "Privacy policy" : legalView === "dmca" ? "DMCA takedown" : legalView === "about" ? "About" : legalView === "contact" ? "Contact" : "2257 records"}>
            <h1 className="font-display text-xl font-black text-white sm:text-2xl">{legalView === "terms" ? "Terms of Use" : legalView === "privacy" ? "Privacy Policy" : legalView === "dmca" ? "DMCA — Copyright Takedown" : legalView === "about" ? "About" : legalView === "contact" ? "Contact" : "2257 Records"}</h1>
            <div className="mt-4 max-w-2xl space-y-4">
              {(() => {
                /* {contactEmail} in the page text is replaced with the
                   contact email from Admin → Site Text (or "the site
                   owner" until the owner sets one). */
                const raw = (legalView === "terms" ? texts.termsText : legalView === "privacy" ? texts.privacyText : legalView === "dmca" ? texts.dmcaText : legalView === "about" ? texts.aboutText : legalView === "contact" ? texts.contactText : texts.recordText) || "This page has not been written yet.";
                const withEmail = raw.replaceAll("{contactEmail}", texts.contactEmail || "the site owner");
                return withEmail.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p, i) => (
                  <p key={i} className="text-sm leading-relaxed text-zinc-200">{p}</p>
                ));
              })()}
            </div>
            {legalView === "dmca" && <ReportForm key={reportUrl} initialUrl={reportUrl} />}
          </section>
        )}

        {/* ===== GENERATED SEO FILES (/files/sitemap.xml, /files/robots.txt) ===== */}
        {!notFound && fileView && (() => {
          /* The preview shows the real server-built file, fetched as
             text (fileTextQ above) — the client no longer holds the
             catalog to build it from. Counts come from the XML itself. */
          const name = fileView === "sitemap" ? "sitemap.xml" : "robots.txt";
          const text = fileTextQ.data ?? "";
          const c = fileCounts;
          return (
            <section className="pt-5" aria-label={name}>
              <h1 className="font-display text-xl font-black text-white sm:text-2xl">{name}</h1>
              {fileTextQ.isPending ? (
                <p className="mt-1 text-sm text-[var(--dim)]">Loading…</p>
              ) : fileTextQ.isError ? (
                <>
                  <p className="mt-1 text-sm text-[var(--dim)]">The file could not be loaded.</p>
                  <button type="button" onClick={() => { void fileTextQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-3 font-display text-sm font-black text-white transition active:scale-95">Retry</button>
                </>
              ) : (
                <>
                  <p className="mt-1 text-sm text-[var(--dim)]">
                    {fileView === "sitemap"
                      ? c?.isIndex
                        ? <>Sitemap index — {c?.total ?? 0} chunk files. Crawlers follow the index to the chunk files, which together list every video and taxonomy page; new videos and taxonomy appear there automatically. This page is the in-app preview: download the file and place it at the root as /sitemap.xml so crawlers can fetch it.</>
                        : <>Generated from the live catalog — {c?.total ?? 0} URLs ({c?.videos ?? 0} videos, {c?.categories ?? 0} categories, {c?.creators ?? 0} models, {c?.channels ?? 0} channels, {c?.tags ?? 0} tags). New videos and taxonomy appear here automatically. The URLs are real clean paths with no # fragment, because crawlers strip fragments and would see every URL as the home page; opening one of these paths resolves to the same page. This page is the in-app preview: download the file and place it at the root as /sitemap.xml so crawlers can fetch it.</>
                      : <>No # anywhere in this file: in robots.txt a # starts a comment, so the old Disallow: /#/… lines were each read as Disallow: / — blocking the whole site. The file now allows everything and points crawlers to the sitemap. This page is the in-app preview: this site is served as a single page, so if the site is hosted on a domain with real paths, place the downloaded robots.txt and sitemap.xml at the domain root.</>}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" onClick={() => downloadTextFile(name, text, fileView === "sitemap" ? "application/xml" : "text/plain")} className="rounded-full bg-[var(--accent)] px-6 py-3 font-display text-sm font-black text-white transition active:scale-95">Download {name}</button>
                    <button type="button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => flash(`${name} copied`), () => flash("Copy failed — select the text below instead")); }} className="rounded-full border border-[var(--border)] px-6 py-3 text-sm font-bold text-white transition active:scale-95">Copy</button>
                    <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="rounded-full border border-[var(--border)] px-6 py-3 text-sm font-bold text-white transition active:scale-95">Back to site</a>
                  </div>
                  <pre className="mt-5 max-h-[60vh] overflow-auto whitespace-pre-wrap break-all rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs leading-relaxed text-zinc-200">{text}</pre>
                </>
              )}
            </section>
          );
        })()}

        {/* ===== HISTORY ===== */}
        {!notFound && historyView && (
          <section className="pt-5" aria-label="History">
            <h1 className="font-display text-xl font-black text-white sm:text-2xl">History</h1>
            <p className="mt-1 text-sm text-[var(--dim)]">Videos you watched on this device.</p>
            {history.length === 0 ? (
              <p className="py-12 text-center text-sm text-zinc-300">Nothing watched yet. Videos you watch on this device appear here.</p>
            ) : (
              <>
                <div className="mt-3 text-right">
                  <button type="button" onClick={() => clearHist.mutate()} className="inline-flex items-center gap-1 py-1 text-sm text-[var(--dim)]"><Icon n="trash" size={15} tone="accent" /> Clear history</button>
                </div>
                <div className="mt-2 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                  {history.slice(0, 200).map((id) => { const v = libraryById.get(id); return v ? <VideoCard key={id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} /> : null; })}
                </div>
              </>
            )}
          </section>
        )}

        {/* ===== VIDEO PLAYER VIEW ===== */}
        {!notFound && !historyView && current && (
          <section aria-label="Video player" className="pt-4">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 pb-3 text-[13px] text-[var(--dim)]">
              <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-0.5 hover:text-white">Home</a>
              <span aria-hidden="true">/</span>
              <a  href={routeForListing({ kind: "category", name: current.category })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: current.category }); }} className="py-0.5 hover:text-white">{current.category}</a>
              <span aria-hidden="true">/</span>
              <span className="line-clamp-1 max-w-[55%] text-zinc-300">{current.title}</span>
            </nav>
            <button type="button" onClick={() => flash(`More from ${current.creator} is waiting in Up next below`)} className="block w-full rounded-xl bg-[var(--surface)] px-3 py-2.5 text-left text-sm"><span className="font-display mr-2 font-black text-[var(--accent)]">WATCH MORE</span>{" "}<span className="text-zinc-200">Click here for more exclusive content</span></button>
            <AdSlot ad={ads.videoTop} label="Video page top ad" />
            {current.embedUrl ? (
              <EmbedPlayer v={current} preroll={ads.preroll} pauseBanner={ads.pauseBanner} />
            ) : (
            <div ref={playerRef} onMouseMove={(e) => { artHide.poke(); artLastPointer.current = { x: e.clientX, y: e.clientY }; updateArtSeekHover(e.clientX, e.clientY); }} onTouchStart={artHide.poke} className={`pv-darkzone pv-fs overflow-hidden ${artFs.expanded ? "fixed inset-0 z-[85] m-0 h-[100dvh] w-full bg-black" : artTheater ? "relative mt-3 rounded-none" : "relative -mx-4 mt-3 sm:mx-0 sm:rounded-xl"}`} style={artFs.expanded ? (artFs.rotated ? { width: "100dvh", height: "100dvw", margin: "auto", transform: "rotate(90deg)", background: `linear-gradient(135deg, ${current.g[0]}, ${current.g[1]})` } : { background: `linear-gradient(135deg, ${current.g[0]}, ${current.g[1]})` }) : artTheater ? { aspectRatio: "16/9", background: `linear-gradient(135deg, ${current.g[0]}, ${current.g[1]})`, width: "100vw", marginLeft: "calc(50% - 50vw)", marginRight: "calc(50% - 50vw)" } : { aspectRatio: "16/9", background: `linear-gradient(135deg, ${current.g[0]}, ${current.g[1]})` }}>
              <Motif v={current} big />
              {artPrerollShown && artPrerollAd && <PrerollAd ad={artPrerollAd} onDone={skipArtPreroll} />}
              <span className="absolute inset-0 bg-black/25" aria-hidden="true" />
              <SeekFlash flash={artTap.flash} />
              {!playing && (
                <>
                  {/* Tap surface for the paused art player: a single tap
                      resumes (via the double-tap handler), a double-tap
                      on a half seeks ∓10s while staying paused. The
                      center button above it keeps its instant resume. */}
                  <button type="button" aria-label="Play video" onClick={(e) => artTap.handleTap(e.clientX, e.currentTarget.getBoundingClientRect())} className="absolute inset-0" />
                  <button type="button" aria-label={progress > 0 ? "Resume video" : "Play video"} onClick={startPlayback} className="play-pulse absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                    <Icon n="play" size={34} />
                  </button>
                  <span className="pointer-events-none absolute left-1/2 top-[calc(50%+58px)] -translate-x-1/2 rounded-full bg-black/70 px-4 py-1.5 text-sm font-bold text-white">{btnLabel("watchFull", "Watch Full Video")}</span>
                </>
              )}
              {playing && <button type="button" aria-label="Pause video" onClick={(e) => artTap.handleTap(e.clientX, e.currentTarget.getBoundingClientRect())} className="absolute inset-0" />}
              <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2 pt-8 transition-opacity duration-300 ${artHide.hidden ? "pointer-events-none opacity-0" : "opacity-100"}`}>
                <div className="flex items-center gap-3 text-white [&_button]:transition [&_button]:active:scale-90">
                  <button type="button" aria-label={playing ? "Pause" : "Play"} onClick={startPlayback} className="p-1"><Icon n={playing ? "pause" : "play"} size={20} tone="accent" /></button>
                  <span className="text-sm font-medium tabular-nums">{fmtTime((progress / 100) * current.durationSec)} / {current.duration}</span>
                  <span className="ml-auto flex items-center gap-1">
                    <button type="button" aria-label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)} className="p-1.5"><Icon n={muted ? "mute" : "volume"} size={20} tone="accent" /></button>
                    <input aria-label="Volume" type="range" min={0} max={100} value={muted ? 0 : volume} onChange={(e) => { setVolume(Number(e.target.value)); setMuted(false); }} className="hidden w-16 accent-[var(--accent)] sm:block" />
                    <SpeedMenu speed={speed} open={speedMenuOpen} onToggle={() => setSpeedMenuOpen((o) => !o)} onSelect={(s) => { setSpeed(s); setSpeedMenuOpen(false); }} />
                    <button type="button" aria-label={artTheater ? "Exit theater mode" : "Theater mode"} aria-pressed={artTheater} onClick={() => setArtTheater((t) => !t)} className="hidden p-1.5 md:block"><Icon n="theater" size={20} tone="accent" /></button>
                    <button type="button" aria-label={artFs.big ? "Exit fullscreen" : "Fullscreen"} aria-pressed={artFs.big} onClick={artFs.toggle} className="p-1.5"><Icon n={artFs.big ? "compress" : "expand"} size={20} tone="accent" /></button>
                  </span>
                </div>
                <button type="button" aria-label="Seek" ref={artSeekBtnRef} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setProgress(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))); }} onMouseEnter={(e) => updateArtSeekHover(e.clientX, e.clientY)} onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const pct = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)); setArtSeekHover({ pct, time: (pct / 100) * current.durationSec }); }} onMouseLeave={() => setArtSeekHover(null)} className="group/seek relative mt-1 block h-4 w-full">
                  {artSeekHover && (
                    <span className="pointer-events-none absolute -top-9 z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/90 px-2 py-1 text-xs font-bold text-white shadow" style={{ left: `${Math.min(96, Math.max(4, artSeekHover.pct))}%` }}>{fmtTime(artSeekHover.time)}</span>
                  )}
                  <span className="block h-1 w-full rounded bg-white/30 transition-all group-hover/seek:h-2"><span className="block h-full rounded bg-[var(--accent)]" style={{ width: `${progress}%` }} /></span>
                </button>
              </div>
            </div>
            )}

            <AdSlot ad={ads.videoBelow} label="Video page ad" />

            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
            <div className="min-w-0">
            <h1 className="font-display mt-4 text-lg font-extrabold leading-tight text-white sm:text-xl">{current.title}</h1>
            <p className="mt-1.5 flex flex-wrap gap-x-3 text-[13px] text-[var(--dim)]">
              {current.hasViews && <span>{fmtViews(current.views)} views</span>}
              {current.hasDate && <span>{current.age}</span>}
              {current.hasRating && <span className="font-semibold text-[var(--accent)]">{current.rating}% liked</span>}
            </p>

            <div className="no-scrollbar mt-3 flex items-center gap-3 overflow-x-auto border-b border-[var(--border)] pb-3 text-white [&>button]:shrink-0">
              <button type="button" aria-label="Like video" aria-pressed={likes.includes(current.id)} onClick={() => { toggle.mutate({ kind: "like", itemKey: current.id }); if (dislikes.includes(current.id)) toggle.mutate({ kind: "dislike", itemKey: current.id }); }} className={`flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3.5 py-2 transition active:scale-90 ${likes.includes(current.id) ? "text-[var(--accent)]" : ""}`}><Icon n="like" size={19} tone="accent" /><span className="text-sm font-semibold">{btnLabel("like", "Like")}</span></button>
              <button type="button" aria-label="Dislike video" aria-pressed={dislikes.includes(current.id)} onClick={() => { toggle.mutate({ kind: "dislike", itemKey: current.id }); if (likes.includes(current.id)) toggle.mutate({ kind: "like", itemKey: current.id }); }} className={`flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3.5 py-2 transition active:scale-90 ${dislikes.includes(current.id) ? "text-[var(--accent)]" : ""}`}><Icon n="dislike" size={19} tone="accent" /><span className="text-sm font-semibold">Dislike</span></button>
              <button type="button" aria-label="Save to Watch later" aria-pressed={saves.includes(current.id)} onClick={() => toggle.mutate({ kind: "save", itemKey: current.id })} className={`flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3.5 py-2 transition active:scale-90 ${saves.includes(current.id) ? "text-[var(--accent)]" : ""}`}><Icon n="bookmark" size={19} tone="accent" /><span className="text-sm font-semibold">{btnLabel("save", "Save")}</span></button>
              <button type="button" aria-label="Add to playlist" onClick={() => { if (!saves.includes(current.id)) toggle.mutate({ kind: "save", itemKey: current.id }); flash("Added to your Watch later playlist"); }} className="flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3.5 py-2 transition active:scale-90"><Icon n="list" size={19} tone="accent" /><span className="text-sm font-semibold">Playlist</span></button>
              <button type="button" aria-label="Download video" aria-disabled={dlBusy} onClick={() => void downloadCurrent()} className="flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3.5 py-2 transition active:scale-90 disabled:opacity-50"><Icon n="download" size={19} tone="accent" /><span className="text-sm font-semibold">{dlBusy ? "Getting link…" : "Download"}</span></button>
              <button type="button" aria-label="Share video" onClick={() => setShareOpen(true)} className="p-2 transition active:scale-90"><Icon n="share" size={20} tone="accent" /></button>
              <button type="button" aria-label="Comments" onClick={() => setCommentsOpen(!commentsOpen)} className="flex items-center gap-1 p-2 transition active:scale-90"><Icon n="comment" size={20} tone="accent" /><span className="text-sm font-semibold">{commentCount}</span></button>
              <button type="button" aria-label="Report video" onClick={() => { setReportUrl(`${window.location.origin}/video/${current.id}`); openLegal("dmca"); }} className="flex items-center gap-1.5 rounded-full bg-[var(--surface2)] px-3.5 py-2 transition active:scale-90"><Icon n="flag" size={19} tone="accent" /><span className="text-sm font-semibold">Report</span></button>
            </div>
            {shareOpen && current && <ShareModal url={`${window.location.origin}/video/${current.id}`} title={current.title} onClose={() => setShareOpen(false)} />}

            {current.creator && (
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <a  href={routeForListing({ kind: "creator", name: current.creator })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "creator", name: current.creator }); }} className="flex items-center gap-2.5 transition active:scale-[0.97]" aria-label={`More videos by ${current.creator}`}>
                {/* CLS: the Avatar is always rendered (logo tile until
                    the creator photo arrives) so the row stays 40px
                    tall — it used to appear only once libraryQ
                    resolved, pushing the tags down. */}
                {(() => { const c = libraryCreators.get(current.creator); return <Avatar size={40} photo={c?.photo ?? null} alt={current.creator} />; })()}
                <span className="text-left"><span className="block text-sm font-bold text-white">{current.creator}</span><span className="block text-xs text-[var(--dim)]">Model</span></span>
              </a>
            </div>
            )}

            <div className="mt-4">
              <div ref={tagsRef} className={`flex flex-wrap items-center gap-x-4 gap-y-2 text-sm ${tagsOpen ? "" : "max-h-6 overflow-hidden"}`}>
                <a  href={routeForListing({ kind: "category", name: current.category })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: current.category }); }} className="py-0.5 font-medium text-zinc-300 transition hover:text-[var(--accent)]">{current.category}</a>
                {current.tags.map((t) => (
                  <a key={t}  href={routeForListing({ kind: "tag", name: t })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "tag", name: t }); }} className="py-0.5 font-medium capitalize text-zinc-300 transition hover:text-[var(--accent)]">{t}</a>
                ))}
              </div>
              {/* CLS: the See more button appears only after the
                  overflow is measured (a frame after mount) — the
                  description and comments below would jump down.
                  Its space (mt-1 + one 28px line) is always reserved,
                  so the button fills the exact space when it appears. */}
              <div className="mt-1 h-7">
                {(tagsOverflow || tagsOpen) && (
                  <button type="button" onClick={() => setTagsOpen(!tagsOpen)} aria-expanded={tagsOpen} className="py-1 text-sm font-semibold text-[var(--accent)] transition active:scale-95">{tagsOpen ? "See less" : "See more"}</button>
                )}
              </div>
            </div>

            <div className="mt-5">
              <button type="button" onClick={() => setDescOpen(!descOpen)} aria-expanded={descOpen} className="py-1 font-semibold text-[var(--accent)] underline decoration-[var(--accent)]/60 underline-offset-4 transition hover:decoration-[var(--accent)] active:scale-95">{descOpen ? "Hide description" : "Show description"}</button>
              {descOpen && (
                <div className="mt-3">
                  {/* Always render the paragraph: the slim catalog strips
                      descriptions, so a custom video shows this generated text
                      until the full state arrives — never an empty gap. */}
                  <p className="text-sm leading-relaxed text-zinc-200">
                    {cleanDesc(current.description) || cleanDesc(current.seoDescription) || `Filmed and edited by ${current.creator}, this ${current.category.toLowerCase()} video covers ${current.tags.join(", ")}. It has been watched ${fmtViews(current.views)} times and ${current.rating}% of viewers liked it. Watch in HD, save it to Watch later, or explore more from ${current.creator}.`}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">Categories:</span>
                    <a  href={routeForListing({ kind: "category", name: current.category })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: current.category }); }} className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-sm font-bold text-white transition active:scale-95">{current.category}</a>
                  </div>
                  {(() => { const ms = [...new Set([current.creator, ...current.models].filter(Boolean))]; return ms.length > 0 ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white">Models:</span>
                      {ms.map((m) => (
                        <a key={m}  href={routeForListing({ kind: "creator", name: m })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "creator", name: m }); }} className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-sm font-bold text-white transition active:scale-95">{m}</a>
                      ))}
                    </div>
                  ) : null; })()}
                </div>
              )}
            </div>

            <div className="mt-6 border-t border-[var(--border)] pt-4">
              <h2 className="font-display text-xl font-extrabold text-white">Comments <span className="text-[var(--dim)]">{commentCount}</span></h2>
              {/* The comment box stays closed until the visitor taps
                  "Write a comment" — the form no longer takes up space
                  on every video page. After posting, the form closes
                  and the thread opens so the new comment is visible. */}
              {commentFormOpen ? (
                <form className="mt-4 space-y-2.5" onSubmit={(e) => { e.preventDefault(); submitComment.mutate(); }}>
                  <input aria-label="Your name" value={commentName} onChange={(e) => setCommentName(e.target.value)} placeholder="Your name" maxLength={60} className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm text-white placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none" />
                  <textarea aria-label="Write a comment" value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Write a comment…" rows={2} maxLength={1000} className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--surface2)] px-3.5 py-2.5 text-sm text-white placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none" />
                  {commentError && <p role="alert" className="rounded-xl bg-red-500/15 px-4 py-2.5 text-sm font-semibold text-red-300">{commentError}</p>}
                  <div className="flex items-center gap-4">
                    <button type="submit" disabled={submitComment.isPending} className="rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-white transition active:scale-95 disabled:opacity-50">{submitComment.isPending ? "Posting…" : "Post comment"}</button>
                    <button type="button" onClick={() => setCommentFormOpen(false)} className="py-2.5 font-semibold text-[var(--dim)]">Cancel</button>
                  </div>
                </form>
              ) : (
                <button type="button" onClick={() => setCommentFormOpen(true)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border border-[var(--border)] py-2.5 font-bold text-white"><Icon n="comment" size={16} tone="accent" /> Write a comment</button>
              )}
              {commentsOpen ? (
                <div className="mt-4 space-y-4">
                  {commentsQ.isPending && <p className="text-sm text-[var(--dim)]">Loading comments…</p>}
                  {commentsQ.data && commentsQ.data.comments.length === 0 && <p className="text-sm text-[var(--dim)]">No comments yet — be the first to write one.</p>}
                  {commentsQ.data?.comments.map((c) => (
                    <p key={c.id} className="text-sm text-zinc-200"><span className="font-bold text-white">{c.name}</span> <span className="text-[var(--dim)]">· {timeAgo(c.createdAt)}</span><br />{c.text}</p>
                  ))}
                  <button type="button" onClick={() => setCommentsOpen(false)} className="py-1 font-semibold text-[var(--dim)]">Hide comments</button>
                </div>
              ) : (
                <button type="button" onClick={() => setCommentsOpen(true)} className="mt-3 w-full rounded-full border border-[var(--border)] py-2.5 font-bold text-white">Show comments</button>
              )}
            </div>
            </div>

            <aside className="mt-8 min-w-0 lg:mt-3" aria-label="Suggested videos">
              {suggested.length > 0 && (
                <>
                  <h2 className="font-display mb-3 mt-6 flex items-center gap-2 text-lg font-black text-white sm:text-xl">Suggested for you <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[11px] font-black text-black">Ad</span></h2>
                  <div className="flex flex-col gap-5">
                    {suggested.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
                  </div>
                  <NextButton label={btnLabel("next", "Next")} href="/top-rated" onClick={() => openListing({ kind: "feed", name: "Top rated" })} />
                </>
              )}
              <div className="mb-3 mt-7 flex items-center justify-between">
                <h2 className="font-display text-lg font-black text-white sm:text-xl">Up next</h2>
                <button type="button" role="switch" aria-checked={autoplay} aria-label="Autoplay" onClick={() => setAutoplay(!autoplay)} className="flex items-center gap-2 py-1 text-sm font-medium text-[var(--dim)]">
                  Autoplay
                  <span className={`relative h-6 w-11 rounded-full transition-colors ${autoplay ? "bg-[var(--accent)]" : "bg-zinc-600"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${autoplay ? "left-[22px]" : "left-0.5"}`} /></span>
                </button>
              </div>
              <div className="flex flex-col gap-5">
                {upNext.map((v, i) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} badge={i === 0 ? "UP NEXT" : undefined} />)}
              </div>
              {upNext[0] && <NextButton label="Next video" href={routeForVideo(upNext[0])} onClick={() => { const n = upNext[0]; if (n) openVideo(n); }} />}
            </aside>
            </div>

            {moreLikeThis.length > 0 && (
              <section aria-label="More like this" className="pt-8">
                <h2 className="font-display text-lg font-black text-white sm:text-xl">More like this</h2>
                <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                  {moreLikeThis.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
                </div>
                <NextButton label={btnLabel("next", "Next")} href={routeForListing({ kind: "category", name: current.category })} onClick={() => openListing({ kind: "category", name: current.category })} />
              </section>
            )}

            {tagTitleMatches.length > 0 && (
              <section aria-label="Matched by tags and title" className="pt-9">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-lg font-black text-white sm:text-xl">Matched by tags &amp; title</h2>
                  <a  href={routeForListing({ kind: "tag", name: current.tags[0] ?? current.category })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "tag", name: current.tags[0] ?? current.category }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
                </div>
                <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                  {tagTitleMatches.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
                </div>
                <NextButton label={btnLabel("next", "Next")} href={routeForListing({ kind: "tag", name: current.tags[0] ?? current.category })} onClick={() => openListing({ kind: "tag", name: current.tags[0] ?? current.category })} />
              </section>
            )}

            <section aria-label={`Because you watch ${becauseTag}`} className="pt-9">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black text-white sm:text-xl">{`${texts.secBecause} ${titleCase(becauseTag)}`}</h2>
                <a  href={routeForListing({ kind: "tag", name: becauseTag })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "tag", name: becauseTag }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {becauseVideoList.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
              </div>
              <NextButton label={btnLabel("next", "Next")} href={routeForListing({ kind: "tag", name: becauseTag })} onClick={() => openListing({ kind: "tag", name: becauseTag })} />
            </section>

            {videoTrending.length > 0 && (
            <section aria-label="Trending now" className="pt-9">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black text-white sm:text-xl">{texts.secTrending}</h2>
                <a  href={routeForListing({ kind: "feed", name: "Trending" })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "feed", name: "Trending" }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {videoTrending.slice(0, 6).map((v, i) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} rank={i + 1} />)}
              </div>
              <NextButton label={btnLabel("next", "Next")} href="/most-popular" onClick={() => openListing({ kind: "feed", name: "Trending" })} />
            </section>
            )}

            <nav aria-label="Breadcrumb" className="mt-9 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-4 text-sm text-[var(--dim)]">
              <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-1 hover:text-white">Home</a>
              <span aria-hidden="true">/</span>
              <a  href={routeForListing({ kind: "category", name: current.category })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: current.category }); }} className="py-1 hover:text-white">{current.category}</a>
              <span aria-hidden="true">/</span>
              <span className="line-clamp-1 max-w-[55%] text-zinc-300">{current.title}</span>
            </nav>

            <AdSlot ad={ads.videoBottom} label="Video page bottom ad" />
          </section>
        )}

        {/* ===== LISTING (tag / category / model / channel / feed / search results) ===== */}
        {!notFound && !historyView && !current && listing && (() => {
          /* The page, sort, filters, period and hide-watched are query
             params — the server returns this page already sorted and
             filtered, with the total for the count and pagination. */
          const data = listingQ.data;
          const list = (data?.videos ?? []).map(toVideo);
          const total = data?.total ?? 0;
          const totalPages = data?.totalPages ?? 1;
          const safePage = Math.min(listPage, totalPages);
          const creatorInfo = data?.creatorInfo;
          const heading = listingHeading(listing);
          const related = data?.related ?? [];
          /* A tag with no videos at all (and no filters hiding them)
             keeps the old not-found section; with filters on, the
             empty state below says no videos match instead. */
          const f = appliedFilters;
          const filtersActive = f.len !== "Any" || f.quality !== "Any" || f.added !== "Any time" || f.incl.length > 0 || f.excl.length > 0 || hideWatched;
          const tagEmpty = listing.kind === "tag" && !!data && total === 0 && !filtersActive;
          if (tagEmpty) {
            return (
              <section className="pt-10 text-center" aria-label="Tag not found">
                <h1 className="font-display text-2xl font-black text-white">Page not found</h1>
                <p className="mt-2 text-[var(--dim)]">This page does not exist or was removed.</p>
                <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="mt-5 rounded-full bg-[var(--accent)] px-8 py-3 font-bold text-white">Home</a>
              </section>
            );
          }
          return (
            <section className="pt-5" aria-label={heading}>
              <FeedTabs active={(t) => listing.kind === "feed" && listing.name === t} onSelect={(t) => { if (t === "For you") { goTab("home"); } else { setFeed(t); openListing({ kind: "feed", name: t }); } }} chromeHidden={chromeHidden} />
              <nav aria-label="Breadcrumb" className="mt-4 flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--dim)]">
                <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-0.5 hover:text-white">Home</a>
                <span aria-hidden="true">/</span>
                <button type="button" onClick={() => listingBack(listing)} className="py-0.5 hover:text-white">{listingSegment(listing)}</button>
                <span aria-hidden="true">/</span>
                <span className="line-clamp-1 max-w-[55%] font-semibold capitalize text-zinc-200">{listing.kind === "feed" ? heading : listing.name}</span>
              </nav>
              <button type="button" onClick={() => listingBack(listing)} className="mt-3 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold text-white transition active:scale-95">{`← Back to ${listingSegment(listing)}`}</button>
              <h1 className="font-display mt-4 text-xl font-black capitalize leading-tight text-white sm:text-2xl">{heading}</h1>
              {listingQ.isPending ? <div className="pv-skeleton mt-1 h-4 w-24 rounded" aria-hidden="true" /> : <p className="mt-1 text-[13px] text-[var(--dim)]">{listingCount(total)}</p>}
              {listing.kind === "feed" && (
                <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Period filter">
                  <span className="text-sm font-semibold text-[var(--dim)]">Period:</span>
                  {(["all", "today", "week", "month"] as const).map((p) => (
                    <button key={p} type="button" aria-pressed={listPeriod === p} onClick={() => { setListPeriod(p); goPage(1); }} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition active:scale-95 ${listPeriod === p ? "bg-[var(--accent)] text-white" : "bg-[var(--surface2)] text-zinc-200"}`}>{p === "all" ? "All time" : p === "today" ? "Today" : p === "week" ? "This week" : "This month"}</button>
                  ))}
                </div>
              )}

              {listing.kind === "search" && (
                <>
                  <div className="mt-4 flex gap-2">
                    <label className="relative flex-1">
                      <input aria-label="Search term" value={searchDraft} onChange={(e) => setSearchDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && searchDraft.trim()) { const text = searchDraft.trim(); openListing({ kind: "search", name: text }); if (text.length >= 6 && !/\s/.test(text)) void tryAdminCode(text).then((ok) => { if (ok) { setSearchDraft(""); setQuery(""); goAdmin(); } }); } }} className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-3 pl-4 pr-11 text-sm text-white placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none" />
                      {searchDraft
                        ? <button type="button" aria-label="Clear search" onClick={() => { setSearchDraft(""); setQuery(""); goTab("tags"); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[var(--accent)]"><Icon n="x" size={18} tone="accent" /></button>
                        : <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[var(--accent)]"><Icon n="search" size={19} tone="accent" /></span>}
                    </label>
                    <button type="button" onClick={() => { setSearchDraft(""); setQuery(""); goTab("tags"); }} className="shrink-0 rounded-full border border-[var(--border)] px-5 font-bold text-white">Clear</button>
                  </div>
                  <nav className="mt-4" aria-label="Related searches">
                    <span className="text-sm font-semibold text-[var(--dim)]">Related searches: </span>
                    {related.map((r) => (
                      <a key={r}  href={routeForListing({ kind: "search", name: r })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "search", name: r }); }} className="mr-3 py-1 text-sm capitalize text-zinc-300 hover:text-white">{r}</a>
                    ))}
                  </nav>
                </>
              )}

              {listing.kind === "creator" && creatorInfo && (
                <div className="mt-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <Avatar size={160} photo={creatorInfo.photo} alt={creatorInfo.name} />
                    <div>
                      <p className="text-[13px] text-[var(--dim)]">{creatorInfo.videos} videos · {creatorInfo.followers} followers</p>
                    </div>
                  </div>
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-300">{creatorInfo.name} has {creatorInfo.videos} video{creatorInfo.videos === 1 ? "" : "s"} on this site.</p>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <label className="flex items-center gap-2 text-sm text-[var(--dim)]">
                  <span className="sr-only">Sort videos</span>
                  <select aria-label="Sort videos" value={sortBy} onChange={(e) => {
                    const v = e.target.value;
                    goPage(1);
                    scrollTopInstant();
                    if (listing.kind === "feed") {
                      if (v === "Newest") { openListing({ kind: "feed", name: "New" }); return; }
                      if (v === "Top rated") { openListing({ kind: "feed", name: "Top rated" }); return; }
                      if (v === "Popular") { openListing({ kind: "feed", name: "Trending" }); return; }
                    }
                    setSortBy(v);
                  }} className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-semibold text-white focus:border-[var(--accent)] focus:outline-none">
                    {sortOptionsFor(listing).map((o) => <option key={o}>{o}</option>)}
                  </select>
                </label>
                <button type="button" aria-expanded={filtersOpen} onClick={() => { setDraftFilters(appliedFilters); setFiltersOpen(true); }} className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-bold text-white"><Icon n="funnel" size={16} tone="accent" /> Filters</button>
                <button type="button" role="switch" aria-checked={hideWatched} aria-label="Hide watched" onClick={() => { setHideWatched(!hideWatched); scrollTopInstant(); }} className="flex items-center gap-2 py-1 text-sm font-medium text-[var(--dim)]">
                  Hide watched
                  <span className={`relative h-6 w-11 rounded-full transition-colors ${hideWatched ? "bg-[var(--accent)]" : "bg-zinc-600"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${hideWatched ? "left-[22px]" : "left-0.5"}`} /></span>
                </button>
              </div>

              {listingQ.isError ? (
                <div className="py-12 text-center">
                  <p className="font-semibold text-white">The videos could not be loaded.</p>
                  <button type="button" onClick={() => { void listingQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
                </div>
              ) : listingQ.isPending ? (
                <div className="mt-5 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                  {Array.from({ length: 12 }, (_, i) => <VideoCardSkeleton key={i} />)}
                </div>
              ) : list.length === 0 ? (
                <div className="py-12 text-center">
                  {!filtersActive ? (
                    <>
                      <p className="font-semibold text-white">No videos here yet</p>
                      <p className="mt-1 text-sm text-[var(--dim)]">Here are the top rated videos instead:</p>
                      <div className="mt-5 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3 text-left">{(data?.fallback ?? []).map(toVideo).map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}</div>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-white">No videos match these filters</p>
                      <p className="mt-1 text-sm text-[var(--dim)]">Try clearing the filters or Hide watched.</p>
                      <button type="button" onClick={() => { setAppliedFilters(NO_FILTERS); setHideWatched(false); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Clear filters</button>
                    </>
                  )}
                </div>
              ) : (
                <div className="mt-5 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                  {list.map((v, i) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} priority={i === 0} />)}
                </div>
              )}

              <NextButton disabled={safePage >= totalPages} href={pageHref(safePage + 1)} onClick={() => goPage(safePage + 1)} />
              <Pagination page={safePage} total={totalPages} nextLabel={btnLabel("next", "Next")} hideNext onChange={(p) => goPage(p)} />

              {listing.kind !== "search" && (
                <nav className="mt-9" aria-label="Related searches">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">Related searches</h3>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                    {related.map((r) => (
                      <a key={r}  href={routeForListing({ kind: "search", name: r })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "search", name: r }); }} className="py-1 text-sm capitalize text-zinc-300 hover:text-white">{r}</a>
                    ))}
                  </div>
                </nav>
              )}
            </section>
          );
        })()}

        {/* ===== HOME ===== */}
        {/* !routePending: while the route is still being determined
            (a deep link's first paint / loading window) the home
            content must not render — it used to flash, then get
            pushed down by the loading state and unmount when the
            real route arrived (desktop video CLS 0.449). */}
        {!notFound && !historyView && !current && !listing && !fileView && !legalView && !routePending && tab === "home" && (
          <>
            <h1 className="font-display pt-5 text-xl font-black leading-tight text-white sm:text-2xl">{texts.homeH1}</h1>
            <FeedTabs active={(t) => t === "For you"} onSelect={(t) => { if (t === "For you") { goTab("home"); } else { setFeed(t); openListing({ kind: "feed", name: t }); } }} chromeHidden={chromeHidden} extraClass="pt-3" />
            <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto border-b border-[var(--border)] px-4 py-3">
              {chipNames.map((name) => (
                <button key={name} type="button" aria-pressed={chip === name} onClick={() => { setChip(name); setLatestCount(6); scrollTopInstant(); }} className={`flex min-h-11 shrink-0 items-center rounded-full px-4 text-[13px] font-semibold transition active:scale-95 ${chip === name ? "bg-white text-black" : "text-zinc-300 hover:text-white"}`}>{name}</button>
              ))}
              <a  href={routeForTab("categories")}  onClick={(e) => { e.preventDefault(); goTab("categories"); }} className="flex min-h-11 shrink-0 items-center text-[13px] font-bold text-[var(--accent)]">All {siteCategories.length}</a>
            </div>

            <AdSlot ad={ads.homeTop} label="Home top ad" />

            {/* First load: while the home/site data downloads, show skeleton
                sections in the real layout — the page looks like the
                site from the first paint instead of flashing empty
                sections. Each real section replaces its skeleton the
                moment its data arrives. */}
            {(homeQ.isPending || siteQ.isPending) && (
              <>
                <VideoSectionSkeleton title={texts.secTrending} count={6} pt="pt-5" />
                <VideoSectionSkeleton title={texts.secLatest} count={6} pt="pt-7" />
                <VideoSectionSkeleton title="Recommended for you" count={6} pt="pt-7" />
                <section aria-label="Popular models (loading)" className="pt-9">
                  <div className="flex items-baseline justify-between">
                    <h2 className="font-display text-lg font-black text-white sm:text-xl">{texts.secModels}</h2>
                    <div className="pv-skeleton h-4 w-14 rounded" aria-hidden="true" />
                  </div>
                  <div className="no-scrollbar -mx-4 mt-4 flex gap-5 overflow-x-auto px-4 pb-1 [scroll-snap-type:x_mandatory] sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-6">
                    {Array.from({ length: 12 }, (_, i) => <ModelSkeleton key={i} />)}
                  </div>
                </section>
                <section aria-label="Channels (loading)" className="pt-9">
                  <div className="flex items-baseline justify-between">
                    <h2 className="font-display text-lg font-black text-white sm:text-xl">{texts.secChannels}</h2>
                    <div className="pv-skeleton h-4 w-14 rounded" aria-hidden="true" />
                  </div>
                  <div className="mt-2">
                    {Array.from({ length: 12 }, (_, i) => <ChannelSkeleton key={i} />)}
                  </div>
                </section>
                <section aria-label="Because you watch (loading)" className="pt-9">
                  <div className="flex items-baseline justify-between">
                    <div className="pv-skeleton h-6 w-56 rounded" aria-hidden="true" />
                    <div className="pv-skeleton h-4 w-14 rounded" aria-hidden="true" />
                  </div>
                  <div className="mx-auto mt-3 grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 9 }, (_, i) => <VideoCardSkeleton key={i} />)}
                  </div>
                </section>
                <VideoSectionSkeleton title={texts.secTopRated} count={9} pt="pt-9" />
              </>
            )}

            {/* The home data failed to load and nothing is cached. */}
            {(homeQ.isError || siteQ.isError) && !homeQ.data && (
              <div className="py-12 text-center">
                <p className="font-semibold text-white">The videos could not be loaded.</p>
                <button type="button" onClick={() => { void homeQ.refetch(); void siteQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
              </div>
            )}

            {trending.length > 0 && (
            <section aria-label="Trending now" className={hasRevealed ? "pt-5" : "pv-reveal pt-5"}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">{texts.secTrending}</h2>
                <a href="/most-popular" onClick={(e) => { e.preventDefault(); setFeed("Trending"); openListing({ kind: "feed", name: "Trending" }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mx-auto mt-3 grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {trending.map((v, i) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} rank={i + 1} priority={i === 0} />)}
              </div>
            <NextButton label={btnLabel("next", "Next")} href="/most-popular" onClick={() => { setFeed("Trending"); openListing({ kind: "feed", name: "Trending" }); }} />
            </section>
            )}

            {latestHome.length > 0 && (
            <section aria-label="Latest videos" className={hasRevealed ? "pt-7" : "pv-reveal pt-7"} style={hasRevealed ? undefined : { animationDelay: "120ms" }}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">{chip === "All" ? texts.secLatest : `${chip} videos`}</h2>
                <a  href={routeForListing({ kind: "feed", name: "New" })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "feed", name: "New" }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {latestHome.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} badge={v.days <= 6 ? "NEW" : undefined} />)}
              </div>
              {latestTotal > latestCount && latestHome.length >= latestCount && (
                <div className="mt-7 text-center">
                  <button type="button" onClick={() => setLatestCount((c) => c + 12)} className="rounded-full bg-white px-10 py-3.5 font-bold text-black">{btnLabel("showMore", "Show more")}</button>
                </div>
              )}
            <NextButton label={btnLabel("next", "Next")} href="/latest-updates" onClick={() => openListing({ kind: "feed", name: "New" })} />
            </section>
            )}

            {recommendedList.length > 0 && (
            <section aria-label="Recommended for you" className={hasRevealed ? "pt-7" : "pv-reveal pt-7"} style={hasRevealed ? undefined : { animationDelay: "240ms" }}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">Recommended for you</h2>
                <a href="/recommended" onClick={(e) => { e.preventDefault(); setFeed("Recommended"); openListing({ kind: "feed", name: "Recommended" }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {recommendedList.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
              </div>
            <NextButton label={btnLabel("next", "Next")} href="/recommended" onClick={() => { setFeed("Recommended"); openListing({ kind: "feed", name: "Recommended" }); }} />
            </section>
            )}

            {/* The home showcase lists only models that actually have
                videos; the full list (including empty ones) stays on
                the Models tab. With none, the section hides instead of
                parading "0 videos" entries. */}
            {homeModels.length > 0 && (
            <section aria-label="Popular models" className={hasRevealed ? "pt-9" : "pv-reveal pt-9"} style={hasRevealed ? undefined : { animationDelay: "360ms" }}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">{texts.secModels}</h2>
                <a  href={routeForTab("creators")}  onClick={(e) => { e.preventDefault(); goTab("creators"); }} className="py-1 text-[13px] text-[var(--dim)]">All models</a>
              </div>
              <div className="no-scrollbar -mx-4 mt-4 flex gap-5 overflow-x-auto px-4 pb-1 [scroll-snap-type:x_mandatory] sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-6">
                {homeModels.map((c) => (
                  <div key={c.name} className="flex w-[160px] shrink-0 snap-start flex-col items-center text-center sm:w-auto">
                    <a  href={routeForListing({ kind: "creator", name: c.name })} aria-label={`Videos by ${c.name}`}  onClick={(e) => { e.preventDefault(); openListing({ kind: "creator", name: c.name }); }} className="transition active:scale-95"><Avatar size={160} photo={c.photo} alt={c.name} /></a>
                    <span className="mt-2 line-clamp-1 max-w-full text-sm font-bold text-white">{c.name}</span>
                    <span className="text-xs text-[var(--dim)]">{c.videos} videos</span>
                  </div>
                ))}
              </div>
            </section>
            )}

            {/* Same rule as Popular models: only channels with videos
                are showcased on home; empty ones stay on the Channels
                tab, and the section hides when none qualify. */}
            {homeChannels.length > 0 && (
            <section aria-label="Channels" className={hasRevealed ? "pt-9" : "pv-reveal pt-9"} style={hasRevealed ? undefined : { animationDelay: "480ms" }}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">{texts.secChannels}</h2>
                <a  href={routeForTab("channels")}  onClick={(e) => { e.preventDefault(); goTab("channels"); }} className="py-1 text-[13px] text-[var(--dim)]">All channels</a>
              </div>
              <div className="mt-2">
                {homeChannels.map((ch) => (
                  <a key={ch.name}  href={routeForListing({ kind: "channel", name: ch.name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "channel", name: ch.name }); }} className="flex w-full items-baseline justify-between border-b border-[var(--border)] py-3 text-left transition active:bg-[var(--surface)]" aria-label={`Channel ${ch.name}`}>
                    <span className="text-sm font-semibold text-white">{ch.name}</span>
                    <span className="text-xs text-[var(--dim)]">{ch.videos} videos</span>
                  </a>
                ))}
              </div>
            </section>
            )}

            {becauseList.length > 0 && (
            <section aria-label={`Because you watch ${becauseCatHome}`} className={hasRevealed ? "pt-9" : "pv-reveal pt-9"} style={hasRevealed ? undefined : { animationDelay: "600ms" }}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">{texts.secBecause} {becauseCatHome}</h2>
                <a  href={routeForListing({ kind: "category", name: becauseCatHome })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: becauseCatHome }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {becauseList.map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
              </div>
            <NextButton label={btnLabel("next", "Next")} href={routeForListing({ kind: "category", name: becauseCatHome })} onClick={() => openListing({ kind: "category", name: becauseCatHome })} />
            </section>
            )}

            {topRated.length > 0 && (
            <section aria-label="Top rated" className={hasRevealed ? "pt-9" : "pv-reveal pt-9"} style={hasRevealed ? undefined : { animationDelay: "720ms" }}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-black sm:text-xl text-white">{texts.secTopRated}</h2>
                <a href="/top-rated" onClick={(e) => { e.preventDefault(); setFeed("Top rated"); openListing({ kind: "feed", name: "Top rated" }); }} className="py-1 text-[13px] text-[var(--dim)]">{btnLabel("seeAll", "See all")}</a>
              </div>
              <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                {topRated.slice(0, 9).map((v) => <VideoCard key={v.id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} />)}
              </div>
            <NextButton label={btnLabel("next", "Next")} href="/top-rated" onClick={() => { setFeed("Top rated"); openListing({ kind: "feed", name: "Top rated" }); }} />
            </section>
            )}

            <AdSlot ad={ads.homeBottom} label="Home bottom ad" />

          </>
        )}

        {/* ===== CHANNELS ===== */}
        {!notFound && !historyView && !current && !listing && tab === "channels" && (
          <section className="pt-5" aria-label="Channels">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--dim)]">
              <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-0.5 hover:text-white">Home</a>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-zinc-200">Channels</span>
            </nav>
            <h1 className="font-display mt-3 text-xl font-black text-white sm:text-2xl">Top Rated Channels</h1>
            <p className="mt-1 text-[13px] text-[var(--dim)]">{channelsTotal} channels</p>
            {channelsQ.isError && !channelsQ.data && (
              <div className="py-10 text-center">
                <p className="font-semibold text-white">The channels could not be loaded.</p>
                <button type="button" onClick={() => { void channelsQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
              </div>
            )}
            <div className="mt-4">
              <label className="relative block max-w-md">
                <span className="sr-only">Search channels</span>
                <input value={channelQuery} onChange={(e) => { setChannelQuery(e.target.value); setChannelPage(1); }} placeholder="Search channels" className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-4 pr-10 text-sm text-white placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--accent)]"><Icon n="search" size={18} tone="accent" /></span>
              </label>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:gap-5 lg:grid-cols-3">
              {channelSlice.map((ch) => (
                <a key={ch.name}  href={routeForListing({ kind: "channel", name: ch.name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "channel", name: ch.name }); }} className="relative block overflow-hidden rounded-xl text-left transition active:scale-[0.98]" style={{ aspectRatio: "16/9", background: `linear-gradient(135deg, ${(ch.g ?? cardGradientFor(ch.name))[0]}, ${(ch.g ?? cardGradientFor(ch.name))[1]})` }} aria-label={`Channel ${ch.name}`}>
                  <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" aria-hidden="true" />
                  <span className="absolute inset-x-3 bottom-2.5">
                    <span className="font-display line-clamp-1 text-sm font-extrabold text-white">{ch.name}</span>
                    <span className="block text-xs text-zinc-300">{ch.videos} video{Number(ch.videos) === 1 ? "" : "s"}</span>
                  </span>
                </a>
              ))}
            </div>
            <Pagination page={safeChannelPage} total={totalChannelPages} nextLabel={btnLabel("next", "Next")} onChange={(p) => { setChannelPage(p); scrollTopInstant(); }} />
          </section>
        )}

        {/* ===== CATEGORIES ===== */}
        {!notFound && !historyView && !current && !listing && tab === "categories" && (
          <section className="pt-5" aria-label="Categories">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--dim)]">
              <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-0.5 hover:text-white">Home</a>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-zinc-200">Categories</span>
            </nav>
            <h1 className="font-display mt-3 text-xl font-black text-white sm:text-2xl">Video Categories</h1>
            <p className="mt-1 text-[13px] text-[var(--dim)]">{categories.length} categories</p>
            {categoriesQ.isError && !categoriesQ.data && (
              <div className="py-10 text-center">
                <p className="font-semibold text-white">The categories could not be loaded.</p>
                <button type="button" onClick={() => { void categoriesQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
              </div>
            )}
            <div className="mx-auto mt-3 grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
              {categories.map((c) => {
                const top = c.cover ? toVideo(c.cover) : null;
                return (
                  <a key={c.name}  href={routeForListing({ kind: "category", name: c.name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: c.name }); }} className="group block w-full text-left transition active:scale-[0.99]" aria-label={`${c.name}, ${c.count} videos`}>
                    {top ? (
                      <span className="relative block">
                        <Thumb v={top} alt={c.name} />
                        <span className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-xl bg-gradient-to-t from-black/85 to-transparent px-4 pb-9 pt-10 text-white">
                          <span className="font-display block text-lg font-black">{c.name}</span>
                          <span className="text-sm text-zinc-300">{c.count} videos</span>
                        </span>
                      </span>
                    ) : (
                      <span className="flex items-center justify-between rounded-xl bg-[var(--surface)] px-4 py-4">
                        <span className="text-sm font-bold text-white">{c.name}</span>
                        <span className="text-xs text-[var(--dim)]">{c.count}</span>
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
            <button type="button" onClick={() => flash(`All ${categories.length} categories are shown above`)} className="mt-6 w-full rounded-full border border-[var(--border)] py-3.5 font-bold text-white">All {categories.length} categories</button>
            <a  href={routeForTab("creators")}  onClick={(e) => { e.preventDefault(); goTab("creators"); }} className="flex w-full items-baseline justify-between border-b border-[var(--border)] py-4 text-left"><span className="text-sm text-white">Models</span><span className="text-[var(--dim)]">{siteQ.data?.modelCount ?? ""}</span></a>
            <a  href={routeForTab("channels")}  onClick={(e) => { e.preventDefault(); goTab("channels"); }} className="flex w-full items-baseline justify-between border-b border-[var(--border)] py-4 text-left"><span className="text-sm text-white">Channels</span><span className="text-[var(--dim)]">{siteQ.data?.channelCount ?? ""}</span></a>
            <a  href={routeForTab("tags")}  onClick={(e) => { e.preventDefault(); goTab("tags"); }} className="flex w-full items-baseline justify-between border-b border-[var(--border)] py-4 text-left"><span className="text-sm text-white">All tags</span><span className="text-[var(--dim)]">{siteQ.data?.tagCount ?? ""}</span></a>

          </section>
        )}

        {/* ===== TAGS ===== */}
        {!notFound && !historyView && !current && !listing && tab === "tags" && (
          <section className="pt-5" aria-label="Tags">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--dim)]">
              <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-0.5 hover:text-white">Home</a>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-zinc-200">Tags</span>
            </nav>
            <h1 className="font-display mt-3 text-xl font-black text-white sm:text-2xl">Tags</h1>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {LETTERS.map((l) => (
                <button key={l} type="button" aria-pressed={letter === l} aria-label={l === "Popular" ? "Popular tags" : `Tags starting with ${l}`} onClick={() => { setLetter(l); scrollTopInstant(); }} className={`flex items-center justify-center font-semibold ${l === "Popular" ? "rounded-full px-5" : "h-11 w-11 rounded-full text-sm"} ${letter === l ? "bg-white text-black" : "bg-[var(--surface2)] text-white"}`} style={l === "Popular" ? { height: 48 } : undefined}>
                  {l}
                </button>
              ))}
            </div>
            <div className="mt-6">
              {tagsQ.isError && !tagsQ.data ? (
                <div className="py-10 text-center">
                  <p className="font-semibold text-white">The tags could not be loaded.</p>
                  <button type="button" onClick={() => { void tagsQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
                </div>
              ) : shownTags.length === 0 && !tagsQ.isPending ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-[var(--dim)]">No tags under “{letter}” in the catalog yet.</p>
                  <button type="button" onClick={() => { setLetter("Popular"); scrollTopInstant(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-white transition active:scale-95">Browse popular tags</button>
                </div>
              ) : shownTags.map((t) => (
                <a key={t.name}  href={routeForListing({ kind: "tag", name: t.name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "tag", name: t.name }); }} className="flex w-full items-baseline justify-between border-b border-[var(--border)] py-3.5 text-left transition active:bg-[var(--surface)]">
                  <span className="text-sm lowercase text-white">{t.name}</span>
                  <span className="text-[var(--dim)]">{t.count.toLocaleString()}</span>
                </a>
              ))}
            </div>
          </section>
        )}

        {/* ===== MODELS ===== */}
        {!notFound && !historyView && !current && !listing && tab === "creators" && (
          <section className="pt-5" aria-label="Models">
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--dim)]">
              <a  href={routeForTab("home")}  onClick={(e) => { e.preventDefault(); goTab("home"); }} className="py-0.5 hover:text-white">Home</a>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-zinc-200">Models</span>
            </nav>
            <h1 className="font-display mt-3 text-xl font-black leading-tight text-white sm:text-2xl">Models with the Most Videos</h1>
            <p className="mt-1 text-[13px] text-[var(--dim)]">{modelsTotal} models</p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {LETTERS.map((l) => (
                <button key={l} type="button" aria-pressed={modelLetter === l} aria-label={l === "Popular" ? "Most popular models" : `Models starting with ${l}`} onClick={() => { setModelLetter(l); setModelPage(1); scrollTopInstant(); }} className={`flex items-center justify-center font-semibold ${l === "Popular" ? "rounded-full px-5" : "h-11 w-11 rounded-full text-sm"} ${modelLetter === l ? "bg-white text-black" : "bg-[var(--surface2)] text-white"}`} style={l === "Popular" ? { height: 48 } : undefined}>
                  {l}
                </button>
              ))}
            </div>
            {modelsQ.isError && !modelsQ.data && (
              <div className="py-10 text-center">
                <p className="font-semibold text-white">The models could not be loaded.</p>
                <button type="button" onClick={() => { void modelsQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
              </div>
            )}
            {!modelsQ.isPending && modelsTotal === 0 && !modelsQ.isError && (
              <div className="py-10 text-center">
                <p className="text-sm text-[var(--dim)]">No models under “{modelLetter}” in the catalog yet.</p>
                <button type="button" onClick={() => { setModelLetter("Popular"); setModelPage(1); scrollTopInstant(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-white transition active:scale-95">Browse popular models</button>
              </div>
            )}
            <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
              {modelSlice.map((c) => (
                <div key={c.name} className="flex flex-col items-center text-center">
                  <a  href={routeForListing({ kind: "creator", name: c.name })} aria-label={`Videos by ${c.name}`}  onClick={(e) => { e.preventDefault(); openListing({ kind: "creator", name: c.name }); }} className="transition active:scale-95"><Avatar size={200} photo={c.photo} alt={c.name} /></a>
                  <span className="mt-2.5 text-sm font-bold text-white">{c.name}</span>
                  <span className="text-xs text-[var(--dim)]">{c.videos} videos</span>
                </div>
              ))}
            </div>
            {modelsTotal > 0 && <Pagination page={safeModelPage} total={totalModelPages} nextLabel={btnLabel("next", "Next")} onChange={(p) => { setModelPage(p); scrollTopInstant(); }} />}
          </section>
        )}

        {/* ===== PROFILE ===== */}
        {!notFound && !historyView && !current && !listing && tab === "profile" && (
          <section className="pt-5" aria-label="Your library">
            <h1 className="font-display text-xl font-black text-white sm:text-2xl">Your library</h1>
            {libraryQ.isError && !libraryQ.data && (history.length > 0 || likes.length > 0 || saves.length > 0) && (
              <div className="py-10 text-center">
                <p className="font-semibold text-white">Your library could not be loaded.</p>
                <button type="button" onClick={() => { void libraryQ.refetch(); }} className="mt-4 rounded-full bg-[var(--accent)] px-6 py-2.5 font-bold text-white">Retry</button>
              </div>
            )}
            {([
              { title: "History", keys: history, empty: "Nothing watched yet. Videos you play on this device appear here.", clear: true },
              { title: "Liked", keys: likes, empty: "Tap Like on any video and it will show up here." },
              { title: "Watch later", keys: saves, empty: "Tap Save on any video to watch it later." },
            ] as const).map((sec) => (
              <div key={sec.title} className="mt-7">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-xl font-extrabold text-white">{sec.title}</h2>
                  {adminToken && "clear" in sec && sec.keys.length > 0 && <button type="button" onClick={() => clearHist.mutate()} className="flex items-center gap-1 py-1 text-sm text-[var(--dim)]"><Icon n="trash" size={15} tone="accent" /> Clear</button>}
                </div>
                {sec.keys.length === 0 ? <p className="mt-2 text-[var(--dim)]">{sec.empty}</p> : (
                  <div className="mt-3 mx-auto grid w-full max-w-[760px] grid-cols-1 gap-6 lg:max-w-none lg:grid-cols-2 xl:grid-cols-3">
                    {sec.keys.map((id) => { const v = libraryById.get(id); return v ? <VideoCard key={id} v={v} onOpen={openVideo} liked={likes.includes(v.id)} onToggleLike={() => toggle.mutate({ kind: "like", itemKey: v.id })} onOpenListing={openListing} /> : null; })}
                  </div>
                )}
              </div>
            ))}
            <div className="mt-7">
              <h2 className="font-display text-xl font-extrabold text-white">Following</h2>
              {follows.length === 0 ? <p className="mt-2 text-[var(--dim)]">No followed models.</p> : (
                <div className="mt-3 flex flex-wrap gap-4">
                  {follows.map((name) => { const c = libraryCreators.get(name); return c ? (
                    <a key={name}  href={routeForListing({ kind: "creator", name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "creator", name }); }} className="flex flex-col items-center gap-1.5 transition active:scale-95"><Avatar size={64} photo={c.photo} alt={name} /><span className="max-w-[90px] text-center text-sm font-semibold text-white">{name}</span></a>
                  ) : null; })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ===== Footer (also on the video page) =====
            Gated on the site data being ready. PageSpeed 2026-11-27:
            the footer caused the entire remaining 0.176 CLS — it paints
            in the viewport while the home sections are still loading,
            then gets pushed down as they render above it. Mounting it
            only once the content above it is settled means it never
            moves. On a failed fetch it still shows (isError), so the
            footer is never missing forever.
            PageSpeed 2026-11-29 (21:50, Production): the same thing
            now happens on a video deep link — mobile video CLS 0.183,
            sole source the footer. siteQ resolves before videoQ, so
            the footer paints in the viewport during route-loading,
            then the whole video page (player, tags, Up next, More
            like this, Because, Trending) mounts above it and pushes
            it down. On a video route the footer therefore also waits
            for videoQ to settle (data or error); it then mounts below
            the settled content and never moves. A missing video still
            settles videoQ (success with no video / error), so the
            footer still shows. */}
        {(siteQ.data || siteQ.isError) && (!videoId || videoQ.data || videoQ.isError) && (
        <footer className="mt-12 border-t border-[var(--border)] pt-5 text-[13px] text-[var(--dim)]">
          <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Footer">
            <a  href={routeForTab("categories")}  onClick={(e) => { e.preventDefault(); goTab("categories"); }} className="py-1">Categories</a>
            <a  href={routeForTab("creators")}  onClick={(e) => { e.preventDefault(); goTab("creators"); }} className="py-1">Models</a>
            <a  href={routeForTab("channels")}  onClick={(e) => { e.preventDefault(); goTab("channels"); }} className="py-1">Channels</a>
            <a href="/dmca" onClick={(e) => { e.preventDefault(); setReportUrl(""); openLegal("dmca"); }} className="py-1">Content removal</a>
            <a  href="/2257"  onClick={(e) => { e.preventDefault(); openLegal("2257"); }} className="py-1">2257</a>
            <a href="/dmca" onClick={(e) => { e.preventDefault(); setReportUrl(""); openLegal("dmca"); }} className="py-1">DMCA</a>
            <a  href="/terms"  onClick={(e) => { e.preventDefault(); openLegal("terms"); }} className="py-1">Terms</a>
            <a  href="/privacy"  onClick={(e) => { e.preventDefault(); openLegal("privacy"); }} className="py-1">Privacy</a>
            <a  href="/about"  onClick={(e) => { e.preventDefault(); openLegal("about"); }} className="py-1">About</a>
            <a  href="/contact"  onClick={(e) => { e.preventDefault(); openLegal("contact"); }} className="py-1">Contact</a>
          </nav>
          {texts.footerText ? <p className="mt-4 leading-relaxed">{texts.footerText}</p> : null}
          <p className="mt-4 leading-relaxed">© {new Date().getFullYear()} {texts.siteName || "DESI PORN"}. All rights reserved. All models are 18 years of age or older. This site is intended for adults only — you must be 18 or older (or the age of majority in your country) to use it.</p>
        </footer>
        )}
      </main>

      {/* ===== Menu drawer (mobile + desktop) ===== */}
      {drawer && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-label="Site menu">
          <button type="button" aria-label="Close menu" onClick={() => setDrawer(false)} className="absolute inset-0 bg-black/70" />
          <div className="absolute inset-y-0 left-0 w-[86vw] max-w-sm overflow-y-auto bg-[#0a0a0a] px-5 pb-28 pt-4">
            <div className="flex items-center justify-between">
              <LogoText text={texts.logoText ?? "DESI PORN"} />
              <button type="button" aria-label="Close menu" onClick={() => setDrawer(false)} className="p-2 text-white"><Icon n="x" tone="accent" /></button>
            </div>
            <p className="mt-4 text-sm font-bold tracking-[0.14em] text-[var(--dim)]">VIDEOS</p>
            <div className="mt-1 divide-y divide-[var(--border)] border-b border-[var(--border)]">
              <a href="/latest-updates" onClick={(e) => { e.preventDefault(); setFeed("New"); openListing({ kind: "feed", name: "New" }); }} className="flex w-full items-center justify-between py-3.5 text-left text-sm text-white">Latest <span className="text-[var(--dim)]">›</span></a>
              <a href="/top-rated" onClick={(e) => { e.preventDefault(); setFeed("Top rated"); openListing({ kind: "feed", name: "Top rated" }); }} className="flex w-full items-center justify-between py-3.5 text-left text-sm text-white">Top Rated <span className="text-[var(--dim)]">›</span></a>
              <a href="/most-popular" onClick={(e) => { e.preventDefault(); setFeed("Trending"); openListing({ kind: "feed", name: "Trending" }); }} className="flex w-full items-center justify-between py-3.5 text-left text-sm text-white">Most Viewed <span className="text-[var(--dim)]">›</span></a>
            </div>
            <div className="mt-2 divide-y divide-[var(--border)] border-y border-[var(--border)]">
              <a href="/history" onClick={(e) => { e.preventDefault(); openHistory(); }} className="flex w-full items-center gap-3.5 py-3.5 text-left text-sm text-white"><Icon n="history" tone="accent" /> History</a>
              <a  href={routeForTab("profile")}  onClick={(e) => { e.preventDefault(); goTab("profile"); }} className="flex w-full items-center gap-3.5 py-3.5 text-left text-sm text-white"><Icon n="like" tone="accent" /> Liked</a>
              <a  href={routeForTab("profile")}  onClick={(e) => { e.preventDefault(); goTab("profile"); }} className="flex w-full items-center gap-3.5 py-3.5 text-left text-sm text-white"><Icon n="bell" tone="accent" /> Following</a>
              <a  href={routeForTab("profile")}  onClick={(e) => { e.preventDefault(); goTab("profile"); }} className="flex w-full items-center gap-3.5 py-3.5 text-left text-sm text-white"><Icon n="bookmark" tone="accent" /> Watch later</a>
            </div>
            <p className="mt-6 text-sm font-bold tracking-[0.14em] text-[var(--dim)]">CATEGORIES</p>
            <div className="mt-1 grid grid-cols-2 gap-x-6">
              {drawerCats.map((c) => (
                <a key={c.name}  href={routeForListing({ kind: "category", name: c.name })}  onClick={(e) => { e.preventDefault(); openListing({ kind: "category", name: c.name }); }} className="flex items-baseline justify-between border-b border-[var(--border)] py-3 text-left">
                  <span className="text-sm text-white">{c.name}</span><span className="text-xs text-[var(--dim)]">{c.count}</span>
                </a>
              ))}
            </div>
            <a  href={routeForTab("categories")}  onClick={(e) => { e.preventDefault(); goTab("categories"); }} className="mt-6 w-full rounded-full border border-[var(--border)] py-3 font-bold text-white">All {siteCategories.length} categories</a>
            <div className="mt-2 divide-y divide-[var(--border)] border-b border-[var(--border)]">
              <a  href={routeForTab("creators")}  onClick={(e) => { e.preventDefault(); goTab("creators"); }} className="flex w-full items-baseline justify-between py-4 text-left"><span className="text-sm text-white">Models</span><span className="text-[var(--dim)]">{siteQ.data?.modelCount ?? ""}</span></a>
              <a  href={routeForTab("channels")}  onClick={(e) => { e.preventDefault(); goTab("channels"); }} className="flex w-full items-baseline justify-between py-4 text-left"><span className="text-sm text-white">Channels</span><span className="text-[var(--dim)]">{siteQ.data?.channelCount ?? ""}</span></a>
              <a  href={routeForTab("tags")}  onClick={(e) => { e.preventDefault(); goTab("tags"); }} className="flex w-full items-baseline justify-between py-4 text-left"><span className="text-sm text-white">All tags</span><span className="text-[var(--dim)]">{siteQ.data?.tagCount ?? ""}</span></a>
            </div>

            <nav className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--dim)]" aria-label="Legal">
              <a href="/dmca" onClick={(e) => { e.preventDefault(); setReportUrl(""); openLegal("dmca"); }} className="py-1">Content removal</a>
              <a  href="/2257"  onClick={(e) => { e.preventDefault(); openLegal("2257"); }} className="py-1">2257</a>
              <a href="/dmca" onClick={(e) => { e.preventDefault(); setReportUrl(""); openLegal("dmca"); }} className="py-1">DMCA</a>
              <a  href="/terms"  onClick={(e) => { e.preventDefault(); openLegal("terms"); }} className="py-1">Terms</a>
              <a  href="/privacy"  onClick={(e) => { e.preventDefault(); openLegal("privacy"); }} className="py-1">Privacy</a>
              <a  href="/about"  onClick={(e) => { e.preventDefault(); openLegal("about"); }} className="py-1">About</a>
              <a  href="/contact"  onClick={(e) => { e.preventDefault(); openLegal("contact"); }} className="py-1">Contact</a>
            </nav>
          </div>
        </div>
      )}

      {/* ===== Filters drawer (right slide-over) ===== */}
      {filtersOpen && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-label="Filters">
          <button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)} className="absolute inset-0 bg-black/70" />
          <div className="absolute inset-y-0 right-0 flex w-[92vw] max-w-[380px] flex-col bg-[#111111]">
            <div className="flex items-center justify-between px-5 py-4">
              <h2 className="font-display text-xl font-extrabold text-white">Filters</h2>
              <button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)} className="p-2 text-white"><Icon n="x" tone="accent" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 pb-5">
              {([
                { label: "Length", key: "len" as const, options: ["Any", "Under 5 min", "5–10 min", "10–20 min", "20–40 min", "Over 40 min"] },
                { label: "Quality", key: "quality" as const, options: ["Any", "Full HD 1080p"] },
                { label: "Added", key: "added" as const, options: ["Any time", "Today", "This week", "This month", "This year"] },
              ]).map((group) => (
                <div key={group.key} className="mt-4">
                  <p className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">{group.label}</p>
                  <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={group.label}>
                    {group.options.map((o) => (
                      <button key={o} type="button" role="radio" aria-checked={draftFilters[group.key] === o} onClick={() => setDraftFilters({ ...draftFilters, [group.key]: o })} className={`rounded-full px-4 py-2 text-sm font-semibold transition active:scale-95 ${draftFilters[group.key] === o ? "border border-[var(--accent)] text-[var(--accent)]" : "bg-[var(--surface2)] text-white"}`}>{o}</button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="mt-6">
                <p className="text-sm font-bold uppercase tracking-wide text-[var(--dim)]">Categories</p>
                <p className="mt-1 text-[13px] text-[var(--dim)]">Tap once to include, twice to exclude.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {siteCategories.slice(0, 24).map((c) => {
                    const inc = draftFilters.incl.includes(c.name);
                    const exc = draftFilters.excl.includes(c.name);
                    return (
                      <button key={c.name} type="button" aria-pressed={inc} aria-label={`${c.name}${exc ? " (excluded)" : inc ? " (included)" : ""}`} onClick={() => {
                        if (!inc && !exc) setDraftFilters({ ...draftFilters, incl: [...draftFilters.incl, c.name] });
                        else if (inc) setDraftFilters({ ...draftFilters, incl: draftFilters.incl.filter((x) => x !== c.name), excl: [...draftFilters.excl, c.name] });
                        else setDraftFilters({ ...draftFilters, excl: draftFilters.excl.filter((x) => x !== c.name) });
                      }} className={`rounded-full px-3.5 py-2 text-sm font-semibold transition active:scale-95 ${inc ? "bg-[var(--accent)] text-white" : exc ? "border border-red-500 text-red-400 line-through" : "bg-[var(--surface2)] text-white"}`}>{c.name}</button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex gap-3 border-t border-[var(--border)] px-5 py-4">
              <button type="button" onClick={() => setDraftFilters(NO_FILTERS)} className="flex-1 rounded-full border border-[var(--border)] py-3 font-bold text-white">Clear all</button>
              <button type="button" onClick={() => { setAppliedFilters(draftFilters); setFiltersOpen(false); goPage(1); scrollTopInstant(); }} className="flex-1 rounded-full bg-[var(--accent)] py-3 font-bold text-white">Show results</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== Notice toast ===== */}
      {notice && (
        <div role="status" className="fixed inset-x-4 bottom-24 z-[70] mx-auto max-w-md rounded-xl bg-white px-4 py-3 text-center text-sm font-semibold text-black shadow-xl md:bottom-28">{notice}</div>
      )}

      {/* ===== Cookie banner (fixed overlay above the bottom tab bar) =====
          PageSpeed 2026-11-27: the in-flow banner caused the ENTIRE
          0.39 CLS — it paints in the viewport while the home sections
          are still loading, then gets pushed down as they render above
          it. Fixed positioning takes it out of the flow, so it can
          appear or be dismissed without moving anything. It sits above
          the tab bar on mobile (bottom-24, same as the notice toast)
          and at the very bottom on desktop, where there is no tab bar;
          the choice still persists. */}
      {/* !siteQ.isPending: the banner text comes from siteQ (admin
          texts). While siteQ is pending, texts is the DEFAULT_TEXTS
          fallback, whose cookie text is shorter than the live admin
          text — the banner rendered short, then grew when siteQ
          landed, and its top edge (anchored at bottom-24) moved
          (mobile CLS 0.08). Wait until siteQ settles so the banner
          appears once with its final text; it is fixed and new, so
          appearing late moves nothing. */}
      {!cookieChoice && !siteQ.isPending && (
        <div className="fixed inset-x-0 bottom-24 z-[60] mx-auto w-full max-w-6xl px-4 md:bottom-0">
          <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl sm:flex-row sm:items-center" role="region" aria-label="Cookie notice">
            <p className="flex-1 text-sm leading-relaxed text-zinc-200">{texts.cookieText} <a  href="/privacy"  onClick={(e) => { e.preventDefault(); openLegal("privacy"); }} className="font-semibold text-[var(--accent)]">Privacy</a></p>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => chooseCookie("ok")} className="rounded-full bg-[var(--accent)] px-7 py-2.5 font-bold text-white">OK</button>
              <button type="button" onClick={() => chooseCookie("reject")} className="rounded-full border border-[var(--border)] px-6 py-2.5 font-bold text-white">Reject</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== AGE GATE (item 22) — 18+ confirmation on first entry.
          A client overlay only: the page loads behind it and the
          server-rendered meta is untouched, so crawlers still read the
          site normally. Remembered in localStorage (pv-age). ===== */}
      {!ageOk && (
        <div role="dialog" aria-modal="true" aria-label="Age confirmation" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 px-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-2xl">
            <div className="flex items-center justify-center"><LogoText text={texts.logoText ?? "DESI PORN"} size={26} /></div>
            <p className="mt-5 text-lg font-bold text-white">Are you 18 or older?</p>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">This site contains adult content intended only for adults. By entering, you confirm that you are at least 18 years old (or the age of majority in your jurisdiction) and that you agree to our Terms and Privacy Policy.</p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button type="button" onClick={confirmAge} className="rounded-full bg-[var(--accent)] py-3 font-bold text-white transition active:scale-95">Yes, I am 18 or older — Enter</button>
              <button type="button" onClick={() => { window.location.href = "https://www.google.com"; }} className="rounded-full border border-[var(--border)] py-3 font-bold text-white transition active:scale-95">No, take me out</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== BOTTOM TAB BAR — mobile only (item 21): desktop has the
          header nav, so the tab bar is hidden from md: up. ===== */}
      <nav aria-label="Main" className={`fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border)] bg-[var(--surface)]/97 pb-safe backdrop-blur transition-transform duration-300 md:hidden ${chromeHidden ? "translate-y-full" : ""}`}>
        <div className="mx-auto grid max-w-6xl grid-cols-5 px-2">
          {bottomTabs.map((t) => {
            const active = navActive === t.key && !drawer;
            return (
              <a key={t.key} href={routeForTab(t.key)} aria-label={t.label} aria-current={active ? "page" : undefined} onClick={(e) => { e.preventDefault(); goTab(t.key); }} className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-semibold transition active:scale-90 ${active ? "text-[var(--accent)]" : "text-zinc-400"}`}>
                {active && <span className="absolute inset-x-6 top-0 h-[3px] rounded-b bg-[var(--accent)]" />}
                <span className="relative">
                  <Icon n={t.icon} size={23} tone="accent" />
                  {t.key === "profile" && (likes.length + saves.length) > 0 && <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-black text-white">{likes.length + saves.length}</span>}
                </span>
                {t.label}
              </a>
            );
          })}
        </div>
      </nav>
      <PopupAd ad={ads.popup} />
      </>
      )}
    </div>
  );
}
