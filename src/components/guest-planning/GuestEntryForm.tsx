'use client';

import { useEffect, useId, useRef } from 'react';
import {
  guestKind,
  guestKindLabels,
  ceremonyLabels,
  type GuestPlan,
  type PlanningGuest,
} from '@/lib/guest-planning/model';

const inputClass =
  'mt-2 min-h-12 w-full min-w-0 rounded-xl border border-gray-700 bg-gray-900 px-3 text-base text-white';
const buttonClass =
  'inline-flex min-h-12 items-center justify-center rounded-xl border border-violet-400/40 px-4 py-2 text-sm font-semibold text-violet-100 disabled:opacity-50';

export default function GuestEntryForm({
  guest,
  setGuest,
  plan,
  onSubmit,
  onCancel,
}: {
  guest: PlanningGuest;
  setGuest: (guest: PlanningGuest) => void;
  plan: GuestPlan;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    formRef.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }, []);
  const groupListId = useId();
  const kind = guestKind(guest);
  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="space-y-4 rounded-2xl border border-violet-500/50 p-4"
      aria-label="Fiche invité"
    >
      <h2 tabIndex={-1} className="text-lg font-bold outline-none">
        Qui souhaitez-vous ajouter ?
      </h2>
      <fieldset className="grid grid-cols-3 gap-2">
        <legend className="sr-only">Type d’invités</legend>
        {(Object.keys(guestKindLabels) as (keyof typeof guestKindLabels)[]).map((value) => (
          <label
            key={value}
            className={`flex min-h-16 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border px-2 py-3 text-center text-sm ${kind === value ? 'border-violet-400 bg-violet-950' : 'border-gray-700'}`}
          >
            <input
              type="radio"
              name="guest-kind"
              checked={kind === value}
              onChange={() =>
                setGuest({
                  ...guest,
                  kind: value,
                  people: value === 'person' ? 1 : value === 'couple' ? 2 : Math.max(2, guest.people),
                })
              }
            />
            {guestKindLabels[value]}
          </label>
        ))}
      </fieldset>
      <label className="block text-sm">
        {kind === 'person' ? 'Prénom et nom' : kind === 'couple' ? 'Prénoms du couple' : 'Nom de la famille'}
        <input
          className={inputClass}
          required
          maxLength={100}
          value={guest.name}
          onChange={(event) => setGuest({ ...guest, name: event.target.value })}
        />
      </label>
      {kind === 'family' && (
        <label className="block text-sm">
          Nombre de personnes
          <input
            className={inputClass}
            type="number"
            min={1}
            max={100}
            required
            value={guest.people}
            onChange={(event) => setGuest({ ...guest, people: Number(event.target.value) })}
          />
        </label>
      )}
      <label className="block text-sm">
        Famille ou groupe (facultatif)
        <input
          className={inputClass}
          maxLength={60}
          list={groupListId}
          placeholder="Famille de la mariée, amis…"
          value={guest.group}
          onChange={(event) => setGuest({ ...guest, group: event.target.value })}
        />
      </label>
      <datalist id={groupListId}>
        {[
          ...new Set([
            'Famille de la mariée',
            'Famille du marié',
            'Amis',
            'Collègues',
            ...plan.guests.map((item) => item.group).filter(Boolean),
          ]),
        ].map((group) => (
          <option key={group} value={group} />
        ))}
      </datalist>
      <details>
        <summary className="min-h-11 cursor-pointer py-2 text-sm text-violet-200">
          Ajouter un téléphone (facultatif)
        </summary>
        <label className="block text-sm">
          Téléphone (facultatif)
          <input
            className={inputClass}
            type="tel"
            maxLength={30}
            value={guest.phone}
            onChange={(event) => setGuest({ ...guest, phone: event.target.value })}
          />
        </label>
      </details>
      <fieldset>
        <legend className="mb-2 text-sm text-gray-300">
          Convié à quelles cérémonies ? Plusieurs choix possibles.
        </legend>
        {!plan.schedule.length && (
          <p className="text-sm text-gray-400">
            Vous pourrez choisir les cérémonies depuis « Mes cérémonies » après avoir ajouté ces invités.
          </p>
        )}
        {plan.schedule.map(({ ceremony }) => (
          <label className="flex min-h-11 items-center gap-2 text-sm" key={ceremony}>
            <input
              type="checkbox"
              checked={guest.ceremonies.includes(ceremony)}
              onChange={(event) =>
                setGuest({
                  ...guest,
                  ceremonies: event.target.checked
                    ? [...guest.ceremonies, ceremony]
                    : guest.ceremonies.filter((item) => item !== ceremony),
                })
              }
            />
            {ceremonyLabels[ceremony]}
          </label>
        ))}
      </fieldset>
      <button className={`${buttonClass} bg-violet-600`} type="submit">
        Valider la fiche
      </button>{' '}
      <button className={buttonClass} type="button" onClick={() => onCancel()}>
        Annuler
      </button>
    </form>
  );
}
