import { parseCsv } from './csv';
import { normalizeGuestName, normalizeTableName, seatsAtTable } from './seating';
import type { Guest } from '@/types';
export type TableChange = { id: string; name: string; before: string; after: string };
export function previewTableCsv(text: string, guests: Guest[], tables: { name: string; seats: number }[]) {
  const rows = parseCsv(text);
  const issues: string[] = [];
  const changes: TableChange[] = [];
  const warnings: string[] = [];
  const newTables: { name: string; seats: number }[] = [];
  const result = (fatal = false) => ({ changes, issues, warnings, newTables, fatal });
  const header = rows.shift()?.cells.map(normalizeGuestName) || [];
  const column = (names: string[]) => header.findIndex((h) => names.includes(h));
  const idCol = column(['id', 'identifiant', 'guest_id']);
  const nameCol = column(['nom', 'name', 'invite', 'nom complet']);
  const tableCol = column(['table', 'table_number', 'numero de table']);
  if ((idCol < 0 && nameCol < 0) || tableCol < 0 || new Set(header).size !== header.length) {
    issues.push('Colonnes requises : nom ou id, et table. Les en-têtes doivent être uniques.');
    return result(true);
  }
  if (rows.length > 10000) {
    issues.push('Le fichier est limité à 10 000 lignes.');
    return result(true);
  }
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
      const previous = changes.findIndex((c) => c.id === guest.id);
      if (previous >= 0) changes.splice(previous, 1);
      issues.push(`Ligne ${row.line} : invité présent plusieurs fois, toutes ses lignes sont écartées.`);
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
    const table = matchingTables[0] ||
      newTables.find((t) => normalizeGuestName(t.name) === normalizeGuestName(next)) || {
        name: next,
        seats: 0,
      };
    if (!matchingTables.length && !newTables.includes(table)) newTables.push(table);
    if ((guest.table_number || '') !== table.name)
      changes.push({ id: guest.id, name: guest.name, before: guest.table_number || '', after: table.name });
  }
  for (let i = newTables.length - 1; i >= 0; i--)
    if (!changes.some((c) => c.after === newTables[i].name)) newTables.splice(i, 1);
  const assignments = new Map(changes.map((c) => [c.id, c.after]));
  const projected = guests.map((g) => ({
    ...g,
    table_number: assignments.get(g.id) ?? g.table_number,
  }));
  for (const table of [...tables, ...newTables]) {
    if (!changes.some((c) => c.after === table.name)) continue;
    const seats = projected
      .filter(
        (g) =>
          normalizeGuestName(normalizeTableName(g.table_number)) ===
          normalizeGuestName(normalizeTableName(table.name)),
      )
      .reduce((n, g) => n + seatsAtTable(g), 0);
    if (newTables.includes(table)) table.seats = Math.max(1, seats);
    else if (table.seats > 0 && seats > table.seats)
      warnings.push(`Table « ${table.name} » : ${seats} places nécessaires pour ${table.seats} disponibles.`);
  }
  return result();
}
export function tableCsvTemplate(guests: Guest[]) {
  const cell = (v: string) => `"${(/^[=+@-]/.test(v.trimStart()) ? '\t' + v : v).replaceAll('"', '""')}"`;
  return (
    '\uFEFFid,nom,table\n' +
    guests.map((g) => [g.id, g.name, g.table_number || ''].map(cell).join(',')).join('\n')
  );
}
