const adminPath = "/admin-controls";
const adminPages = new Map([
  ["", "Dashboard"],
  ["appointments", "Appointments"],
  ["gallery", "Gallery photos"],
  ["video", "Surgery video"],
  ["settings", "Change admin key"],
]);

function adminUrl(page = "") {
  return page ? `${adminPath}/${page}` : adminPath;
}
const adminKeyPath = "admin/key";
const bootstrapAdminKey = "admin@123";
const adminKeyBootstrapRevision = "admin@123-v1";
const minimumAdminKeyLength = 8;
const lastLoginPath = "admin/last-login";
const sessionPrefix = "admin/sessions/";
const appointmentPrefix = "appointments/";
const appointmentStatuses = ["Requested", "Confirmed", "Rejected", "Completed", "Cancelled"];
const requestIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const encoder = new TextEncoder();

function asHex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
}

async function keyDigest(value, salt) {
  if (!salt) return asHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  const key = await crypto.subtle.importKey("raw", encoder.encode(value), "PBKDF2", false, ["deriveBits"]);
  return asHex(await crypto.subtle.deriveBits({
    name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations: 100000,
  }, key, 256));
}

function equalKey(a, b) {
  let difference = a.length ^ b.length;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

async function currentAdminKey(env) {
  const initialKey = env.ADMIN_INITIAL_KEY || bootstrapAdminKey;
  const revisionTag = env.ADMIN_INITIAL_KEY ? `env:${await keyDigest(initialKey)}` : adminKeyBootstrapRevision;
  const stored = await env.BUCKET.head(adminKeyPath);
  if (stored?.customMetadata?.rotated === "true" || stored?.customMetadata?.bootstrapRevision === revisionTag) {
    return { ...stored.customMetadata, etag: stored.etag };
  }

  const salt = crypto.randomUUID();
  const revision = crypto.randomUUID();
  const condition = stored
    ? (stored.etag ? { etagMatches: stored.etag } : undefined)
    : new Headers({ "If-None-Match": "*" });
  await env.BUCKET.put(adminKeyPath, revision, {
    onlyIf: condition,
    customMetadata: {
      salt,
      revision,
      hash: await keyDigest(initialKey, salt),
      bootstrapRevision: revisionTag,
    },
  });

  const migrated = await env.BUCKET.head(adminKeyPath);
  if (!migrated?.customMetadata?.hash) throw new Error("Unable to initialize admin key");
  return { ...migrated.customMetadata, etag: migrated.etag };
}

function adminCookieName(env) {
  return env.localAdminCookies ? "bhagat-local-admin" : "__Host-bhagat-admin";
}

async function sessionPathFor(request, env) {
  const name = adminCookieName(env) + "=";
  const token = request.headers.get("Cookie")?.split(";").map(part => part.trim())
    .find(part => part.startsWith(name))?.slice(name.length);
  return token && /^[a-f0-9]{64}$/.test(token) ? sessionPrefix + await keyDigest(token) : null;
}

async function hasAdminSession(request, env) {
  if (!canManage(request, env)) return false;
  const path = await sessionPathFor(request, env);
  if (!path) return false;
  const [session, key] = await Promise.all([env.BUCKET.head(path), currentAdminKey(env)]);
  const meta = session?.customMetadata;
  return Boolean(meta && Number(meta.expires) > Date.now() && meta.revision === key.revision
    && meta.owner === adminOwnerId(request, env));
}

function adminRedirect(result, cookie = "", page = "") {
  const headers = privateHeaders({ Location: adminUrl(page) + (result ? `?admin=${result}` : "") });
  if (cookie) headers["Set-Cookie"] = cookie;
  return new Response(null, { status: 303, headers });
}

function adminCookie(token, maxAge, env) {
  return `${adminCookieName(env)}=${token}; Path=/;${env.localAdminCookies ? "" : " Secure;"} HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

async function newAdminSession(request, env, revision, newRequests = 0) {
  const token = asHex(crypto.getRandomValues(new Uint8Array(32)));
  const duration = 8 * 60 * 60;
  await env.BUCKET.put(sessionPrefix + await keyDigest(token), "", { customMetadata: {
    owner: adminOwnerId(request, env),
    revision,
    expires: String(Date.now() + duration * 1000),
    newRequests: String(newRequests),
  } });
  return adminCookie(token, duration, env);
}

async function finishAdminLogin(request, env, revision, page) {
  const timestamp = new Date().toISOString();
  const [previous, records] = await Promise.all([env.BUCKET.head(lastLoginPath), appointments(env)]);
  const last = previous?.customMetadata?.timestamp ?? "";
  const newRequests = records.filter(record =>
    record.status === "Requested" && record.created > last && record.created <= timestamp).length;
  const cookie = await newAdminSession(request, env, revision, newRequests);
  const saved = timestamp > last && await env.BUCKET.put(lastLoginPath, timestamp, {
    onlyIf: previous ? { etagMatches: previous.etag } : new Headers({ "If-None-Match": "*" }),
    customMetadata: { timestamp },
  });
  return adminRedirect(saved && newRequests ? "new-appointments" : "", cookie, page);
}

async function newAppointmentNotice(request, env) {
  const session = await env.BUCKET.head(await sessionPathFor(request, env));
  const count = Number(session?.customMetadata?.newRequests);
  if (!Number.isSafeInteger(count) || count < 1) return "";
  return `<aside class="admin-alert" data-new-appointments>
    <p role="status"><strong>${count} new appointment request${count === 1 ? "" : "s"}</strong></p>
    <a href="${adminUrl("appointments")}?status=Requested">View requests</a>
    <button class="admin-alert-dismiss" type="button" aria-label="Dismiss notification" hidden>×</button>
  </aside>`;
}

function adminForm(action, content, label) {
  return `<form method="post" action="${adminPath}/${action}">${content}<button class="button" type="submit">${label}</button></form>`;
}

const adminMessages = new Map([
  ["invalid", "The admin key was incorrect."],
    ["key-rules", "Enter a different key between 8 and 128 characters."],
  ["key-changed", "Admin key changed."],
  ["updated", "Appointment status updated."],
  ["conflict", "This record changed. Review it and try again."],
]);

function adminPage(content, current = null) {
  const title = adminPages.get(current) ?? "Admin controls";
  const links = Array.from(adminPages, ([route, label]) =>
    `<a href="${adminUrl(route)}"${route === current ? ' aria-current="page"' : ""}>${label}</a>`).join("");
  const nav = current === null ? "" : `<nav class="admin-nav" aria-label="Admin navigation">
    ${links}${adminForm("logout", "", "Lock")}
  </nav>`;
  const page = ADMIN_PAGE.replaceAll("<!--ADMIN_TITLE-->", title)
    .replace("<!--ADMIN_NAV-->", () => nav)
    .replace("<!--ADMIN_CONTENT-->", () => content);
  return new Response(page, { headers: privateHeaders({ "Content-Type": "text/html; charset=utf-8" }) });
}

function dashboard(records) {
  const clinicDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short" });
  const weekday = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short" });
  const today = new Date(`${clinicDay.format(new Date())}T00:00:00Z`);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(+today - (6 - index) * 86400000);
    return { date: date.toISOString().slice(0, 10), label: weekday.format(date), count: 0 };
  });
  const byDate = new Map(days.map(day => [day.date, day]));
  for (const record of records) {
    const created = new Date(record.created);
    if (!Number.isFinite(+created)) continue;
    const day = byDate.get(clinicDay.format(created));
    if (day) day.count += 1;
  }
  const scale = Math.max(1, ...days.map(day => day.count));
  const bars = days.map(day => `<li aria-label="${day.date}, ${day.count} requests"><strong>${day.count}</strong><span class="chart-track"><span style="--bar-height:${day.count / scale * 100}%"></span></span><span>${day.label}</span></li>`).join("");
  const waiting = records.filter(record => record.status === "Requested").length;
  const total = days.reduce((sum, day) => sum + day.count, 0);
  return `<div class="dashboard-grid">
    <section class="dashboard-card"><h2>Appointments</h2>
      <p>${total} request${total === 1 ? "" : "s"} in the last 7 days · ${waiting} awaiting review</p>
      <ol class="appointment-chart" aria-label="Appointment requests per day in India time">${bars}</ol>
      <a href="${adminUrl("appointments")}">View appointments</a>
    </section>
  </div>`;
}

const captchaPrefix = "appointment-captcha/";

// Draw digits as strokes instead of including the answer in SVG text.
const digitSegments = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
const segmentPaths = { a:"M4 2h13", b:"M19 4v11", c:"M19 19v11", d:"M4 32h13", e:"M2 19v11", f:"M2 4v11", g:"M4 17h13" };

function renderCaptchaSvg(answer) {
  const marks = crypto.getRandomValues(new Uint8Array(5));
  const paths = Array.from(answer, (digit, index) =>
    `<path transform="translate(${14 + index * 30} 10) rotate(${marks[index] % 19 - 9} 10 16)" d="${Array.from(digitSegments[digit], segment => segmentPaths[segment]).join(" ")}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 172 55" width="172" height="55"><rect width="172" height="55" rx="6" fill="#edf5f4"/><path d="M0 39Q65 23 172 28M0 15Q80 27 172 12" fill="none" stroke="#9ab9b6"/><g fill="none" stroke="#133641" stroke-width="3" stroke-linecap="round">${paths}</g></svg>`;
}

async function issueAppointmentCaptcha(request, env, url) {
  if (request.method !== "POST") return errorResponse("Method not allowed.", 405);
  if (request.headers.get("Origin") !== url.origin) return errorResponse("Invalid request origin.", 403);
  const id = crypto.randomUUID();
  const digits = Array.from(crypto.getRandomValues(new Uint8Array(5)), n => n % 10).join("");
  try {
    await env.BUCKET.put(captchaPrefix + id, "", {
      customMetadata: { answer: digits, expires: String(Date.now() + 5 * 60 * 1000) },
    });
    const image = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(renderCaptchaSvg(digits));
    return Response.json({ id, image }, { headers: privateHeaders() });
  } catch {
    return errorResponse("Could not load the CAPTCHA. Please try again.", 503);
  }
}

async function appointmentCaptchaImage(request, env, id) {
  if (request.method !== "GET" || !requestIdPattern.test(id)) return errorResponse("CAPTCHA not found.", 404);
  const challenge = (await env.BUCKET.head(captchaPrefix + id))?.customMetadata;
  if (!/^[0-9]{5}$/.test(challenge?.answer ?? "") || Number(challenge.expires) <= Date.now()) {
    return errorResponse("CAPTCHA expired.", 404);
  }
  return new Response(renderCaptchaSvg(challenge.answer), {
    headers: privateHeaders({ "Content-Type": "image/svg+xml", "Content-Security-Policy": "default-src 'none'; sandbox" }),
  });
}

async function claimChallenge(bucket, key) {
  const challenge = await bucket.head(key);
  if (!challenge?.customMetadata || !await bucket.put(key, "used", { onlyIf: { etagMatches: challenge.etag } })) return null;
  await bucket.delete(key);
  return Number(challenge.customMetadata.expires) > Date.now() ? challenge.customMetadata : null;
}

async function verifyAppointmentCaptcha(bucket, form) {
  const id = form.get("captchaId");
  if (typeof id !== "string" || !requestIdPattern.test(id)) return false;
  const proof = await claimChallenge(bucket, captchaPrefix + id);
  return Boolean(proof?.answer && String(form.get("captchaAnswer") ?? "").trim() === proof.answer);
}

async function createAppointment(request, env, url) {
  if (request.method !== "POST") return errorResponse("Method not allowed.", 405);
  if (request.headers.get("Origin") !== url.origin) return errorResponse("Invalid request origin.", 403);
  const { form } = await readForm(request, 16384);
  if (!form) return errorResponse("Check the appointment details.", 400);
  const [id, name, phone, age, gender, date, time] =
    ["id", "name", "phone", "age", "gender", "date", "time"].map(key => String(form.get(key) ?? "").trim());
  const concern = String(form.get("concern") ?? "").trim();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short" }).format(new Date());
  const day = new Date(`${date}T00:00:00Z`);
  const daysAway = (day - new Date(`${today}T00:00:00Z`)) / 86400000;
  if (!requestIdPattern.test(id) || !name || name.length > 100 || /[\x00-\x1f]/.test(name)
      || concern.length > 1200 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(concern)
      || !/^\+?[0-9 ().-]{10,22}$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, ""))
      || !/^\d{1,3}$/.test(age) || Number(age) > 125 || !["Male", "Female", "Third gender"].includes(gender)
      || !/^\d{4}-\d\d-\d\d$/.test(date) || !(daysAway >= 0 && daysAway <= 6)
      || day.toISOString().slice(0, 10) !== date || !APPOINTMENT_SLOTS.includes(time)) {
    return errorResponse("Check the appointment details and select an available date.", 400);
  }
  const stamp = new Date().toISOString();
  try {
    const details = { id, name, phone, age: String(Number(age)), gender, date, time };
    if (env.requireFirestore && !env.FIREBASE_SERVICE_ACCOUNT) return errorResponse("Appointment storage is temporarily unavailable.", 503);
    const [captchaOk, user] = await Promise.all([
      verifyAppointmentCaptcha(env.BUCKET, form),
      patientIdentity(request),
    ]);
    if (!captchaOk) {
      return errorResponse("CAPTCHA was incorrect or expired. Answer the new question and try again.", 422);
    }
    if (!user) return errorResponse("Sign in before booking an appointment.", 401);
    const matches = record => record?.uid === user.localId && (record.concern ?? "") === concern
      && Object.entries(details).every(([key, value]) => record[key] === value);
    const [profile, existing] = await Promise.all([
      customerProfile(env, user.localId),
      readAppointment(env, id, true),
    ]);
    if (!profile) {
      return errorResponse("Complete your patient profile before booking.", 403);
    }
    if (existing) {
      if (!matches(existing.record)) return errorResponse("This request reference is already in use.", 409);
      return Response.json({ id, status: existing.record.status }, { headers: privateHeaders() });
    }
    const record = { ...details, ...(concern && { concern }), email: user.email, uid: user.localId,
      status: "Requested", created: stamp, updated: stamp };
    if (!await saveAppointment(env, record)) {
      const saved = (await readAppointment(env, id, true))?.record;
      if (!matches(saved)) return errorResponse("This request reference is already in use.", 409);
      return Response.json({ id, status: saved.status }, { headers: privateHeaders() });
    }
    cachedAppointmentCount = undefined;
    return Response.json({ id, status: record.status }, { status: 201, headers: privateHeaders() });
  } catch {
    return errorResponse("Appointment requests are temporarily unavailable. Please try again.", 503);
  }
}

const reportHeaders = ["Reference", "Patient", "Phone", "Age", "Gender", "Date (IST)", "Time (IST)", "Status", "Facility", "Fee (INR)", "Paid (INR)", "Balance (INR)", "Payment reference"];
function appointmentCells(record) {
  const rupees = amount => amount === undefined ? "" : (Number(amount) / 100).toFixed(2);
  return [record.id, record.name, record.phone, record.age, record.gender, record.date, record.time, record.status,
    record.facilityName ?? "", rupees(record.fee), rupees(record.amount), rupees(record.balance), record.paymentId ?? ""];
}

function appointmentTable(records, editable = true) {
  if (!records.length) return "<p>No appointment requests yet.</p>";
  const headings = reportHeaders.map(label => `<th scope="col">${label}</th>`).join("");
  const rows = records.map(record => {
    const cells = appointmentCells(record).map(value => `<td>${escapeHtml(value)}</td>`).join("");
    if (!editable) return `<tr>${cells}</tr>`;
    const options = appointmentStatuses.map(status => `<option${status === record.status ? " selected" : ""}>${status}</option>`).join("");
    const update = adminForm("status", `<input type="hidden" name="id" value="${escapeHtml(record.id)}"><input type="hidden" name="previous" value="${escapeHtml(record.status)}"><label>Status<select name="status">${options}</select></label>`, "Update");
    return `<tr>${cells}<td>${update}</td></tr>`;
  }).join("");
  return `<div class="admin-table" tabindex="0"><table><thead><tr>${headings}${editable ? '<th scope="col">Update status</th>' : ""}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function appointmentReport(records) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Appointment report | Bhagat Netralaya</title><link rel="stylesheet" href="/assets/site.css">
    <style media="print">@page { size: landscape; margin: 12mm; }</style></head>
    <body class="appointment-print"><main class="wrap">
      <h1>Appointment report</h1>
      <p>Bhagat Netralaya · ${records.length} ${records.length === 1 ? "request" : "requests"}</p>
      <div class="actions report-actions">
        <button type="button" class="button" onclick="window.print()">Print report</button>
        <a class="button button-outline" href="${adminPath}/appointments.pdf" download>Download PDF</a>
        <a class="button button-outline" href="${adminUrl("appointments")}">Back to appointments</a>
      </div>
      ${appointmentTable(records, false)}
    </main></body></html>`, { headers: privateHeaders({ "Content-Type": "text/html; charset=utf-8" }) });
}

function appointmentsCsv(records) {
  const quote = value => {
    // Keep patient-entered values as text in spreadsheet programs.
    const safe = /^[\s\p{Cf}]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const csv = [reportHeaders, ...records.map(appointmentCells)].map(row => row.map(quote).join(",")).join("\r\n");
  return new Response("\ufeff" + csv, { headers: privateHeaders({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="bhagat-netralaya-appointments.csv"',
  }) });
}

async function serveAdmin(request, env, url) {
  if (!canManage(request, env)) return errorResponse("Sign in with the site owner account to access admin controls.", 403);
  const action = url.pathname.slice(adminPath.length).replace(/^\//, "").replace(/\/$/, "");
  const notice = adminMessages.get(url.searchParams.get("admin"));
  let message = notice ? `<p role="status">${notice}</p>` : "";
  try {
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return errorResponse("Invalid request origin.", 403);
      const { form } = await readForm(request, 4096);
      if (!form) return errorResponse("Invalid request.", 400);
      if (action === "unlock") {
        const next = form.get("next");
        const page = adminPages.has(next) ? next : "";
        const key = await currentAdminKey(env);
        const supplied = String(form.get("key") ?? "");
        if (supplied.length > 128 || !equalKey(await keyDigest(supplied, key.salt), key.hash)) return adminRedirect("invalid", "", page);
        return await finishAdminLogin(request, env, key.revision, page);
      }
      if (!await hasAdminSession(request, env)) return errorResponse("Unlock admin controls first.", 403);
      if (action === "logout") {
        await env.BUCKET.delete(await sessionPathFor(request, env));
        return adminRedirect("", adminCookie("", 0, env));
      }
      if (action === "key") {
        const key = await currentAdminKey(env);
        const supplied = String(form.get("current") ?? "");
        const next = String(form.get("next") ?? "");
        if (supplied.length > 128 || !equalKey(await keyDigest(supplied, key.salt), key.hash)) return adminRedirect("invalid", "", "settings");
    if (next.trim().length < minimumAdminKeyLength || next.length > 128 || equalKey(next, supplied)) return adminRedirect("key-rules", "", "settings");
        const salt = crypto.randomUUID();
        const revision = crypto.randomUUID();
        const condition = key.etag ? { etagMatches: key.etag } : undefined;
        const saved = await env.BUCKET.put(adminKeyPath, revision, {
          onlyIf: condition,
      customMetadata: { salt, revision, hash: await keyDigest(next, salt), bootstrapRevision: adminKeyBootstrapRevision, rotated: "true" },
        });
        if (!saved) return adminRedirect("conflict", "", "settings");
        await env.BUCKET.delete(await sessionPathFor(request, env));
        return adminRedirect("key-changed", await newAdminSession(request, env, revision), "settings");
      }
      if (action === "status") {
        const id = String(form.get("id") ?? "");
        const status = String(form.get("status") ?? "");
        if (!requestIdPattern.test(id) || !appointmentStatuses.includes(status)) return errorResponse("Invalid appointment update.", 400);
        const existing = await readAppointment(env, id, true);
        if (!existing) return errorResponse("Appointment not found.", 404);
        if (existing.record.status !== form.get("previous")) return adminRedirect("conflict", "", "appointments");
        const update = await saveAppointment(env, { ...existing.record, status, updated: new Date().toISOString() }, existing);
        return adminRedirect(update ? "updated" : "conflict", "", "appointments");
      }
      return errorResponse("Page not found.", 404);
    }
    if (request.method !== "GET") return errorResponse("Method not allowed.", 405);
    if (!await hasAdminSession(request, env)) {
      if (!adminPages.has(action)) return errorResponse("Unlock admin controls first.", 403);
      const fields = `<input type="hidden" name="next" value="${action}"><label>Admin key<input name="key" type="password" maxlength="128" autocomplete="current-password" required></label>`;
      return adminPage(`${message}${adminForm("unlock", fields, "Unlock admin controls")}`);
    }
    if (url.searchParams.get("admin") === "new-appointments" && adminPages.has(action)) {
      message = await newAppointmentNotice(request, env);
    }
    if (action === "gallery") {
      return adminPage(message + renderGallery(await readGallery(env.BUCKET), true, url.searchParams.get("photo")), action);
    }
    if (action === "video") {
      const notice = surgeryNotices.get(url.searchParams.get("video"));
      return adminPage(message + renderSurgeryManager(await readSurgeryVideo(env), notice), action);
    }
    if (action === "settings") {
  return adminPage(`${message}${adminForm("key", '<div class="fields"><label>Current key<input name="current" type="password" maxlength="128" autocomplete="current-password" required></label><label>New key<input name="next" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label></div>', "Change key")}`, action);
    }
    if (!adminPages.has(action) && !["appointments.csv", "appointments.pdf", "appointments/print"].includes(action)) {
      return errorResponse("Page not found.", 404);
    }
    const records = await appointments(env);
    if (action === "") return adminPage(message + dashboard(records), action);
    if (action === "appointments.csv") return appointmentsCsv(records);
    if (action === "appointments/print") return appointmentReport(records);
    if (action === "appointments.pdf") {
      const pdf = await createAppointmentPdf(reportHeaders, records.map(appointmentCells));
      return new Response(pdf, { headers: privateHeaders({
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="bhagat-netralaya-appointments.pdf"',
        "Content-Length": String(pdf.byteLength),
      }) });
    }
    const filters = [ "All", ...appointmentStatuses ];
    const selected = filters.includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "All";
    const displayed = selected === "All" ? records : records.filter(record => record.status === selected);
    return adminPage(`${message}
      <section id="appointments"><p>${records.length} requests · ${records.filter(r => r.status === "Requested").length} awaiting review</p>
      <div class="actions"><a class="button" href="${adminPath}/appointments.csv" download>Download CSV for Google Sheets</a><a class="button button-outline" href="${adminPath}/appointments/print">Open PDF report</a></div>
      <form class="admin-filter" method="get" action="${adminUrl("appointments")}"><label>Show<select name="status">${filters.map(status => `<option${status === selected ? " selected" : ""}>${status}</option>`).join("")}</select></label><button class="button button-outline">Filter</button></form>
      ${appointmentTable(displayed)}</section>`, action);
  } catch {
    return errorResponse("Admin controls are temporarily unavailable.", 503);
  }
}
