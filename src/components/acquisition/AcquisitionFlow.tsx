'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LoaderCircle,
} from 'lucide-react';
import { StoryArt } from '@/components/brand/StoryArt';
import AcquisitionAssessment from '@/components/acquisition/AcquisitionAssessment';
import { WhatsAppGlyph } from '@/components/landing/WhatsAppFloat';
import { TEAM_WHATSAPP_URL } from '@/constants/contact';
import { PRICE_PER_GUEST_USD } from '@/constants/pricing';
import {
  activeAcquisitionAnswers,
  quantityInputFromAnswers,
  type AcquisitionAnswers,
} from '@/lib/acquisition/schema';
import { calculateAcquisitionEstimate, formatAcquisitionUsd } from '@/lib/acquisition/pricing';
import { normalizeAcquisitionPhone } from '@/lib/acquisition/phone';
import { getAcquisitionAssessment } from '@/lib/acquisition/assessment';
import { acquisitionDraft, restoreAcquisitionDraft, type AcquisitionResumeStage } from '@/lib/acquisition/draft';
import { trackPixel, trackPixelCustom, trackSavedMetaLead } from '@/lib/analytics/pixel';

type ContactDetails = { name: string; phone: string };
type Stage = 'contact' | AcquisitionResumeStage | 'complete';
type QuestionId = 'timing' | 'quantity' | 'organizer' | 'invitationMethod' | 'rsvpMethod' | 'outOfTownGuests' | 'biggestConcern';
type Question = {
  id: QuestionId;
  step: number;
  title: string;
  art: QuestionArt;
};
type QuestionArt = 'calendar' | 'guests' | 'wedding' | 'share' | 'customize';
type Option<T extends string | boolean> = { value: T; label: string };
type ChecklistKey = 'budgetStatus' | 'venueStatus' | 'providerStatus' | 'guestListStatus' | 'seatingStatus';
type ChecklistQuestion = {
  [K in ChecklistKey]: { key: K; title: string; art: QuestionArt; options: readonly Option<NonNullable<AcquisitionAnswers[K]>>[] };
}[ChecklistKey];

const REQUEST_KEY = 'eventia-acquisition-request-key-v2';
const FLOW_STATE_KEY = 'eventia-acquisition-flow-v2';

const questions: Question[] = [
  { id: 'timing', step: 1, title: 'Votre mariage est prévu pour quand ?', art: 'calendar' },
  { id: 'quantity', step: 2, title: 'Combien d’invitations pensez-vous envoyer ?', art: 'guests' },
  { id: 'organizer', step: 3, title: 'Qui s’occupera des préparatifs ?', art: 'wedding' },
  { id: 'invitationMethod', step: 4, title: 'Comment pensez-vous envoyer vos invitations ?', art: 'share' },
  { id: 'rsvpMethod', step: 5, title: 'Comment souhaitez-vous suivre les réponses de vos invités ?', art: 'customize' },
  { id: 'outOfTownGuests', step: 6, title: 'Des invités viendront-ils de loin ?', art: 'guests' },
  { id: 'biggestConcern', step: 6, title: 'Sur quoi aimeriez-vous un coup de main en priorité ?', art: 'customize' },
];

const quantityBands = [
  { value: 'under_50', label: 'Moins de 50', max: 49 },
  { value: '50_100', label: '50 à 100', max: 100 },
  { value: '100_150', label: '100 à 150', max: 150 },
  { value: '150_200', label: '150 à 200', max: 200 },
  { value: '200_250', label: '200 à 250', max: 250 },
  { value: '250_300', label: '250 à 300', max: 300 },
  { value: 'over_300', label: 'Plus de 300', max: 350 },
] as const;

