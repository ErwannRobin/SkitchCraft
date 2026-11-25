// /download/*: the beta builds, from the R2 bucket bound as RELEASES (filled by .github/workflows/release.yml).
//
//   /download/latest.json         the updater manifest (Tauri static format, plus a `downloads` map)
//   /download/macos|windows|linux|linux-deb
//                                 a redirect to the newest installer for that system
//   /download/<version>/<file>    an installer or update bundle
import { json } from "./shared.js";

const MANIFEST = "latest.json";
const FILE_PATH = /^[0-9][0-9A-Za-z.+-]*\/[0-9A-Za-z][0-9A-Za-z._+-]*$/;
export const PLATFORM_LINKS = new Set(["macos", "windows", "linux", "linux-deb"]);

function notFound() {
  return json({ error: "not_found" }, 404);
}

async function readManifest(bucket) {
  const object = await bucket.get(MANIFEST);
  return object === null ? null : JSON.parse(await object.text());
}

export async function handleDownload(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  const bucket = env.RELEASES;
  if (!bucket) return notFound(); // no bucket bound (local preview, tests)
  const url = new URL(request.url);
  let path;
  try {
    path = decodeURIComponent(url.pathname.slice("/download/".length));
  } catch {
    return notFound(); // malformed escape
  }

  if (path === MANIFEST) {
    const object = await bucket.get(MANIFEST);
    if (object === null) return notFound();
    return new Response(request.method === "HEAD" ? null : object.body, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" },
    });
  }

  if (PLATFORM_LINKS.has(path)) {
    const manifest = await readManifest(bucket);
    const key = manifest?.downloads?.[path];
    if (typeof key !== "string" || !FILE_PATH.test(key)) return notFound();
    return new Response(null, { status: 302, headers: { Location: `/download/${key}`, "Cache-Control": "no-store" } });
  }

  if (!FILE_PATH.test(path) || path.includes("..")) return notFound();
  const object = request.method === "HEAD" ? await bucket.head(path) : await bucket.get(path);
  if (object === null) return notFound();
  const name = path.slice(path.lastIndexOf("/") + 1);
  return new Response(request.method === "HEAD" ? null : object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(object.size),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: object.httpEtag,
    },
  });
}
