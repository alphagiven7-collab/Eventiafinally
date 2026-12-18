import type { SupabaseClient } from '@supabase/supabase-js';
import { fromDatabase, listInvitations, type EventRow } from '@/lib/events/store';
import type { EventWithSettings } from '@/types';

/** The database role and RLS remain the authority; never accept a role from the URL. */
export async function listCheckinEvents(
  client: SupabaseClient,
  userId: string,
): Promise<EventWithSettings[]> {
  const role = await client.from('users').select('role').eq('id', userId).maybeSingle();
  if (role.error) throw new Error('Impossible de vérifier vos droits. Rechargez la page.');
  if (role.data?.role !== 'super_admin') return listInvitations(client, userId);
  const events: EventWithSettings[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await client
      .from('events')
      .select('id, user_id, slug, title, event_date, is_published, is_blocked, created_at')
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + size - 1);
    if (error) throw new Error('Impossible de charger les mariages accessibles. Rechargez la page.');
    events.push(...((data || []) as EventRow[]).map(fromDatabase));
    if (!data || data.length < size) return events;
  }
}
