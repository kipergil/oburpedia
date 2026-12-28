import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanParams, listEvent, pagePath, searchTerm } from "./analytics";

describe("search terms", () => {
  it("are counted the same however they were typed", () => {
    expect(searchTerm("  Sucuk   Kahvaltı ")).toBe("sucuk kahvaltı");
    expect(searchTerm("İSKENDER")).toBe("iskender");
    expect(searchTerm(undefined)).toBe("");
  });
});

describe("listEvent", () => {
  it("reports typed words as a search, with the results count", () => {
    const ev = listEvent(
      "feed",
      { q: " Simit ", filters: ["place:bakery"], sort: "best" },
      0,
    );
    expect(ev?.name).toBe("search");
    expect(ev?.params).toMatchObject({
      search_term: "simit",
      filters: "place:bakery",
      results: 0,
      no_results: true,
      where: "feed",
    });
  });

  it("reports types or flags without words as a filter", () => {
    const ev = listEvent("feed", { q: "", filters: ["recipe"], img: true }, 12);
    expect(ev?.name).toBe("filter");
    expect(ev?.params.search_term).toBeUndefined();
    expect(ev?.params.flags).toBe("with_image");
  });

  it("reports nothing for the plain list", () => {
    expect(listEvent("feed", { q: "  ", filters: [] }, 2700)).toBeNull();
  });

  it("gives the same query the same key, whatever the order of its filters", () => {
    const a = listEvent("feed", { q: "x", filters: ["a", "b"] }, 1)!;
    const b = listEvent("feed", { q: "X", filters: ["b", "a"] }, 5)!;
    expect(a.key).toBe(b.key);
  });
});

describe("pagePath", () => {
  it("leaves a member's name out of profile addresses", () => {
    expect(pagePath("/u/kipergil")).toBe("/u/:username");
    expect(pagePath("/p/123")).toBe("/p/123");
  });
});

describe("cleanParams", () => {
  it("drops empty values and keeps text within 100 characters", () => {
    expect(
      cleanParams({
        a: "",
        b: null,
        c: undefined,
        d: 0,
        e: false,
        f: "x".repeat(150),
      }),
    ).toEqual({ d: 0, e: false, f: "x".repeat(100) });
  });
});

describe("sending to Umami", () => {
  const script = () => document.head.querySelector("script");
  /** Stands in for the loaded script; collects what would be sent. */
  function loadUmami() {
    const sent: Record<string, unknown>[] = [];
    window.umami = {
      track: (build) => sent.push(build({ website: "w", url: "/raw", referrer: "https://example.com/" })),
    };
    script()!.onload!(new Event("load"));
    return sent;
  }

  beforeEach(() => {
    vi.resetModules();
    document.head.innerHTML = "";
    document.title = "Oburpedia";
    delete window.umami;
    window.history.replaceState(null, "", "/");
  });

  it("loads nothing outside the live site", async () => {
    const a = await import("./analytics");
    expect(a.initAnalytics("localhost")).toBe(false);
    a.track("like", { item_id: "p1" });
    expect(script()).toBeNull();
  });

  it("loads our own script once, without automatic page views", async () => {
    const a = await import("./analytics");
    a.initAnalytics("www.oburpedia.xyz");
    a.initAnalytics("www.oburpedia.xyz");
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    expect(script()!.src).toBe("https://umami-kips-u25134.vm.elestio.app/script.js");
    expect(script()!.getAttribute("data-auto-track")).toBe("false");
    expect(script()!.getAttribute("data-website-id")).toBeTruthy();
  });

  it("keeps early calls until the script is there, in order", async () => {
    const a = await import("./analytics");
    a.initAnalytics("www.oburpedia.xyz");
    a.setSignedIn(true);
    a.trackPage("/", "?q=simit&utm_source=whatsapp");
    a.track("search", { search_term: "simit", empty: "" });
    const sent = loadUmami();
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ url: "/?utm_source=whatsapp", referrer: "https://example.com/" });
    expect(sent[1]).toMatchObject({ name: "search", data: { search_term: "simit", signed_in: true } });
  });

  it("never sends a member's name, in a page view or an event", async () => {
    const a = await import("./analytics");
    a.initAnalytics("www.oburpedia.xyz");
    const sent = loadUmami();
    window.history.replaceState(null, "", "/u/freda");
    document.title = "Freda · Oburpedia";
    a.trackPage("/u/freda", "");
    a.track("like", { item_id: "p1" });
    a.trackPage("/p/1", "");
    expect(JSON.stringify(sent.slice(0, 2))).not.toMatch(/freda/i);
    expect(sent[0]).toMatchObject({ url: "/u/:username", title: "Member profile" });
    expect(sent[2]).toMatchObject({ url: "/p/1", referrer: "/u/:username" });
  });
});
