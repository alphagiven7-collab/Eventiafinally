'use client';

import { useEffect, useRef, useState } from 'react';
import { ceremonyKinds, ceremonyLabels, type WeddingSchedule } from '@/lib/guest-planning/model';

const action =
  'min-h-12 rounded-xl border border-violet-400/40 px-4 py-3 text-sm font-semibold disabled:opacity-50';

/** Select the ceremonies first, then show one date at a time. No dates are required. */
export default function ScheduleFields({
  value,
  onChange,
  disabled = false,
  onComplete,
}: {
  value: WeddingSchedule;
  onChange: (value: WeddingSchedule) => void;
  disabled?: boolean;
  onComplete?: (schedule: WeddingSchedule) => void;
}) {
  const rootRef = useRef<HTMLFieldSetElement>(null);
  const [step, setStep] = useState(-1);
  useEffect(() => {
    const root = rootRef.current;
    root?.closest('[data-evaluation-main]')?.scrollTo({ top: 0, behavior: 'instant' });
    root?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }, [step]);
  const item = step >= 0 ? value[step] : undefined;
  const next = (schedule = value) => {
    if (step + 1 < value.length) setStep(step + 1);
    else if (onComplete) onComplete(schedule);
    else setStep(-1);
  };
  return (
    <fieldset ref={rootRef} disabled={disabled} className="min-w-0 space-y-4">
      {!item ? (
        <>
          <legend className="mb-3 text-sm text-gray-300">
            Choisissez vos cérémonies. Plusieurs choix sont possibles.
          </legend>
          {ceremonyKinds.map((kind) => (
            <label
              key={kind}
              className="flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border border-gray-700 bg-gray-900 px-4 py-3 font-semibold"
            >
              <input
                type="checkbox"
                checked={value.some((entry) => entry.ceremony === kind)}
                className="size-5 accent-violet-500"
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...value, { ceremony: kind, date: null }]
                      : value.filter((entry) => entry.ceremony !== kind),
                  )
                }
              />
              {ceremonyLabels[kind]}
            </label>
          ))}
          <p className="text-xs text-gray-400">Vous pourrez les modifier plus tard.</p>
          <button
            type="button"
            className={`${action} w-full bg-violet-600`}
            onClick={() => (value.length ? setStep(0) : onComplete?.(value))}
            disabled={!value.length && !onComplete}
          >
            {value.length ? 'Continuer vers les dates' : 'Je préciserai mes cérémonies plus tard'}
          </button>
        </>
      ) : (
        <>
          <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
            Date {step + 1} sur {value.length}
          </p>
          <h2 tabIndex={-1} className="text-xl font-bold outline-none">
            {ceremonyLabels[item.ceremony]}
          </h2>
          <label className="block text-sm text-gray-300">
            Quelle date avez-vous prévue ?
            <input
              type="date"
              value={item.date ?? ''}
              onChange={(event) =>
                onChange(
                  value.map((entry) =>
                    entry.ceremony === item.ceremony ? { ...entry, date: event.target.value || null } : entry,
                  ),
                )
              }
              className="mt-3 min-h-12 w-full min-w-0 rounded-xl border border-gray-600 bg-gray-900 px-3 text-base text-white [color-scheme:dark]"
            />
          </label>
          <p className="text-sm text-gray-400">Pas besoin d’avoir toutes les dates pour commencer.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={action} onClick={() => setStep(step - 1)}>
              Retour
            </button>
            <button type="button" className={`${action} flex-1 bg-violet-600`} onClick={() => next()}>
              Continuer
            </button>
          </div>
          <button
            type="button"
            className="min-h-11 w-full text-sm text-violet-200 underline underline-offset-4"
            onClick={() => {
              const schedule = value.map((entry) =>
                entry.ceremony === item.ceremony ? { ...entry, date: null } : entry,
              );
              onChange(schedule);
              next(schedule);
            }}
          >
            Date pas encore fixée
          </button>
        </>
      )}
    </fieldset>
  );
}
