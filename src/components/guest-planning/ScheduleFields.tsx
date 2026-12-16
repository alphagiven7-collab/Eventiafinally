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
    root?.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true });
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
          <h1 tabIndex={-1} className="text-2xl font-extrabold outline-none">
            Quelles cérémonies préparez-vous ?
          </h1>
          <p className="text-sm text-gray-300">
            Plusieurs choix possibles. Vous pouvez aussi passer cette étape.
          </p>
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
          <p className="text-sm font-semibold text-violet-200">{ceremonyLabels[item.ceremony]}</p>
          <h2 tabIndex={-1} className="text-2xl font-bold outline-none">
            Quelle date avez-vous prévue ?
          </h2>
          <label className="block text-sm text-gray-300">
            <span className="sr-only">Date du {ceremonyLabels[item.ceremony].toLowerCase()}</span>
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
            className="min-h-12 w-full rounded-xl border border-violet-400/40 bg-violet-950/40 px-4 py-3 text-sm font-semibold text-violet-100 hover:bg-violet-900/50"
            onClick={() => {
              const schedule = value.map((entry) =>
                entry.ceremony === item.ceremony ? { ...entry, date: null } : entry,
              );
              onChange(schedule);
              next(schedule);
            }}
          >
            Je n’ai pas encore fixé la date
          </button>
        </>
      )}
    </fieldset>
  );
}