const timingOptions: readonly Option<NonNullable<AcquisitionAnswers['eventTiming']>>[] = [
  { value: 'under_month', label: 'Moins d’un mois' },
  { value: 'one_to_three_months', label: '1 à 3 mois' },
  { value: 'three_to_six_months', label: '3 à 6 mois' },
  { value: 'over_six_months', label: 'Plus de 6 mois' },
];
const organizerOptions: readonly Option<NonNullable<AcquisitionAnswers['organizer']>>[] = [
  { value: 'self', label: 'Moi-même' },
  { value: 'family', label: 'Ma famille' },
  { value: 'planner', label: 'Un wedding planner' },
];
const invitationOptions: readonly Option<NonNullable<AcquisitionAnswers['invitationMethod']>>[] = [
  { value: 'paper', label: 'Sur papier' },
  { value: 'whatsapp', label: 'Par WhatsApp' },
  { value: 'undecided', label: 'Je n’ai pas encore choisi' },
];
const rsvpOptions: readonly Option<NonNullable<AcquisitionAnswers['rsvpMethod']>>[] = [
  { value: 'notebook', label: 'Dans une liste ou un carnet' },
  { value: 'calls', label: 'Par téléphone' },
  { value: 'whatsapp', label: 'Par WhatsApp' },
  { value: 'undecided', label: 'Je n’ai pas encore choisi' },
];
const outOfTownOptions: readonly Option<NonNullable<AcquisitionAnswers['outOfTownGuests']>>[] = [
  { value: true, label: 'Oui' },
  { value: false, label: 'Non' },
];
const concernOptions: readonly Option<NonNullable<AcquisitionAnswers['biggestConcern']>>[] = [
  { value: 'guest_list', label: 'La liste d’invités' },
  { value: 'confirmations', label: 'Les réponses des invités' },
  { value: 'seating', label: 'Le plan de table' },
  { value: 'budget', label: 'Le budget' },
];

const checklistQuestions: readonly ChecklistQuestion[] = [
  {
    key: 'budgetStatus',
    title: 'Votre budget est-il fixé ?',
    art: 'customize',
    options: [
      { value: 'not_defined', label: 'Montant à définir' },
      { value: 'in_progress', label: 'Montant approximatif' },
      { value: 'defined', label: 'Montant fixé' },
    ],
  },
  {
    key: 'venueStatus',
    title: 'Où en êtes-vous pour le lieu ?',
    art: 'wedding',
    options: [
      { value: 'not_selected', label: 'Lieu à trouver' },
      { value: 'shortlisted', label: 'Lieu repéré, pas encore réservé' },
      { value: 'reserved', label: 'Lieu réservé' },
    ],
  },
  {
    key: 'providerStatus',
    title: 'Avez-vous réservé vos prestataires ?',
    art: 'calendar',
    options: [
      { value: 'not_reserved', label: 'Aucun réservé' },
      { value: 'some_reserved', label: 'Certains réservés' },
      { value: 'all_reserved', label: 'Tous réservés' },
      { value: 'not_needed', label: 'Aucun prestataire prévu' },
    ],
  },
  {
    key: 'guestListStatus',
    title: 'Où en est votre liste d’invités ?',
    art: 'guests',
    options: [
      { value: 'not_started', label: 'À commencer' },
      { value: 'in_progress', label: 'Première liste à compléter' },
      { value: 'ready', label: 'Liste validée' },
    ],
  },
  {
    key: 'seatingStatus',
    title: 'Avez-vous réparti vos invités par table ?',
    art: 'guests',
    options: [
      { value: 'not_started', label: 'À commencer' },
      { value: 'in_progress', label: 'Répartition commencée' },
      { value: 'assigned', label: 'Répartition terminée' },
      { value: 'not_needed', label: 'Pas de plan de table prévu' },
    ],
  },
];

const stepKey: Record<QuestionId, keyof AcquisitionAnswers> = {
  timing: 'eventTiming',
  quantity: 'quantityBand',
  organizer: 'organizer',
  invitationMethod: 'invitationMethod',
  rsvpMethod: 'rsvpMethod',
  outOfTownGuests: 'outOfTownGuests',
  biggestConcern: 'biggestConcern',
};

function filterPhoneInput(value: string): string {
  const filtered = value.replace(/[^\d+]/g, '');
  const digits = filtered.replace(/\+/g, '');
  return `${filtered.startsWith('+') ? '+' : ''}${digits}`.slice(0, 16);
}

