/**
 * Usage statistics, through our own Umami server. Umami sets no cookies and stores nothing on the
 * visitor's device, so there is no cookie notice. Never send names, emails or member ids: events
 * carry what was done (a search, a like, a swipe), not who did it.
 *
 * The script's automatic page views are off: trackPage sends them, so a member's name never
 * leaves the browser as part of a profile address or title.
 */

const UMAMI_SRC = "https://umami-kips-u25134.vm.elestio.app/script.js";
const UMAMI_WEBSITE_ID = "a0ff33a1-246c-463a-a297-da1e6c354dd2";
/** The only hosts that report; localhost and preview deployments stay out of the statistics. */
const UMAMI_DOMAINS = ["www.oburpedia.xyz", "oburpedia.xyz"];
/** Calls kept while the script loads; when it never does (an ad blocker), the rest are dropped. */
const MAX_WAITING = 50;

type Payload = Record<string, unknown>;
declare global {
  interface Window {
    umami?: { track: (build: (defaults: Payload) => Payload) => unknown };
  }
}

let started = false;
let waiting: Payload[] = [];
let signedIn: boolean | null = null;
let lastUrl: string | null = null;

function send(payload: Payload) {
  if (!started) return;
  if (!window.umami) {
    if (waiting.length < MAX_WAITING) waiting.push(payload);
    return;
  }
  try {
    window.umami.track((defaults) => ({ ...defaults, ...payload }));
  } catch {
    /* statistics are optional */
  }
}

/** Loads the script once. Page views are sent by trackPage (the app is a single-page app). */
export function initAnalytics(host = window.location.hostname): boolean {
  if (started) return true;
  if (!UMAMI_DOMAINS.includes(host)) return false;
  started = true;
  const s = document.createElement("script");
  s.async = true;
  s.src = UMAMI_SRC;
  s.dataset.websiteId = UMAMI_WEBSITE_ID;
  s.dataset.domains = UMAMI_DOMAINS.join(",");
  s.dataset.autoTrack = "false";
  s.onload = () => {
    const queued = waiting;
    waiting = [];
    queued.forEach(send);
  };
  document.head.appendChild(s);
  return true;
}

export type EventParams = Record<
  string,
  string | number | boolean | null | undefined
>;

/** Drops empty values and trims text to 100 characters. */
export function cleanParams(
  params: EventParams = {},
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "") continue;
    out[k] = typeof v === "string" ? v.slice(0, 100) : v;
  }
  return out;
}

/** Pages whose address is a member's own space; their paths are reported without the member's name. */
export function pagePath(path: string): string {
  return path.replace(/^\/u\/[^/?#]+/, "/u/:username");
}

/** The address and title to report: no member name, and of the query only the campaign tags. */
function pageInfo(path: string, search: string): Payload {
  const p = pagePath(path);
  const utm = new URLSearchParams(
    [...new URLSearchParams(search)].filter(([k]) => k.startsWith("utm_")),
  ).toString();
  return {
    url: p + (utm ? `?${utm}` : ""),
    title: p === path ? document.title : "Member profile",
  };
}

export function track(name: string, params?: EventParams) {
  const data = cleanParams(params);
  if (signedIn !== null) data.signed_in = signedIn;
  send({
    ...pageInfo(window.location.pathname, ""),
    referrer: "",
    name,
    data,
  });
}

export function trackPage(path: string, search: string) {
  const page = pageInfo(path, search);
  // The site the visitor came from counts once; after that, the page before this one.
  send(lastUrl === null ? page : { ...page, referrer: lastUrl });
  lastUrl = String(page.url);
}

/** A search term as it is worth counting: trimmed, single-spaced, lower case. Empty means "no search". */
export function searchTerm(q: string | null | undefined): string {
  return (q ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("tr")
    .slice(0, 100);
}

export function setSignedIn(value: boolean) {
  signedIn = value;
}

export interface ListQuery {
  q: string;
  /** Types and tags, e.g. ["place:shop", "recipe"]. */
  filters: string[];
  img?: boolean;
  link?: boolean;
  sort?: string;
}

/**
 * What a finished search or filter is reported as: "search" when words were typed (in
 * search_term), "filter" when only types or flags were picked, nothing for the
 * plain feed. `key` identifies the query so the same one is counted once, not on every re-render.
 */
export function listEvent(
  where: string,
  query: ListQuery,
  results: number,
): { key: string; name: string; params: EventParams } | null {
  const term = searchTerm(query.q);
  const filters = [...query.filters].sort().join(",");
  const flags = [query.img ? "with_image" : "", query.link ? "with_link" : ""]
    .filter(Boolean)
    .join(",");
  if (!term && !filters && !flags) return null;
  const params: EventParams = {
    where,
    filters,
    flags,
    sort: query.sort,
    results,
    no_results: results === 0,
  };
  if (term) params.search_term = term;
  return {
    key: [where, term, filters, flags].join("|"),
    name: term ? "search" : "filter",
    params,
  };
}

/** True just after an account was made: the first time the site sees its new member, not on a refresh. */
export function isNewAccount(createdAt: Date | number | null | undefined, now = Date.now()): boolean {
  if (!createdAt) return false;
  const [nav] = (performance.getEntriesByType?.("navigation") ?? []) as PerformanceNavigationTiming[];
  return now - Number(createdAt) < 2 * 60 * 1000 && nav?.type !== "reload";
}
