import type { SupabaseClient } from '@supabase/supabase-js';
import { tableNameKey } from './seating';

type Table = { name: string; seats: number };

/** Only normalized names and explicitly known aliases are equivalent. */
export function consolidateTables(tables: Table[]) {
  const byKey = new Map<string, Table[]>();
  for (const table of tables) {
    const key = tableNameKey(table.name);
    // Invalid empty names are not authority to merge unrelated tables.
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) || []), table]);
  }
  const groups = [...byKey.values()]
    .filter((group) => group.length > 1)
    .map((members) => ({
      members,
      // Keep the largest existing capacity, not their sum or an invented capacity.
      kept: members.reduce((a, b) => (b.seats > a.seats ? b : a)),
    }));
  const keptByKey = new Map(groups.map((group) => [tableNameKey(group.kept.name), group.kept]));
  const emitted = new Set<string>();
  const next = tables.flatMap((table) => {
    const key = tableNameKey(table.name);
    if (!keptByKey.has(key)) return [table];
    if (emitted.has(key)) return [];
    emitted.add(key);
    return [keptByKey.get(key)!];
  });
  return { groups, tables: next, removed: tables.length - next.length };
}

/** One conditional settings write; guest rows and all other settings stay untouched. */
export async function saveConsolidatedTables(client: SupabaseClient, eventId: string, expected: Table[]) {
  const stale = 'Les réglages ont changé. Rechargez la page avant de regrouper les tables.';
  const { data, error } = await client
    .from('event_settings')
    .select('payload, updated_at')
    .eq('event_id', eventId)
    .maybeSingle();
  if (error) return { error: tableMergeError(error.message) };
  const payload = data?.payload;
  const version = data?.updated_at;
  if (
    !payload ||
    typeof version !== 'string' ||
    !version ||
    !Array.isArray(payload.tables) ||
    payload.tables.length !== expected.length ||
    !expected.every((t, i) => payload.tables[i]?.name === t.name && payload.tables[i]?.seats === t.seats)
  )
    return { error: stale };
  const preview = consolidateTables(expected);
  if (!preview.removed) return { tables: expected };
  const saved = await client
    .from('event_settings')
    .update({ payload: { ...payload, tables: preview.tables } })
    .eq('event_id', eventId)
    .eq('updated_at', version)
    .select('event_id');
  if (saved.error) return { error: tableMergeError(saved.error.message) };
  if (saved.data?.length !== 1) return { error: stale };
  return { tables: preview.tables };
}

function tableMergeError(message: string): string {
  return /failed to fetch|fetch failed|networkerror|load failed/i.test(message)
    ? 'Connexion interrompue. Le regroupement n’est pas confirmé. Rechargez la page pour vérifier les tables avant de réessayer.'
    : message;
}
