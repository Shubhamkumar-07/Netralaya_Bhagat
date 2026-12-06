const surgeryKey = "media/surgery-video";
const maxVideoBytes = 20 * 1024 * 1024;
const surgeryNotices = new Map([
  ["published", "Surgery video published."],
  ["removed", "Surgery video removed from the homepage."],
  ["choose-source", "Choose an MP4 or enter a YouTube link."],
  ["invalid-link", "Enter a YouTube video or Shorts link."],
  ["invalid-video", "Choose a browser-compatible MP4 video."],
  ["too-large", "Choose an MP4 up to 20 MB, or use a YouTube link."],
  ["invalid-request", "The request could not be read. Please try again."],
  ["unavailable", "Video storage is temporarily unavailable. Please try again."],
]);

function videoRedirect(result) {
  return new Response(null, {
    status: 303,
    headers: privateHeaders({ Location: `/admin-controls/video?video=${result}` }),
  });
}

function youtubeVideoId(link) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const [section, id] = url.pathname.slice(1).split("/");
  let candidate;
  if (url.hostname === "youtu.be") {
    candidate = section;
  } else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
    candidate = section === "watch"
      ? url.searchParams.get("v")
      : ["shorts", "embed"].includes(section) ? id : null;
  }
  return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
}

async function publishSurgeryVideo(request, bucket) {
  if (!request.headers.get("Content-Type")?.startsWith("multipart/form-data;")) {
    return videoRedirect("invalid-request");
  }
  const { form, error } = await readForm(request, maxVideoBytes + 64 * 1024);
  if (error) return videoRedirect(error);
  const file = form.get("video");
  const hasFile = file instanceof File && file.size > 0;
  const link = String(form.get("youtube") ?? "").trim();
  const title = String(form.get("title") ?? "").trim().slice(0, 100) || "Eye surgery video";
  if (hasFile === Boolean(link)) return videoRedirect("choose-source");

  if (link) {
    const youtubeId = youtubeVideoId(link);
    if (!youtubeId) return videoRedirect("invalid-link");
    await bucket.put(surgeryKey, "", { customMetadata: { source: "youtube", youtubeId, title } });
  } else {
    if (file.size > maxVideoBytes) return videoRedirect("too-large");
    const header = await file.slice(0, 12).text();
    if (header.slice(4, 8) !== "ftyp" || header.slice(8, 12) === "qt  ") {
      return videoRedirect("invalid-video");
    }
    await bucket.put(surgeryKey, file, {
      httpMetadata: { contentType: "video/mp4" },
      customMetadata: { source: "mp4", title },
    });
  }
  return videoRedirect("published");
}

async function removeSurgeryVideo(bucket) {
  await bucket.put(surgeryKey, "", { customMetadata: { source: "removed" } });
  return videoRedirect("removed");
}

function renderSurgeryManager(video, notice) {
  return `<section class="surgery-manager" id="manage-surgery-video" aria-label="Manage surgery video">
      ${notice ? `<p role="status">${notice}</p>` : ""}
      <form method="post" action="/surgery-video/publish" enctype="multipart/form-data">
        <div class="fields">
          <label class="full">Video title <span class="hint">(optional)</span><input name="title" type="text" maxlength="100" value="${escapeHtml(video?.title ?? "")}"></label>
          <label>MP4 video<input name="video" type="file" accept="video/mp4,.mp4" aria-describedby="surgery-help"></label>
          <label>Or a YouTube link<input name="youtube" type="url" maxlength="300" aria-describedby="surgery-help"></label>
        </div>
        <p class="form-note" id="surgery-help">Use clinic-approved 9:16 footage. Choose an MP4 up to 20 MB or a YouTube link.</p>
        <button class="button" type="submit">Publish video</button>
      </form>
      ${video ? `<details class="surgery-remove">
        <summary>Remove video</summary>
        <form method="post" action="/surgery-video/remove">
          <button class="button button-outline" type="submit">Confirm removal</button>
        </form>
      </details>` : ""}
  </section>`;
}

function surgeryMediaUrl(video) {
  return video.source === "asset" ? "/assets/surgery.mp4"
    : `/surgery-video/media?v=${encodeURIComponent(video.version)}`;
}

function renderSurgeryPlayer(video, origin) {
  const title = escapeHtml(video.title);
  let player;
  let watchLink = "";
  if (video.source === "youtube") {
    const id = video.youtubeId;
    const embed = new URL(`https://www.youtube.com/embed/${id}`);
    embed.search = new URLSearchParams({ enablejsapi: "1", playsinline: "1", loop: "1", playlist: id, origin });
    player = `<iframe class="surgery-player" data-youtube-surgery title="${title}" src="${escapeHtml(embed.href)}"
      allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    watchLink = `<a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Watch on YouTube</a>`;
  } else {
    const src = surgeryMediaUrl(video);
    player = `<video class="surgery-player" aria-label="${title}" autoplay muted controls playsinline loop preload="metadata">
      <source src="${src}" type="video/mp4">
      <a href="${src}">Open the video file</a>
    </video>`;
  }
  return `<figure class="hero-media" id="surgery-video">
    <div class="surgery-frame">${player}</div>
    ${watchLink ? `<figcaption>${watchLink}</figcaption>` : ""}
  </figure>`;
}

async function readSurgeryVideo(env) {
  const entry = await env.BUCKET.head(surgeryKey);
  if (!entry) return DEFAULT_SURGERY_VIDEO;
  if (entry.customMetadata?.source === "removed") return null;
  return { ...entry.customMetadata, version: entry.version };
}

async function homepageSurgeryVideo(env, url) {
  try {
    const video = await readSurgeryVideo(env);
    return video ? renderSurgeryPlayer(video, url.origin) : "";
  } catch {
    return "";
  }
}

function parseVideoRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  if (match[1]) {
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
      return null;
    }
    return { offset: start, length: Math.min(end, size - 1) - start + 1 };
  }

  const suffix = Number(match[2]);
  if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
  const length = Math.min(suffix, size);
  return { offset: size - length, length };
}

async function serveSurgeryVideo(request, bucket, url) {
  const object = await bucket.head(surgeryKey);
  const version = url.searchParams.get("v");
  if (object?.customMetadata?.source !== "mp4" || (version && version !== object.version)) {
    return errorResponse("Video not found.", 404);
  }
  const headers = privateHeaders({
    "Content-Type": "video/mp4",
    "Content-Length": String(object.size),
    "Accept-Ranges": "bytes",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    ETag: object.httpEtag,
  });
  if (request.method === "HEAD") return new Response(null, { headers });

  let range;
  const rangeHeader = request.headers.get("Range");
  const ifRange = request.headers.get("If-Range");
  if (rangeHeader && (!ifRange || ifRange === object.httpEtag)) {
    range = parseVideoRange(rangeHeader, object.size);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: privateHeaders({ "Content-Range": `bytes */${object.size}` }),
      });
    }
    headers["Content-Range"] = `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`;
    headers["Content-Length"] = String(range.length);
  }
  const media = await bucket.get(surgeryKey, {
    onlyIf: { etagMatches: object.etag },
    ...(range ? { range } : {}),
  });
  if (!media?.body) return errorResponse("Video not found.", 404);
  return new Response(media.body, { status: range ? 206 : 200, headers });
}
