// What makes the site readable by AI agents (see the README, "Agents"):
//   - the pages (/ and /<code>/) answer in Markdown when the request asks for it (Accept: text/markdown), from
//     public/index.md, and say in a Link header where the Markdown, the API catalog and the guide are;
//   - /.well-known/api-catalog lists the API (RFC 9727), described in public/openapi.json.
// public/llms.txt and the Content-Signal lines of public/robots.txt are static files.
import { LANGUAGES } from "../public/locales/index.js";

const PAGES = new Set(["/", ...LANGUAGES.filter((l) => l.code !== "en").map((l) => `/${l.code}/`)]);
const MARKDOWN = "/index.md";
export const API_CATALOG = "/.well-known/api-catalog";
const LINKSET = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';

export const PAGE_LINKS = [
  `<${MARKDOWN}>; rel="alternate"; type="text/markdown"`,
  `<${API_CATALOG}>; rel="api-catalog"`,
  '</openapi.json>; rel="service-desc"; type="application/openapi+json"',
  '</llms.txt>; rel="describedby"; type="text/plain"',
].join(", ");

export const isPage = (pathname) => PAGES.has(pathname);

/** True when the client asks for Markdown (any `text/markdown` in Accept that is not refused with q=0). */
export function wantsMarkdown(request) {
  const accept = request.headers.get("Accept") ?? "";
  return accept.split(",").some((part) => {
    const [type, ...params] = part.trim().toLowerCase().split(";").map((s) => s.trim());
    if (type !== "text/markdown") return false;
    const q = params.find((p) => p.startsWith("q="));
    return q === undefined || Number(q.slice(2)) > 0;
  });
}

/** A page: the HTML from the assets, or its Markdown version. Both vary on Accept and carry the Link header. */
export async function handlePage(request, env) {
  const url = new URL(request.url);
  if (wantsMarkdown(request) && (request.method === "GET" || request.method === "HEAD")) {
    const asset = await env.ASSETS.fetch(new Request(new URL(MARKDOWN, url), { method: request.method }));
    if (asset.ok) {
      const headers = new Headers(asset.headers);
      headers.set("Content-Type", "text/markdown; charset=utf-8");
      headers.set("Content-Language", "en"); // one Markdown version, in English, for every language
      headers.set("Vary", "Accept");
      headers.set("Link", `<${url.origin}${url.pathname}>; rel="canonical"; type="text/html", ${PAGE_LINKS}`);
      headers.delete("Content-Length");
      return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers });
    }
  }
  const asset = await env.ASSETS.fetch(request);
  const response = new Response(asset.body, asset);
  response.headers.append("Vary", "Accept");
  response.headers.append("Link", PAGE_LINKS);
  return response;
}

/** The API catalog (RFC 9727): one linkset entry for the site's public API. */
export function handleApiCatalog(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const { origin } = new URL(request.url);
  const body = JSON.stringify({
    linkset: [
      {
        anchor: `${origin}/api/`,
        "service-desc": [{ href: `${origin}/openapi.json`, type: "application/openapi+json" }],
        "service-doc": [{ href: `${origin}/llms.txt`, type: "text/plain" }],
      },
    ],
  });
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "Content-Type": LINKSET,
      "Cache-Control": "public, max-age=3600",
      Link: `<${origin}${API_CATALOG}>; rel="api-catalog"`,
    },
  });
}