export default function AcquisitionFlow() {
  const [stage, setStage] = useState<Stage>('contact');
  const [resumeStage, setResumeStage] = useState<AcquisitionResumeStage>('questions');
  const [questionIndex, setQuestionIndex] = useState(0);
  const [checklistIndex, setChecklistIndex] = useState(0);
  const [answers, setAnswers] = useState<AcquisitionAnswers>({});
  const [contact, setContact] = useState<ContactDetails>({ name: '', phone: '' });
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [planningError, setPlanningError] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  const keyRef = useRef('');
  const metaLeadEventRef = useRef('');
  const savingRef = useRef(false);
  const contactAgreementRef = useRef(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const estimate = useMemo(() => calculateAcquisitionEstimate(quantityInputFromAnswers(answers)), [answers]);
  const assessment = useMemo(() => getAcquisitionAssessment(answers), [answers]);
  const currentChecklistQuestion = checklistQuestions[checklistIndex];

  useEffect(() => {
    try {
      keyRef.current = window.sessionStorage.getItem(REQUEST_KEY) || '';
      const saved = window.sessionStorage.getItem(FLOW_STATE_KEY);
      if (saved) {
        const draft = restoreAcquisitionDraft(saved, questions.length);
        if (draft) {
          // Session recovery intentionally hydrates user state from browser storage.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setAnswers(draft.answers);
          setReference(draft.reference);
          setResumeStage(draft.stage);
          setQuestionIndex(draft.questionIndex);
          setChecklistIndex(draft.checklistIndex);
        } else {
          keyRef.current = '';
          window.sessionStorage.removeItem(FLOW_STATE_KEY);
          window.sessionStorage.removeItem(REQUEST_KEY);
        }
      }
    } catch {
      keyRef.current = '';
      try {
        window.sessionStorage.removeItem(FLOW_STATE_KEY);
        window.sessionStorage.removeItem(REQUEST_KEY);
      } catch {
        // Storage is optional; the contact form remains usable.
      }
    }
  }, []);

  useEffect(() => {
    if (!reference || stage === 'complete') return;
    try {
      window.sessionStorage.setItem(FLOW_STATE_KEY, JSON.stringify(acquisitionDraft({
        reference,
        stage: stage === 'contact' ? resumeStage : stage,
        questionIndex,
        checklistIndex,
        answers,
      })));
    } catch {
      // The server record remains available if browser storage is disabled.
    }
  }, [answers, checklistIndex, questionIndex, reference, resumeStage, stage]);

  useEffect(() => {
    const main = mainRef.current;
    if (!main || stage === 'contact') return;
    main.scrollTo({ top: 0, behavior: 'instant' });
    main.querySelector<HTMLElement>('h1[tabindex="-1"]')?.focus({ preventScroll: true });
  }, [stage, questionIndex, checklistIndex]);

  useEffect(() => {
    const updateViewport = () => {
      const viewport = window.visualViewport;
      const height = viewport?.height || window.innerHeight;
      const keyboard = Math.max(0, window.innerHeight - height - (viewport?.offsetTop || 0));
      setViewportHeight(height);
      document.documentElement.style.setProperty('--acq-keyboard-inset', `${keyboard}px`);
    };
    const centerFocusedField = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        window.setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
      }
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.visualViewport?.addEventListener('resize', updateViewport);
    window.visualViewport?.addEventListener('scroll', updateViewport);
    document.addEventListener('focusin', centerFocusedField);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.visualViewport?.removeEventListener('resize', updateViewport);
      window.visualViewport?.removeEventListener('scroll', updateViewport);
      document.removeEventListener('focusin', centerFocusedField);
      document.documentElement.style.removeProperty('--acq-keyboard-inset');
    };
  }, []);

  const ensureRequestKey = () => {
    if (keyRef.current) return keyRef.current;
    keyRef.current = crypto.randomUUID();
    try {
      window.sessionStorage.setItem(REQUEST_KEY, keyRef.current);
    } catch {
      // The key stays in memory for the active page.
    }
    return keyRef.current;
  };

  const saveRequest = async (
    nextAnswers: AcquisitionAnswers,
    nextContact = contact,
    reportError = setError,
  ): Promise<string | null> => {
    if (savingRef.current) return null;
    if (!contactAgreementRef.current) {
      reportError('Enregistrez vos coordonnées pour demander à être recontacté(e).');
      return null;
    }
    savingRef.current = true;
    setSaving(true);
    reportError('');
    try {
      const params = new URLSearchParams(window.location.search);
      const utm = {
        source: params.get('utm_source')?.slice(0, 100) || undefined,
        medium: params.get('utm_medium')?.slice(0, 100) || undefined,
        campaign: params.get('utm_campaign')?.slice(0, 120) || undefined,
        content: params.get('utm_content')?.slice(0, 120) || undefined,
        term: params.get('utm_term')?.slice(0, 120) || undefined,
      };
      const response = await fetch('/api/acquisition/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: ensureRequestKey(),
          mode: 'quick',
          answers: activeAcquisitionAnswers(nextAnswers, 'quick'),
          contact: {
            name: nextContact.name.trim(),
            phone: normalizeAcquisitionPhone(nextContact.phone) || nextContact.phone.trim(),
            consent: contactAgreementRef.current,
          },
          utm,
          website: '',
        }),
      });
      const result = await response.json() as { error?: string; reference?: string; requestId?: string; metaEventId?: string | null };
      if (!response.ok || !result.reference || !result.requestId) {
        reportError(result.error || 'Votre demande n’a pas pu être enregistrée. Réessayez.');
        return null;
      }
      setReference(result.reference);
      metaLeadEventRef.current = result.metaEventId ?? '';
      return result.requestId;
    } catch {
      reportError('La connexion a été interrompue. Votre demande reste sur cette page ; réessayez.');
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const submitContact = async () => {
    if (saving || savingRef.current) return;
    if (!contact.name.trim()) {
      setError('Indiquez votre nom.');
      return;
    }
    if (!normalizeAcquisitionPhone(contact.phone)) {
      setError('Saisissez un numéro WhatsApp valide pour la RDC.');
      return;
    }
    // The contact button explicitly requests a reply; no consent is inferred from visiting this page.
    contactAgreementRef.current = true;
    const alreadyHadRequest = Boolean(reference);
    const requestId = await saveRequest(answers);
    if (!requestId) return;
    if (!alreadyHadRequest && metaLeadEventRef.current) trackSavedMetaLead(metaLeadEventRef.current);
    setStage(resumeStage);
    setError('');
  };

  const advance = (currentIndex: number) => {
    const currentQuestion = questions[currentIndex];
    const nextIndex = currentIndex + 1;
    const nextQuestion = questions[nextIndex];
    if (!nextQuestion || nextQuestion.step !== currentQuestion.step) {
      trackPixelCustom(`Etape${currentQuestion.step}`);
    }
    if (!nextQuestion) {
      setStage('confirmation');
      setResumeStage('confirmation');
    } else {
      setQuestionIndex(nextIndex);
    }
  };

  const chooseAnswer = async <K extends keyof AcquisitionAnswers>(
    key: K,
    value: NonNullable<AcquisitionAnswers[K]>,
  ) => {
    if (saving || savingRef.current) return;
    const currentQuestion = questions[questionIndex];
    const nextAnswers: AcquisitionAnswers = {
      ...answers,
      [key]: value,
      skippedSteps: answers.skippedSteps?.filter((item) => item !== currentQuestion.id),
    };
    if (currentQuestion.id === 'quantity') {
      const band = quantityBands.find((item) => item.value === value);
      if (band) {
        nextAnswers.quantityMode = 'exact';
        nextAnswers.quantityBand = band.value;
        nextAnswers.quantity = band.max;
      }
    }
    if (await saveRequest(nextAnswers)) {
      setAnswers(nextAnswers);
      advance(questionIndex);
    }
  };

  const skipQuestion = async () => {
    if (saving || savingRef.current) return;
    const currentQuestion = questions[questionIndex];
    const key = stepKey[currentQuestion.id];
    const nextAnswers: AcquisitionAnswers = {
      ...answers,
      skippedSteps: [...new Set([...(answers.skippedSteps || []), currentQuestion.id])],
    };
    delete nextAnswers[key];
    if (currentQuestion.id === 'quantity') {
      delete nextAnswers.quantity;
      delete nextAnswers.quantityMode;
      delete nextAnswers.quantityBand;
    }
    if (await saveRequest(nextAnswers)) {
      setAnswers(nextAnswers);
      advance(questionIndex);
    }
  };

  const skipRemainingQuestions = async () => {
    if (saving || savingRef.current) return;
    const currentQuestion = questions[questionIndex];
    const nextAnswers: AcquisitionAnswers = {
      ...answers,
      skippedSteps: [...new Set([
        ...(answers.skippedSteps || []),
        ...questions.slice(questionIndex).map((question) => question.id),
      ])],
    };
    questions.slice(questionIndex).forEach((question) => {
      delete nextAnswers[stepKey[question.id]];
      if (question.id === 'quantity') {
        delete nextAnswers.quantity;
        delete nextAnswers.quantityMode;
        delete nextAnswers.quantityBand;
      }
    });
    if (!await saveRequest(nextAnswers)) return;
    setAnswers(nextAnswers);
    trackPixelCustom(`Etape${currentQuestion.step}`, { skipped: true });
    setStage('confirmation');
    setResumeStage('confirmation');
  };

  const answerChecklist = async (value?: NonNullable<AcquisitionAnswers[ChecklistKey]>) => {
    if (saving || savingRef.current) return;
    const { key } = currentChecklistQuestion;
    const active = activeAcquisitionAnswers(answers, 'quick');
    const group = key === 'budgetStatus' || key === 'venueStatus' || key === 'providerStatus'
      ? 'preparations' : 'guestPreparation';
    const skippedSteps = (active.skippedSteps ?? []).filter((step) => step !== key && step !== group);
    const nextAnswers: AcquisitionAnswers = { ...active, skippedSteps };
    if (value === undefined) {
      skippedSteps.push(key);
      delete nextAnswers[key];
    } else {
      Object.assign(nextAnswers, { [key]: value });
    }
    if (!await saveRequest(nextAnswers)) return;
    setAnswers(nextAnswers);
    if (checklistIndex + 1 < checklistQuestions.length) {
      setChecklistIndex(checklistIndex + 1);
    } else {
      setStage('assessment');
      setResumeStage('assessment');
    }
  };

  const openChecklist = () => {
    setError('');
    setStage('checklist');
    setResumeStage('checklist');
  };

  const backFromChecklist = () => {
    setError('');
    if (checklistIndex > 0) {
      setChecklistIndex(checklistIndex - 1);
    } else {
      setStage('confirmation');
      setResumeStage('confirmation');
    }
  };

  const completeEvaluation = () => {
    trackPixel('CompleteRegistration', { content_name: 'acquisition_demande' });
    setStage('complete');
    try {
      window.sessionStorage.removeItem(FLOW_STATE_KEY);
      window.sessionStorage.removeItem(REQUEST_KEY);
    } catch {
      // Completion does not depend on browser storage.
    }
  };

  const finish = () => {
    if (saving || savingRef.current || error) return;
    completeEvaluation();
  };

  const savePlanningInterest = async (): Promise<boolean> => {
    if (saving || savingRef.current || answers.planningInterest === true) return false;
    const nextAnswers: AcquisitionAnswers = {
      ...answers,
      planningInterest: true,
      skippedSteps: answers.skippedSteps?.filter((step) => step !== 'planning'),
    };
    // Commit the choice only once the same request has been updated successfully.
    // An optional offer error must not prevent finishing an already saved invitation request.
    if (!await saveRequest(nextAnswers, contact, setPlanningError)) return false;
    setAnswers(nextAnswers);
    return true;
  };

  const whatsappText = `Bonjour, je souhaite parler de ma demande Eventia ${reference}${estimate?.totalMaxCents != null ? ` (estimation : ${formatAcquisitionUsd(estimate.totalMaxCents)})` : ''}.`;
  const whatsappUrl = `${TEAM_WHATSAPP_URL}?text=${encodeURIComponent(whatsappText)}`;
  const currentQuestion = questions[questionIndex];
  const estimateText = estimate?.totalMaxCents != null ? formatAcquisitionUsd(estimate.totalMaxCents) : undefined;

  const renderQuestion = (): ReactNode => {
    if (currentQuestion.id === 'quantity') {
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {quantityBands.map((band) => (
            <Choice
              key={band.value}
              label={band.label}
              selected={answers.quantityBand === band.value}
              disabled={saving}
              onClick={() => void chooseAnswer('quantityBand', band.value)}
            />
          ))}
        </div>
      );
    }

    const choices = (() => {
      switch (currentQuestion.id) {
        case 'timing':
          return <OptionChoices options={timingOptions} selected={answers.eventTiming} onSelect={(value) => void chooseAnswer('eventTiming', value)} saving={saving} />;
        case 'organizer':
          return <OptionChoices options={organizerOptions} selected={answers.organizer} onSelect={(value) => void chooseAnswer('organizer', value)} saving={saving} />;
        case 'invitationMethod':
          return <OptionChoices options={invitationOptions} selected={answers.invitationMethod} onSelect={(value) => void chooseAnswer('invitationMethod', value)} saving={saving} />;
        case 'rsvpMethod':
          return <OptionChoices options={rsvpOptions} selected={answers.rsvpMethod} onSelect={(value) => void chooseAnswer('rsvpMethod', value)} saving={saving} />;
        case 'outOfTownGuests':
          return <OptionChoices options={outOfTownOptions} selected={answers.outOfTownGuests} onSelect={(value) => void chooseAnswer('outOfTownGuests', value)} saving={saving} />;
        case 'biggestConcern':
          return <OptionChoices options={concernOptions} selected={answers.biggestConcern} onSelect={(value) => void chooseAnswer('biggestConcern', value)} saving={saving} />;
      }
    })();

    return (
      <div className="grid gap-2 sm:grid-cols-2">
        {choices}
      </div>
    );
  };

  const heightStyle = viewportHeight ? `${viewportHeight}px` : '100dvh';

  return (
    <div
      className="relative flex flex-col overflow-hidden bg-gray-950 text-gray-100"
      style={{ height: `calc(${heightStyle} - 56px)` }}
    >
      <main ref={mainRef} className="h-full overflow-y-auto overscroll-contain px-5 pb-36 pt-6 sm:px-8 sm:pt-10">
        <div className="mx-auto w-full max-w-xl">
          {stage === 'contact' && (
            <form id="acquisition-contact" onSubmit={(event) => { event.preventDefault(); void submitContact(); }} aria-describedby="contact-purpose">
              <div className="flex items-center justify-between gap-2 overflow-hidden rounded-2xl border border-violet-400/15 bg-gradient-to-r from-violet-950/70 to-gray-900 px-4">
                <h1 className="text-sm font-bold leading-snug text-violet-100 sm:text-base">Préparons votre invitation de mariage</h1>
                <StoryArt name="welcome" alt="" className="h-16 w-20 shrink-0 object-contain" />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-gray-300">Répondez à quelques questions pour estimer le coût de vos invitations et recevoir des conseils adaptés à vos préparatifs.</p>
              {reference && <p className="mt-3 text-sm text-violet-200">Votre évaluation a été retrouvée. Ressaisissez vos coordonnées pour la reprendre.</p>}
              <label className="mt-5 block text-sm font-semibold">
                Votre nom
                <input
                  autoComplete="name"
                  required
                  value={contact.name}
                  onChange={(event) => setContact((value) => ({ ...value, name: event.target.value }))}
                  placeholder="Nom et prénom"
                  maxLength={100}
                  className="mt-2 min-h-12 w-full rounded-xl border border-gray-700 bg-gray-900 px-4 py-3 text-base font-normal text-white outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-800"
                />
              </label>
              <label className="mt-4 block text-sm font-semibold">
                Votre numéro WhatsApp
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  value={contact.phone}
                  onChange={(event) => setContact((value) => ({ ...value, phone: filterPhoneInput(event.target.value) }))}
                  placeholder="Votre numéro de téléphone"
                  maxLength={16}
                  className="mt-2 min-h-12 w-full rounded-xl border border-gray-700 bg-gray-900 px-4 py-3 text-base font-normal text-white outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-800"
                />
              </label>
              <p id="contact-purpose" className="mt-5 text-xs leading-relaxed text-gray-300">Après votre estimation, notre équipe vous contacte sur WhatsApp pour répondre à vos questions. La demande est sans engagement et aucun paiement n’est effectué ici.</p>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <p className="mt-5 text-xs leading-relaxed text-gray-500">La mesure publicitaire est facultative. Vous pourrez l’autoriser ou la refuser dans les préférences publicitaires.</p>
            </form>
          )}

          {stage === 'questions' && (
            <QuestionPanel
              label="Votre mariage"
              number={questionIndex + 1}
              total={questions.length}
              title={currentQuestion.title}
              art={currentQuestion.art}
              saving={saving}
              error={error}
              onBack={questionIndex > 0 ? () => { setError(''); setQuestionIndex(questionIndex - 1); } : undefined}
            >
              {renderQuestion()}
            </QuestionPanel>
          )}

          {stage === 'confirmation' && (
            <section>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h1 tabIndex={-1} className="text-2xl font-extrabold outline-none sm:text-3xl">Vos invitations</h1>
                  <p className="mt-2 text-sm text-gray-300">Demande enregistrée · {reference}</p>
                </div>
                <StoryArt name="envelope" alt="" className="h-16 w-20 shrink-0 object-contain" />
              </div>
              <div className="mt-5 rounded-2xl border border-violet-800 bg-violet-950/60 p-5">
                <p className="text-sm text-violet-200">Estimation indicative</p>
                <p className="mt-2 text-2xl font-extrabold text-white sm:text-3xl">{estimateText ? `Jusqu’à ${estimateText}` : 'À préciser ensemble'}</p>
                {estimateText && <p className="mt-2 text-xs leading-relaxed text-violet-200">{formatAcquisitionUsd(PRICE_PER_GUEST_USD * 100)} par invitation, sur le haut de la tranche choisie.</p>}
                {answers.quantityBand === 'over_300' && <p className="mt-2 text-xs text-violet-200">Pour « Plus de 300 », l’estimation est calculée sur une base de 350 invitations.</p>}
              </div>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full border border-[#25D366]/40 bg-[#25D366]/10 px-4 py-2 text-sm font-bold text-[#8df0ad] transition hover:bg-[#25D366]/20">
                <WhatsAppGlyph className="h-4 w-4" /> Parler de mon invitation
              </a>
              {error && <ErrorMessage>{error}</ErrorMessage>}
            </section>
          )}

          {stage === 'checklist' && (
            <QuestionPanel
              label="Vos préparatifs"
              number={checklistIndex + 1}
              total={checklistQuestions.length}
              title={currentChecklistQuestion.title}
              art={currentChecklistQuestion.art}
              saving={saving}
              error={error}
              onBack={backFromChecklist}
            >
              <div className="grid gap-2">
                {currentChecklistQuestion.options.map(({ value, label }) => (
                  <Choice
                    key={value}
                    label={label}
                    selected={answers[currentChecklistQuestion.key] === value}
                    onClick={() => void answerChecklist(value)}
                    disabled={saving}
                  />
                ))}
              </div>
            </QuestionPanel>
          )}

          {stage === 'assessment' && (
            <AcquisitionAssessment
              assessment={assessment}
              reference={reference}
              estimate={estimateText}
              saving={saving}
              planningInterest={answers.planningInterest}
              planningError={planningError}
              onPlanningInterest={savePlanningInterest}
              whatsappUrl={whatsappUrl}
            />
          )}

          {stage === 'complete' && (
            <section className="pt-12 text-center">
              <StoryArt name="photos" alt="" className="mx-auto mb-4 h-32 w-40 object-contain" />
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-violet-500/15 text-violet-300"><Check className="h-8 w-8" /></div>
              <h1 tabIndex={-1} className="mt-5 text-2xl font-extrabold outline-none sm:text-3xl">Merci ! Votre demande est enregistrée.</h1>
              <p className="mt-3 text-sm text-gray-300">Référence {reference}. On vous recontacte sur WhatsApp.</p>
              {answers.planningInterest === true && <p className="mt-3 text-sm text-violet-200">Nous avons aussi noté votre intérêt pour l’outil d’organisation.</p>}
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="mt-6 flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl bg-[#25D366] px-5 py-4 font-extrabold text-gray-950">
                <WhatsAppGlyph className="h-6 w-6" /> Écrire à Eventia sur WhatsApp
              </a>
            </section>
          )}
        </div>
      </main>

      {stage !== 'complete' && (
        <footer
          className="fixed inset-x-0 z-20 border-t border-violet-900/70 bg-gray-950/95 px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur"
          style={{ bottom: 'var(--acq-keyboard-inset, 0px)' }}
        >
          <div className="mx-auto flex w-full max-w-xl flex-col gap-2">
            {stage === 'contact' && (
              <button type="submit" form="acquisition-contact" disabled={saving} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
                {saving ? <><LoaderCircle className="h-4 w-4 animate-spin" /> Enregistrement…</> : <>{reference ? 'Reprendre ma demande' : 'Envoyer ma demande'} <ArrowRight className="h-4 w-4" /></>}
              </button>
            )}
            {stage === 'questions' && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void skipQuestion()} disabled={saving} className="min-h-12 rounded-xl border border-gray-700 px-3 text-sm font-semibold text-gray-200 disabled:opacity-50">Passer</button>
                <button type="button" onClick={() => void skipRemainingQuestions()} disabled={saving} className="min-h-12 rounded-xl bg-violet-700 px-3 text-sm font-bold text-white disabled:opacity-50">Passer le reste</button>
              </div>
            )}
            {stage === 'confirmation' && (
              <button type="button" onClick={openChecklist} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-violet-300/40 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3 text-base font-extrabold text-white shadow-lg shadow-violet-950/60 transition hover:brightness-110">
                Faire le point sur mes préparatifs <ArrowRight className="h-5 w-5" />
              </button>
            )}
            {stage === 'checklist' && (
              <button type="button" onClick={() => void answerChecklist()} disabled={saving} className="min-h-12 rounded-xl border border-gray-700 px-3 text-sm font-semibold text-gray-200 disabled:opacity-50">
                Passer
              </button>
            )}
            {stage === 'assessment' && (
              <div className="flex items-stretch gap-2">
                <button type="button" onClick={openChecklist} disabled={saving} className="inline-flex min-h-12 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-violet-200 disabled:opacity-50">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Retour
                </button>
                <button type="button" onClick={finish} disabled={saving || Boolean(error)} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-violet-400/35 px-3 text-sm font-bold text-violet-100 disabled:opacity-50">
                  Terminer ma demande <Check className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </footer>
      )}
    </div>
  );
}

