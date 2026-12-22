'use client';

import { Armchair } from 'lucide-react';
import {
  tableOccupancy,
  type CeremonySeating,
  type GuestPlan,
  type PlanningGuest,
} from '@/lib/guest-planning/model';

export default function GuestTableSelect({
  plan,
  section,
  guest,
  onMove,
  onCreate,
}: {
  plan: GuestPlan;
  section: CeremonySeating;
  guest: PlanningGuest;
  onMove: (tableId: string) => void;
  onCreate?: () => void;
}) {
  const current = section.assignments.find((a) => a.guestId === guest.id)?.tableId || '';
  const table = section.tables.find((t) => t.id === current);
  const overflow =
    table?.capacity != null && tableOccupancy(plan, section, table.id) > table.capacity;
  return (
    <div className="mt-3">
      {section.tables.length ? (
        <label
          className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 ${current ? 'border-violet-400/40 bg-violet-500/10' : 'border-dashed border-gray-600 bg-gray-950/40'}`}
        >
          <Armchair size={18} aria-hidden="true" className="shrink-0 text-violet-300" />
          <select
            aria-label={`Table de ${guest.name}`}
            value={current}
            onChange={(event) => onMove(event.target.value)}
            className="min-h-12 w-full min-w-0 bg-transparent text-sm font-semibold text-violet-100 outline-none focus-visible:ring-2 focus-visible:ring-violet-400 [color-scheme:dark]"
          >
            <option value="" className="bg-gray-900">
              Sans table · Placer cet invité
            </option>
            {section.tables.map((t) => {
              const occupied = tableOccupancy(plan, section, t.id);
              const remaining = t.capacity === null ? null : t.capacity - occupied;
              const fits = remaining === null || remaining >= (current === t.id ? 0 : guest.people);
              return (
                <option key={t.id} value={t.id} className="bg-gray-900">
                  {t.name}
                  {remaining !== null ? ` · ${Math.max(0, remaining)} place(s) libre(s)` : ''}
                  {!fits ? ' · capacité insuffisante' : ''}
                </option>
              );
            })}
          </select>
        </label>
      ) : onCreate ? (
        <button
          type="button"
          onClick={onCreate}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-violet-400/50 bg-violet-500/10 px-3 text-sm font-semibold text-violet-200"
        >
          <Armchair size={18} aria-hidden="true" /> Créer une table pour placer mes invités
        </button>
      ) : (
        <p className="text-sm text-gray-400">Créez une table pour commencer le placement.</p>
      )}
      {overflow && (
        <p role="status" className="mt-1 text-xs text-amber-200">
          Capacité dépassée : choisissez une autre table ou ajustez ses places.
        </p>
      )}
    </div>
  );
}
