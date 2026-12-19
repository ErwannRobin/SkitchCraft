// SkitchCraft Cloud (issue #287, 5.3 R): folders and tags of an owner's pictures. Both are private to the owner (the
// device owner, or the account once the device signed in: src/account.js moves them on the merge). They never change
// a public address and never show on a share page. API, under /api/share (bearer device key; routed by src/share.js):
//   GET    /folders                 {folders: [{id, name, parent_id, count, updated_at}]}
//   POST   /folders                 {name, parent_id?} → 201 the folder
//   PATCH  /folders/<id>            {name?, parent_id?} → the folder (no cycle; depth ≤ folderDepth)
//   DELETE /folders/<id>            its pictures and folders move to its parent → 204; ?with_pictures=1 deletes the
//                                   folders inside and every picture in them too
//   GET    /tags                    {tags: [{name, color, count}]}
//   PATCH  /tags/<name>             {name?, color?}: renames (onto an existing name: merges) or recolours → the tag
//   DELETE /tags/<name>             removes it from every picture → 204
// A tag is known by its name (decision 1): percent-encoded in the path, NFC, trimmed, compared without case. Changes
// from two devices: the last write wins on each field; a picture or folder moved into a deleted folder lands in the
// root (an id with no folder reads as the root).
import { json } from "./shared.js";
import { apiError } from "./api-errors.js";
import { randomString } from "./share-ids.js";

const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const iso = (t) => (t ? new Date(t).toISOString() : null);

/** The colours a new tag gets (by its name, so a name has the same colour on every account). `#rrggbb`. */
export const TAG_COLORS = ["#d42a62", "#e8590c", "#e0a100", "#2f9e44", "#0c8599", "#1c7ed6", "#7048e8", "#868e96"];
const COLOR = /^#[0-9a-f]{6}$/i;

export const newFolderId = () => `f_${randomString(14)}`;
const newTagId = () => `t_${randomString(14)}`;

