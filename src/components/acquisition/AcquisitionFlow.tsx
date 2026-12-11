'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCheck,
  LayoutGrid,
  LoaderCircle,
  MapPin,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { StoryArt } from '@/components/brand/StoryArt';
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
import { preparationPriorities, scorePreparation } from '@/lib/acquisition/readiness';
import { acquisitionDraft, restoreAcquisitionDraft, type AcquisitionResumeStage } from '@/lib/acquisition/draft';
import { trackPixel, trackPixelCustom, trackPixelOnce } from '@/lib/analytics/pixel';

type ContactDetails = { name: string; phone: string };
type Stage = 'contact' | 'questions' | 'confirmation' | 'checklist' | 'complete';
type QuestionId = 'timing' | 'quantity' | 'organizer' | 'invitationMethod' | 'rsvpMethod' | 'outOfTownGuests' | 'biggestConcern';
type Question = {
  id: QuestionId;
  step: number;
  title: string;
  description: string;
  art: 'calendar' | 'guests' | 'wedding' | 'share' | 'customize';
};
type Option<T extends string | boolean> = { value: T; label: string; risk?: string };

const REQUEST_KEY = 'eventia-acquisition-request-key-v2';
const FLOW_STATE_KEY = 'eventia-acquisition-flow-v2';

const questions: Question[] = [
  { id: 'timing', step: 1, title: 'Dans combien de temps aura lieu votre événement ?', description: 'Le délai aide à décider quoi régler en premier.', art: 'calendar' },
  { id: 'quantity', step: 2, title: 'Combien d’invitations prévoyez-vous ?', description: 'Cette tranche sert à estimer le prix et à prévoir le suivi des réponses.', art: 'guests' },
  { id: 'organizer', step: 3, title: 'Qui coordonne les préparatifs ?', description: 'Une personne référente aide à centraliser les décisions.', art: 'wedding' },
  { id: 'invitationMethod', step: 4, title: 'Comment envoyez-vous les invitations ?', description: 'Un suivi clair permet de savoir qui a reçu son invitation.', art: 'share' },
  { id: 'rsvpMethod', step: 5, title: 'Comment suivez-vous les confirmations ?', description: 'Les réponses servent à prévoir les places, les repas et les dépenses.', art: 'customize' },
  { id: 'outOfTownGuests', step: 6, title: 'Des invités viennent-ils d’une autre ville ou de l’étranger ?', description: 'Ils peuvent avoir besoin des informations pratiques plus tôt.', art: 'guests' },
  { id: 'biggestConcern', step: 6, title: 'Quel point vous préoccupe le plus ?', description: 'Votre réponse aide à repérer la priorité la plus utile pour vous.', art: 'customize' },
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
  { value: 'under_month', label: 'Moins d’un mois', risk: 'Il reste peu de temps : concentrez-vous d’abord sur les points qui ne sont pas encore réglés.' },
  { value: 'one_to_three_months', label: '1 à 3 mois', risk: 'Fixez les décisions importantes pour pouvoir informer vos invités à temps.' },
  { value: 'three_to_six_months', label: '3 à 6 mois' },
  { value: 'over_six_months', label: 'Plus de 6 mois' },
];
const organizerOptions: readonly Option<NonNullable<AcquisitionAnswers['organizer']>>[] = [
  { value: 'self', label: 'Vous', risk: 'Choisissez une personne de confiance à qui déléguer une partie du suivi.' },
  { value: 'family', label: 'La famille', risk: 'Convenez de qui centralise les décisions pour éviter les informations dispersées.' },
  { value: 'planner', label: 'Un wedding planner' },
];
const invitationOptions: readonly Option<NonNullable<AcquisitionAnswers['invitationMethod']>>[] = [
  { value: 'paper', label: 'Papier', risk: 'Avec des invitations papier, les changements et réponses peuvent être difficiles à centraliser.' },
  { value: 'whatsapp', label: 'WhatsApp', risk: 'Les réponses peuvent se disperser dans les conversations. Une liste unique aide à les retrouver.' },
  { value: 'not_yet', label: 'Pas encore', risk: 'Sans invitations envoyées, les invités ont moins de temps pour s’organiser et répondre.' },
];
const rsvpOptions: readonly Option<NonNullable<AcquisitionAnswers['rsvpMethod']>>[] = [
  { value: 'notebook', label: 'Carnet', risk: 'Un carnet peut être difficile à partager et à actualiser quand les réponses arrivent.' },
  { value: 'calls', label: 'Appels', risk: 'Les appels demandent du temps et les réponses peuvent rester difficiles à consolider.' },
  { value: 'no_follow_up', label: 'Pas de suivi', risk: 'Commencez à noter les réponses pour savoir combien d’invités prévoir.' },
];
const outOfTownOptions: readonly Option<NonNullable<AcquisitionAnswers['outOfTownGuests']>>[] = [
  { value: true, label: 'Oui', risk: 'Communiquez-leur le lieu, l’heure et les informations d’accès à l’avance.' },
  { value: false, label: 'Non' },
];
const concernOptions: readonly Option<NonNullable<AcquisitionAnswers['biggestConcern']>>[] = [
  { value: 'guest_list', label: 'Liste d’invités', risk: 'Une liste pas à jour peut entraîner des oublis ou des doublons.' },
  { value: 'confirmations', label: 'Confirmations', risk: 'Sans visibilité sur les réponses, le nombre de présents reste incertain.' },
  { value: 'seating', label: 'Plan de table', risk: 'Préparer les tables tard peut compliquer l’accueil des invités.' },
  { value: 'budget', label: 'Budget', risk: 'Un budget peu suivi rend les dépenses restantes plus difficiles à anticiper.' },
];

