import type { CatalogSearchResult } from "@/shared/api/types";

const recent = new Map<string, { result: CatalogSearchResult; expires: number }>();
const TTL_MS = 120_000;
const MAX_QUERIES = 20;

export function cachedCatalog(key: string) {
  const entry = recent.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) { recent.delete(key); return null; }
  recent.delete(key);
  recent.set(key, entry);
  return entry.result;
}

export function rememberCatalog(key: string, result: CatalogSearchResult) {
  recent.delete(key);
  recent.set(key, { result, expires: Date.now() + TTL_MS });
  if (recent.size > MAX_QUERIES) recent.delete(recent.keys().next().value!);
}
