function storedObject(key, { etag, metadata }) {
  return {
    key,
    etag,
    httpEtag: etag,
    version: metadata.version,
    size: metadata.size,
    uploaded: new Date(metadata.uploaded),
    httpMetadata: metadata.httpMetadata,
    customMetadata: metadata.customMetadata,
  };
}

function streamRange(body, { offset, length }) {
  const reader = body.getReader();
  let position = 0;
  let remaining = length;
  return new ReadableStream({
    async pull(controller) {
      try {
        while (remaining > 0) {
          const { done, value } = await reader.read();
          if (done) throw new Error("Truncated media");
          const start = Math.max(0, offset - position);
          position += value.byteLength;
          if (start >= value.byteLength) continue;
          const bytes = value.subarray(start, start + remaining);
          remaining -= bytes.byteLength;
          controller.enqueue(bytes);
          break;
        }
        if (remaining === 0) {
          controller.close();
          await reader.cancel();
        }
      } catch (error) {
        controller.error(error);
      }
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

export function blobBucket(store) {
  const listings = new Map();
  async function head(key) {
    const entry = await store.getMetadata(key);
    return entry ? storedObject(key, entry) : null;
  }

  return {
    head,
    async get(key, { onlyIf, range } = {}) {
      const entry = await store.getWithMetadata(key, { type: "stream" });
      if (!entry) return null;
      if (onlyIf?.etagMatches && entry.etag !== onlyIf.etagMatches) {
        await entry.data.cancel();
        return null;
      }
      const body = range ? streamRange(entry.data, range) : entry.data;
      return { ...storedObject(key, entry), body };
    },
    async put(key, value, { onlyIf, httpMetadata, customMetadata } = {}) {
      const data = ArrayBuffer.isView(value) ? new Blob([value]) : value;
      const options = {
        metadata: {
          version: crypto.randomUUID(),
          size: typeof data === "string" ? new TextEncoder().encode(data).byteLength : data.size,
          uploaded: new Date().toISOString(),
          ...(httpMetadata ? { httpMetadata } : {}),
          ...(customMetadata ? { customMetadata } : {}),
        },
      };
      if (onlyIf instanceof Headers) options.onlyIfNew = true;
      if (onlyIf?.etagMatches) options.onlyIfMatch = onlyIf.etagMatches;
      return (await store.set(key, data, options)).modified;
    },
    delete: key => store.delete(key),
    async list({ prefix, include = [], cursor }) {
      if (!listings.has(prefix)) listings.set(prefix, store.list({ prefix }));
      const { blobs } = await listings.get(prefix);
      const start = cursor ? Number(cursor) : 0;
      const end = start + 20;
      const batch = blobs.slice(start, end);
      const objects = include.includes("customMetadata")
        ? (await Promise.all(batch.map(({ key }) => head(key)))).filter(Boolean)
        : batch;
      return { objects, truncated: end < blobs.length, cursor: String(end) };
    },
  };
}
