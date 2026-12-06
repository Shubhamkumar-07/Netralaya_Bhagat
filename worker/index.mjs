// build.py prepends the catalog of bundled gallery photos.
const uploadsPrefix = "gallery/uploads/";
const deletedPrefix = "gallery/deleted/";
const mediaPath = "/gallery/media/";
const maxPhotoBytes = 8 * 1024 * 1024;
const photosPerPage = 10;
const originalById = new Map(ORIGINAL_PHOTOS.map((photo) => [photo.id, photo]));

const pageFiles = new Map([
  ["/", "/index.html"],
  ["/about", "/about.html"],
  ["/facility", "/facility.html"],
  ["/gallery", "/gallery/index.html"],
  ["/gallery/", "/gallery/index.html"],
  ["/contact", "/contact/index.html"],
  ["/contact/", "/contact/index.html"],
  ["/login", "/login/index.html"],
  ["/login/", "/login/index.html"],
  ["/my-appointments", "/my-appointments/index.html"],
  ["/my-appointments/", "/my-appointments/index.html"],
]);

const notices = new Map([
  ["uploaded", "Photo added to the gallery."],
  ["deleted", "Photo removed from the gallery."],
  ["invalid-image", "Choose a JPEG, PNG or WebP image."],
  ["too-large", "Choose an image that is 8 MB or smaller."],
  ["invalid-request", "The request could not be read. Please try again."],
  ["unavailable", "Photo storage is temporarily unavailable. Please try again."],
]);

function adminOwnerId(request, env) {
  if (env.adminOwnerId !== undefined) return env.adminOwnerId;
  const id = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  return id && email && email === env.GALLERY_OWNER_EMAIL?.trim().toLowerCase() ? id : null;
}

function canManage(request, env) {
  return Boolean(adminOwnerId(request, env));
}

function escapeHtml(s) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function privateHeaders(extra = {}) {
  return { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", ...extra };
}

function errorResponse(message, status) {
  return new Response(message, {
    status,
    headers: privateHeaders({ "Content-Type": "text/plain; charset=utf-8" }),
  });
}

async function readObjects(bucket, prefix, include = []) {
  const objects = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, include, cursor });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

async function readGallery(bucket) {
  const [uploaded, deleted] = await Promise.all([
    readObjects(bucket, uploadsPrefix, ["customMetadata"]),
    readObjects(bucket, deletedPrefix),
  ]);
  const removedIds = new Set(deleted.map(({ key }) => key.slice(deletedPrefix.length)));
  const originals = ORIGINAL_PHOTOS.filter(({ id }) => !removedIds.has(id));
  const recent = uploaded.sort((a, b) => b.uploaded - a.uploaded || a.key.localeCompare(b.key))
    .map(({ key, customMetadata }) => ({
      id: key.slice(uploadsPrefix.length),
      description: customMetadata?.description ?? "",
    }));
  return { recent, originals };
}

function photoTile(photo, number, manage) {
  const id = escapeHtml(photo.id);
  const description = escapeHtml(photo.description || `Bhagat Netralaya gallery photo ${number}`);
  const url = mediaPath + id;
  const link = `<a class="gallery-tile" href="${url}" data-photo aria-label="View ${description}"><img src="${url}" alt="${description}" width="400" height="300" loading="lazy" decoding="async"><span aria-hidden="true">+</span></a>`;
  if (!manage) return link;
  return `<article class="gallery-photo">${link}
    <details class="gallery-delete">
      <summary>Delete photo</summary>
      <form method="post" action="/gallery/delete">
        <input type="hidden" name="id" value="${id}">
        <button class="button button-outline" type="submit">Confirm delete</button>
      </form>
    </details>
  </article>`;
}

function photoManager(result) {
  const notice = notices.get(result);
  return `<section class="gallery-manager" aria-labelledby="gallery-manager-title">
    <h2 id="gallery-manager-title">Manage photos</h2>
    ${notice ? `<p role="status">${notice}</p>` : ""}
    <form method="post" action="/gallery/upload" enctype="multipart/form-data">
      <div class="fields">
        <label>Image<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="gallery-types" required></label>
        <label>Image description <span class="hint">(optional)</span><input name="description" type="text" maxlength="160"></label>
      </div>
      <p class="form-note" id="gallery-types">JPEG, PNG or WebP, up to 8 MB per photo.</p>
      <button class="button" type="submit">Upload photo</button>
    </form>
  </section>`;
}

