import { parseCsv } from './csv';
import { normalizeGuestName } from './seating';
import type { Guest, GuestFamilySide } from '@/types';
export function previewTableCleanup(text: string, guests: Guest[], side: GuestFamilySide) {
  const rows = parseCsv(text),
    issues: string[] = [],
    retained = new Set<string>(),
    uncertain = new Set<string>();
  const header = rows.shift()?.cells.map(normalizeGuestName) || [];
  const idColumn = header.findIndex((h) => ['id', 'guest_id', 'identifiant'].includes(h)),
    nameColumn = header.findIndex((h) => ['nom', 'name', 'invite', 'nom complet'].includes(h));
  if (
    (idColumn < 0 && nameColumn < 0) ||
    new Set(header).size !== header.length ||
    !rows.length ||
    rows.length > 10000
  )
    return {
      changes: [],
      issues: ['Chargez un CSV non vide avec une colonne nom ou id (10 000 lignes maximum).'],
      matched: 0,
      fatal: true,
    };
  const scoped = guests.filter((g) => g.family_side === side);
  for (const row of rows) {
    const id = idColumn >= 0 ? row.cells[idColumn]?.trim() : '',
      name = nameColumn >= 0 ? row.cells[nameColumn]?.trim() : '';
    const named = name ? scoped.filter((g) => normalizeGuestName(g.name) === normalizeGuestName(name)) : [];
    const matches = id ? scoped.filter((g) => g.id === id) : named;
    if (
      matches.length !== 1 ||
      (id && name && normalizeGuestName(matches[0]?.name || '') !== normalizeGuestName(name))
    ) {
      // Never clear a possibly referenced homonym, including a bad ID paired with a known name.
      [...matches, ...named].forEach((g) => uncertain.add(g.id));
      issues.push(
        `Ligne ${row.line} : nom/identifiant introuvable, ambigu ou incohérent dans le côté choisi.`,
      );
      continue;
    }
    retained.add(matches[0].id);
  }
  const changes = scoped
    .filter((g) => g.table_number?.trim() && !retained.has(g.id) && !uncertain.has(g.id))
    .map((g) => ({ id: g.id, name: g.name, table: g.table_number! }));
  // A reference with no reliable match is not authority to empty an entire side.
  return { changes, issues, matched: retained.size, fatal: retained.size === 0 };
}
