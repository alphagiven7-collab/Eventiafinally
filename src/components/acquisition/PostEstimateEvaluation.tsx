'use client';

import type { AcquisitionAnswers } from '@/lib/acquisition/schema';
import type { ReactNode } from 'react';
import ScheduleFields from '@/components/guest-planning/ScheduleFields';
import { planningGuidance } from '@/lib/guest-planning/guidance';
import { ceremonyLabels, type CeremonyKind } from '@/lib/guest-planning/model';

export default function PostEstimateEvaluation({
  stage,
  answers,
  onChange,
  saving,
  error,
  onFreeList,
  onPrepare,
  onHelp,
}: {
  stage: string;
  answers: AcquisitionAnswers;
  onChange: (answers: AcquisitionAnswers) => void;
  saving: boolean;
  error: string;
  onFreeList: () => void;
  onPrepare: () => void;
  onHelp: () => void;
}) {
  const guidance = planningGuidance(answers as Record<string, unknown>);
  const detailsClass =
    'mt-2 min-h-12 w-full min-w-0 rounded-xl border border-gray-700 bg-gray-900 px-4 py-3 text-base text-white';
  return (
    <>
      {stage === 'ceremonies' && (
        <section className="space-y-5">
          <h1 tabIndex={-1} className="text-2xl font-extrabold outline-none">
            Quelles cérémonies préparez-vous ?
          </h1>
          <ScheduleFields
            value={answers.weddingSchedule || []}
            disabled={saving}
            onChange={(weddingSchedule) =>
              onChange({
                ...answers,
                eventType: 'wedding',
                weddingSchedule,
                venues: answers.venues?.filter((venue) =>
                  weddingSchedule.some((item) => item.ceremony === venue.ceremony),
                ),
              })
            }
          />
          <p className="text-sm text-gray-300">
            Vous pourrez modifier ces dates plus tard. Pas besoin de tout savoir pour commencer votre liste.
          </p>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </section>
      )}

      {stage === 'recommendation' && (
        <section className="space-y-5">
          <p className="text-xs uppercase tracking-wider text-violet-300">Votre prochaine étape</p>
          <h1 tabIndex={-1} className="text-2xl font-extrabold outline-none">
            {guidance.title}
          </h1>
          <p className="text-sm leading-relaxed text-gray-300">{guidance.explanation}</p>
          <div className="rounded-2xl border border-violet-700 bg-violet-950/40 p-4">
            <h2 className="font-bold">Votre liste d’abord</h2>
            <p className="mt-2 text-sm text-gray-300">
              Ajoutez les personnes, couples et familles, puis répartissez-les entre les cérémonies.
              L’organisation est gratuite, sans envoi. Vous gardez la main sur la suite.
            </p>
          </div>
          <button
            className="min-h-14 w-full rounded-xl bg-violet-600 px-4 py-3 font-bold disabled:opacity-50"
            disabled={saving}
            onClick={onFreeList}
          >
            Organiser ma liste gratuitement
          </button>
          <button
            className="min-h-12 w-full rounded-xl border border-violet-400/40 px-4 py-3 text-sm font-semibold disabled:opacity-50"
            disabled={saving}
            onClick={onPrepare}
          >
            Je préfère préparer mes invitations
          </button>
          <button
            className="min-h-12 w-full rounded-xl border border-gray-700 px-4 py-3 text-sm disabled:opacity-50"
            disabled={saving}
            onClick={onHelp}
          >
            Je souhaite être accompagné sur WhatsApp
          </button>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </section>
      )}

      {stage === 'production' && (
        <section className="space-y-5">
          <h1 tabIndex={-1} className="text-2xl font-extrabold outline-none">
            Préparons votre première version
          </h1>
          <p className="text-sm text-gray-300">
            Complétez ce que vous savez. Les éléments manquants seront confirmés avec l’équipe ; aucun
            paiement n’est effectué ici.
          </p>
          <label className="block text-sm font-semibold">
            Noms à afficher sur l’invitation
            <input
              className={detailsClass}
              maxLength={160}
              value={answers.displayNames || ''}
              onChange={(event) => onChange({ ...answers, displayNames: event.target.value })}
            />
          </label>
          {(answers.weddingSchedule || []).map((item) => {
            const venue = answers.venues?.find((entry) => entry.ceremony === item.ceremony);
            const updateVenue = (key: 'time' | 'name' | 'address', value: string) =>
              onChange({
                ...answers,
                venues: [
                  ...(answers.venues || []).filter((entry) => entry.ceremony !== item.ceremony),
                  {
                    ...venue,
                    ceremony: item.ceremony,
                    ...(item.date ? { date: item.date } : {}),
                    [key]: value || undefined,
                  },
                ],
              });
            return (
              <fieldset key={item.ceremony} className="space-y-3 rounded-xl border border-gray-700 p-4">
                <legend className="px-2 font-semibold">
                  {ceremonyLabels[item.ceremony as CeremonyKind]}
                </legend>
                <p className="text-sm text-gray-300">{item.date || 'Date à confirmer'}</p>
                <label className="block text-sm">
                  Heure (facultatif)
                  <input
                    className={detailsClass}
                    type="time"
                    value={venue?.time || ''}
                    onChange={(event) => updateVenue('time', event.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  Nom du lieu (facultatif)
                  <input
                    className={detailsClass}
                    maxLength={120}
                    value={venue?.name || ''}
                    onChange={(event) => updateVenue('name', event.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  Adresse (facultatif)
                  <input
                    className={detailsClass}
                    maxLength={300}
                    value={venue?.address || ''}
                    onChange={(event) => updateVenue('address', event.target.value)}
                  />
                </label>
              </fieldset>
            );
          })}
          <details className="rounded-xl border border-gray-700 p-4">
            <summary className="cursor-pointer text-sm font-semibold">
              Texte, programme ou précisions (facultatif)
            </summary>
            <label className="mt-4 block text-sm">
              Texte souhaité
              <textarea
                className={detailsClass}
                maxLength={3000}
                value={answers.invitationText || ''}
                onChange={(event) => onChange({ ...answers, invitationText: event.target.value })}
              />
            </label>
            <label className="mt-4 block text-sm">
              Programme
              <textarea
                className={detailsClass}
                maxLength={3000}
                value={answers.program || ''}
                onChange={(event) => onChange({ ...answers, program: event.target.value })}
              />
            </label>
            <label className="mt-4 block text-sm">
              Précisions
              <textarea
                className={detailsClass}
                maxLength={2000}
                value={answers.notes || ''}
                onChange={(event) => onChange({ ...answers, notes: event.target.value })}
              />
            </label>
          </details>
          <p className="text-xs text-gray-400">
            Les photos et les choix graphiques seront convenus avec l’équipe, hors de cette évaluation.
          </p>
          {error && <ErrorMessage>{error}</ErrorMessage>}
        </section>
      )}
    </>
  );
}

function ErrorMessage({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="mt-4 rounded-xl border border-rose-400/30 bg-rose-950/60 p-3 text-sm text-rose-100"
    >
      {children}
    </p>
  );
}
