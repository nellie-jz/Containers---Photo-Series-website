// Backend for containers.photo.
//
//   GET  /api/gallery        public   the published photo list and settings
//   GET  /photos/<hash>.jpg  public   a published photo
//   GET  /api/session        public   whether this browser is logged in
//   POST /api/login          public   exchanges the password for a login cookie
//   POST /api/logout         public
//   POST /api/photos         admin    stores one JPEG, returns its address
//   PUT  /api/gallery        admin    publishes a photo list
//
// The password is the ADMIN_PASSWORD secret in Cloudflare. Until it is set
// (12 characters or more), nobody can log in or publish.

// Photos published before the site drew its own shadows had a white margin and
// a shadow baked in. This maps each one to its cropped replacement.
import croppedPhotos from "./cropped-photos.json";

const COOKIE = "admin_session";
const SESSION_SECONDS = 12 * 60 * 60;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_LIST_BYTES = 200 * 1024;
const MAX_PHOTOS = 500;
const PHOTO_PATH = /^\/photos\/([0-9a-f]{64})\.jpg$/;
const PHOTO_SRC = /^(\/photos\/[0-9a-f]{64}|\/images\/(?:photo|card)-\d{1,4})\.jpg$/;

const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const fail = (status, error) => json({ error }, status);

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const encode = (text) => new TextEncoder().encode(text);

const passwordReady = (env) =>
  typeof env.ADMIN_PASSWORD === "string" && env.ADMIN_PASSWORD.length >= MIN_PASSWORD_LENGTH;

async function sign(env, message) {
  const key = await crypto.subtle.importKey(
    "raw", encode(env.ADMIN_PASSWORD), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encode(message)));
}

async function sameText(a, b) {
  const [x, y] = await Promise.all([a, b].map((t) => crypto.subtle.digest("SHA-256", encode(t))));
  return crypto.subtle.timingSafeEqual(x, y);
}

function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

async function isAdmin(request, env) {
  if (!passwordReady(env)) return false;
  const match = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)admin_session=(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!match || Number(match[1]) < Date.now() / 1000) return false;
  return sameText(match[2], await sign(env, `session:${match[1]}`));
}

