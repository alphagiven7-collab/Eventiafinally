'use client';

import { useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ClipboardList, LoaderCircle, MessageCircle } from 'lucide-react';
import { getPlanningPreview } from '@/lib/acquisition/planning';
import type { AcquisitionAnswers } from '@/lib/acquisition/schema';

export type PlanningOverviewProps = {
  answers: AcquisitionAnswers;
  reference: string;
  saving: boolean;
  error?: string;
  onInterestChange: (interested: boolean) => Promise<boolean>;
  whatsappUrl: string;
};

const statusLabels = {
  to_prepare: 'À préparer',
  in_progress: 'En cours',
  practical: 'Repère pratique',
} as const;

export default function PlanningOverview({
  answers,
  reference,
  saving,
  error,
  onInterestChange,
  whatsappUrl,
}: PlanningOverviewProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewId = useId();
  const choicePending = useRef(false);
  const { priorities, readinessCounts } = getPlanningPreview(answers);
  const allReady = readinessCounts.ready === 5;
  const allUnknown = readinessCounts.unknown === 5;

  const chooseOffer = async (interested: boolean) => {
    if (saving || choicePending.current) return;
    choicePending.current = true;
    try {
      // The parent commits planningInterest only after the request is saved.
      // Its error message stays visible if saving returns false.
      await onInterestChange(interested);
    } catch {
      // No local success state: a failed callback must never imply a saved choice.
    } finally {
      choicePending.current = false;
    }
  };

  return (
    <section aria-labelledby={`${previewId}-heading`} className="mt-6 space-y-5">
      <div className="overflow-hidden rounded-3xl border border-violet-400/20 bg-gradient-to-br from-violet-950/80 to-gray-900 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-violet-400/15 text-violet-200">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-violet-300">Conseil Eventia</p>
            <h2 id={`${previewId}-heading`} className="mt-1 text-lg font-extrabold text-white">Vos prochaines priorités</h2>
            <p className="mt-2 text-sm leading-relaxed text-violet-100/80">Des actions proposées à partir de vos réponses, pour avancer un point à la fois.</p>
          </div>
        </div>

        {priorities.length ? (
          <ol className="mt-5 space-y-3">
            {priorities.map((priority, index) => (
              <li key={priority.id} className="rounded-2xl border border-white/5 bg-white/[0.04] p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-violet-400/15 text-xs font-extrabold text-violet-200">{index + 1}</span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-violet-300">{statusLabels[priority.status]}</p>
                    <h3 className="mt-1 text-sm font-bold leading-snug text-white">{priority.title}</h3>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-gray-300">{priority.why}</p>
                <p className="mt-3 text-sm leading-relaxed text-violet-100"><span className="font-bold">Pour commencer :</span> {priority.nextAction}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-5 rounded-2xl border border-violet-300/10 bg-white/[0.04] p-4 text-sm leading-relaxed text-violet-100">
            {allReady
              ? 'Les cinq repères renseignés sont prêts. Vous pouvez poursuivre votre demande d’invitation et ajuster vos préparatifs au fil des confirmations.'
              : allUnknown
                ? 'Vous pouvez renseigner les repères ci-dessus à votre rythme pour faire ressortir des actions adaptées à votre événement.'
                : 'Les repères renseignés ne font ressortir aucune action prioritaire. Vous pouvez compléter les autres pour affiner votre bilan.'}
          </p>
        )}

        <button
          type="button"
          aria-expanded={previewOpen}
          aria-controls={previewId}
          onClick={() => setPreviewOpen((open) => !open)}
          className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-center text-sm font-bold leading-snug text-white transition hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950"
        >
          <span>{previewOpen ? 'Masquer l’aperçu du plan de préparation' : 'Voir un aperçu de mon plan de préparation'}</span>
          {previewOpen ? <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />}
        </button>
      </div>

      <div id={previewId} hidden={!previewOpen} className="space-y-5">
        <section aria-labelledby={`${previewId}-tasks`} className="rounded-3xl border border-gray-800 bg-gray-900/75 p-5 sm:p-6">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-violet-300">Votre demande {reference}</p>
          <h3 id={`${previewId}-tasks`} className="mt-2 text-lg font-extrabold text-white">Les premières actions de votre plan</h3>
          <p className="mt-2 text-sm leading-relaxed text-gray-300">Cet aperçu gratuit transforme vos réponses en suggestions concrètes à adapter à votre événement.</p>

          {priorities.length ? (
            <div className="mt-5 space-y-5">
              {priorities.map((priority) => (
                <div key={priority.id}>
                  <h4 className="text-sm font-bold text-violet-100">{priority.title}</h4>
                  <ul className="mt-3 space-y-2">
                    {priority.tasks.map((task) => (
                      <li key={task} className="flex items-start gap-2 text-sm leading-relaxed text-gray-300">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-300" aria-hidden="true" />
                        <span>{task}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-xl bg-violet-500/10 p-4 text-sm leading-relaxed text-violet-100">
              {allReady
                ? 'Vos réponses ne signalent aucun préparatif à engager sur ces cinq repères. Gardez vos informations à jour et poursuivez votre demande d’invitation.'
                : 'Ajoutez les réponses que vous souhaitez dans la checklist pour obtenir des suggestions liées à votre situation.'}
            </p>
          )}
        </section>

        <section aria-labelledby={`${previewId}-offer`} className="rounded-3xl border border-violet-400/25 bg-violet-950/50 p-5 sm:p-6">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-violet-300">Aller plus loin</p>
          <h3 id={`${previewId}-offer`} className="mt-2 text-lg font-extrabold text-white">Un outil pour suivre ces priorités vous intéresse ?</h3>
          <p className="mt-3 text-sm leading-relaxed text-violet-100/85">Nous préparons une offre pour vous aider à suivre vos tâches, vos échéances, les responsables et votre budget au même endroit.</p>
          <p className="mt-3 text-xs leading-relaxed text-gray-300">Le contenu, les conditions et le tarif restent à définir. Vous pouvez demander à en être informé(e). Votre demande d’invitation reste enregistrée.</p>

          <div className="mt-5 grid gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => void chooseOffer(true)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-center text-sm font-bold text-white transition hover:bg-violet-500 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950"
            >
              {saving && <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
              Être informé de l’offre de planification
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void chooseOffer(false)}
              className="min-h-12 w-full rounded-xl border border-violet-300/30 px-4 py-3 text-center text-sm font-semibold leading-snug text-violet-100 transition hover:bg-violet-300/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
            >
              Continuer ma demande d’invitation
            </button>
          </div>

          {error && <p role="alert" className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm leading-relaxed text-amber-100">Votre choix n’a pas pu être enregistré. {error} Votre demande d’invitation reste enregistrée ; vous pouvez terminer votre évaluation.</p>}

          <div aria-live="polite" className="mt-4 text-sm leading-relaxed">
            {answers.planningInterest === true && (
              <>
                <p className="flex items-start gap-2 text-violet-100"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>Votre intérêt est enregistré. Eventia pourra vous informer lorsque l’offre et son tarif seront précisés.</span></p>
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border border-violet-300/30 px-4 py-2 text-xs font-bold text-violet-100 hover:bg-violet-300/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"><MessageCircle className="h-4 w-4" aria-hidden="true" /> Échanger sur la planification</a>
              </>
            )}
            {answers.planningInterest === false && <p className="flex items-start gap-2 text-violet-100"><Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>Votre choix est enregistré. Vous poursuivez votre demande d’invitation.</span></p>}
          </div>
        </section>
      </div>
    </section>
  );
}
