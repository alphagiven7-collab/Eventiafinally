'use client';

import { useState } from 'react';
import { Armchair, Plus, Users } from 'lucide-react';
import GuestTableSelect from './GuestTableSelect';
import {
  ceremonyLabels,
  generalSeating,
  placeGuests,
  planningTableKey,
  setCeremonySeating,
  tableOccupancy,
  type CeremonySeating,
  type GuestPlan,
} from '@/lib/guest-planning/model';

const input =
  'mt-2 min-h-12 w-full min-w-0 rounded-xl border border-gray-700 bg-gray-900 px-3 text-base text-white';
const button =
  'min-h-12 rounded-xl border border-violet-500/40 px-4 py-3 text-sm font-semibold text-violet-100 disabled:opacity-40';

export default function TablePlanner({
  plan,
  onChange,
}: {
  plan: GuestPlan;
  onChange: (plan: GuestPlan) => void;
}) {
  const [scope, setScope] = useState<CeremonySeating['ceremony']>('general');
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    capacity: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkTable, setBulkTable] = useState('');
  const [search, setSearch] = useState('');
  const [onlyUnplaced, setOnlyUnplaced] = useState(true);
  const [notice, setNotice] = useState('');
  const ceremony =
    scope === 'general' || plan.schedule.some((s) => s.ceremony === scope) ? scope : 'general';
  const section = plan.seating?.find((s) => s.ceremony === ceremony) || {
    ...generalSeating(plan),
    enabled: true,
    ceremony,
    tables: [],
    assignments: [],
  };
  const guests = plan.guests.filter(
    (g) => ceremony === 'general' || g.ceremonies.includes(ceremony),
  );
  const assigned = (id: string) => section.assignments.find((a) => a.guestId === id)?.tableId || '';
  const unplaced = guests.filter((g) => !assigned(g.id));
  const visible = guests.filter(
    (g) =>
      (!onlyUnplaced || !assigned(g.id)) &&
      `${g.name} ${g.group}`
        .toLocaleLowerCase('fr')
        .includes(search.trim().toLocaleLowerCase('fr')),
  );
  const selectedGuests = guests.filter((g) => selected.includes(g.id));
  const selectedPeople = selectedGuests.reduce((sum, g) => sum + g.people, 0);
  const update = (next: CeremonySeating) => onChange(setCeremonySeating(plan, next));
  const move = (ids: string[], tableId: string) => {
    onChange(placeGuests(plan, section, ids, tableId));
    const table = section.tables.find((t) => t.id === tableId);
    setNotice(
      table
        ? `Placement mis à jour · ${table.name}. Pensez à sauvegarder votre liste.`
        : 'Placement retiré. Les invités restent dans votre liste.',
    );
    setSelected([]);
  };
  return (
    <section className="space-y-5" aria-label="Répartition des invités">
      <div className="rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-950/70 to-gray-900 p-5">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-violet-400/10 p-3 text-violet-300">
            <Armchair size={24} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-xl font-bold">Une place pour chacun</h2>
            <p className="mt-1 text-sm leading-relaxed text-gray-300">
              Créez vos tables, puis placez chaque personne, couple ou famille. Aucune cérémonie à
              renseigner.
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            [section.tables.length, 'tables'],
            [guests.length - unplaced.length, 'fiches placées'],
            [unplaced.length, 'à placer'],
          ].map(([value, label]) => (
            <div key={label} className="rounded-xl bg-gray-950/40 px-1 py-3">
              <p className="text-xl font-bold text-white">{value}</p>
              <p className="mt-1 text-xs text-gray-400">{label}</p>
            </div>
          ))}
        </div>
      </div>
      {(plan.schedule.length > 0 || scope !== 'general') && (
        <details className="rounded-xl border border-gray-800 px-4">
          <summary className="min-h-12 cursor-pointer py-3 text-sm text-gray-300">
            Placement par cérémonie (facultatif)
            {ceremony !== 'general' ? ` · ${ceremonyLabels[ceremony]}` : ''}
          </summary>
          <label className="mb-4 block text-sm">
            Placement à organiser
            <select
              aria-label="Placement à organiser"
              className={input}
              value={ceremony}
              onChange={(e) => {
                setScope(e.target.value as typeof scope);
                setSelected([]);
                setBulkTable('');
                setEditing(null);
                setNotice('');
                setSearch('');
              }}
            >
              <option value="general">Placement principal · Tous les invités</option>
              {plan.schedule.map((s) => (
                <option key={s.ceremony} value={s.ceremony}>
                  {ceremonyLabels[s.ceremony]}
                </option>
              ))}
            </select>
          </label>
          <p className="mb-4 text-xs text-gray-400">
            Les placements par cérémonie restent séparés du placement principal.
          </p>
        </details>
      )}
      {ceremony !== 'general' && (
        <p className="text-sm text-violet-200">
          Vous organisez : {ceremonyLabels[ceremony]}. Seuls les invités de cette cérémonie sont
          affichés.
        </p>
      )}
      <button
        type="button"
        className={`${button} flex w-full items-center justify-center gap-2 bg-violet-600`}
        onClick={() => {
          setEditing({ id: crypto.randomUUID(), name: '', capacity: '' });
          setError('');
        }}
      >
        <Plus size={18} aria-hidden="true" />
        Créer une table
      </button>
      {editing && (
        <form
          className="space-y-3 rounded-2xl border border-violet-500/40 bg-gray-900/60 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            const capacity = editing.capacity ? Number(editing.capacity) : null;
            if (
              !editing.name.trim() ||
              (section.tables.length >= 200 && !section.tables.some((t) => t.id === editing.id)) ||
              (capacity !== null &&
                (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000))
            ) {
              setError(
                'Indiquez un nom et une capacité de 1 à 1 000, ou laissez les places vides. Limite : 200 tables.',
              );
              return;
            }
            if (
              section.tables.some(
                (t) =>
                  t.id !== editing.id &&
                  planningTableKey(t.name) === planningTableKey(editing.name),
              )
            ) {
              setError('Une table porte déjà ce nom.');
              return;
            }
            const table = {
              id: editing.id,
              name: editing.name.trim(),
              capacity,
            };
            update({
              ...section,
              enabled: true,
              tables: section.tables.some((t) => t.id === table.id)
                ? section.tables.map((t) => (t.id === table.id ? table : t))
                : [...section.tables, table],
            });
            setNotice(`Table ${table.name} enregistrée dans votre liste. Pensez à sauvegarder.`);
            setEditing(null);
            setError('');
          }}
        >
          <label className="block text-sm">
            Nom de la table
            <input
              autoFocus
              className={input}
              maxLength={60}
              required
              placeholder="Ex. Amis, Famille…"
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            Nombre de places (facultatif)
            <input
              className={input}
              type="number"
              min={1}
              max={1000}
              value={editing.capacity}
              onChange={(e) => setEditing({ ...editing, capacity: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={`${button} bg-violet-600`} type="submit">
              Enregistrer la table
            </button>
            <button
              className={button}
              type="button"
              onClick={() => {
                setEditing(null);
                setError('');
              }}
            >
              Annuler
            </button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-rose-200">
              {error}
            </p>
          )}
        </form>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-3 text-sm text-violet-100"
        >
          {notice}
        </p>
      )}
      {!section.enabled ? (
        <div className="space-y-3 rounded-xl border border-gray-700 p-4">
          <p className="text-sm text-gray-300">
            Le placement est désactivé. Vos tables sont conservées.
          </p>
          <button className={button} onClick={() => update({ ...section, enabled: true })}>
            Réactiver le placement
          </button>
        </div>
      ) : (
        <>
          <section className="space-y-3" aria-label="Invités à répartir">
            <div className="flex items-center gap-2">
              <Users size={18} className="text-violet-300" aria-hidden="true" />
              <h3 className="font-bold">Répartir mes invités</h3>
            </div>
            <div className="flex gap-2">
              {[
                [true, `À placer (${unplaced.length})`],
                [false, `Tous (${guests.length})`],
              ].map(([value, label]) => (
                <button
                  key={String(value)}
                  type="button"
                  aria-pressed={onlyUnplaced === value}
                  className={`${button} flex-1 ${onlyUnplaced === value ? 'border-violet-400 bg-violet-500/20' : 'border-gray-700'}`}
                  onClick={() => {
                    setOnlyUnplaced(value as boolean);
                    setSelected([]);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              aria-label="Rechercher un invité à placer"
              placeholder="Rechercher un nom ou une famille…"
              className={input}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelected([]);
              }}
            />
            {visible.map((g) => (
              <article key={g.id} className="rounded-2xl border border-gray-800 bg-gray-900/50 p-4">
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Sélectionner ${g.name}`}
                    className="size-5 accent-violet-500"
                    checked={selected.includes(g.id)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, g.id]
                          : selected.filter((id) => id !== g.id),
                      )
                    }
                  />
                  <span className="min-w-0 flex-1 break-words font-semibold">{g.name}</span>
                  <span className="shrink-0 text-xs text-gray-400">{g.people} pers.</span>
                </label>
                <GuestTableSelect
                  plan={plan}
                  section={section}
                  guest={g}
                  onMove={(id) => move([g.id], id)}
                />
              </article>
            ))}
            {selectedGuests.length > 0 && (
              <div className="space-y-3 rounded-2xl border border-violet-400/50 bg-violet-950 p-4">
                <p className="text-sm font-semibold">
                  {selectedGuests.length} fiche(s) sélectionnée(s) · {selectedPeople} personne(s)
                </p>
                <label className="block text-sm">
                  Table pour la sélection
                  <select
                    aria-label="Table pour la sélection"
                    className={input}
                    value={bulkTable}
                    onChange={(e) => setBulkTable(e.target.value)}
                  >
                    <option value="">Sans table</option>
                    {section.tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.capacity !== null
                          ? ` · ${Math.max(0, t.capacity - tableOccupancy(plan, section, t.id))} place(s) libre(s)`
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {section.tables.some(
                  (t) =>
                    t.id === bulkTable &&
                    t.capacity !== null &&
                    tableOccupancy(plan, section, t.id) +
                      selectedGuests
                        .filter((g) => assigned(g.id) !== t.id)
                        .reduce((sum, g) => sum + g.people, 0) >
                      t.capacity,
                ) && (
                  <p className="text-sm text-amber-200">
                    Ce placement dépassera la capacité de la table.
                  </p>
                )}
                <button
                  type="button"
                  className={`${button} w-full bg-violet-600`}
                  onClick={() =>
                    move(
                      selectedGuests.map((g) => g.id),
                      bulkTable,
                    )
                  }
                >
                  Appliquer le placement
                </button>
              </div>
            )}
            {!visible.length && (
              <p className="rounded-xl border border-dashed border-gray-700 p-5 text-center text-sm text-gray-300">
                {search
                  ? 'Aucun invité ne correspond à votre recherche.'
                  : !guests.length
                    ? 'Ajoutez vos invités dans l’onglet Invités pour les placer ici.'
                    : onlyUnplaced
                      ? 'Tous les invités sont placés. Retrouvez-les dans « Tous » ou dans leurs tables.'
                      : 'Aucun invité à afficher.'}
              </p>
            )}
          </section>
          <section className="space-y-3" aria-label="Mes tables">
            <h3 className="font-bold">Mes tables</h3>
            {!section.tables.length && (
              <p className="text-sm text-gray-400">
                Créez votre première table. Vous pourrez ensuite y placer vos invités en un geste.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {section.tables.map((t) => {
                const used = tableOccupancy(plan, section, t.id);
                const over = t.capacity !== null && used > t.capacity;
                return (
                  <article
                    key={t.id}
                    className={`min-w-0 rounded-2xl border bg-gray-900/60 p-4 ${over ? 'border-amber-500/50' : 'border-gray-700'}`}
                  >
                    <h4 className="flex items-center gap-2 break-words font-bold">
                      <Armchair size={18} className="shrink-0 text-violet-300" aria-hidden="true" />
                      {t.name}
                    </h4>
                    <p className={`mt-2 text-sm ${over ? 'text-amber-200' : 'text-gray-300'}`}>
                      {used}
                      {t.capacity !== null ? ` / ${t.capacity}` : ''} places
                      {over ? ' · capacité dépassée' : ''}
                    </p>
                    {t.capacity !== null && (
                      <div
                        className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-800"
                        aria-hidden="true"
                      >
                        <div
                          className={`h-full rounded-full ${over ? 'bg-amber-400' : 'bg-violet-400'}`}
                          style={{
                            width: `${Math.min(100, (used / t.capacity) * 100)}%`,
                          }}
                        />
                      </div>
                    )}
                    <details className="mt-2">
                      <summary className="min-h-12 cursor-pointer py-3 text-sm text-violet-200">
                        Voir et modifier
                      </summary>
                      {guests
                        .filter((g) => assigned(g.id) === t.id)
                        .map((g) => (
                          <div key={g.id} className="border-t border-gray-800 py-3">
                            <p className="break-words text-sm font-semibold">
                              {g.name} · {g.people} personne(s)
                            </p>
                            <GuestTableSelect
                              plan={plan}
                              section={section}
                              guest={g}
                              onMove={(id) => move([g.id], id)}
                            />
                          </div>
                        ))}
                      {!guests.some((g) => assigned(g.id) === t.id) && (
                        <p className="mb-3 text-sm text-gray-400">Aucun invité placé ici.</p>
                      )}
                      <button
                        type="button"
                        className={`${button} w-full`}
                        onClick={() => {
                          setEditing({
                            id: t.id,
                            name: t.name,
                            capacity: t.capacity?.toString() || '',
                          });
                          setError('');
                        }}
                      >
                        Renommer / capacité
                      </button>
                      <button
                        type="button"
                        className="mt-2 min-h-12 w-full text-sm text-rose-200"
                        onClick={() => {
                          if (
                            window.confirm(
                              'Supprimer cette table ? Ses invités resteront dans la liste, sans table.',
                            )
                          ) {
                            update({
                              ...section,
                              tables: section.tables.filter((item) => item.id !== t.id),
                              assignments: section.assignments.filter((a) => a.tableId !== t.id),
                            });
                            setSelected([]);
                            setBulkTable('');
                            setNotice('Table supprimée. Ses invités peuvent être replacés.');
                          }
                        }}
                      >
                        Supprimer la table
                      </button>
                    </details>
                  </article>
                );
              })}
            </div>
          </section>
          <details>
            <summary className="min-h-12 cursor-pointer py-3 text-sm text-gray-400">
              Options du placement
            </summary>
            <button
              type="button"
              className={button}
              onClick={() => update({ ...section, enabled: false })}
            >
              Désactiver le placement
            </button>
            <p className="mt-2 text-xs text-gray-400">
              Les tables et les affectations seront conservées.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