// Reads a body while enforcing the limit, so an oversized upload is dropped early.
async function readLimited(request, limit) {
  if (Number(request.headers.get("Content-Length")) > limit || !request.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function readJson(request, limit) {
  const bytes = await readLimited(request, limit);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

async function login(request, env) {
  if (!passwordReady(env)) {
    return fail(503, "No admin password is set yet. Add ADMIN_PASSWORD (12 characters or more) in Cloudflare.");
  }
  const body = await readJson(request, 2048);
  if (typeof body?.password !== "string" || !(await sameText(body.password, env.ADMIN_PASSWORD))) {
    return fail(401, "That password isn't right.");
  }
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = `${expires}.${await sign(env, `session:${expires}`)}`;
  return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(token, SESSION_SECONDS) });
}

async function getGallery(request, env) {
  const published = await env.GALLERY.get("gallery", { type: "json", cacheTtl: 60 });
  if (published) {
    const images = published.images.map((image) => ({ ...image, ...croppedPhotos[image.src] }));
    return json({ ...published, images });
  }
  // Nothing published yet: the original ten photos.
  const original = await env.ASSETS.fetch(new URL("/gallery-default.json", request.url));
  return json(await original.json());
}

async function getPhoto(hash, env) {
  const photo = await env.GALLERY.get(`photo:${hash}`, { type: "stream", cacheTtl: 86400 });
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(photo, {
    headers: {
      "Content-Type": "image/jpeg",
      // The address is derived from the contents, so it never changes meaning.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function storePhoto(request, env) {
  const bytes = await readLimited(request, MAX_PHOTO_BYTES);
  if (!bytes) return fail(413, "That photo is too large.");
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return fail(415, "Only JPEG photos can be stored.");
  const hash = hex(await crypto.subtle.digest("SHA-256", bytes));
  await env.GALLERY.put(`photo:${hash}`, bytes);
  return json({ src: `/photos/${hash}.jpg` }, 201);
}

// What a visitor sees beside an opened plate. All of it is optional: public/plate/info.js
// has the text used for anything left empty.
const INFO_FIELDS = ["name", "year", "edition", "dimensions", "material", "price"];
const MAX_INFO_LENGTH = 200;
const EMAIL = /^[^\s@<>?&"]{1,64}@[^\s@<>?&"]+\.[^\s@<>?&"]+$/;

// Returns the filled-in fields, or null if any of them isn't acceptable.
function cleanInfo(info) {
  const clean = {};
  for (const field of INFO_FIELDS) {
    const value = info?.[field] ?? "";
    if (typeof value !== "string" || value.length > MAX_INFO_LENGTH) return null;
    if (value.trim()) clean[field] = value.trim();
  }
  return clean;
}

const inRange = (n, min, max) => typeof n === "number" && n >= min && n <= max;

function cleanGallery(body) {
  if (!Array.isArray(body?.images) || !body.images.length || body.images.length > MAX_PHOTOS) return null;
  const images = [];
  for (const image of body.images) {
    if (!PHOTO_SRC.test(image?.src) || !inRange(image.aspect, 0.05, 20)) return null;
    const info = cleanInfo(image.info);
    if (!info) return null;
    images.push({
      src: image.src,
      aspect: image.aspect,
      fileNumber: Number.isSafeInteger(image.fileNumber) ? image.fileNumber : null,
      ...(Object.keys(info).length && { info }),
    });
  }
  const s = body.settings;
  if (!inRange(s?.framesPerPage, 1, 6) || !inRange(s.friction, 0.85, 0.97) || !inRange(s.maxVelocity, 20, 100)) return null;
  const shadowDepth = s.shadowDepth ?? 1;
  if (!inRange(shadowDepth, 0, 2)) return null;
  const inquiryEmail = s.inquiryEmail ?? "";
  if (inquiryEmail !== "" && !(typeof inquiryEmail === "string" && inquiryEmail.length <= 200 && EMAIL.test(inquiryEmail))) return null;
  return {
    images,
    settings: { framesPerPage: s.framesPerPage, friction: s.friction, maxVelocity: s.maxVelocity, shadowDepth, inquiryEmail },
    publishedAt: new Date().toISOString(),
  };
}

async function publish(request, env) {
  const gallery = cleanGallery(await readJson(request, MAX_LIST_BYTES));
  if (!gallery) return fail(400, "That photo list isn't valid, so nothing was published.");
  await env.GALLERY.put("gallery", JSON.stringify(gallery));
  return json(gallery);
}

async function route(request, env) {
  const { pathname, origin } = new URL(request.url);
  const read = request.method === "GET" || request.method === "HEAD";

  const photo = pathname.match(PHOTO_PATH);
  if (photo && read) return getPhoto(photo[1], env);
  if (pathname === "/api/gallery" && read) return getGallery(request, env);
  if (pathname === "/api/session" && read) return json({ admin: await isAdmin(request, env) });
  if (read) return fail(404, "Not found");

  // Everything below changes something, so it must come from this site's own pages.
  if (request.headers.get("Origin") !== origin) return fail(403, "Request refused.");

  const action = `${request.method} ${pathname}`;
  if (action === "POST /api/login") return login(request, env);
  if (action === "POST /api/logout") return json({ ok: true }, 200, { "Set-Cookie": cookieHeader("", 0) });

  if (!(await isAdmin(request, env))) return fail(401, "Please log in again.");
  if (action === "POST /api/photos") return storePhoto(request, env);
  if (action === "PUT /api/gallery") return publish(request, env);
  return fail(404, "Not found");
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      console.error(error);
      return fail(500, "Something went wrong. Please try again.");
    }
  },
};
