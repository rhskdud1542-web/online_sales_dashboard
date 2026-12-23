import { getSupabaseAdmin } from '@/lib/supabase/server';
import { cloudStorageEnabled } from './mode';
import { readPagedSnapshot } from './cloud-transfer';
import { hasCloudSnapshot, withScopedCloudRead, type CloudSnapshot } from './ledger';

type Entry = { version: string; expiresAt: number; promise: Promise<CloudSnapshot> };
const shared = globalThis as typeof globalThis & { hoonjangFullReadSnapshots?: Map<string, Entry> };
const cache = shared.hoonjangFullReadSnapshots ??= new Map<string, Entry>();

// Read-only views share one snapshot per project; mutations always load fresh data.
export async function withCachedSnapshotRead<T>(callback: () => Promise<T>): Promise<T> {
  if (!cloudStorageEnabled() || hasCloudSnapshot()) return callback();
  return withScopedCloudRead(async versions => {
    const project = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
    const version = JSON.stringify(versions.map(row => [row.collection, row.revision]));
    let entry = cache.get(project);
    if (!entry || entry.version !== version || entry.expiresAt <= Date.now()) {
      for (const [key, value] of cache) if (value.expiresAt <= Date.now()) cache.delete(key);
      if (!cache.has(project) && cache.size >= 2) cache.delete(cache.keys().next().value as string);
      const promise = readPagedSnapshot(getSupabaseAdmin()).catch(error => {
        if (cache.get(project)?.promise === promise) cache.delete(project);
        throw error;
      });
      entry = { version, expiresAt: Date.now() + 60_000, promise };
      cache.set(project, entry);
    }
    return structuredClone(await entry.promise);
  }, () => callback());
}
