'use client';

import { ceremonyLabels, type GuestPlan, type PlanningGuest } from '@/lib/guest-planning/model';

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
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="space-y-4 rounded-2xl border border-violet-500/50 p-4"
      aria-label="Fiche invité"
    >
      <h2 className="font-bold">Invité, couple ou famille</h2>
      <label className="block text-sm">
        Nom du foyer ou de la personne
        <input
          autoFocus
          className={inputClass}
          required
          maxLength={100}
          value={guest.name}
          onChange={(event) => setGuest({ ...guest, name: event.target.value })}
        />
      </label>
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
      <label className="block text-sm">
        Groupe (facultatif)
        <input
          className={inputClass}
          maxLength={60}
          placeholder="Famille, amis, collègues…"
          value={guest.group}
          onChange={(event) => setGuest({ ...guest, group: event.target.value })}
        />
      </label>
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
      <fieldset>
        <legend className="mb-2 text-sm text-gray-300">
          Convié à quelles cérémonies ? Plusieurs choix possibles.
        </legend>
        {!plan.schedule.length && (
          <p className="text-sm text-gray-400">
            Choisissez vos cérémonies plus haut ; vous pourrez affecter cet invité ensuite.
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
