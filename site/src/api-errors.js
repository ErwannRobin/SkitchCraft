// The error answers of the API (issue #287, 5.3 C; docs/cloud-compatibility.md, C4):
//   { error, message?, action?: { label, url }, retry_after?, docs_url? }
// `error` is the code the apps test; it keeps its meaning forever (S1). `message` is a sentence a person can read, so
// that a released app can show a correct text for a code it does not know. `retry_after` (seconds) repeats the
// Retry-After header. The worker (src/worker.js, localizeError) puts `message` and the action's label in the request's
// language when the site has a translation, else they stay in English.
// TODO(#287 package 8): translate these sentences in public/locales/*.js (they are not there yet, so every answer is
// in English today).
import { json } from "./shared.js";

/** The sentence for each code, in English (the key of its translations). */
export const ERROR_MESSAGES = {
  bad_request: "The request could not be read.",
  bad_sidecar: "The annotations sent with the picture could not be read.",
  sidecar_too_new: "The annotations sent with the picture come from a newer SkitchCraft than this service. Share the picture only.",
  bad_document: "The editable copy could not be read. Share the picture only.",
  document_separate: "This version of SkitchCraft sends the editable copy in a way the service no longer takes. Update SkitchCraft, or share the picture only.",
  length_required: "The request has no length.",
  too_large: "This file is too large.",
  too_many_pixels: "This picture has too many pixels.",
  unsupported_format: "This kind of picture cannot be shared.",
  malformed: "This picture could not be read.",
  animated: "Animated pictures cannot be shared.",
  quota_exceeded: "Your storage is full. Delete pictures to make room.",
  rate_limited: "Too many requests for now. Try again later.",
  busy: "SkitchCraft Cloud is busy. Try again later.",
  refused: "This picture cannot be shared.",
  suspended: "Sharing is not available for this device.",
  unauthorized: "This device is not identified.",
  key_revoked: "This device is no longer connected. Sign in again to keep sharing.",
  upgrade_required: "Update SkitchCraft to keep sharing.",
  not_found: "This could not be found.",
  unsupported_field: "This change is not available yet.",
  folder_not_found: "This folder could not be found.",
  folder_depth: "Folders cannot be nested this deep.",
  folder_cycle: "A folder cannot be moved into itself.",
  too_many_folders: "You have too many folders. Delete some to make room.",
  tag_not_found: "This tag could not be found.",
  too_many_tags: "A picture has too many tags.",
  invalid_name: "This name cannot be used.",
  method_not_allowed: "This action is not allowed here.",
  unavailable: "SkitchCraft Cloud is not available right now. Try again later.",
  invalid_email: "This e-mail address does not look right.",
  already_signed_in: "This device is already signed in.",
  not_signed_in: "This device is not signed in.",
  sign_in_required: "Sign in first.",
  already_pro: "This account already has Pro.",
  no_subscription: "This account has no subscription.",
  plan_unavailable: "This plan cannot be bought right now.",
  mail_failed: "The sign-in e-mail could not be sent. Try again later.",
  wrong_code: "This code is not right.",
  expired: "This sign-in request has expired. Ask for a new code.",
};

/**
 * Every error answer of the API. `extra`: `action` ({ label, url }), `retryAfter` (seconds; also sent as the
 * Retry-After header), `docsUrl`, `message` (else the sentence of the code), `fields` (more fields of this code, such as
 * `attempts_left` of `wrong_code`). A Retry-After header given in `headers` is repeated in the body.
 */
export function apiError(code, status, headers = {}, extra = {}) {
  const body = { error: code };
  const message = extra.message ?? ERROR_MESSAGES[code];
  if (message) body.message = message;
  if (extra.action?.url) body.action = { label: extra.action.label ?? "", url: extra.action.url };
  const retry = Number(extra.retryAfter ?? headers["Retry-After"]);
  const out = { ...headers };
  if (Number.isFinite(retry) && retry > 0) {
    body.retry_after = Math.ceil(retry);
    out["Retry-After"] = String(body.retry_after);
  }
  if (extra.docsUrl) body.docs_url = extra.docsUrl;
  if (extra.fields) Object.assign(body, extra.fields);
  return json(body, status, out);
}

/**
 * The same error answer with its sentences in the language of `t` (a translator of src/account.js): only `message`
 * and the action's label change, each only when the site has a translation of it. Any other answer is returned as it
 * is.
 */
export async function localizeError(response, t) {
  if (response.status < 400 || !(response.headers.get("Content-Type") ?? "").startsWith("application/json")) return response;
  let body;
  try {
    body = await response.clone().json();
  } catch {
    return response;
  }
  if (!body || typeof body.error !== "string") return response;
  const next = { ...body };
  if (typeof body.message === "string") next.message = t(body.message);
  if (body.action && typeof body.action.label === "string") next.action = { ...body.action, label: t(body.action.label) };
  if (next.message === body.message && next.action?.label === body.action?.label) return response;
  return new Response(JSON.stringify(next), { status: response.status, headers: response.headers });
}