function renderGallery({ recent, originals }, manage, result) {
  const photos = [...recent, ...originals];
  const admin = manage ? photoManager(result) : "";
  if (!photos.length) return `${admin}<p>No gallery photos yet.</p>`;
  const pages = [];
  const buttons = [];
  for (let start = 0; start < photos.length; start += photosPerPage) {
    const page = pages.length;
    const tiles = photos.slice(start, start + photosPerPage)
      .map((photo, index) => photoTile(photo, start + index + 1, manage));
    pages.push(`<div class="gallery-grid gallery-page" data-gallery-page="${page}"${page ? " hidden" : ""}>${tiles.join("")}</div>`);
    buttons.push(`<button type="button" data-page="${page}"${page ? "" : ' aria-current="page"'}>${page + 1}</button>`);
  }
  const navigation = buttons.length > 1 ? `<nav class="pagination" aria-label="Gallery pages">${buttons.join("")}</nav>` : "";
  return `${admin}${pages.join("")}${navigation}
    <p class="gallery-status" role="status">Photos 1–${Math.min(photos.length, photosPerPage)} of ${photos.length}</p>`;
}

function renderHomePhotos({ recent, originals }) {
  const featured = new Map(HOME_PHOTO_IDS.map((id, index) => [id, index]));
  const ordered = [...originals].sort(
    (a, b) => (featured.get(a.id) ?? HOME_PHOTO_IDS.length) - (featured.get(b.id) ?? HOME_PHOTO_IDS.length)
  );
  return [...recent, ...ordered].slice(0, 6).map((photo, i) => photoTile(photo, i + 1, false)).join("")
    || "<p>No gallery photos yet.</p>";
}

function safeImageType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.every((byte, index) => bytes[index] === byte)) return "image/png";
  if (bytes.length >= 16
    && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF"
    && ["VP8 ", "VP8L", "VP8X"].includes(String.fromCharCode(...bytes.subarray(12, 16)))
    && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") {
    return "image/webp";
  }
  return null;
}

async function readForm(request, maxBytes) {
  if (!request.body) return { error: "invalid-request" };
  if (Number(request.headers.get("Content-Length")) > maxBytes) return { error: "too-large" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { error: "too-large" };
      }
      chunks.push(value);
    }
    const response = new Response(new Blob(chunks), {
      headers: { "Content-Type": request.headers.get("Content-Type") ?? "" },
    });
    return { form: await response.formData() };
  } catch {
    return { error: "invalid-request" };
  } finally {
    reader.releaseLock();
  }
}

function galleryRedirect(result) {
  return new Response(null, {
    status: 303,
    headers: privateHeaders({ Location: `/admin-controls/gallery?photo=${result}` }),
  });
}

async function uploadPhoto(request, bucket) {
  if (!request.headers.get("Content-Type")?.startsWith("multipart/form-data;")) {
    return galleryRedirect("invalid-request");
  }
  const { form, error } = await readForm(request, maxPhotoBytes + 64 * 1024);
  if (error) return galleryRedirect(error);
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return galleryRedirect("invalid-image");
  if (photo.size > maxPhotoBytes) return galleryRedirect("too-large");

  const bytes = new Uint8Array(await photo.arrayBuffer());
  const contentType = safeImageType(bytes);
  if (!contentType) return galleryRedirect("invalid-image");
  const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
  const description = String(form.get("description") ?? "").trim().slice(0, 160);
  // The file hash gives repeat submissions the same gallery entry.
  await bucket.put(uploadsPrefix + id, bytes, {
    httpMetadata: { contentType },
    customMetadata: { description },
  });
  return galleryRedirect("uploaded");
}

function validUploadId(id) {
  return /^[0-9a-f]{64}$/.test(id);
}

async function deletePhoto(request, bucket) {
  const { form, error } = await readForm(request, 4096);
  if (error) return galleryRedirect(error);
  const id = String(form.get("id") ?? "");
  if (originalById.has(id)) {
    // Keep removal from the gallery durable across source deployments.
    await bucket.put(deletedPrefix + id, "removed");
  } else if (validUploadId(id)) {
    await bucket.delete(uploadsPrefix + id);
  } else {
    return errorResponse("Photo not found.", 404);
  }
  return galleryRedirect("deleted");
}

function assetRequest(request, path) {
  const url = new URL(request.url);
  url.pathname = path;
  url.search = "";
  return new Request(url, { method: request.method, headers: request.headers });
}