function getSelectedRisk(question: QuestionId, answers: AcquisitionAnswers): string | undefined {
  switch (question) {
    case 'timing': return timingOptions.find((option) => option.value === answers.eventTiming)?.risk;
    case 'organizer': return organizerOptions.find((option) => option.value === answers.organizer)?.risk;
    case 'invitationMethod': return invitationOptions.find((option) => option.value === answers.invitationMethod)?.risk;
    case 'rsvpMethod': return rsvpOptions.find((option) => option.value === answers.rsvpMethod)?.risk;
    case 'outOfTownGuests': return outOfTownOptions.find((option) => option.value === answers.outOfTownGuests)?.risk;
    case 'biggestConcern': return concernOptions.find((option) => option.value === answers.biggestConcern)?.risk;
    case 'quantity': return undefined;
  }
}

const checklistQuestions = [
  {
    key: 'budgetStatus',
    title: 'Le budget prévisionnel est-il défini ?',
    description: 'Gardez une vision claire des dépenses à prévoir.',
    icon: Wallet,
    options: [
      { value: 'defined', label: 'Oui', tone: 'ready' },
      { value: 'in_progress', label: 'En cours', tone: 'progress' },
      { value: 'not_defined', label: 'Pas encore', tone: 'todo' },
    ],
  },
  {
    key: 'venueStatus',
    title: 'Le lieu de réception est-il réservé ?',
    description: 'Le lieu influence plusieurs décisions importantes.',
    icon: MapPin,
    options: [
      { value: 'reserved', label: 'Réservé', tone: 'ready' },
      { value: 'searching', label: 'En cours', tone: 'progress' },
      { value: 'not_selected', label: 'Pas encore', tone: 'todo' },
    ],
  },
  {
    key: 'providerStatus',
    title: 'Les prestataires principaux sont-ils réservés ?',
    description: 'Par exemple : traiteur, photo/vidéo, musique.',
    icon: UsersRound,
    options: [
      { value: 'all_reserved', label: 'Tous', tone: 'ready' },
      { value: 'some_reserved', label: 'Certains', tone: 'progress' },
      { value: 'not_reserved', label: 'Aucun', tone: 'todo' },
    ],
  },
  {
    key: 'guestListStatus',
    title: 'La liste des invités est-elle prête ?',
    description: 'Une liste à jour aide à éviter les oublis.',
    icon: ClipboardCheck,
    options: [
      { value: 'ready', label: 'Prête', tone: 'ready' },
      { value: 'in_progress', label: 'En cours', tone: 'progress' },
      { value: 'not_started', label: 'Pas encore', tone: 'todo' },
    ],
  },
  {
    key: 'seatingStatus',
    title: 'Le plan de table est-il prêt ?',
    description: 'Vous pourrez l’ajuster au fil des confirmations.',
    icon: LayoutGrid,
    options: [
      { value: 'assigned', label: 'Prêt', tone: 'ready' },
      { value: 'in_progress', label: 'En cours', tone: 'progress' },
      { value: 'not_started', label: 'Pas encore', tone: 'todo' },
    ],
  },
] as const;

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
  const [answers, setAnswers] = useState<AcquisitionAnswers>({});
  const [contact, setContact] = useState<ContactDetails>({ name: '', phone: '' });
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [awarenessMessage, setAwarenessMessage] = useState('');
  const keyRef = useRef('');
  const savingRef = useRef(false);
  const contactAgreementRef = useRef(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  const estimate = useMemo(() => calculateAcquisitionEstimate(quantityInputFromAnswers(answers)), [answers]);
  const progress = questions[questionIndex]?.step || 1;
  const priorities = preparationPriorities(answers);
  const checklistProgress = scorePreparation(answers);
  const checklistAnsweredCount = checklistQuestions.filter((question) => answers[question.key] !== undefined).length;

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
        answers,
      })));
    } catch {
      // The server record remains available if browser storage is disabled.
    }
  }, [answers, questionIndex, reference, resumeStage, stage]);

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

  const saveRequest = async (nextAnswers: AcquisitionAnswers, nextContact = contact): Promise<string | null> => {
    if (savingRef.current) return null;
    if (!contactAgreementRef.current) {
      setError('Enregistrez vos coordonnées pour demander à être recontacté(e).');
      return null;
    }
    savingRef.current = true;
    setSaving(true);
    setError('');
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
      const result = await response.json() as { error?: string; reference?: string; requestId?: string };
      if (!response.ok || !result.reference || !result.requestId) {
        setError(result.error || 'Votre demande n’a pas pu être enregistrée. Réessayez.');
        return null;
      }
      setReference(result.reference);
      return result.requestId;
    } catch {
      setError('La connexion a été interrompue. Votre demande reste sur cette page ; réessayez.');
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
    if (!alreadyHadRequest) {
      trackPixelOnce(`acquisition-lead:${requestId}`, () => trackPixel('Lead', {
        content_name: 'demande_conception',
        currency: 'USD',
      }));
    }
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
    setAnswers(nextAnswers);
    setAwarenessMessage(getSelectedRisk(currentQuestion.id, nextAnswers) || '');
    if (await saveRequest(nextAnswers)) advance(questionIndex);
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
    setAnswers(nextAnswers);
    setAwarenessMessage('');
    if (await saveRequest(nextAnswers)) advance(questionIndex);
  };

  const skipToContact = async () => {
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
    setAnswers(nextAnswers);
    setAwarenessMessage('');
    if (!await saveRequest(nextAnswers)) return;
    trackPixelCustom(`Etape${currentQuestion.step}`, { skipped: true });
    setStage('confirmation');
    setResumeStage('confirmation');
  };

  const updateChecklist = async <K extends keyof AcquisitionAnswers>(
    key: K,
    value: NonNullable<AcquisitionAnswers[K]>,
  ) => {
    if (saving || savingRef.current) return;
    const nextAnswers = { ...answers, [key]: value };
    setAnswers(nextAnswers);
    await saveRequest(nextAnswers);
  };

  const finish = () => {
    if (saving || savingRef.current || error) return;
    trackPixel('CompleteRegistration', { content_name: 'acquisition_demande' });
    setStage('complete');
    try {
      window.sessionStorage.removeItem(FLOW_STATE_KEY);
      window.sessionStorage.removeItem(REQUEST_KEY);
    } catch {
      // Completion does not depend on browser storage.
    }
  };

  const whatsappText = `Bonjour, je souhaite parler de ma demande Eventia ${reference}${estimate?.totalMaxCents != null ? ` (estimation : ${formatAcquisitionUsd(estimate.totalMaxCents)})` : ''}.`;
  const whatsappUrl = `${TEAM_WHATSAPP_URL}?text=${encodeURIComponent(whatsappText)}`;
  const currentQuestion = questions[questionIndex];
  const displayPrice = estimate?.totalMaxCents != null
    ? formatAcquisitionUsd(estimate.totalMaxCents)
    : 'À préciser avec notre équipe';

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
      <main className="h-full overflow-y-auto overscroll-contain px-5 pb-36 pt-6 sm:px-8 sm:pt-10">
        <div className="mx-auto w-full max-w-xl">
          <div className="mb-6 flex items-center justify-between border-b border-violet-900/70 pb-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-violet-300">Demande de conception</p>
              <p className="mt-1 text-xs text-gray-400">Eventia · invitations numériques</p>
            </div>
            {reference && <span className="rounded-full bg-violet-950 px-3 py-1 text-xs font-semibold text-violet-200">{reference}</span>}
          </div>

          {stage === 'contact' && (
            <form id="acquisition-contact" onSubmit={(event) => { event.preventDefault(); void submitContact(); }} aria-describedby="contact-purpose">
              <div className="mb-5 flex items-center justify-between overflow-hidden rounded-2xl border border-violet-400/15 bg-gradient-to-r from-violet-950/70 to-gray-900 px-4">
                <p className="max-w-[190px] text-sm font-semibold leading-relaxed text-violet-100">On vous accompagne, un pas à la fois.</p>
                <StoryArt name="welcome" alt="" className="h-20 w-24 object-contain" />
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-violet-300">Évaluation de votre événement</p>
              <h1 className="mt-2 text-3xl font-extrabold leading-tight">Voyons ce qui est prêt et ce qu’il reste à organiser.</h1>
              <p className="mt-3 text-sm leading-relaxed text-gray-300">Quelques questions pour repérer vos priorités et estimer vos invitations numériques. Votre demande est enregistrée dès cette étape.</p>
              {reference && <p className="mt-3 text-sm text-violet-200">Votre évaluation a été retrouvée. Ressaisissez vos coordonnées pour la reprendre.</p>}
              <label className="mt-7 block text-sm font-semibold">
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
              <label className="mt-5 block text-sm font-semibold">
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
              <p id="contact-purpose" className="mt-5 text-xs leading-relaxed text-gray-300">En continuant, vous demandez à Eventia de vous recontacter sur WhatsApp au sujet de ce projet.</p>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <p className="mt-5 text-xs leading-relaxed text-gray-500">La mesure Meta évalue les campagnes ; vos coordonnées et réponses ne sont pas envoyées dans ses événements.</p>
            </form>
          )}

          {stage === 'questions' && (
            <section>
              <button type="button" onClick={() => setQuestionIndex(Math.max(0, questionIndex - 1))} disabled={questionIndex === 0 || saving} className="mb-5 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-violet-300 disabled:invisible">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Retour
              </button>
              <div className="mb-7">
                <div className="mb-2 flex justify-between text-xs text-gray-400">
                  <span>Évaluons votre organisation</span>
                  <span>Étape {progress} sur 6</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-gray-800" role="progressbar" aria-valuenow={progress} aria-valuemin={1} aria-valuemax={6}>
                  <div className="h-full rounded-full bg-violet-500 transition-[width]" style={{ width: `${progress / 6 * 100}%` }} />
                </div>
              </div>
              <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{currentQuestion.title}</h1>
              <p className="mt-2 text-sm leading-relaxed text-gray-400">{currentQuestion.description}</p>
              <div className="mt-4 flex min-h-20 items-center justify-between overflow-hidden rounded-2xl border border-violet-400/15 bg-gradient-to-r from-violet-950/60 to-gray-900/80 pl-4">
                <p className="text-xs font-semibold text-violet-100/80">On avance à votre rythme.</p>
                <StoryArt name={currentQuestion.art} alt="" className="h-20 w-24 shrink-0 object-contain" />
              </div>
              {awarenessMessage && <AdvisorMessage>{awarenessMessage}</AdvisorMessage>}
              <div className="mt-6">{renderQuestion()}</div>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              {saving && <p className="mt-4 flex items-center gap-2 text-xs text-violet-200"><LoaderCircle className="h-4 w-4 animate-spin" /> Enregistrement de votre réponse…</p>}
            </section>
          )}

          {stage === 'confirmation' && (
            <section className="pt-4">
              <div className="mb-5 flex items-center justify-between overflow-hidden rounded-2xl border border-violet-400/15 bg-gradient-to-r from-violet-950/70 to-gray-900 px-4">
                <p className="max-w-[190px] text-sm font-semibold leading-relaxed text-violet-100">Votre projet prend forme. Gardez cette référence à portée de main.</p>
                <StoryArt name="envelope" alt="" className="h-20 w-24 object-contain" />
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-violet-500/15 text-violet-300"><Check className="h-6 w-6" /></div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-violet-300">Demande enregistrée</p>
              <h1 className="mt-2 text-3xl font-extrabold">Votre référence : {reference}</h1>
              {awarenessMessage && <AdvisorMessage>{awarenessMessage}</AdvisorMessage>}
              <div className="mt-6 rounded-2xl border border-violet-800 bg-violet-950/60 p-5">
                <p className="text-sm text-violet-200">Estimation indicative</p>
                <p className="mt-2 text-3xl font-extrabold text-white">{displayPrice}</p>
                <p className="mt-2 text-xs leading-relaxed text-violet-200">Calculée à {PRICE_PER_GUEST_USD.toFixed(2)} $ par invitation, sur la valeur haute de la tranche sélectionnée.</p>
                {answers.quantityBand === 'over_300' && <p className="mt-2 text-xs text-violet-200">Pour « Plus de 300 », l’estimation est calculée sur une base de 350 invitations.</p>}
              </div>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="mx-auto mt-5 flex min-h-10 w-fit items-center justify-center gap-2 rounded-full border border-[#25D366]/40 bg-[#25D366]/10 px-4 py-2 text-center text-xs font-bold text-[#8df0ad] transition hover:bg-[#25D366]/20">
                <WhatsAppGlyph className="h-4 w-4" /> Une question ? WhatsApp
              </a>
              <p className="mt-3 text-center text-xs text-gray-400">Le message inclut votre référence {reference}.</p>
              {error && <ErrorMessage>{error}</ErrorMessage>}
            </section>
          )}

          {stage === 'checklist' && (
            <section>
              <div className="relative overflow-hidden rounded-3xl border border-violet-400/20 bg-gradient-to-br from-violet-950 via-gray-900 to-indigo-950 p-5 shadow-xl shadow-violet-950/20 sm:p-6">
                <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-violet-500/10 blur-3xl" />
                <div className="relative flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-violet-300">Vos préparatifs</p>
                    <h1 className="mt-2 text-2xl font-extrabold leading-tight sm:text-3xl">Faites le point sur cinq repères clés.</h1>
                    <p className="mt-2 max-w-xs text-sm leading-relaxed text-violet-100/80">Budget, lieu, prestataires, liste d’invités et plan de table. Votre résultat résume ces cinq éléments.</p>
                  </div>
                  <StoryArt name="customize" alt="" className="h-24 w-24 shrink-0 object-contain sm:h-28 sm:w-28" />
                </div>
                <div className="relative mt-5 flex items-center gap-4">
                  <div
                    className="grid h-[76px] w-[76px] shrink-0 place-items-center rounded-full p-1 shadow-lg shadow-violet-950/50"
                    style={{ background: `conic-gradient(#c4b5fd 0 ${checklistProgress}%, rgba(196, 181, 253, 0.18) ${checklistProgress}% 100%)` }}
                    role="img"
                    aria-label={`Préparation : ${checklistProgress} pour cent`}
                  >
                    <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-gray-950">
                      <span className="text-xl font-extrabold leading-none text-white">{checklistProgress}%</span>
                      <span className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-violet-300">prêt</span>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="h-2 overflow-hidden rounded-full bg-violet-100/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-300 transition-[width]" style={{ width: `${checklistProgress}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-violet-200/80">
                      <span>{checklistAnsweredCount} sur {checklistQuestions.length} repères renseignés</span>
                      <span>En cours = ½ point</span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="mt-6 space-y-3">
                {checklistQuestions.map((question, index) => {
                  const Icon = question.icon;
                  const selectedOption = question.options.find((option) => answers[question.key] === option.value);
                  return (
                    <fieldset key={question.key} className={`rounded-2xl border bg-gray-900/75 p-4 shadow-lg shadow-black/10 transition-colors ${selectedOption ? 'border-violet-400/30' : 'border-gray-800'}`}>
                      <legend className="flex w-full items-center gap-3">
                        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${selectedOption ? 'bg-violet-500/15 text-violet-200' : 'bg-gray-800 text-gray-400'}`}>
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-violet-300/80">Repère 0{index + 1}</span>
                          <span className="mt-0.5 block text-sm font-bold leading-snug text-gray-100">{question.title}</span>
                        </span>
                        {selectedOption && <span className="rounded-full bg-violet-500/15 px-2.5 py-1 text-[10px] font-bold text-violet-200">{selectedOption.label}</span>}
                      </legend>
                      <p className="ml-14 mt-1 text-xs leading-relaxed text-gray-400">{question.description}</p>
                      <div className="mt-4 grid grid-cols-3 gap-2">
                        {question.options.map((option) => (
                          <ReadinessChoice
                            key={option.value}
                            label={option.label}
                            tone={option.tone}
                            selected={answers[question.key] === option.value}
                            onClick={() => void updateChecklist(question.key, option.value)}
                            disabled={saving}
                          />
                        ))}
                      </div>
                    </fieldset>
                  );
                })}
              </div>
              <div className="mt-6 overflow-hidden rounded-3xl border border-violet-400/20 bg-gradient-to-br from-violet-950/80 to-gray-900 p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <AdvisorAvatar size="large" />
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-300">Conseil Eventia</p>
                    <h2 className="mt-1 text-lg font-extrabold text-white">Vos 3 priorités</h2>
                    <p className="mt-1 text-xs leading-relaxed text-violet-100/70">Elles se basent sur vos réponses « Pas encore » et « Aucun ».</p>
                  </div>
                </div>
                {priorities.length ? (
                  <ol className="mt-5 space-y-2">
                    {priorities.map((priority, index) => (
                      <li key={priority} className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-3 text-sm text-violet-50">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-violet-400/15 text-xs font-extrabold text-violet-200">{index + 1}</span>
                        <span>{priority}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  checklistAnsweredCount === checklistQuestions.length ? (
                    <p className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-300/15 bg-emerald-300/[0.06] px-3 py-3 text-sm text-emerald-100">
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> Aucun point « Pas encore » ou « Aucun » à signaler pour le moment.
                    </p>
                  ) : (
                    <p className="mt-5 rounded-xl border border-violet-300/10 bg-white/[0.04] px-3 py-3 text-sm text-violet-100/80">
                      Vos réponses « Pas encore » et « Aucun » feront apparaître ici les points à prioriser.
                    </p>
                  )
                )}
              </div>
              {error && <ErrorMessage>{error}</ErrorMessage>}
            </section>
          )}

          {stage === 'complete' && (
            <section className="pt-12 text-center">
              <StoryArt name="photos" alt="" className="mx-auto mb-4 h-32 w-40 object-contain" />
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-violet-500/15 text-violet-300"><Check className="h-8 w-8" /></div>
              <h1 className="mt-5 text-3xl font-extrabold">Votre évaluation est terminée.</h1>
              <p className="mt-3 text-sm text-gray-300">Votre demande {reference} est enregistrée. Notre équipe pourra vous recontacter sur WhatsApp.</p>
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
                {saving ? <><LoaderCircle className="h-4 w-4 animate-spin" /> Enregistrement…</> : <>{reference ? 'Reprendre mon évaluation' : 'Enregistrer ma demande et continuer'} <ArrowRight className="h-4 w-4" /></>}
              </button>
            )}
            {stage === 'questions' && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => void skipQuestion()} disabled={saving} className="min-h-12 rounded-xl border border-gray-700 px-3 text-sm font-semibold text-gray-200 disabled:opacity-50">Passer</button>
                <button type="button" onClick={() => void skipToContact()} disabled={saving} className="min-h-12 rounded-xl bg-violet-700 px-3 text-sm font-bold text-white disabled:opacity-50">Passer au contact</button>
              </div>
            )}
            {stage === 'confirmation' && (
              <button type="button" onClick={() => { setStage('checklist'); setResumeStage('checklist'); }} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-violet-300/40 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3 text-base font-extrabold text-white shadow-lg shadow-violet-950/60 transition hover:brightness-110">
                Continuer vers ma checklist <ArrowRight className="h-5 w-5" />
              </button>
            )}
            {stage === 'checklist' && (
              <button type="button" onClick={finish} disabled={saving || Boolean(error)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
                Terminer mon évaluation <Check className="h-4 w-4" />
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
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

function ReadinessChoice({ label, tone, selected, onClick, disabled }: {
  label: string;
  tone: 'ready' | 'progress' | 'todo';
  selected: boolean;
  onClick: () => void;
  disabled: boolean;
}) {
  const selectedStyle = {
    ready: 'border-violet-300 bg-violet-500/20 text-violet-100',
    progress: 'border-amber-300/70 bg-amber-400/10 text-amber-100',
    todo: 'border-gray-500 bg-gray-800 text-gray-100',
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex min-h-11 items-center justify-center gap-1 rounded-xl border px-1.5 text-[10px] font-bold transition-all disabled:cursor-wait disabled:opacity-50 sm:px-2 sm:text-xs ${
        selected ? `${selectedStyle} shadow-sm` : 'border-gray-700 bg-gray-950/70 text-gray-400 hover:border-violet-500/70 hover:text-gray-100'
      }`}
    >
      {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}

function Choice({ label, selected, onClick, compact = false, disabled = false }: {
  label: string;
  selected: boolean;
  onClick: () => void;
  compact?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-semibold transition-colors disabled:opacity-50 ${
        compact ? 'min-h-10 px-2 text-xs' : ''
      } ${selected ? 'border-violet-400 bg-violet-950 text-violet-100' : 'border-gray-700 bg-gray-900 text-gray-100 hover:border-violet-600'}`}
    >
      <span>{label}</span>
      {selected && <Check className="h-4 w-4 shrink-0 text-violet-300" aria-hidden="true" />}
    </button>
  );
}

function AdvisorAvatar({ size = 'small' }: { size?: 'small' | 'large' }) {
  const dimensions = size === 'large' ? 'h-12 w-12' : 'h-10 w-10';

  return (
    <span
      role="img"
      aria-label="Conseiller Eventia"
      className={`${dimensions} shrink-0 rounded-full border-2 border-violet-300/70 bg-violet-950 shadow-md shadow-violet-950/40`}
      style={{
        backgroundImage: 'url(/storyset/welcome.png)',
        backgroundPosition: '45% 21%',
        backgroundSize: '500%',
      }}
    />
  );
}

function AdvisorMessage({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="mt-4 flex items-center gap-3">
      <AdvisorAvatar />
      <div className="relative min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-amber-300/25 bg-amber-400/10 px-4 py-3 text-sm leading-relaxed text-amber-100">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-200/75">Conseil Eventia</p>
        {children}
      </div>
    </div>
  );
}

function ErrorMessage({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-950/60 p-3 text-sm text-rose-100">{children}</p>;
}
