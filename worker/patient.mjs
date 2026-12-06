const firebaseProject = "bhagat-netralya";
const firebaseKey = "AIzaSyCIZbl7PJYbuDnmma3fcnglxTf4ijdFC5g";

async function patientIdentity(request) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([\w.-]{1,8192})$/)?.[1];
  if (!token) return null;
  const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + firebaseKey, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: token }),
  });
  if (response.status === 400 || response.status === 401) return null;
  if (!response.ok) throw new Error("Firebase authentication unavailable");
  const user = (await response.json()).users?.[0];
  if (!user?.localId || !user.email || user.disabled) return null;
  // Firebase verifies the token above. The claims below describe that verified session.
  try {
    const payload = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), char => char.charCodeAt(0))));
    return claims.sub === user.localId && ["password", "google.com"].includes(claims.firebase?.sign_in_provider) ? user : null;
  } catch {
    return null;
  }
}

const patientEncoder = new TextEncoder();
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
let firestoreAccess;
async function googleAccess(credentials) {
  const normalized = credentials.trim().replace(/^(['"])([\s\S]*)\1$/, "$2");
  if (firestoreAccess?.credentials === normalized && firestoreAccess.expires > Date.now()) return firestoreAccess.token;
  let parsed;
  try {
    parsed = JSON.parse(normalized);
  } catch (error) {
    console.error("FIREBASE_SERVICE_ACCOUNT is not valid JSON:", error.message);
    throw new Error("Firestore credentials are invalid");
  }
  const { client_email: issuer, private_key: pem, project_id: project } = parsed;
  if (project !== firebaseProject || !issuer?.endsWith("@" + firebaseProject + ".iam.gserviceaccount.com")) {
    console.error("Unexpected Firebase service account project/email:", project, issuer);
    throw new Error("Unexpected Firebase project");
  }
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: issuer, aud: "https://oauth2.googleapis.com/token", scope: "https://www.googleapis.com/auth/datastore", iat: now, exp: now + 3600 };
  const assertion = [ { alg: "RS256", typ: "JWT" }, claims ].map(item => base64url(patientEncoder.encode(JSON.stringify(item)))).join(".");
  const raw = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\\n|\s/g, "")), character => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", raw, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, patientEncoder.encode(assertion));
  const response = await fetch(claims.aud, {
    method: "POST", body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion + "." + base64url(new Uint8Array(signature)),
    }),
  });
  if (!response.ok) {
    console.error("Google OAuth token exchange failed:", response.status, await response.text().catch(() => ""));
    throw new Error("Firestore authorization unavailable");
  }
  const result = await response.json();
  firestoreAccess = { credentials: normalized, token: result.access_token, expires: Date.now() + (result.expires_in - 60) * 1000 };
  return result.access_token;
}

const firestoreDocuments = `https://firestore.googleapis.com/v1/projects/${firebaseProject}/databases/(default)/documents`;
async function requestFirestore(env, url, method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    headers.Authorization = "Bearer " + await googleAccess(env.FIREBASE_SERVICE_ACCOUNT);
  } else {
    headers["X-Goog-Api-Key"] = firebaseKey;
  }
  return fetch(url, {
    method,
    signal: AbortSignal.timeout(10000),
    headers,
    body: body && JSON.stringify(body),
  });
}

function firestoreFields(document) {
  return Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) =>
    [key, value.stringValue ?? value.timestampValue ?? value.integerValue ?? value.doubleValue ?? value.booleanValue ?? ""]));
}

async function firestoreDocument(env, collection, id, fields, precondition) {
  const url = new URL(`${firestoreDocuments}/${collection}/${encodeURIComponent(id)}`);
  if (precondition === "new") url.searchParams.set("currentDocument.exists", "false");
  else if (precondition) url.searchParams.set("currentDocument.updateTime", precondition);
  const body = fields && { fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => {
    if (value instanceof Date) return [key, { timestampValue: value.toISOString() }];
    if (typeof value === "number" && Number.isFinite(value)) {
      return [key, Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }];
    }
    return [key, { stringValue: String(value) }];
  })) };
  const response = await requestFirestore(env, url, fields ? "PATCH" : "GET", body);
  if (!fields && response.status === 404) return null;
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const code = error?.error?.status;
    if (precondition && ["ALREADY_EXISTS", "FAILED_PRECONDITION", "ABORTED"].includes(code)) return null;
    console.error("Firestore request failed:", collection, id, response.status, error?.error?.message ?? code);
    throw new Error("Firestore unavailable");
  }
  return response.json();
}

function customerPhone(value) {
  const normalized = (value ?? "").replace(/[\s()-]/g, "");
  if (/^\d{10}$/.test(normalized)) return "+91" + normalized;
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : undefined;
}

const signupProofPrefix = "signup-proof/";
const localCustomerPrefix = "customer-profiles/";
async function customerProfile(env, uid) {
  if (!env.FIREBASE_SERVICE_ACCOUNT && !env.requireFirestore && env.BUCKET) {
    const stored = await env.BUCKET.get(localCustomerPrefix + uid);
    if (!stored?.body) return null;
    const fields = await new Response(stored.body).json();
    return {
      etag: stored.etag,
      fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { stringValue: String(value) }])),
    };
  }
  return firestoreDocument(env, "customers", uid);
}

