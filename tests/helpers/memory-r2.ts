type MemoryObject = {
  body: ArrayBuffer;
  httpMetadata: R2HTTPMetadata;
  customMetadata: Record<string, string>;
};

export function createMemoryR2() {
  const objects = new Map<string, MemoryObject>();
  const writes: string[] = [];
  const metadata = (key: string, value: MemoryObject) => ({
    key,
    size: value.body.byteLength,
    etag: `synthetic-${value.body.byteLength}`,
    version: "synthetic-v1",
    uploaded: new Date("2026-01-01T00:00:00.000Z"),
    httpMetadata: value.httpMetadata,
    customMetadata: value.customMetadata
  });
  const bucket = {
    head: async (key: string) => {
      const value = objects.get(key);
      return value ? metadata(key, value) : null;
    },
    get: async (key: string) => {
      const value = objects.get(key);
      return value ? { ...metadata(key, value), arrayBuffer: async () => value.body.slice(0) } : null;
    },
    put: async (key: string, body: ArrayBuffer, options: R2PutOptions) => {
      const value = { body: body.slice(0), httpMetadata: options.httpMetadata as R2HTTPMetadata, customMetadata: options.customMetadata ?? {} };
      objects.set(key, value);
      writes.push(key);
      return metadata(key, value);
    },
    delete: async (key: string | string[]) => { for (const item of Array.isArray(key) ? key : [key]) objects.delete(item); },
    list: async (options?: { prefix?: string; limit?: number }) => ({ objects: [...objects.keys()].filter((key) => key.startsWith(options?.prefix ?? "")).slice(0, options?.limit ?? 1000).map((key) => metadata(key, objects.get(key)!)), truncated: false })
  } as unknown as R2Bucket;
  return { bucket, objects, writes };
}
