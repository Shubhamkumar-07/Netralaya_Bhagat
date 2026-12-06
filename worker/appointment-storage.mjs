async function listFirestoreAppointments(env, uid, referencesOnly = false) {
  const documents = [];
  if (uid) {
    const response = await requestFirestore(env, firestoreDocuments + ":runQuery", "POST", {
      structuredQuery: {
        from: [{ collectionId: "appointments" }],
        where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } },
      },
    });
    if (!response.ok) throw new Error("Could not query appointments");
    return (await response.json()).flatMap(result => result.document ? [result.document] : []);
  }
  const url = new URL(firestoreDocuments + "/appointments");
  url.searchParams.set("pageSize", "100");
  if (referencesOnly) url.searchParams.set("mask.fieldPaths", "id");
  do {
    const response = await requestFirestore(env, url);
    if (!response.ok) throw new Error("Could not list appointments");
    const page = await response.json();
    documents.push(...(page.documents ?? []));
    if (!page.nextPageToken) break;
    url.searchParams.set("pageToken", page.nextPageToken);
  } while (true);
  return documents;
}

function preferFirestoreAppointment(cloud, legacy) {
  if (!legacy) return true;
  return Date.parse(cloud.updated ?? cloud.created) >= Date.parse(legacy.updated ?? legacy.created);
}

async function appointments(env, uid) {
  const [legacy, cloud] = await Promise.all([
    env.BUCKET ? readObjects(env.BUCKET, appointmentPrefix, ["customMetadata"]).catch(() => []) : [],
    env.FIREBASE_SERVICE_ACCOUNT || env.requireFirestore
      ? listFirestoreAppointments(env, uid).catch(() => [])
      : [],
  ]);
  const combined = new Map();
  for (const { customMetadata: record } of legacy) {
    if (record?.id && (!uid || record.uid === uid)) combined.set(record.id, record);
  }
  for (const document of cloud) {
    const record = firestoreFields(document);
    if (record.id && (!uid || record.uid === uid) && preferFirestoreAppointment(record, combined.get(record.id))) {
      combined.set(record.id, record);
    }
  }
  return [...combined.values()].sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""));
}

async function readAppointment(env, id, includeConcern = false) {
  const key = appointmentPrefix + id;
  const [legacy, document] = await Promise.all([
    env.BUCKET ? env.BUCKET.head(key).catch(() => null) : null,
    env.FIREBASE_SERVICE_ACCOUNT || env.requireFirestore
      ? firestoreDocument(env, "appointments", id).catch(() => null)
      : null,
  ]);
  const legacyRecord = legacy?.customMetadata;
  const cloud = document && firestoreFields(document);
  if (cloud && preferFirestoreAppointment(cloud, legacyRecord)) return { record: cloud, document };
  if (!legacyRecord) return null;
  const record = { ...legacyRecord };
  if (includeConcern && legacyRecord.hasConcern === "true") {
    const object = await env.BUCKET.get(key, { onlyIf: { etagMatches: legacy.etag } });
    if (!object?.body) throw new Error("Appointment changed while reading");
    record.concern = (await new Response(object.body).json()).concern;
  }
  return { record, document, legacy };
}

async function saveAppointment(env, record, existing) {
  const { hasConcern, ...fields } = record;
  const data = { ...fields, age: Number(fields.age), created: new Date(fields.created), updated: new Date(fields.updated) };
  if (!data.email && data.uid) {
    const customer = await customerProfile(env, data.uid).catch(() => null);
    const email = customer?.fields?.email?.stringValue;
    if (email) data.email = email;
  }
  for (const field of ["fee", "amount", "balance"]) {
    if (fields[field] && /^\d+$/.test(fields[field])) data[field] = Number(fields[field]);
  }
  let cloudSaved = null;
  if (env.requireFirestore) {
    cloudSaved = await firestoreDocument(env, "appointments", record.id, data, existing?.document?.updateTime ?? "new");
    if (!cloudSaved) return false;
  } else if (env.FIREBASE_SERVICE_ACCOUNT) {
    cloudSaved = await firestoreDocument(env, "appointments", record.id, data, existing?.document?.updateTime ?? "new").catch(err => {
      console.error("Firestore appointment save error:", err);
      return null;
    });
  }

  if (env.BUCKET) {
    const { concern, ...metadata } = record;
    await env.BUCKET.put(appointmentPrefix + record.id, JSON.stringify({ concern }), {
      onlyIf: existing?.legacy ? { etagMatches: existing.legacy.etag } : new Headers({ "If-None-Match": "*" }),
      customMetadata: { ...metadata, ...(concern && { hasConcern: "true" }) },
    }).catch(() => {});
  }
  return Boolean(cloudSaved || (!env.requireFirestore && env.BUCKET));
}

let cachedAppointmentCount;
async function appointmentCount(env) {
  const credentials = env.FIREBASE_SERVICE_ACCOUNT ?? "";
  if (cachedAppointmentCount?.credentials === credentials && cachedAppointmentCount.until > Date.now()) {
    return cachedAppointmentCount.count;
  }
  const [legacy, cloud] = await Promise.all([
    env.BUCKET ? readObjects(env.BUCKET, appointmentPrefix) : [],
    credentials ? listFirestoreAppointments(env, undefined, true) : [],
  ]);
  const ids = new Set(legacy.map(({ key }) => key.slice(appointmentPrefix.length)));
  for (const { name } of cloud) ids.add(name.split("/").at(-1));
  cachedAppointmentCount = { credentials, until: Date.now() + 15000, count: ids.size };
  return ids.size;
}
