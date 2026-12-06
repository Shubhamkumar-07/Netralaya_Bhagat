import { getStore } from "@netlify/blobs";
import worker from "../../dist/server/index.js";
import { blobBucket } from "../lib/blob-bucket.js";
import { ownerAccess, clearOwnerCookie } from "../lib/owner-access.js";

export default async function clinic(request, context) {
  const { pathname: path, protocol, hostname } = new URL(request.url);
  const production = context.deploy.context === "production";
  const localAdminCookies = !production && protocol === "http:"
    && ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  const adminPage = path === "/admin-controls" || path.startsWith("/admin-controls/");
  const protectsWrite = ["/gallery/upload", "/gallery/delete", "/surgery-video/publish", "/surgery-video/remove"].includes(path);
  let adminOwnerId = null;
  if (adminPage || protectsWrite) {
    const access = await ownerAccess(request, Netlify.env.get("NETLIFY_OWNER_PASSWORD"), adminPage, localAdminCookies);
    if (access instanceof Response) return access;
    adminOwnerId = access;
  }

  // Preview deployments use separate storage so they cannot access live records.
  const storeName = production ? "clinic"
    : Netlify.env.get("CLINIC_LOCAL_STORE") ?? "clinic-preview";
  const initialKey = Netlify.env.get("ADMIN_INITIAL_KEY");
  const response = await worker.fetch(request, {
    adminOwnerId,
    localAdminCookies,
    requireFirestore: production,
    FIREBASE_SERVICE_ACCOUNT: Netlify.env.get("FIREBASE_SERVICE_ACCOUNT"),
    FIREBASE_ANALYTICS: Netlify.env.get("FIREBASE_ANALYTICS"),
    ADMIN_INITIAL_KEY: initialKey?.length >= 8 && initialKey.length <= 128 ? initialKey : undefined,
    BUCKET: blobBucket(getStore({ name: storeName, consistency: "strong" })),
    ASSETS: { fetch: asset => context.next(new Request(asset.url, { method: asset.method })) },
  });
  if (path === "/admin-controls/logout" && response.status === 303) clearOwnerCookie(response, localAdminCookies);
  return response;
}