async function servePhoto(request, env, id) {
  const original = originalById.get(id);
  if (original) {
    if (await env.BUCKET.head(deletedPrefix + id)) return errorResponse("Photo not found.", 404);
    const asset = await env.ASSETS.fetch(assetRequest(request, `/gallery-originals/${original.file}`));
    const headers = new Headers(asset.headers);
    headers.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(asset.body, { status: asset.status, headers });
  }
  if (!validUploadId(id)) return errorResponse("Photo not found.", 404);
  const key = uploadsPrefix + id;
  const photo = request.method === "HEAD" ? await env.BUCKET.head(key) : await env.BUCKET.get(key);
  if (!photo) return errorResponse("Photo not found.", 404);
  const contentType = photo.httpMetadata?.contentType;
  const headers = {
    "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": contentType || "application/octet-stream",
    "Content-Length": String(photo.size),
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  return new Response(photo.body ?? null, { headers });
}

async function servePage(request, env, url, galleryPage) {
  const marker = galleryPage ? "<!--GALLERY_MAIN-->" : "<!--GALLERY_HOME-->";
  const surgery = galleryPage ? null : homepageSurgeryVideo(env, url);
  let markup;
  try {
    const photos = await readGallery(env.BUCKET);
    markup = galleryPage ? renderGallery(photos, false)
      : renderHomePhotos(photos);
  } catch {
    markup = "<p>Gallery photos are temporarily unavailable.</p>";
  }
  const template = galleryPage ? GALLERY_PAGES.gallery : GALLERY_PAGES.home;
  let html = template.replace(marker, () => markup);
  if (surgery) {
    const player = await surgery;
    html = html.replace("<!--HERO_VIDEO-->", () => player);
  }
  return new Response(request.method === "HEAD" ? null : html, {
    headers: privateHeaders({ "Content-Type": "text/html; charset=utf-8" }),
  });
}

const dailyPatientStart = Date.parse("2026-12-06T00:00:00Z");
const dailyPatientIncrement = 20;
function dailyPatientBonus() {
  const istDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short" }).format(new Date());
  const days = Math.floor((Date.parse(`${istDay}T00:00:00Z`) - dailyPatientStart) / 86400000);
  return Math.max(0, days) * dailyPatientIncrement;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/admin-controls" || path.startsWith("/admin-controls/")) return serveAdmin(request, env, url);
    if (path.startsWith("/patients/")) return servePatients(request, env, url);
    if (path === "/appointments/total" && request.method === "GET") {
      try {
        return Response.json(
          { total: 50000 + dailyPatientBonus() + await appointmentCount(env) },
          { headers: privateHeaders() },
        );
      } catch {
        return errorResponse("Booking total temporarily unavailable.", 503);
      }
    }
    if (path === "/appointments/request") return createAppointment(request, env, url);
    if (path === "/appointments/captcha") return issueAppointmentCaptcha(request, env, url);
    if (path.startsWith("/appointments/captcha/")) return appointmentCaptchaImage(request, env, path.slice("/appointments/captcha/".length));
    const galleryEdit = path === "/gallery/upload" || path === "/gallery/delete";
    const videoEdit = path === "/surgery-video/publish" || path === "/surgery-video/remove";
    if (galleryEdit || videoEdit) {
      if (request.method !== "POST") return errorResponse("Method not allowed.", 405);
      if (request.headers.get("Origin") !== url.origin) return errorResponse("Invalid request origin.", 403);
      try {
        if (!await hasAdminSession(request, env)) return errorResponse("Administrative access required.", 403);
        if (videoEdit) {
          return path === "/surgery-video/publish" ? await publishSurgeryVideo(request, env.BUCKET)
            : await removeSurgeryVideo(env.BUCKET);
        }
        return path === "/gallery/upload" ? await uploadPhoto(request, env.BUCKET)
          : await deletePhoto(request, env.BUCKET);
      } catch {
        return videoEdit ? videoRedirect("unavailable") : galleryRedirect("unavailable");
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return errorResponse("Method not allowed.", 405);
    }
    if (path === "/surgery-video/media") return serveSurgeryVideo(request, env.BUCKET, url);
    if (path.startsWith(mediaPath)) return servePhoto(request, env, path.slice(mediaPath.length));
    const assetPath = pageFiles.get(path) ?? path;
    if (assetPath === "/index.html" || assetPath === "/gallery/index.html") {
      return servePage(request, env, url, assetPath === "/gallery/index.html");
    }
    if (["/about.html", "/facility.html", "/contact/index.html", "/login/index.html", "/my-appointments/index.html"].includes(assetPath)
        || /^\/assets\/[A-Za-z0-9_.-]+$/.test(assetPath)) {
      return env.ASSETS.fetch(assetRequest(request, assetPath));
    }
    return errorResponse("Page not found.", 404);
  },
};
