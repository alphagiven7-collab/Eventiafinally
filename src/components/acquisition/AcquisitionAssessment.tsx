'use client';

import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { WhatsAppGlyph } from '@/components/landing/WhatsAppFloat';
import type { AcquisitionAnswers } from '@/lib/acquisition/schema';
import type { getAcquisitionAssessment } from '@/lib/acquisition/assessment';

export type AcquisitionAssessmentProps = {
  assessment: ReturnType<typeof getAcquisitionAssessment>;
  reference: string;
  estimate?: string;
  guestTableOrganization?: AcquisitionAnswers['guestTableOrganization'];
  whatsappUrl: string;
};

const actionClass = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-center text-sm font-semibold leading-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300';

export default function AcquisitionAssessment({
  assessment,
  reference,
  estimate,
  guestTableOrganization,
  whatsappUrl,
}: AcquisitionAssessmentProps) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="space-y-5">
      <div>
        <h1 id={headingId} tabIndex={-1} className="text-2xl font-extrabold text-white outline-none sm:text-3xl">Votre prochaine étape</h1>
        {assessment.context.length > 0 && (
          <p className="mt-1.5 text-sm text-gray-300">{assessment.context.join(' · ')}</p>
        )}
      </div>

      <div className="rounded-xl border border-violet-400/20 bg-violet-950/50 px-4 py-3.5">
        <h2 className="text-sm font-bold text-violet-100">Pour avancer</h2>
        <p className="mt-1 text-sm leading-relaxed text-white">{assessment.priority}</p>
      </div>

      <p className="rounded-xl border border-gray-800 bg-gray-900/70 px-4 py-3 text-sm leading-relaxed text-gray-200">
        Première création en moins de 3 heures après réception de toutes vos informations. Vous pourrez personnaliser et modifier votre invitation jusqu’au jour J.
      </p>

      {estimate && (
        <dl className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b border-gray-800 pb-3 text-sm">
          <dt className="text-gray-300">Estimation des invitations</dt>
          <dd className="font-bold text-white">Jusqu’à {estimate}</dd>
        </dl>
      )}

      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`${actionClass} bg-violet-600 text-white hover:bg-violet-500`}
      >
        <WhatsAppGlyph className="size-4 shrink-0" />
        {guestTableOrganization === 'yes' ? 'Demander la création de ma liste et de mes tables' : 'Échanger sur mon invitation'}
      </a>

      <details className="group border-t border-gray-800">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-sm py-2 text-sm font-semibold text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 [&::-webkit-details-marker]:hidden">
          Voir le détail de mes réponses
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <dl className="divide-y divide-gray-800 text-sm">
          {assessment.details.map(({ label, value }) => (
            <div key={label} className="grid grid-cols-2 gap-3 py-2.5">
              <dt className="text-gray-400">{label}</dt>
              <dd className="break-words text-gray-100">{value}</dd>
            </div>
          ))}
          {reference && (
            <div className="grid grid-cols-2 gap-3 py-2.5">
              <dt className="text-gray-400">Référence de votre demande</dt>
              <dd className="break-words text-gray-100">{reference}</dd>
            </div>
          )}
        </dl>
      </details>
    </section>
  );
}
