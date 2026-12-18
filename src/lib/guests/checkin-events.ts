import type { SupabaseClient } from '@supabase/supabase-js';
import { fromDatabase, listInvitations, type EventRow } from '@/lib/events/store';
import type { EventWithSettings } from '@/types';

export type CheckinEvent = EventWithSettings & { ownerName?: string };

/** The database role and RLS remain the authority; never accept a role from the URL. */
export async function listCheckinEvents(client: SupabaseClient, userId: string): Promise<CheckinEvent[]> {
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
    if (!data || data.length < size) break;
  }
  const ownerIds = [
    ...new Set(events.map((event) => event.user_id).filter((id): id is string => Boolean(id))),
  ];
  const owners = new Map<string, string>();
  for (let offset = 0; offset < ownerIds.length; offset += 100) {
    const { data, error } = await client
      .from('users')
      .select('id, full_name')
      .in('id', ownerIds.slice(offset, offset + 100));
    if (error) throw new Error('Impossible de charger les noms des comptes. Rechargez la page.');
    for (const owner of data || []) owners.set(owner.id, owner.full_name?.trim() || 'Compte sans nom');
  }
  return events.map((event) => ({
    ...event,
    ownerName: owners.get(event.user_id || '') || 'Compte indisponible',
  }));
}
