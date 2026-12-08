// The page below is synthetic. It follows the structure of a Pakistan Post result page; no real parcel is used.
import { describe, expect, it, vi } from "vitest";
import { normalizeArticleId, pakistanPostHtmlToText, pakistanPostProvider, parsePakistanPostText, PAKISTAN_POST_STATUS_MAP } from "../packages/core/src/postal";

const row = (time: string, office: string, text: string) => `<tr><td>&nbsp;</td><td><div>${time}</div></td><td>${office}</td><td>${text}</td></tr>`;
const page = (article: string, body: string) => `<html><body><script>var x="Article Tracking No : AAA00000000"</script><table><tr><td>Article Tracking No :</td><td><span id="LblArticleTrackingNo">${article}</span></td></tr>
<tr><td>Booking Office :</td><td>Synthetic City</td><td>Delivery Office :</td><td>Example Town</td></tr></table><div id="TrackDetailDiv"><table><tr><td>Article Track Detail</td></tr>${body}</table></div></body></html>`;
const events = [
  "<tr><td colspan=4><div>December 01, 2026</div></td></tr>",
  row("6:15 PM", "Synthetic City", "Received at Synthetic City DMO"),
  row("9:40 PM", "Synthetic City", "Dispatch from district mail office Synthetic City to district mail office Example Town (BagID:BAG00000001)"),
  "<tr><td colspan=4><div>December 02, 2026</div></td></tr>",
  row("12:05 AM", "Example Town", "Dispatch from DMO Example Town to delivery office EXAMPLE GPO (BagID:BAG00000002)"),
  row("10:30 AM", "Example Town GPO", "Sent out for delivery"),
  row("12:10 PM", "Example Town GPO", "Undelivered reason : Deposit")
].join("");

describe("Pakistan Post result page", () => {
  it("accepts the two article number forms and nothing else", () => {
    expect(normalizeArticleId(" vpl-0000 0001 ")).toBe("VPL00000001");
    expect(normalizeArticleId("rr123456789pk")).toBe("RR123456789PK");
    for (const value of ["VPL1", "123456789", "VPL00000001&x=1", "", null]) expect(normalizeArticleId(value)).toBeNull();
  });

  it("reads events in Pakistan time from the page HTML", () => {
    const parsed = parsePakistanPostText(pakistanPostHtmlToText(page("VPL00000001", events)), "VPL00000001");
    expect(parsed.ok && parsed.events.map((item) => item.normalized)).toEqual(["IN_TRANSIT", "IN_TRANSIT", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED"]);
    expect(parsed.ok && parsed.events.map((item) => item.occurredAt).slice(0, 3)).toEqual(["2026-12-01T13:15:00.000Z", "2026-12-01T16:40:00.000Z", "2026-12-01T19:05:00.000Z"]);
  });

  it("reads the same page pasted as visible text", () => {
    const pasted = ["Result of your query","","Article Tracking No :\tVPL00000001\t\t","Booking Office :\tSynthetic City","","December 02, 2026","","    \t","10:30 AM","\tExample Town GPO\tSent out for delivery","    \t","2:00 PM","\tExample Town GPO\tSomething new"].join(String.fromCharCode(10));
    const parsed = parsePakistanPostText(pasted, "VPL00000001");
    expect(parsed.ok && parsed.events.map((item) => item.normalized)).toEqual(["OUT_FOR_DELIVERY", "EXCEPTION"]);
  });

  it("refuses another parcel, a missing route, an empty page and unrelated text", () => {
    const reason = (text: string, article = "VPL00000001") => { const result = parsePakistanPostText(text, article); return result.ok ? "OK" : result.reason; };
    expect(reason(pakistanPostHtmlToText(page("VPL00000002", events)))).toBe("ARTICLE_MISMATCH");
    expect(reason(pakistanPostHtmlToText(page("VPL00000001", "<tr><td>Route Not Found</td></tr>")))).toBe("ROUTE_NOT_FOUND");
    expect(reason(pakistanPostHtmlToText(page("VPL00000001", "")))).toBe("NO_EVENTS");
    expect(reason("hello")).toBe("ARTICLE_NOT_SHOWN");
  });

  it("cannot fetch without recorded permission, and makes one bounded request with it", async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request) => new Response(page("VPL00000001", events), { status: 200 }));
    expect(() => pakistanPostProvider("  ", fetcher as typeof fetch)).toThrow("POSTAL_PROVIDER_NOT_AUTHORIZED");
    expect(fetcher).not.toHaveBeenCalled();
    const provider = pakistanPostProvider("SYNTHETIC-PERMISSION", fetcher as typeof fetch);
    expect(await provider.fetchEvents("VPL00000001")).toHaveLength(5);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]![0])).toBe("https://ep.gov.pk/emtts/EPTrack_Live.aspx?ArticleIDz=VPL00000001");
    expect(provider.statusMap).toBe(PAKISTAN_POST_STATUS_MAP);
    await expect(pakistanPostProvider("X", (async () => new Response("down", { status: 503 })) as typeof fetch).fetchEvents("VPL00000001")).rejects.toThrow("POSTAL_HTTP_503");
  });
});
