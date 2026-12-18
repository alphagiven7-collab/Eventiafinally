import type { SupabaseClient } from '@supabase/supabase-js';
import type { Guest } from '@/types';
import { parseCsv } from './csv';
import { normalizeGuestName, normalizeTableName, tableNameKey } from './seating';

type Table = { name: string; seats: number };
export type TableRename = { before: string; after: string; guests: { id: string; before: string }[] };
export function previewTableRenames(text: string, tables: Table[], guests: Guest[]) {
  const rows = parseCsv(text),
    issues: string[] = [],
    changes: TableRename[] = [];
  const header = rows.shift()?.cells.map(normalizeGuestName) || [];
  const oldCol = header.indexOf('ancien_nom'),
    newCol = header.indexOf('nouveau_nom');
  if (
    oldCol < 0 ||
    newCol < 0 ||
    new Set(header).size !== header.length ||
    !rows.length ||
    rows.length > 1000
  )
    return { changes, issues: ['CSV requis : ancien_nom,nouveau_nom (1 à 1 000 lignes).'], fatal: true };
  const sources = new Map<string, number>(),
    targets = new Map<string, number>();
  for (const row of rows) {
    const source = tableNameKey(row.cells[oldCol]),
      target = tableNameKey(row.cells[newCol]);
    sources.set(source, (sources.get(source) || 0) + 1);
    targets.set(target, (targets.get(target) || 0) + 1);
  }
  for (const row of rows) {
    const old = normalizeTableName(row.cells[oldCol]),
      next = normalizeTableName(row.cells[newCol]);
    const key = tableNameKey(old),
      target = tableNameKey(next);
    const matches = tables.filter((t) => tableNameKey(t.name) === key);
    const fail = (message: string) => issues.push(`Ligne ${row.line} : ${message}`);
    if (!old || !next || old.length > 200 || next.length > 200) {
      fail('noms requis, 200 caractères maximum.');
      continue;
    }
    if (matches.length !== 1) {
      fail('ancienne table introuvable ou ambiguë.');
      continue;
    }
    if ((sources.get(key) || 0) > 1 || (targets.get(target) || 0) > 1) {
      fail('table source ou destination répétée.');
      continue;
    }
    // No swaps/chains or merges: a destination cannot be another existing table,
    // including unconfigured names still referenced by guests.
    if (
      key !== target &&
      (tables.some((t) => tableNameKey(t.name) === target) ||
        guests.some((g) => tableNameKey(g.table_number) === target))
    ) {
      fail('le nouveau nom est déjà utilisé. Échanges et fusions non autorisés.');
      continue;
    }
    if (matches[0].name === next) continue;
    changes.push({
      before: matches[0].name,
      after: next,
      guests: guests
        .filter((g) => tableNameKey(g.table_number) === key)
        .map((g) => ({ id: g.id, before: g.table_number! }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    });
  }
  return { changes, issues, fatal: false };
}

export function tableRenameTemplate(tables: Table[]) {
  const cell = (v: string) => `"${(/^[=+@-]/.test(v.trimStart()) ? '\t' + v : v).replaceAll('"', '""')}"`;
  return (
    '\uFEFFancien_nom,nouveau_nom\n' + tables.map((t) => [t.name, t.name].map(cell).join(',')).join('\n')
  );
}

/** Sequential per-table writes with conditional placement rollback before settings write.
 * Not a database transaction: uncertain network outcomes always require a reload. */
export async function applyTableRenames(
  client: SupabaseClient,
  eventId: string,
  text: string,
  expected: ReturnType<typeof previewTableRenames>,
  expectedTables: Table[],
  latestGuests: Guest[],
) {
  const checked = previewTableRenames(text, expectedTables, latestGuests);
  if (checked.fatal || JSON.stringify(checked) !== JSON.stringify(expected))
    throw Error('La liste a changé ou le CSV contient des erreurs. Rechargez puis vérifiez l’aperçu.');
  let completed = 0;
  let tables = expectedTables;
  for (const change of checked.changes) {
    const settings = await client
      .from('event_settings')
      .select('payload, updated_at')
      .eq('event_id', eventId)
      .maybeSingle();
    const payload = settings.data?.payload,
      version = settings.data?.updated_at;
    if (settings.error || !payload || !version || JSON.stringify(payload.tables) !== JSON.stringify(tables))
      throw Error(
        `${completed} table(s) renommée(s). Les réglages ont changé ou sont indisponibles. Rechargez la page.`,
      );
    // Include an attempted write even if its response is lost, so rollback can
    // target only these IDs still carrying the intended new label.
    const attempted: typeof change.guests = [];
    try {
      for (const guest of change.guests) {
        attempted.push(guest);
        const result = await client
          .from('guests')
          .update({ table_number: change.after })
          .eq('event_id', eventId)
          .eq('id', guest.id)
          .eq('table_number', guest.before)
          .select('id');
        if (result.error || result.data?.length !== 1)
          throw Error('Placement modifié ailleurs ou écriture refusée.');
      }
    } catch {
      let rollbackFailed = false;
      for (const guest of attempted) {
        try {
          const undo = await client
            .from('guests')
            .update({ table_number: guest.before })
            .eq('event_id', eventId)
            .eq('id', guest.id)
            .eq('table_number', change.after)
            .select('id');
          if (undo.error || undo.data?.length !== 1) rollbackFailed = true;
        } catch {
          rollbackFailed = true;
        }
      }
      throw Error(
        `${completed} table(s) renommée(s). Import interrompu. ${rollbackFailed ? 'Certains placements n’ont pas pu être rétablis.' : 'Placements rétablis.'} Rechargez pour vérifier avant de réessayer.`,
      );
    }
    const next = tables.map((t) => (t.name === change.before ? { ...t, name: change.after } : t));
    // A lost response may mean settings were saved: do not blindly undo or retry.
    let saved;
    try {
      saved = await client
        .from('event_settings')
        .update({ payload: { ...payload, tables: next } })
        .eq('event_id', eventId)
        .eq('updated_at', version)
        .select('event_id');
    } catch {
      throw Error(
        `${completed} table(s) confirmée(s). Résultat de sauvegarde incertain pour « ${change.before} ». Rechargez pour vérifier les tables et placements avant de réessayer.`,
      );
    }
    if (saved.error || saved.data?.length !== 1)
      throw Error(
        `${completed} table(s) confirmée(s). Sauvegarde des réglages non confirmée pour « ${change.before} ». Des placements peuvent déjà porter « ${change.after} ». Rechargez et vérifiez avant de réessayer.`,
      );
    tables = next;
    completed++;
  }
  return { tables, completed };
}
