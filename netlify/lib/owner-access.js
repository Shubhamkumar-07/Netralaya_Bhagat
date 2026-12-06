import { timingSafeEqual } from "node:crypto";

const ownerPath = "/admin-controls";
const signInPath = ownerPath + "/sign-in";
const cookieName = local => local ? "bhagat-local-owner" : "__Host-bhagat-owner";
const sessionSeconds = 8 * 60 * 60;
const encoder = new TextEncoder();
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function cookie(value, duration, local) {
  return `${cookieName(local)}=${value}; Path=/;${local ? "" : " Secure;"} HttpOnly; SameSite=Strict; Max-Age=${duration}`;
}

export function clearOwnerCookie(response, local) {
  response.headers.append("Set-Cookie", cookie("", 0, local));
}

function signInPage(invalid = false, sessionMissing = false) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>Owner sign-in | Bhagat Netralaya</title>
    <link rel="stylesheet" href="/assets/site.css"></head>
    <body><main class="section"><div class="wrap">
      <h1>Owner sign-in</h1>
      ${invalid ? '<p role="alert">The owner password was incorrect.</p>' : ""}
      ${sessionMissing ? '<p role="alert">The browser did not keep the owner session. Allow cookies for this site and try again.</p>' : ""}
      <form class="appointment-form" method="post" action="${signInPath}">
        <label>Owner password<input name="password" type="password" autocomplete="current-password" maxlength="128" required></label>
        <button class="button" type="submit">Sign in</button>
      </form>
    </div></main></body></html>`, {
    status: invalid ? 401 : 200,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}

async function signature(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function equal(left, right) {
  return left.length === right.length && timingSafeEqual(encoder.encode(left), encoder.encode(right));
}

export async function ownerAccess(request, secret, adminPage, local = false) {
  if (!secret || !/^[A-Za-z0-9_-]{32,128}$/.test(secret)) {
    return new Response("Owner access is awaiting configuration.", { status: 503, headers });
  }
  const url = new URL(request.url);
  if (url.pathname === signInPath && request.method === "POST") {
    if (request.headers.get("Origin") !== url.origin) return new Response("Invalid request origin.", { status: 403, headers });
    const type = request.headers.get("Content-Type");
    if (!type?.startsWith("application/x-www-form-urlencoded")) {
      return new Response("Invalid sign-in request.", { status: 400, headers });
    }
    const reader = request.body?.getReader();
    const decoder = new TextDecoder();
    let data = "";
    let bytes = 0;
    if (reader) {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 1024) {
          await reader.cancel();
          return new Response("Invalid sign-in request.", { status: 413, headers });
        }
        data += decoder.decode(part.value, { stream: true });
      }
      data += decoder.decode();
    }
    const password = new URLSearchParams(data).get("password") ?? "";
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(password) || !equal(password, secret)) return signInPage(true);
    const expires = String(Math.floor(Date.now() / 1000) + sessionSeconds);
    const token = expires + "." + await signature(secret, expires);
    return new Response(null, { status: 303, headers: { ...headers, Location: ownerPath + "?owner=signed-in", "Set-Cookie": cookie(token, sessionSeconds, local) } });
  }

  const name = cookieName(local) + "=";
  const value = request.headers.get("Cookie")?.split(";").map(part => part.trim())
    .find(part => part.startsWith(name))?.slice(name.length);
  const token = value?.match(/^(\d{10})\.([a-f0-9]{64})$/);
  if (token && Number(token[1]) > Date.now() / 1000 && equal(token[2], await signature(secret, token[1]))) {
    return "netlify-owner";
  }
  if (adminPage && request.method === "GET") return signInPage(false, url.searchParams.get("owner") === "signed-in");
  return new Response("Owner sign-in required.", { status: 403, headers });
}