async function saveCustomer(env, user, profile, current) {
  const old = current ? firestoreFields(current) : {};
  const phone = customerPhone(profile.phone) ?? customerPhone(user.phoneNumber) ?? customerPhone(old.phone);
  const now = new Date();
  const created = new Date(old.createdAt ?? (Number(user.createdAt) || +now));
  const area = profile.area || old.area;
  const fields = { name: profile.name, age: Number(profile.age), gender: profile.gender, ...(area && { area }),
    email: user.email, createdAt: Number.isNaN(+created) ? now : created, updatedAt: now, ...(phone && { phone }) };
  if (!env.FIREBASE_SERVICE_ACCOUNT && !env.requireFirestore && env.BUCKET) {
    const options = current
      ? (current.etag ? { onlyIf: { etagMatches: current.etag } } : undefined)
      : { onlyIf: new Headers({ "If-None-Match": "*" }) };
    return env.BUCKET.put(localCustomerPrefix + user.localId, JSON.stringify(fields), options);
  }
  if (env.BUCKET) {
    await env.BUCKET.put(localCustomerPrefix + user.localId, JSON.stringify(fields), {
      onlyIf: current?.etag ? { etagMatches: current.etag } : new Headers({ "If-None-Match": "*" }),
    }).catch(() => {});
  }
  return firestoreDocument(env, "customers", user.localId, fields, current?.updateTime ?? "new");
}

async function servePatients(request, env, url) {
  if (url.pathname === "/patients/config" && request.method === "GET") {
    return Response.json({ analytics: env.FIREBASE_ANALYTICS === "true" }, { headers: privateHeaders() });
  }
  if (url.pathname === "/patients/appointments" || url.pathname.startsWith("/patients/appointments/")) {
    return servePatientAppointments(request, env, url);
  }
  if (!["/patients/captcha", "/patients/profile"].includes(url.pathname)) return errorResponse("Page not found.", 404);
  if (request.method !== "POST" || request.headers.get("Origin") !== url.origin) return errorResponse("Invalid request.", 403);
  const { form } = await readForm(request, 4096);
  if (!form) return errorResponse("Invalid request.", 400);
  try {
    if (url.pathname === "/patients/captcha") {
      if (!await verifyAppointmentCaptcha(env.BUCKET, form)) {
        return errorResponse("CAPTCHA was incorrect or expired. Try the new question.", 422);
      }
      const signupEmail = String(form.get("signupEmail") ?? "").trim().toLowerCase();
      if (!signupEmail) return new Response(null, { status: 204, headers: privateHeaders() });
      if (signupEmail.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(signupEmail)) return errorResponse("Enter a valid email address.", 400);
      const receipt = crypto.randomUUID();
      await env.BUCKET.put(signupProofPrefix + receipt, "", {
        customMetadata: { email: signupEmail, expires: String(Date.now() + 5 * 60 * 1000) },
      });
      return Response.json({ receipt }, { headers: privateHeaders() });
    }
    const user = await patientIdentity(request);
    if (!user) return errorResponse("Please sign in again.", 401);
    if (!env.FIREBASE_SERVICE_ACCOUNT && env.requireFirestore) return errorResponse("Patient profiles are temporarily unavailable.", 503);
    if (!form.has("name")) {
      const current = await customerProfile(env, user.localId);
      if (current) return Response.json({ complete: true }, { headers: privateHeaders() });
      const legacy = env.FIREBASE_SERVICE_ACCOUNT && await firestoreDocument(env, "patients", user.localId);
      if (!legacy) return Response.json({ complete: false }, { headers: privateHeaders() });
      const migrated = await saveCustomer(env, user, firestoreFields(legacy));
      const complete = Boolean(migrated || await customerProfile(env, user.localId));
      return Response.json({ complete }, { headers: privateHeaders() });
    }
    const [name, age, gender, phone, area] = ["name", "age", "gender", "phone", "area"].map(field => String(form.get(field) ?? "").trim());
    if (!name || name.length > 100 || area.length > 120 || !/^\d{1,3}$/.test(age) || Number(age) > 125
        || !["Male", "Female", "Third gender", "Prefer not to say"].includes(gender) || (phone && !customerPhone(phone))) return errorResponse("Check your profile details. If you enter a phone number, include its country code.", 400);
    const receipt = form.get("signupReceipt");
    const [current, valid] = await Promise.all([
      customerProfile(env, user.localId),
      typeof receipt === "string" && requestIdPattern.test(receipt)
        ? claimChallenge(env.BUCKET, signupProofPrefix + receipt).then(c => c?.email === user.email.trim().toLowerCase())
        : verifyAppointmentCaptcha(env.BUCKET, form),
    ]);
    if (!valid) return errorResponse("CAPTCHA was incorrect or expired.", 422);
    if (!await saveCustomer(env, user, { name, age, gender, phone, area }, current)) {
      return errorResponse("Your profile changed. Please try again.", 409);
    }
    return Response.json({ complete: true }, { headers: privateHeaders() });
  } catch {
    return errorResponse("The service is temporarily unavailable. Please try again.", 503);
  }
}

async function servePatientAppointments(request, env, url) {
  if (request.method !== "GET") return errorResponse("Method not allowed.", 405);
  const id = url.pathname.slice("/patients/appointments".length + 1);
  if (id && !requestIdPattern.test(id)) return errorResponse("Appointment not found.", 404);
  const summary = ({ id, name, date, time, status, created, updated }) => ({ id, name, date, time, status, created, updated });
  try {
    const user = await patientIdentity(request);
    if (!user) return errorResponse("Please sign in again.", 401);
    const headers = privateHeaders();
    if (id) {
      const appointment = (await readAppointment(env, id))?.record;
      if (appointment?.uid !== user.localId) return errorResponse("Appointment not found.", 404);
      return Response.json(summary(appointment), { headers });
    }
    return Response.json((await appointments(env, user.localId)).map(summary), { headers });
  } catch {
    return errorResponse("Could not load your appointments. Please try again.", 503);
  }
}
