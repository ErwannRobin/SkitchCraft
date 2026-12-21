// /github: the home page's "Star on GitHub" link. Answers a redirect to the repository and counts the click for the
// admin page (src/admin.js) under a `click:` key, the way downloads are counted (src/downloads.js): at most once per
// address, link and day, with a hash of the day, the address and the link as the key, so the address itself is not
// stored and no stored value links an address across days. `?src=<tag>` names where the link was posted.
import { clickMeta, json } from "./shared.js";
import { addressKey, hashHex, linkSource, referrerHost } from "./downloads.js";

export const REPOSITORY_URL = "https://github.com/ErwannRobin/SkitchCraft";
/** The outbound links counted, by address. */
export const CLICK_LINKS = { "/github": { target: "github", location: REPOSITORY_URL } };

/** Stores one click, unless this address already followed this link today. Never throws. */
export async function countClick(request, env, target, now = new Date()) {
  try {
    const store = env.WAITLIST;
    if (!store) return;
    const address = addressKey(request.headers.get("CF-Connecting-IP"));
    const day = now.toISOString().slice(0, 10);
    // Without an address (local preview), every click counts.
    const id = address ? await hashHex(`skitchcraft-click:${day}:${address}:${target}`, 12) : crypto.randomUUID();
    const key = `click:${day}:${id}`;
    if (address && (await store.get(key)) !== null) return;
    const record = {
      createdAt: now.toISOString(),
      target,
      source: linkSource(new URL(request.url)),
      referrer: referrerHost(request),
      country: request.cf?.country ?? null,
    };
    await store.put(key, JSON.stringify(record), { metadata: clickMeta(record) });
  } catch (error) {
    console.error("click count failed", error?.name);
  }
}

export async function handleClick(request, env, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  const link = CLICK_LINKS[new URL(request.url).pathname];
  if (request.method === "GET") {
    const counting = countClick(request, env, link.target);
    if (ctx?.waitUntil) ctx.waitUntil(counting);
    else await counting;
  }
  return new Response(null, { status: 302, headers: { Location: link.location, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
