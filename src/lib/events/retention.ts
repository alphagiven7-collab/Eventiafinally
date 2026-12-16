import 'server-only';
import { getMetaServiceClient } from '@/lib/meta/server';
/** Accept only this project's own Storage object URLs, never arbitrary hosts or paths. */
export function ownedStorageObject(
  value: string,
  projectUrl: string,
): { bucket: string; path: string; reference: string } | null {
  try {
    const u = new URL(value),
      origin = new URL(projectUrl);
    if (u.origin !== origin.origin) return null;
    const m = u.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
    if (!m) return null;
    const bucket = decodeURIComponent(m[1]),
      path = decodeURIComponent(m[2]);
    if (
      !/^[a-zA-Z0-9._-]+$/.test(bucket) ||
      path.split('/').some((s) => !s || s === '.' || s === '..') ||
      /[\x00-\x1f]/.test(path)
    )
      return null;
    return { bucket, path, reference: `/${bucket}/${path}` };
  } catch {
    return null;
  }
}
export async function runMediaRetention() {
  const client = getMetaServiceClient();
  if (!client) throw Error('service_unavailable');
  const sweep = await client.rpc('run_event_retention');
  if (sweep.error) {
    if (['PGRST202', '42883'].includes(sweep.error.code))
      return { enabled: false, reason: 'migration_031_required' };
    throw Error('retention_unavailable');
  }
  const queue = await client
    .from('media_cleanup_queue')
    .select('url')
    .eq('state', 'pending')
    .order('last_checked_at')
    .limit(100);
  if (queue.error) throw Error('queue_unavailable');
  let deleted = 0,
    shared = 0,
    external = 0,
    failed = 0,
    unverified = 0;
  for (const row of queue.data || []) {
    const object = ownedStorageObject(row.url, process.env.NEXT_PUBLIC_SUPABASE_URL || '');
    if (!object) {
      external++;
      await client.from('media_cleanup_queue').update({ state: 'external' }).eq('url', row.url);
      continue;
    }
    const referenced = await client.rpc('retention_media_referenced', { p_url: object.reference });
    if (referenced.error) {
      failed++;
      continue;
    }
    // Remain pending: a shared file can be retried after its final live reference is removed.
    if (referenced.data) {
      shared++;
      await client
        .from('media_cleanup_queue')
        .update({ last_checked_at: new Date().toISOString() })
        .eq('url', row.url);
      continue;
    }
    const ownership = await client.rpc('retention_owned_storage_object', {
      p_url: row.url,
      p_bucket: object.bucket,
      p_path: object.path,
    });
    if (ownership.error || ownership.data !== true) {
      unverified++;
      await client
        .from('media_cleanup_queue')
        .update({ last_checked_at: new Date().toISOString() })
        .eq('url', row.url);
      continue;
    }
    const removal = await client.storage.from(object.bucket).remove([object.path]);
    if (removal.error) {
      await client
        .from('media_cleanup_queue')
        .update({ last_checked_at: new Date().toISOString() })
        .eq('url', row.url);
      failed++;
      continue;
    }
    const saved = await client.from('media_cleanup_queue').update({ state: 'deleted' }).eq('url', row.url);
    if (saved.error) {
      failed++;
      continue;
    }
    deleted++;
  }
  return { enabled: true, ...sweep.data, filesDeleted: deleted, shared, external, unverified, failed };
}