/** The colour a new tag of key `key` gets. */
export function defaultTagColor(key) {
  let h = 0x811c9dc5;
  for (const c of key) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

/** A name as stored: NFC, no control characters, spaces collapsed and trimmed. */
const cleanName = (value) => value.normalize("NFC").replace(/[\p{C}]/gu, " ").replace(/\s+/g, " ").trim();

/**
 * A tag's name and the key it compares by (NFC, then lower case), or throws "invalid_name": not a string, empty, or
 * longer than `max` characters.
 */
export function normaliseTag(value, max) {
  if (typeof value !== "string") throw new Error("invalid_name");
  const name = cleanName(value);
  if (!name || [...name].length > max) throw new Error("invalid_name");
  return { name, key: tagKey(name) };
}

/** How tag names compare: NFC, then lower case (NFC again: lower case can decompose). */
export const tagKey = (name) => name.normalize("NFC").toLowerCase().normalize("NFC");

/** The tags of a change: a full list, duplicates (by key) dropped. Throws "bad_request", "invalid_name" or "too_many_tags". */
export function readTags(value, L) {
  if (!Array.isArray(value)) throw new Error("bad_request");
  const out = new Map();
  for (const v of value) {
    const tag = normaliseTag(v, L.tagNameLength);
    if (!out.has(tag.key)) out.set(tag.key, tag);
  }
  if (out.size > L.tagsPerPicture) throw new Error("too_many_tags");
  return [...out.values()];
}

/** The folder of a change: null (the root) or an id; throws "bad_request". */
export function readFolderId(value) {
  if (value === null) return null;
  if (typeof value !== "string" || value.length > 64) throw new Error("bad_request");
  return value;
}

/** A folder's name, or throws "invalid_name". */
export function folderName(value, L) {
  if (typeof value !== "string") throw new Error("invalid_name");
  const name = cleanName(value);
  if (!name || [...name].length > L.folderNameLength) throw new Error("invalid_name");
  return name;
}

/** `id` when it is one of the owner's folders, else null (the root). */
export async function existingFolder(env, ownerId, id) {
  if (id === null) return null;
  const row = await env.SHARE_DB.prepare("SELECT id FROM folders WHERE id = ? AND owner_id = ?").bind(id, ownerId).first();
  return row ? row.id : null;
}

/**
 * The statements that give the publications `ids` (internal ids) exactly the tags `tags` (from readTags): tags not
 * known yet are created with their default colour. A bounded number of statements, whatever the number of pictures.
 */
export function tagStatements(env, ownerId, ids, tags, t) {
  const db = env.SHARE_DB;
  const list = JSON.stringify(ids);
  const statements = tags.map((tag) =>
    db.prepare("INSERT OR IGNORE INTO tags (id, owner_id, name, name_key, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(newTagId(), ownerId, tag.name, tag.key, defaultTagColor(tag.key), t, t));
  statements.push(db.prepare("DELETE FROM publication_tags WHERE publication_id IN (SELECT value FROM json_each(?))").bind(list));
  if (tags.length) {
    statements.push(db.prepare(
      "INSERT OR IGNORE INTO publication_tags (publication_id, tag_id, created_at) SELECT p.value, t.id, ? FROM json_each(?) p JOIN tags t ON t.owner_id = ? AND t.name_key IN (SELECT value FROM json_each(?))",
    ).bind(t, list, ownerId, JSON.stringify(tags.map((tag) => tag.key))));
  }
  return statements;
}

/**
 * The statements that move a device owner's folders and tags into the account `targetId` when the device signs in
 * (src/account.js, claimDevice). A tag both have (same key) becomes the account's: its pictures keep it.
 */
export function mergeLibraryStatements(db, deviceId, targetId) {
  const same = "SELECT d.id FROM tags d JOIN tags a ON a.owner_id = ? AND a.name_key = d.name_key WHERE d.owner_id = ?";
  return [
    db.prepare(`INSERT OR IGNORE INTO publication_tags (publication_id, tag_id, created_at)
      SELECT pt.publication_id, a.id, pt.created_at FROM publication_tags pt JOIN tags d ON d.id = pt.tag_id JOIN tags a ON a.owner_id = ? AND a.name_key = d.name_key
      WHERE d.owner_id = ?`).bind(targetId, deviceId),
    db.prepare(`DELETE FROM publication_tags WHERE tag_id IN (${same})`).bind(targetId, deviceId),
    db.prepare(`DELETE FROM tags WHERE id IN (${same})`).bind(targetId, deviceId),
    db.prepare("UPDATE tags SET owner_id = ? WHERE owner_id = ?").bind(targetId, deviceId),
    db.prepare("UPDATE folders SET owner_id = ? WHERE owner_id = ?").bind(targetId, deviceId),
  ];
}

// ---- folders ----

const FOLDER_STATUS = { bad_request: 400, invalid_name: 400, too_large: 413, folder_not_found: 404, folder_depth: 409, folder_cycle: 409, too_many_folders: 409 };
const TAG_STATUS = { bad_request: 400, invalid_name: 400, too_large: 413, tag_not_found: 404 };

/** Every folder of the owner, as a map id → row, with parents that no longer exist read as the root. */
async function folderMap(env, ownerId) {
  const { results } = await env.SHARE_DB.prepare("SELECT id, name, parent_id, created_at, updated_at FROM folders WHERE owner_id = ?").bind(ownerId).all();
  const map = new Map(results.map((r) => [r.id, r]));
  for (const r of map.values()) if (r.parent_id !== null && !map.has(r.parent_id)) r.parent_id = null;
  return map;
}

/** How deep a folder is: 1 at the root (0 for the root itself). Stops on a cycle (none should exist). */
function depthOf(map, id) {
  let depth = 0;
  for (let at = id; at !== null && depth <= map.size; at = map.get(at)?.parent_id ?? null) depth++;
  return depth;
}

/** The folder and every folder inside it. */
function subtree(map, id) {
  const children = new Map();
  for (const r of map.values()) if (r.parent_id !== null) (children.get(r.parent_id) ?? children.set(r.parent_id, []).get(r.parent_id)).push(r.id);
  const out = [];
  const todo = [id];
  while (todo.length) {
    const at = todo.pop();
    if (out.includes(at)) continue;
    out.push(at);
    todo.push(...(children.get(at) ?? []));
  }
  return out;
}

/** How many levels a folder holds, itself included (1: no folder inside). */
function heightOf(map, id) {
  const inside = subtree(map, id);
  const base = depthOf(map, id);
  return Math.max(...inside.map((f) => depthOf(map, f))) - base + 1;
}

const describeFolder = (r, count) => ({ id: r.id, name: r.name, parent_id: r.parent_id, count, updated_at: iso(r.updated_at) });

async function folderCounts(env, ownerId) {
  const { results } = await env.SHARE_DB.prepare(
    "SELECT folder_id, COUNT(*) AS n FROM publications WHERE owner_id = ? AND status != 'deleted' AND folder_id IS NOT NULL GROUP BY folder_id",
  ).bind(ownerId).all();
  return new Map(results.map((r) => [r.folder_id, Number(r.n)]));
}

async function readBody(request, max = 16 * 1024) {
  const text = await request.text();
  if (text.length > max) throw new Error("too_large");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("bad_request");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad_request");
  return body;
}

/**
 * /api/share/folders[/<id>]. `owner`: the key's owner or null (a device never seen: no folder yet). `deps`:
 * `{ L, endPublications, ctx }` from src/share.js.
 */
export async function handleFolders(request, env, owner, id, deps) {
  const { L } = deps;
  const method = request.method;
  if (id === null && method !== "GET" && method !== "POST") return apiError("method_not_allowed", 405, { Allow: "GET, POST" });
  if (id !== null && method !== "PATCH" && method !== "DELETE") return apiError("method_not_allowed", 405, { Allow: "PATCH, DELETE" });
  if (id === null && method === "GET") {
    if (!owner) return json({ folders: [] });
    const [map, counts] = await Promise.all([folderMap(env, owner.id), folderCounts(env, owner.id)]);
    const folders = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : 1));
    return json({ folders: folders.map((r) => describeFolder(r, counts.get(r.id) ?? 0)) });
  }
  try {
    if (method === "DELETE") return await deleteFolder(request, env, owner, id, deps);
    const body = await readBody(request);
    if (!owner) throw new Error(method === "POST" ? "not_found" : "folder_not_found");
    const map = await folderMap(env, owner.id);
    const t = now(env);
    if (method === "POST") {
      const name = folderName(body.name, L);
      const parent = body.parent_id === undefined ? null : readFolderId(body.parent_id);
      const parentId = parent !== null && map.has(parent) ? parent : null;
      if (map.size >= L.foldersMax) throw new Error("too_many_folders");
      if (depthOf(map, parentId) + 1 > L.folderDepth) throw new Error("folder_depth");
      const row = { id: newFolderId(), name, parent_id: parentId, created_at: t, updated_at: t };
      await env.SHARE_DB.prepare("INSERT INTO folders (id, owner_id, name, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(row.id, owner.id, name, parentId, t, t).run();
      return json(describeFolder(row, 0), 201);
    }
    const row = map.get(id);
    if (!row) throw new Error("folder_not_found");
    const next = { ...row };
    if (body.name !== undefined) next.name = folderName(body.name, L);
    if (body.parent_id !== undefined) {
      const parent = readFolderId(body.parent_id);
      next.parent_id = parent !== null && map.has(parent) ? parent : null;
      if (next.parent_id !== null && subtree(map, id).includes(next.parent_id)) throw new Error("folder_cycle");
      if (depthOf(map, next.parent_id) + heightOf(map, id) > L.folderDepth) throw new Error("folder_depth");
    }
    next.updated_at = t;
    await env.SHARE_DB.prepare("UPDATE folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .bind(next.name, next.parent_id, t, id, owner.id).run();
    return json(describeFolder(next, (await folderCounts(env, owner.id)).get(id) ?? 0));
  } catch (error) {
    if (error.message === "not_found") return apiError("not_found", 404);
    if (FOLDER_STATUS[error.message]) return apiError(error.message, FOLDER_STATUS[error.message]);
    throw error;
  }
}

/**
 * DELETE /folders/<id>: what it holds moves to its parent. With ?with_pictures=1, the folders inside go too and every
 * picture in them is deleted (as DELETE /exports/<id>). A folder already gone answers 204 too (two devices).
 */
async function deleteFolder(request, env, owner, id, { endPublications, ctx }) {
  const gone = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (!owner) return gone();
  const map = await folderMap(env, owner.id);
  const row = map.get(id);
  if (!row) return gone();
  const db = env.SHARE_DB;
  const t = now(env);
  if (new URL(request.url).searchParams.get("with_pictures") === "1") {
    const ids = JSON.stringify(subtree(map, id));
    const { results } = await db.prepare(
      "SELECT id, status, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE owner_id = ? AND folder_id IN (SELECT value FROM json_each(?)) AND status IN ('active', 'expired')",
    ).bind(owner.id, ids).all();
    await endPublications(env, ctx, results, "deleted", "owner");
    await db.batch([
      db.prepare("DELETE FROM folders WHERE owner_id = ? AND id IN (SELECT value FROM json_each(?))").bind(owner.id, ids),
      db.prepare("INSERT INTO events (kind, owner_id, ip_hash, bytes, detail, created_at) VALUES ('delete', ?, NULL, 0, ?, ?)").bind(owner.id, `folder:${results.length}`, t),
    ]);
    return gone();
  }
  await db.batch([
    db.prepare("UPDATE publications SET folder_id = ?, updated_at = ? WHERE owner_id = ? AND folder_id = ?").bind(row.parent_id, t, owner.id, id),
    db.prepare("UPDATE folders SET parent_id = ?, updated_at = ? WHERE owner_id = ? AND parent_id = ?").bind(row.parent_id, t, owner.id, id),
    db.prepare("DELETE FROM folders WHERE id = ? AND owner_id = ?").bind(id, owner.id),
  ]);
  return gone();
}

// ---- tags ----

const TAG_FIELDS = `t.id, t.name, t.name_key, t.color,
  (SELECT COUNT(*) FROM publication_tags pt JOIN publications p ON p.id = pt.publication_id WHERE pt.tag_id = t.id AND p.status != 'deleted') AS count`;
const describeTag = (r) => ({ name: r.name, color: r.color, count: Number(r.count ?? 0) });

/** A tag name from a path segment: percent-decoded, then normalised; throws "bad_request" or "invalid_name". */
export function tagFromPath(segment, L) {
  let text;
  try {
    text = decodeURIComponent(segment);
  } catch {
    throw new Error("bad_request");
  }
  return normaliseTag(text, L.tagNameLength);
}

/** /api/share/tags[/<name>]. `segment`: the name as it is in the path (percent-encoded), or null. */
export async function handleTags(request, env, owner, segment, { L }) {
  const method = request.method;
  if (segment === null && method !== "GET") return apiError("method_not_allowed", 405, { Allow: "GET" });
  if (segment !== null && method !== "PATCH" && method !== "DELETE") return apiError("method_not_allowed", 405, { Allow: "PATCH, DELETE" });
  const db = env.SHARE_DB;
  if (segment === null) {
    if (!owner) return json({ tags: [] });
    const { results } = await db.prepare(`SELECT ${TAG_FIELDS} FROM tags t WHERE t.owner_id = ? ORDER BY t.name_key`).bind(owner.id).all();
    return json({ tags: results.map(describeTag) });
  }
  try {
    const { key } = tagFromPath(segment, L);
    const find = (k) => (owner ? db.prepare(`SELECT ${TAG_FIELDS} FROM tags t WHERE t.owner_id = ? AND t.name_key = ?`).bind(owner.id, k).first() : null);
    const tag = await find(key);
    const t = now(env);
    const touch = (tagId) => db.prepare("UPDATE publications SET updated_at = ? WHERE id IN (SELECT publication_id FROM publication_tags WHERE tag_id = ?)").bind(t, tagId);
    if (method === "DELETE") {
      // Already gone (another device): gone either way.
      if (tag) {
        await db.batch([touch(tag.id), db.prepare("DELETE FROM publication_tags WHERE tag_id = ?").bind(tag.id), db.prepare("DELETE FROM tags WHERE id = ?").bind(tag.id)]);
      }
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    const body = await readBody(request);
    if (!tag) throw new Error("tag_not_found");
    let color = tag.color;
    if (body.color !== undefined) {
      if (typeof body.color !== "string" || !COLOR.test(body.color)) throw new Error("bad_request");
      color = body.color.toLowerCase();
    }
    const renamed = body.name === undefined ? { name: tag.name, key: tag.name_key } : normaliseTag(body.name, L.tagNameLength);
    const other = renamed.key === tag.name_key ? null : await find(renamed.key);
    if (other) {
      // Onto an existing name: one tag, on every picture of both. It keeps its colour unless one is given.
      await db.batch([
        touch(tag.id),
        db.prepare("INSERT OR IGNORE INTO publication_tags (publication_id, tag_id, created_at) SELECT publication_id, ?, created_at FROM publication_tags WHERE tag_id = ?").bind(other.id, tag.id),
        db.prepare("DELETE FROM publication_tags WHERE tag_id = ?").bind(tag.id),
        db.prepare("DELETE FROM tags WHERE id = ?").bind(tag.id),
        db.prepare("UPDATE tags SET name = ?, color = ?, updated_at = ? WHERE id = ?").bind(renamed.name, body.color !== undefined ? color : other.color, t, other.id),
      ]);
    } else {
      const statements = [db.prepare("UPDATE tags SET name = ?, name_key = ?, color = ?, updated_at = ? WHERE id = ?").bind(renamed.name, renamed.key, color, t, tag.id)];
      if (renamed.name !== tag.name) statements.unshift(touch(tag.id));
      await db.batch(statements);
    }
    return json(describeTag(await find(renamed.key)));
  } catch (error) {
    if (TAG_STATUS[error.message]) return apiError(error.message, TAG_STATUS[error.message]);
    throw error;
  }
}
