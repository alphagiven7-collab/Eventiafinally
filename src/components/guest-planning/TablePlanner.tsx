'use client';

import { useState } from 'react';
import { Armchair } from 'lucide-react';
import {
  ceremonyLabels,
  planningTableKey,
  setCeremonySeating,
  tableOccupancy,
  type CeremonyKind,
  type GuestPlan,
} from '@/lib/guest-planning/model';

const input =
  'mt-2 min-h-12 w-full min-w-0 rounded-xl border border-gray-700 bg-gray-900 px-3 text-base text-white';
const button = 'min-h-11 rounded-xl border border-violet-500/40 px-3 py-2 text-sm text-violet-100';

export default function TablePlanner({
  plan,
  onChange,
}: {
  plan: GuestPlan;
  onChange: (plan: GuestPlan) => void;
}) {
  const [selected, setSelected] = useState<CeremonyKind | ''>('');
  const [editing, setEditing] = useState<{ id: string; name: string; capacity: string } | null>(null);
  const [error, setError] = useState('');
  const [selectedGuests, setSelectedGuests] = useState<string[]>([]);
  const [bulkTable, setBulkTable] = useState('');
  const ceremony = plan.schedule.find((c) => c.ceremony === selected)?.ceremony || plan.schedule[0]?.ceremony;
  if (!ceremony)
    return (
      <p className="py-5 text-sm text-gray-300">
        Choisissez au moins une cérémonie dans « Plus d’options » pour préparer des tables.
      </p>
    );
  const section = plan.seating?.find((s) => s.ceremony === ceremony) || {
    ceremony,
    enabled: false,
    tables: [],
    assignments: [],
  };
  const guests = plan.guests.filter((g) => g.ceremonies.includes(ceremony));
  const update = (next: typeof section) => onChange(setCeremonySeating(plan, next));
  const assigned = (guestId: string) => section.assignments.find((a) => a.guestId === guestId)?.tableId || '';
  const move = (guestId: string, tableId: string) =>
    update({
      ...section,
      assignments: [
        ...section.assignments.filter((a) => a.guestId !== guestId),
        ...(tableId ? [{ guestId, tableId }] : []),
      ],
    });
  const guestRow = (g: (typeof guests)[number]) => (
    <label key={g.id} className="block border-t border-gray-800 py-3 text-sm">
      <span className="font-semibold">{g.name}</span>
      <span className="ml-2 text-gray-400">{g.people} personne(s)</span>
      <select
        aria-label={`Table de ${g.name}`}
        className={input}
        value={assigned(g.id)}
        onChange={(e) => move(g.id, e.target.value)}
      >
        <option value="">Sans table</option>
        {section.tables.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="space-y-4" aria-label="Placement par cérémonie">
      <label className="block text-sm">
        Cérémonie
        <select
          className={input}
          value={ceremony}
          onChange={(e) => {
            setSelected(e.target.value as CeremonyKind);
            setEditing(null);
            setSelectedGuests([]);
            setBulkTable('');
            setError('');
          }}
        >
          {plan.schedule.map((s) => (
            <option key={s.ceremony} value={s.ceremony}>
              {ceremonyLabels[s.ceremony]}
            </option>
          ))}
        </select>
      </label>
      <button
        className={`${button} bg-violet-600`}
        onClick={() => setEditing({ id: crypto.randomUUID(), name: '', capacity: '' })}
      >
        Créer une table
      </button>
      {!section.enabled && section.tables.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-gray-400">
            Le placement est désactivé. Vos tables et leur répartition sont conservées.
          </p>
          <button className={button} onClick={() => update({ ...section, enabled: true })}>
            Réactiver le placement
          </button>
        </div>
      )}
      {!section.enabled && section.tables.length === 0 && !editing && (
        <p className="text-sm text-gray-400">
          Aucune table pour cette cérémonie. Créez-en une uniquement si vous prévoyez un placement.
        </p>
      )}
      <>
        {editing && (
          <form
            className="space-y-3 rounded-xl border border-gray-700 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              const capacity = editing.capacity ? Number(editing.capacity) : null;
              if (
                (section.tables.length >= 200 && !section.tables.some((t) => t.id === editing.id)) ||
                !editing.name.trim() ||
                (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000))
              ) {
                setError(
                  'Indiquez un nom et une capacité valide (1 à 1 000) ou vide. Limite : 200 tables par cérémonie.',
                );
                return;
              }
              if (
                section.tables.some(
                  (t) => t.id !== editing.id && planningTableKey(t.name) === planningTableKey(editing.name),
                )
              ) {
                setError('Une table porte déjà ce nom dans cette cérémonie.');
                return;
              }
              update({
                ...section,
                enabled: true,
                tables: [
                  ...section.tables.filter((t) => t.id !== editing.id),
                  { id: editing.id, name: editing.name.trim(), capacity },
                ],
              });
              setEditing(null);
              setError('');
            }}
          >
            <label className="block text-sm">
              Nom de la table
              <input
                className={input}
                maxLength={60}
                required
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
            <div className="flex gap-2">
              <button className={button} type="submit">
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
          </form>
        )}
        {error && (
          <p role="alert" className="text-sm text-rose-200">
            {error}
          </p>
        )}
        {section.enabled && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {section.tables.map((t) => {
                const used = tableOccupancy(plan, section, t.id);
                return (
                  <article
                    key={t.id}
                    className="min-w-0 rounded-2xl border border-gray-700 bg-gray-900/40 p-4"
                  >
                    <h3 className="flex items-center gap-2 break-words font-bold">
                      <Armchair size={18} aria-hidden="true" className="shrink-0 text-violet-300" />
                      {t.name}
                    </h3>
                    <p
                      className={
                        t.capacity !== null && used > t.capacity
                          ? 'mt-1 text-sm text-rose-200'
                          : 'mt-1 text-sm text-gray-300'
                      }
                    >
                      {used}
                      {t.capacity !== null ? ` / ${t.capacity}` : ''} places
                      {t.capacity !== null && used > t.capacity ? ' · capacité dépassée' : ''}
                    </p>
                    <details className="mt-2">
                      <summary className="min-h-11 cursor-pointer py-3 text-sm text-violet-200">
                        Voir et modifier
                      </summary>
                      {guests.filter((g) => assigned(g.id) === t.id).map(guestRow)}
                      <button
                        className={button}
                        onClick={() =>
                          setEditing({ id: t.id, name: t.name, capacity: t.capacity?.toString() || '' })
                        }
                      >
                        Renommer / capacité
                      </button>
                      <button
                        className={`${button} mt-2`}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Supprimer cette table ? Ses invités resteront dans la liste, sans table.',
                            )
                          )
                            update({
                              ...section,
                              tables: section.tables.filter((item) => item.id !== t.id),
                              assignments: section.assignments.filter((a) => a.tableId !== t.id),
                            });
                        }}
                      >
                        Supprimer la table
                      </button>
                    </details>
                  </article>
                );
              })}
            </div>
            <details className="rounded-xl border border-gray-700 p-4">
              <summary className="min-h-11 cursor-pointer py-2 text-sm text-violet-200">
                Placer plusieurs invités
              </summary>
              <fieldset className="mt-2">
                {guests.map((g) => (
                  <label key={g.id} className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedGuests.includes(g.id)}
                      onChange={(e) =>
                        setSelectedGuests(
                          e.target.checked
                            ? [...selectedGuests, g.id]
                            : selectedGuests.filter((id) => id !== g.id),
                        )
                      }
                    />
                    {g.name} · {g.people} personne(s)
                  </label>
                ))}
                <label className="mt-2 block text-sm">
                  Table pour la sélection
                  <select
                    className={input}
                    value={section.tables.some((t) => t.id === bulkTable) ? bulkTable : ''}
                    onChange={(e) => setBulkTable(e.target.value)}
                  >
                    <option value="">Sans table</option>
                    {section.tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className={`${button} mt-3`}
                  disabled={!selectedGuests.length}
                  onClick={() => {
                    const ids = selectedGuests.filter((id) => guests.some((g) => g.id === id));
                    const tableId = section.tables.some((t) => t.id === bulkTable) ? bulkTable : '';
                    update({
                      ...section,
                      assignments: [
                        ...section.assignments.filter((a) => !ids.includes(a.guestId)),
                        ...(tableId ? ids.map((guestId) => ({ guestId, tableId })) : []),
                      ],
                    });
                    setSelectedGuests([]);
                  }}
                >
                  Appliquer le placement
                </button>
              </fieldset>
            </details>
            <details>
              <summary className="min-h-11 cursor-pointer py-3 text-sm text-gray-400">
                Options du placement
              </summary>
              <button
                className={button}
                onClick={() => {
                  update({ ...section, enabled: false });
                  setEditing(null);
                }}
              >
                Désactiver le placement
              </button>
              <p className="mt-2 text-xs text-gray-400">Les tables et les invités placés seront conservés.</p>
            </details>
            <section className="rounded-2xl border border-dashed border-gray-700 p-4">
              <h3 className="font-bold">Sans table</h3>
              {guests.filter((g) => !assigned(g.id)).map(guestRow)}
              {!guests.some((g) => !assigned(g.id)) && (
                <p className="mt-2 text-sm text-gray-400">Tous les invités de cette cérémonie sont placés.</p>
              )}
              {!guests.length && (
                <p className="mt-2 text-sm text-gray-400">
                  Affectez des invités à cette cérémonie depuis leur fiche, dans « Plus d’options ».
                </p>
              )}
            </section>
          </>
        )}
      </>
    </section>
  );
}