function QuestionPanel({ label, number, total, title, art, saving, error, onBack, children }: {
  label: string;
  number: number;
  total: number;
  title: string;
  art: QuestionArt;
  saving: boolean;
  error: string;
  onBack?: () => void;
  children: ReactNode;
}) {
  return (
    <section>
      {onBack && (
        <button type="button" onClick={onBack} disabled={saving} className="mb-4 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-violet-200 disabled:opacity-50">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Retour
        </button>
      )}
      <div className="mb-5">
        <div className="mb-2 flex justify-between text-xs text-gray-300">
          <span>{label}</span>
          <span>{number} sur {total}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-gray-800" role="progressbar" aria-label={label} aria-valuenow={number} aria-valuemin={1} aria-valuemax={total}>
          <div className="h-full rounded-full bg-violet-500 transition-[width]" style={{ width: `${number / total * 100}%` }} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-violet-400/15 bg-gradient-to-r from-violet-950/60 to-gray-900/80 px-4 py-2">
        <h1 tabIndex={-1} className="min-w-0 text-lg font-extrabold leading-snug outline-none sm:text-2xl">{title}</h1>
        <StoryArt name={art} alt="" className="h-14 w-16 shrink-0 object-contain" />
      </div>
      <div className="mt-5">{children}</div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {saving && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-violet-200"><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Enregistrement…</p>}
    </section>
  );
}

function OptionChoices<T extends string | boolean>({ options, selected, onSelect, saving }: {
  options: readonly Option<T>[];
  selected: T | undefined;
  onSelect: (value: T) => void;
  saving: boolean;
}) {
  return (
    <>
      {options.map((option) => (
        <Choice
          key={String(option.value)}
          label={option.label}
          selected={selected === option.value}
          onClick={() => onSelect(option.value)}
          disabled={saving}
        />
      ))}
    </>
  );
}

function Choice({ label, selected, onClick, disabled = false }: {
  label: string;
  selected: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-semibold transition-colors disabled:opacity-50 ${
        selected ? 'border-violet-400 bg-violet-950 text-violet-100' : 'border-gray-700 bg-gray-900 text-gray-100 hover:border-violet-600'}`}
    >
      <span>{label}</span>
      {selected && <Check className="h-4 w-4 shrink-0 text-violet-300" aria-hidden="true" />}
    </button>
  );
}

function ErrorMessage({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-950/60 p-3 text-sm text-rose-100">{children}</p>;
}
