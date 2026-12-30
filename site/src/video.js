// /img/*.mp4: the animated link previews (public/img/og.mp4 and og-<code>.mp4). The static files answer a request for
// a part of a file (`Range`) with the whole of it, and Apple's players may refuse a video served that way: this
// answers with the part.

export const isVideo = (pathname) => /^\/img\/[\w-]+\.mp4$/.test(pathname);

/** The first and last byte that `header` asks for in a file of `size` bytes; null: send it whole; false: out of the file. */
export function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return null; // none, several, or unreadable: a server may ignore those
  if (m[1] && m[2] && Number(m[2]) < Number(m[1])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start < size ? { start, end } : false;
}

export async function handleVideo(request, env) {
  const asset = await env.ASSETS.fetch(request);
  if (asset.status !== 200) return asset;
  const headers = new Headers(asset.headers);
  headers.set("Accept-Ranges", "bytes");
  const asked = request.method === "GET" ? request.headers.get("Range") : null;
  // If-Range: the part is only good with the parts of the same file; otherwise the whole of the new one.
  const known = request.headers.get("If-Range");
  if (!asked || (known && known !== asset.headers.get("ETag"))) return new Response(asset.body, { status: 200, headers });
  const bytes = await asset.arrayBuffer();
  const range = byteRange(asked, bytes.byteLength);
  if (range === null) return new Response(bytes, { status: 200, headers });
  if (range === false) {
    headers.set("Content-Range", `bytes */${bytes.byteLength}`);
    headers.delete("Content-Length");
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${bytes.byteLength}`);
  headers.set("Content-Length", String(range.end - range.start + 1));
  return new Response(bytes.slice(range.start, range.end + 1), { status: 206, headers });
}
