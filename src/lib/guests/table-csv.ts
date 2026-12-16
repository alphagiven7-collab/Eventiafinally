import { parseCsv } from './csv';
import { normalizeGuestName, normalizeTableName, seatsAtTable } from './seating';
import type { Guest } from '@/types';
export type TableChange = { id: string; name: string; before: string; after: string };
export function previewTableCsv(text: string, guests: Guest[], tables: { name: string; seats: number }[]) {
  const rows = parseCsv(text);
  const issues: string[] = [];
  const changes: TableChange[] = [];
  const header = rows.shift()?.cells.map(normalizeGuestName) || [];
  const column = (names: string[]) => header.findIndex((h) => names.includes(h));
  const idCol = column(['id', 'identifiant', 'guest_id']);
  const nameCol = column(['nom', 'name', 'invite', 'nom complet']);
  const tableCol = column(['table', 'table_number', 'numero de table']);
  if ((idCol < 0 && nameCol < 0) || tableCol < 0 || new Set(header).size !== header.length) {
    return {
      changes,
      issues: ['Colonnes requises : id ou nom, et table. Les en-têtes doivent être uniques.'],
    };
  }
  if (rows.length > 10000) return { changes, issues: ['Le fichier est limité à 10 000 lignes.'] };
  const byId = new Map(guests.map((g) => [g.id, g]));
  const byName = new Map<string, Guest[]>();
  for (const guest of guests) {
    const key = normalizeGuestName(guest.name);
    byName.set(key, [...(byName.get(key) || []), guest]);
  }
  const seen = new Set<string>();
  for (const row of rows) {
    const id = idCol < 0 ? '' : row.cells[idCol]?.trim();
    const name = nameCol < 0 ? '' : row.cells[nameCol]?.trim();
    const next = normalizeTableName(row.cells[tableCol]);
    if (!next) continue; // Empty cells never remove an assignment.
    const identified = id ? byId.get(id) : undefined;
    const matches = id ? (identified ? [identified] : []) : byName.get(normalizeGuestName(name || '')) || [];
    if (matches.length !== 1) {
      issues.push(
        `Ligne ${row.line} : invité ${matches.length ? 'ambigu, utilisez son identifiant' : 'introuvable'}.`,
      );
      continue;
    }
    const guest = matches[0];
    if (id && name && normalizeGuestName(name) !== normalizeGuestName(guest.name)) {
      issues.push(`Ligne ${row.line} : nom et identifiant différents.`);
      continue;
    }
    if (seen.has(guest.id)) {
      issues.push(`Ligne ${row.line} : invité présent plusieurs fois.`);
      continue;
    }
    seen.add(guest.id);
    const matchingTables = tables.filter(
      (t) => normalizeGuestName(normalizeTableName(t.name)) === normalizeGuestName(next),
    );
    if (matchingTables.length > 1) {
      issues.push(`Ligne ${row.line} : nom de table ambigu.`);
      continue;
    }
    const table = matchingTables[0];
    if (!table) {
      issues.push(`Ligne ${row.line} : créez d’abord la table « ${next} ».`);
      continue;
    }
    if ((guest.table_number || '') !== table.name)
      changes.push({ id: guest.id, name: guest.name, before: guest.table_number || '', after: table.name });
  }
  const assignments = new Map(changes.map((c) => [c.id, c.after]));
  const projected = guests.map((g) => ({
    ...g,
    table_number: assignments.get(g.id) ?? g.table_number,
  }));
  for (const table of tables) {
    if (!changes.some((c) => c.after === table.name)) continue;
    const seats = projected
      .filter(
        (g) =>
          normalizeGuestName(normalizeTableName(g.table_number)) ===
          normalizeGuestName(normalizeTableName(table.name)),
      )
      .reduce((n, g) => n + seatsAtTable(g), 0);
    if (table.seats > 0 && seats > table.seats)
      issues.push(`Table « ${table.name} » : ${seats} places nécessaires pour ${table.seats} disponibles.`);
  }
  return { changes, issues };
}
export function tableCsvTemplate(guests: Guest[]) {
  const cell = (v: string) => `"${(/^[=+@-]/.test(v.trimStart()) ? '\t' + v : v).replaceAll('"', '""')}"`;
  return (
    '\uFEFFid,nom,table\n' +
    guests.map((g) => [g.id, g.name, g.table_number || ''].map(cell).join(',')).join('\n')
  );
}
