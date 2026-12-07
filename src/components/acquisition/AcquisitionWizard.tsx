'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Headphones, LoaderCircle } from 'lucide-react';
import { StoryArt, StoryCredit } from '@/components/brand/StoryArt';
import { COLOR_HARMONIES } from '@/lib/invitation/appearance';
import {
  activeAcquisitionAnswers,
  acquisitionAnswersSchema,
  answersForLocalDraft,
  quantityInputFromAnswers,
  type AcquisitionAnswers,
} from '@/lib/acquisition/schema';
import {
  ACQUISITION_NARRATIONS,
  type AcquisitionNarration,
} from '@/lib/acquisition/narration';
import {
  calculateAcquisitionEstimate,
  formatAcquisitionUsd,
} from '@/lib/acquisition/pricing';
import { normalizeAcquisitionPhone } from '@/lib/acquisition/phone';
import { CONTACT_MESSAGE, TEAM_WHATSAPP_URL } from '@/constants/contact';
import { WhatsAppGlyph } from '@/components/landing/WhatsAppFloat';
import { trackPixel, trackPixelCustom, trackPixelOnce } from '@/lib/analytics/pixel';

type Mode = 'quick' | 'full';
type Step =
  | 'date' | 'city' | 'quantity'
  | 'venues' | 'style' | 'eventDetails' | 'guestDetails' | 'contact';

type ContactDetails = { name: string; phone: string; consent: boolean };
type UTM = { source?: string; medium?: string; campaign?: string; content?: string; term?: string };

const STORAGE_KEY = 'eventia-acquisition-draft-v1';
const STORAGE_MAX_AGE = 24 * 60 * 60 * 1000;
const CONSENT_KEY = 'eventia-marketing-consent';

const modelLabels = [
  { value: 'ecran', label: 'Moderne', hint: 'Une invitation élégante à découvrir sur téléphone.' },
  { value: 'fairepart', label: 'Classique', hint: 'Un faire-part numérique au style intemporel.' },
  { value: 'advise', label: 'Me faire conseiller', hint: 'Choisissez avec le concepteur.' },
] as const;

const questionTitles: Record<Step, string> = {
  date: 'Quand aura lieu votre mariage ?',
  city: 'Dans quelle ville aura-t-il lieu ?',
  quantity: 'Combien d’invitations prévoir ?',
  venues: 'Où se déroulera votre mariage ?',
  style: 'Quel style et quel message vous ressemblent ?',
  eventDetails: 'Quels détails de la journée souhaitez-vous ajouter ?',
  guestDetails: 'Comment souhaitez-vous gérer les réponses et invités ?',
  contact: 'Comment pouvons-nous vous recontacter ?',
};

const editorial: Record<Step, { title: string; body: string; art: 'wedding' | 'calendar' | 'guests' | 'photos' | 'share' | 'welcome' }> = {
  date: { title: 'Votre projet avance à votre rythme.', body: 'La date peut être précisée plus tard.', art: 'calendar' },
  city: { title: 'Les informations utiles à vos invités.', body: 'La ville aidera à préparer votre invitation.', art: 'calendar' },
  quantity: { title: 'Une estimation adaptée à votre réception.', body: 'Un nombre approximatif suffit pour commencer.', art: 'guests' },
  venues: { title: 'Lieux et horaires de votre mariage.', body: 'Les détails peuvent être ajoutés plus tard.', art: 'calendar' },
  style: { title: 'Un style qui vous ressemble.', body: 'Le concepteur pourra vous accompagner dans votre choix.', art: 'photos' },
  eventDetails: { title: 'Les détails qui donneront le ton.', body: 'Ajoutez seulement les éléments déjà connus.', art: 'calendar' },
  guestDetails: { title: 'Les réponses de vos invités.', body: 'La liste et les modalités peuvent être précisées plus tard.', art: 'guests' },
  contact: { title: 'La suite, à votre choix.', body: 'Envoyez votre demande pour être recontacté(e).', art: 'welcome' },
};

const narrationForStep: Partial<Record<Step | 'home', string>> = {
  home: 'welcome',
  quantity: 'quantity',
  venues: 'venues',
  style: 'personalization',
  guestDetails: 'guests',
  contact: 'contact',
};

function stepsFor(mode: Mode): Step[] {
  return [
    'date', 'city', 'quantity',
    ...(mode === 'full'
      ? [
          'venues' as const,
          'style' as const, 'eventDetails' as const, 'guestDetails' as const,
        ]
      : []),
    'contact',
  ];
}

function formatDate(value?: string): string {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fr-FR');
}

function safeUtm(): UTM {
  const params = new URLSearchParams(window.location.search);
  const read = (key: string) => {
    const value = params.get(`utm_${key}`)?.trim().slice(0, 120);
    return value || undefined;
  };
  return {
    source: read('source'),
    medium: read('medium'),
    campaign: read('campaign'),
    content: read('content'),
    term: read('term'),
  };
}

function Choice({
  selected,
  title,
  description,
  onClick,
}: {
  selected?: boolean;
  title: string;
  description?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`group flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 ${
        selected
          ? 'border-violet-500 bg-violet-50 dark:border-violet-400 dark:bg-violet-950/30'
          : 'border-gray-200 bg-white hover:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-gray-500'
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{title}</span>
        {description && <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{description}</span>}
      </span>
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
        selected ? 'border-violet-600 bg-violet-600 text-white' : 'border-gray-300 text-transparent dark:border-gray-600'
      }`} aria-hidden="true">
        {selected && <Check className="h-3 w-3" />}
      </span>
    </button>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  min,
  max,
  required = false,
}: {
  label: string;
  value: string | number | undefined;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  required?: boolean;
}) {
  return (
    <label className="mt-4 block text-sm font-semibold text-gray-800 dark:text-gray-200">
      {label}
      <input
        type={type}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        min={min}
        max={max}
        required={required}
        className="mt-2 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-base font-normal text-gray-900 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-200 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-violet-900"
      />
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
  placeholder = 'Facultatif',
  maxLength,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength: number;
}) {
  return (
    <label className="mt-4 block text-sm font-semibold text-gray-800 dark:text-gray-200">
      {label}
      <textarea
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        rows={4}
        className="mt-2 w-full resize-y rounded-xl border border-gray-300 bg-white px-4 py-3 text-base font-normal text-gray-900 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-200 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-violet-900"
      />
    </label>
  );
}

function Narration({ narration, onError }: { narration: AcquisitionNarration; onError: () => void }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioSrc = narration.src;

  useEffect(() => {
    const audio = audioRef.current;
    const pauseOthers = (event: Event) => {
      if ((event as CustomEvent<HTMLAudioElement>).detail !== audio) audio?.pause();
    };
    document.addEventListener('eventia-acquisition-audio-play', pauseOthers);
    return () => {
      document.removeEventListener('eventia-acquisition-audio-play', pauseOthers);
      audio?.pause();
    };
  }, []);

  return (
    <details className="group mt-5 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-gray-800 marker:hidden dark:text-gray-100">
        <span className="flex items-center gap-2">
          {audioSrc && <Headphones className="h-4 w-4" aria-hidden="true" />}
          {audioSrc ? 'Écouter la présentation' : 'En savoir plus'}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      {audioSrc && (
        <audio
          ref={audioRef}
          className="mt-3 w-full"
          controls
          preload="none"
          src={audioSrc}
          onPlay={(event) => document.dispatchEvent(new CustomEvent('eventia-acquisition-audio-play', { detail: event.currentTarget }))}
          onError={onError}
        />
      )}
      <p className="border-t border-gray-100 px-4 py-4 text-sm leading-relaxed text-gray-600 dark:border-gray-800 dark:text-gray-300">{narration.script}</p>
    </details>
  );
}

function WhatsAppAction() {
  return (
    <div className="fixed bottom-4 right-4 z-50 sm:bottom-6 sm:right-6">
      <a
        href={`${TEAM_WHATSAPP_URL}?text=${encodeURIComponent(CONTACT_MESSAGE)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Envoyer un message à Eventia sur WhatsApp"
        className="relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white shadow-xl shadow-emerald-600/30 transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 active:scale-95"
      >
        <WhatsAppGlyph className="h-7 w-7" />
      </a>
    </div>
  );
}

function MarketingConsent({ onChanged }: { onChanged: () => void }) {
  const [consent, setConsent] = useState<'unset' | 'granted' | 'denied'>('unset');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONSENT_KEY);
      // Read the browser preference only after hydration; the acquisition flow stays usable without storage.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setConsent(saved === 'granted' || saved === 'denied' ? saved : 'unset');
    } catch {
      setConsent('denied');
    }
  }, []);

  const choose = (value: 'granted' | 'denied') => {
    try {
      window.localStorage.setItem(CONSENT_KEY, value);
    } catch {
      if (value === 'granted') return;
    }
    setConsent(value);
    window.dispatchEvent(new Event('eventia-marketing-consent'));
    onChanged();
  };

  if (consent !== 'unset') {
    return (
      <button
        type="button"
        onClick={() => choose(consent === 'granted' ? 'denied' : 'granted')}
        className="text-xs text-gray-500 underline underline-offset-2 dark:text-gray-400"
      >
        {consent === 'granted' ? 'Mesure publicitaire activée · modifier' : 'Mesure publicitaire refusée · modifier'}
      </button>
    );
  }

  return (
    <details className="mt-5 rounded-xl border border-gray-200 bg-white text-xs leading-relaxed text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 font-medium">
        Préférences de mesure publicitaire
      </summary>
      <div className="border-t border-gray-100 p-4 dark:border-gray-800">
        <p>La mesure est facultative. Vos coordonnées et le détail du projet ne sont jamais transmis au Pixel.</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" onClick={() => choose('granted')} className="min-h-10 rounded-lg bg-violet-600 px-3 font-semibold text-white">
            Autoriser la mesure
          </button>
          <button type="button" onClick={() => choose('denied')} className="min-h-10 rounded-lg px-2 font-semibold text-gray-600 underline dark:text-gray-300">
            Refuser
          </button>
        </div>
      </div>
    </details>
  );
}

export default function AcquisitionWizard() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [step, setStep] = useState<Step>('date');
  const [answers, setAnswers] = useState<AcquisitionAnswers>({});
  const [contact, setContact] = useState<ContactDetails>({ name: '', phone: '', consent: false });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [completedReference, setCompletedReference] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [marketingConsentUpdated, setMarketingConsentUpdated] = useState(0);
  const [website, setWebsite] = useState('');
  const history = useRef<Step[]>([]);
  const attemptKey = useRef('');
  const focusHeading = useRef<HTMLHeadingElement>(null);
  const modeSteps = useMemo(() => mode ? stepsFor(mode) : [], [mode]);
  const currentIndex = modeSteps.indexOf(step);
  const estimate = calculateAcquisitionEstimate(quantityInputFromAnswers(answers));
  const availableNarration = narrationForStep[mode ? step : 'home'];
  const narration = availableNarration ? ACQUISITION_NARRATIONS[availableNarration] : undefined;

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const draft: unknown = JSON.parse(raw);
        if (
          draft
          && typeof draft === 'object'
          && 'savedAt' in draft
          && typeof draft.savedAt === 'number'
          && Date.now() - draft.savedAt < STORAGE_MAX_AGE
          && 'answers' in draft
          && 'mode' in draft
          && (draft.mode === 'quick' || draft.mode === 'full')
        ) {
          const parsed = acquisitionAnswersSchema.safeParse(draft.answers);
          if (parsed.success) {
            // Restore only the allowlisted non-sensitive fields after client hydration.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setAnswers(answersForLocalDraft(parsed.data));
            setMode(draft.mode);
            if ('step' in draft && typeof draft.step === 'string') {
              const savedStep = draft.step as Step;
              if (stepsFor(draft.mode).includes(savedStep) && savedStep !== 'contact') {
                setStep(savedStep);
              }
            }
          }
        } else {
          window.sessionStorage.removeItem(STORAGE_KEY);
        }
      }
    } catch {
      try {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage can be disabled by the browser; the in-memory flow remains available.
      }
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || completedReference) return;
    try {
      if (!mode) {
        window.sessionStorage.removeItem(STORAGE_KEY);
        return;
      }
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
        savedAt: Date.now(),
        mode,
        step,
        answers: answersForLocalDraft(answers),
      }));
    } catch {
      // Storage is optional; the current form state still survives network errors.
    }
  }, [answers, completedReference, hydrated, mode, step]);

  useEffect(() => {
    if (!mode) return;
    const frame = window.requestAnimationFrame(() => {
      focusHeading.current?.focus();
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode, step]);

  const setAnswer = useCallback(<K extends keyof AcquisitionAnswers>(key: K, value: AcquisitionAnswers[K]) => {
    setAnswers((current) => ({
      ...current,
      [key]: value,
      skippedSteps: current.skippedSteps?.filter((item) => item !== step),
    }));
    setError('');
  }, [step]);

  const begin = (selectedMode: Mode) => {
    setMode(selectedMode);
    setAnswers((current) => ({
      ...current,
      eventType: 'wedding',
      quantityMode: current.quantityMode ?? 'unknown',
    }));
    setStep('date');
    history.current = [];
    trackPixelCustom('AcquisitionRouteSelected', { route: selectedMode });
    trackPixelCustom('AcquisitionStarted');
  };

  const proceed = useCallback((target?: Step) => {
    setError('');
    if (step === 'quantity') {
      if (answers.quantityMode === 'exact' && answers.quantity === undefined) {
        setError('Indiquez le nombre d’invitations ou choisissez une autre option.');
        return;
      }
      if (answers.quantityMode === 'exact' && !estimate) {
        setError('Indiquez un nombre entier positif ne dépassant pas 10 000.');
        return;
      }
      if (answers.quantityMode === 'people' && answers.people !== undefined && !estimate) {
        setError('Vérifiez le nombre de personnes et de couples.');
        return;
      }
      if (answers.quantityMode === 'people' && answers.people === undefined) {
        setError('Indiquez le nombre de personnes ou choisissez « Je ne sais pas encore ».');
        return;
      }
      if (answers.quantityMode === 'people' && !answers.couplesUnknown && answers.couples === undefined) {
        setError('Indiquez le nombre de couples ou cochez « Je ne connais pas encore ».');
        return;
      }
      if (answers.quantityMode === 'range' && answers.quantityMin !== undefined && answers.quantityMax !== undefined && !estimate) {
        setError('Vérifiez les limites de la fourchette.');
        return;
      }
      if (answers.quantityMode === 'range' && (answers.quantityMin === undefined || answers.quantityMax === undefined)) {
        setError('Indiquez les deux limites de la fourchette ou choisissez une autre option.');
        return;
      }
      if (!answers.quantityMode) {
        setError('Indiquez le nombre d’invitations ou choisissez « Je ne sais pas encore ».');
        return;
      }
    }
    if (step === 'date' && answers.dateMode === 'exact' && !answers.eventDate) {
      setError('Choisissez une date ou indiquez qu’elle n’est pas encore fixée.');
      return;
    }
    if (step === 'date' && answers.dateMode === 'period' && !answers.eventPeriod?.trim()) {
      setError('Indiquez une période approximative ou choisissez « Pas encore fixée ».');
      return;
    }

    trackPixelCustom('AcquisitionStepCompleted', { step_id: step });
    if (target) {
      history.current = [];
      setStep(target);
      return;
    }
    if (modeSteps.length === 0 || currentIndex >= modeSteps.length - 1) return;
    if (history.current.at(-1) === 'contact') {
      history.current = [];
      setStep('contact');
      return;
    }
    history.current.push(step);
    setStep(modeSteps[currentIndex + 1]);
  }, [answers, currentIndex, estimate, modeSteps, step]);

  const back = () => {
    setError('');
    const previous = history.current.pop();
    if (previous && modeSteps.includes(previous)) {
      setStep(previous);
    } else if (currentIndex > 0) {
      setStep(modeSteps[currentIndex - 1]);
    } else {
      setMode(null);
    }
  };

  const skip = () => {
    if (step === 'contact' || modeSteps.length === 0) return;
    setAnswers((current) => ({
      ...current,
      skippedSteps: [...new Set([...(current.skippedSteps || []), step])],
    }));
    setError('');
    trackPixelCustom('AcquisitionStepCompleted', { step_id: step, skipped: true });
    if (history.current.at(-1) === 'contact') {
      history.current = [];
      setStep('contact');
      return;
    }
    const index = modeSteps.indexOf(step);
    if (index >= 0 && index < modeSteps.length - 1) {
      history.current.push(step);
      setStep(modeSteps[index + 1]);
    }
  };

  const finishEarly = () => {
    setError('');
    history.current = [step];
    setStep('contact');
  };

  const editStep = (target: Step) => {
    history.current = ['contact'];
    setStep(target);
  };

  const updateVenue = (field: 'time' | 'name' | 'address' | 'gpsUrl', value: string) => {
    const current = (answers.venues || []).find((venue) => venue.ceremony === 'principal') || { ceremony: 'principal' };
    const clean = value.trim();
    setAnswer('venues', [{ ...current, [field]: clean || undefined }]);
  };

  const submit = async () => {
    setError('');
    if (!contact.name.trim()) {
      setError('Indiquez votre nom pour que notre concepteur puisse vous recontacter.');
      return;
    }
    if (!normalizeAcquisitionPhone(contact.phone)) {
      setError('Saisissez un numéro valide, par exemple +243 845 370 370.');
      return;
    }
    if (!contact.consent) {
      setError('Votre accord est nécessaire pour être recontacté au sujet de cette demande.');
      return;
    }
    if (!attemptKey.current) attemptKey.current = crypto.randomUUID();

    const activeAnswers = activeAcquisitionAnswers(answers, mode || 'quick');
    const displayNames = mode === 'full' && answers.displayNames?.trim()
      ? answers.displayNames.trim()
      : undefined;
    const submittedAnswers = {
      ...activeAnswers,
      ...(displayNames ? { displayNames } : {}),
    };
    setLoading(true);
    try {
      const response = await fetch('/api/acquisition/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: attemptKey.current,
          mode: mode || 'quick',
          answers: submittedAnswers,
          contact: {
            name: contact.name.trim(),
            phone: contact.phone.trim(),
            consent: contact.consent,
          },
          utm: safeUtm(),
          website,
        }),
      });
      const result = await response.json() as { error?: string; reference?: string; requestId?: string };
      if (!response.ok || !result.reference || !result.requestId) {
        setError(result.error || 'Votre demande n’a pas pu être enregistrée. Réessayez sans fermer cette page.');
        return;
      }

      setCompletedReference(result.reference);
      trackPixelCustom('AcquisitionEstimateViewed', {
        quantity_known: estimate?.quantityMin !== null && estimate?.quantityMin !== undefined,
        quantity_range: Boolean(estimate && estimate.quantityMin !== estimate.quantityMax),
      });
      try {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // The confirmation is already stored by the server.
      }
      trackPixelOnce(`acquisition-lead:${result.requestId}`, () => trackPixel('Lead', {
        content_name: 'demande_conception',
        currency: 'USD',
      }));
    } catch {
      setError('La connexion a été interrompue. Vos réponses restent sur cette page ; réessayez.');
    } finally {
      setLoading(false);
    }
  };

  const changeModeToFull = () => {
    if (!mode) return;
    setMode('full');
    history.current = [];
    setStep('venues');
  };

  const renderPrice = () => {
    if (
      !estimate
      || estimate.quantityMin === null
      || estimate.quantityMax === null
      || estimate.totalMinCents === null
      || estimate.totalMaxCents === null
    ) {
      return (
        <div className="rounded-3xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-900">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Tarif de conception</p>
          <p className="mt-2 text-4xl font-extrabold tracking-tight text-violet-700 dark:text-violet-300">0,40 $</p>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">par invitation · total à préciser</p>
        </div>
      );
    }
    const quantityMin = estimate.quantityMin;
    const quantityMax = estimate.quantityMax;
    const totalMin = estimate.totalMinCents;
    const totalMax = estimate.totalMaxCents;
    const isRange = quantityMin !== quantityMax;
    const total = isRange
      ? `${formatAcquisitionUsd(totalMin)} – ${formatAcquisitionUsd(totalMax)}`
      : formatAcquisitionUsd(totalMin);
    return (
      <div className="rounded-3xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-900">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Montant calculé</p>
        <p className="mt-2 text-4xl font-extrabold tracking-tight text-violet-700 dark:text-violet-300">{total}</p>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          {isRange
            ? `${quantityMin} à ${quantityMax} invitations × 0,40 $`
            : `${quantityMin} invitation${quantityMin > 1 ? 's' : ''} × 0,40 $`}
        </p>
        {estimate.provisional && (
          <p className="mt-3 rounded-xl bg-violet-50 p-3 text-sm text-violet-900 dark:bg-violet-950/40 dark:text-violet-200">
            {isRange ? 'Fourchette indicative.' : 'Estimation provisoire avant déduction éventuelle des couples.'}
          </p>
        )}
      </div>
    );
  };

  const renderQuantity = () => {
    const countMode = answers.quantityMode;
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-300">Une invitation peut être partagée par un couple.</p>
        <Choice title="Nombre d’invitations" selected={countMode === 'exact'} onClick={() => setAnswer('quantityMode', 'exact')} />
        {countMode === 'exact' && (
          <Field label="Nombre approximatif d’invitations" type="number" min={1} max={10_000} value={answers.quantity} onChange={(value) => setAnswer('quantity', value ? Number(value) : undefined)} />
        )}

        <Choice title="Nombre de personnes" selected={countMode === 'people'} onClick={() => setAnswer('quantityMode', 'people')} />
        {countMode === 'people' && (
          <>
            <Field label="Nombre de personnes, couples compris" type="number" min={1} max={10_000} value={answers.people} onChange={(value) => setAnswer('people', value ? Number(value) : undefined)} />
            <Field label="Combien de couples partageront une invitation ?" type="number" min={0} max={answers.people ? Math.floor(answers.people / 2) : 0} value={answers.couplesUnknown ? '' : answers.couples ?? ''} onChange={(value) => {
              setAnswer('couplesUnknown', false);
              setAnswer('couples', value === '' ? undefined : Number(value));
            }} />
            <label className="flex min-h-12 items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={Boolean(answers.couplesUnknown)}
                onChange={(event) => {
                  setAnswer('couplesUnknown', event.target.checked);
                  setAnswer('couples', event.target.checked ? null : undefined);
                }}
                className="h-5 w-5 accent-violet-600"
              />
              Nombre de couples à préciser plus tard
            </label>
            <p className="text-xs text-gray-500">Par exemple, 250 personnes dont 90 couples représentent environ 160 invitations.</p>
          </>
        )}

        <Choice title="Je ne sais pas encore" selected={countMode === 'unknown' || !countMode} onClick={() => {
          setAnswer('quantityMode', 'unknown');
          setAnswer('quantity', undefined);
          setAnswer('people', undefined);
          setAnswer('couples', undefined);
          setAnswer('couplesUnknown', false);
          setAnswer('quantityMin', undefined);
          setAnswer('quantityMax', undefined);
        }} />
        <div className="mt-4 rounded-xl bg-violet-50 p-4 text-sm leading-relaxed text-violet-950 dark:bg-violet-950/40 dark:text-violet-100">
          Le nombre pourra être ajusté avec le concepteur.
        </div>
      </div>
    );
  };

  const renderVenues = () => {
    const ceremonyValues = ['principal'];
    const existing = answers.venues || [];
    const labels: Record<string, string> = {
      customary: 'Coutumier',
      civil: 'Civil',
      religious: 'Religieux',
      reception: 'Réception',
      principal: 'Lieu principal',
    };
    return (
      <div className="space-y-5">
        {ceremonyValues.map((ceremony) => {
          const venue = existing.find((item) => item.ceremony === ceremony) || { ceremony };
          return (
            <fieldset key={ceremony} className="rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
              <legend className="px-2 text-sm font-bold">{labels[ceremony] || ceremony}</legend>
              <Field label="Heure" type="time" value={venue.time} onChange={(value) => updateVenue('time', value)} />
              <Field label="Nom du lieu" value={venue.name} onChange={(value) => updateVenue('name', value)} />
              <Field label="Adresse ou repère" value={venue.address} onChange={(value) => updateVenue('address', value)} />
              <Field label="Lien GPS, si disponible" type="url" value={venue.gpsUrl} onChange={(value) => updateVenue('gpsUrl', value)} placeholder="https://" />
            </fieldset>
          );
        })}
      </div>
    );
  };

  const renderStep = (): ReactNode => {
    switch (step) {
      case 'date':
        return (
          <div className="space-y-2">
            <Choice title="Date exacte" selected={answers.dateMode === 'exact'} onClick={() => {
              setAnswer('dateMode', 'exact');
              setAnswer('eventPeriod', undefined);
            }} />
            {answers.dateMode === 'exact' && <Field label="Date du mariage" type="date" value={answers.eventDate} onChange={(value) => setAnswer('eventDate', value || undefined)} />}
            <Choice title="Période approximative" selected={answers.dateMode === 'period'} onClick={() => {
              setAnswer('dateMode', 'period');
              setAnswer('eventDate', undefined);
            }} />
            {answers.dateMode === 'period' && <Field label="Période envisagée" value={answers.eventPeriod} onChange={(value) => setAnswer('eventPeriod', value || undefined)} placeholder="Par exemple : mars 2027" />}
            <Choice title="Pas encore fixée" selected={answers.dateMode === 'unknown'} onClick={() => {
              setAnswer('dateMode', 'unknown');
              setAnswer('eventDate', undefined);
              setAnswer('eventPeriod', undefined);
            }} />
          </div>
        );
      case 'city':
        return (
          <div className="space-y-2">
            <Field label="Ville du mariage" value={answers.city} onChange={(value) => {
              setAnswer('city', value || undefined);
              setAnswer('cityUnknown', false);
            }} />
            <Choice title="Je ne connais pas encore la ville" selected={answers.cityUnknown} onClick={() => {
              setAnswer('city', undefined);
              setAnswer('cityUnknown', true);
            }} />
          </div>
        );
      case 'quantity':
        return renderQuantity();
      case 'venues':
        return renderVenues();
      case 'style':
        return (
          <div className="space-y-2">
            {modelLabels.map(({ value, label, hint }) => (
              <Choice key={value} title={label} description={hint} selected={answers.model === value} onClick={() => setAnswer('model', value)} />
            ))}
            <p className="mt-5 text-sm font-semibold">Palette de couleurs, facultative</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {COLOR_HARMONIES.slice(0, 3).map((palette) => (
                <button
                  type="button"
                  key={palette.name}
                  aria-pressed={answers.colors === palette.name}
                  onClick={() => setAnswer('colors', palette.name)}
                  className={`flex min-h-12 items-center gap-3 rounded-xl border bg-white px-3 text-left text-sm dark:bg-gray-900 ${
                    answers.colors === palette.name ? 'border-violet-500' : 'border-gray-200 dark:border-gray-700'
                  }`}
                >
                  <span className="flex -space-x-1" aria-hidden="true">
                    <span className="h-5 w-5 rounded-full border border-white" style={{ backgroundColor: palette.ink }} />
                    <span className="h-5 w-5 rounded-full border border-white" style={{ backgroundColor: palette.light }} />
                  </span>
                  {palette.name}
                </button>
              ))}
            </div>
            <Field label="Ou mes couleurs, avec mes mots" value={answers.colors && !COLOR_HARMONIES.slice(0, 3).some((palette) => palette.name === answers.colors) ? answers.colors : ''} onChange={(value) => setAnswer('colors', value || undefined)} placeholder="Par exemple : mauve et crème" />
            <details className="mt-4 rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-sm font-medium">
                Ajouter les prénoms et un message (facultatif)
              </summary>
              <div className="border-t border-gray-100 px-4 pb-4 dark:border-gray-800">
                <Field
                  label="Prénoms à afficher sur l’invitation"
                  value={answers.displayNames}
                  onChange={(value) => setAnswer('displayNames', value || undefined)}
                  placeholder="Prénoms des mariés"
                />
                <TextArea label="Votre texte, si vous l’avez déjà" value={answers.invitationText} onChange={(value) => setAnswer('invitationText', value || undefined)} maxLength={3000} />
                <p className="mt-2 text-xs text-gray-500">Vous pouvez aussi confier sa rédaction au concepteur.</p>
              </div>
            </details>
            <p className="mt-3 text-xs leading-relaxed text-gray-500 dark:text-gray-400">Les photos pourront être transmises au concepteur après l’envoi de la demande.</p>
          </div>
        );
      case 'eventDetails':
        return (
          <div className="space-y-3">
            <p className="text-sm text-gray-600 dark:text-gray-300">Remplissez uniquement les rubriques déjà décidées ; vous pourrez les compléter plus tard.</p>
            <details className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-3 text-sm font-medium">Programme</summary>
              <div className="border-t border-gray-100 px-4 pb-4 dark:border-gray-800">
                <TextArea label="Horaires et activités" value={answers.program} onChange={(value) => setAnswer('program', value || undefined)} maxLength={3000} />
              </div>
            </details>
            <details className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-3 text-sm font-medium">Tenue et boissons</summary>
              <div className="border-t border-gray-100 px-4 pb-4 dark:border-gray-800">
                <Field label="Tenue, dress code ou couleurs" value={answers.dressCode} onChange={(value) => setAnswer('dressCode', value || undefined)} placeholder="Facultatif" />
                <TextArea label="Boissons prévues" value={answers.drinks} onChange={(value) => setAnswer('drinks', value || undefined)} maxLength={1000} />
              </div>
            </details>
            <details className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-3 text-sm font-medium">Musique</summary>
              <div className="border-t border-gray-100 px-4 pb-4 dark:border-gray-800">
                <Field label="Titre, artiste ou préférence musicale" value={answers.music} onChange={(value) => setAnswer('music', value || undefined)} placeholder="Facultatif" />
              </div>
            </details>
          </div>
        );
      case 'guestDetails':
        return (
          <div className="space-y-3">
            <Field label="Date limite de confirmation" type="date" value={answers.rsvpDeadline} onChange={(value) => setAnswer('rsvpDeadline', value || undefined)} />
            <details className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-3 text-sm font-medium">Liste des invités et tables (facultatif)</summary>
              <div className="border-t border-gray-100 p-4 dark:border-gray-800">
                <div className="space-y-2">
                  {[
                    ['ready', 'Ma liste est prête'],
                    ['later', 'À transmettre plus tard'],
                    ['not_needed', 'Non nécessaire'],
                  ].map(([value, label]) => (
                    <Choice key={value} title={label} selected={answers.guestListPlan === value} onClick={() => setAnswer('guestListPlan', value as NonNullable<AcquisitionAnswers['guestListPlan']>)} />
                  ))}
                </div>
                <p className="mt-3 text-xs leading-relaxed text-gray-500">La liste et le plan de tables pourront être transmis au concepteur de manière privée après votre demande.</p>
                <TextArea label="Précisions" value={answers.guestNotes} onChange={(value) => setAnswer('guestNotes', value || undefined)} maxLength={1000} />
              </div>
            </details>
            <details className="rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-3 text-sm font-medium">Autres précisions (facultatif)</summary>
              <div className="border-t border-gray-100 px-4 pb-4 dark:border-gray-800">
                <TextArea label="Informations complémentaires" value={answers.notes} onChange={(value) => setAnswer('notes', value || undefined)} maxLength={2000} />
              </div>
            </details>
          </div>
        );
      case 'contact':
        return (
          <>
            {renderSummary()}
            <Field label="Votre nom" value={contact.name} onChange={(value) => setContact((current) => ({ ...current, name: value }))} placeholder="Nom et prénom" required />
            <Field label="Votre numéro WhatsApp" type="tel" value={contact.phone} onChange={(value) => setContact((current) => ({ ...current, phone: value }))} placeholder="+243 845 370 370" required />
            {normalizeAcquisitionPhone(contact.phone) && (
              <p className="mt-1 text-xs text-gray-500">Numéro normalisé : {normalizeAcquisitionPhone(contact.phone)}</p>
            )}
            <details className="mt-5 rounded-xl border border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/60">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 py-3 text-sm font-semibold text-gray-800 dark:text-gray-200">
                Choisir un moment pour être recontacté(e) (facultatif)
              </summary>
              <div className="border-t border-gray-200 px-4 pb-4 dark:border-gray-700">
                <p className="pt-3 text-xs leading-relaxed text-gray-500 dark:text-gray-400">Indiquez le jour et l’heure qui vous conviennent.</p>
                <Field
                  label="Jour souhaité"
                  type="date"
                  value={answers.preferredContactDate}
                  onChange={(value) => setAnswer('preferredContactDate', value || undefined)}
                />
                <Field
                  label="Heure souhaitée"
                  type="time"
                  value={answers.preferredContactTime}
                  onChange={(value) => setAnswer('preferredContactTime', value || undefined)}
                />
              </div>
            </details>
            <label className="mt-5 flex min-h-12 items-start gap-3 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
              <input
                type="checkbox"
                checked={contact.consent}
                onChange={(event) => setContact((current) => ({ ...current, consent: event.target.checked }))}
                className="mt-1 h-5 w-5 shrink-0 accent-violet-600"
              />
              J’accepte qu’Eventia me contacte au sujet de cette demande.
            </label>
            <label className="hidden" aria-hidden="true">
              Ne pas remplir
              <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
            </label>
            {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{error}</p>}
            <button type="button" disabled={loading} onClick={() => void submit()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-violet-700 disabled:cursor-wait disabled:opacity-70">
              {loading ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Envoi en cours…</> : 'Envoyer ma demande'}
            </button>
            {mode === 'quick' && (
              <button type="button" onClick={changeModeToFull} className="mt-3 min-h-11 w-full text-sm font-semibold text-violet-700 underline underline-offset-4 dark:text-violet-300">
                Ajouter les détails de conception
              </button>
            )}
          </>
        );
    }
  };

  function summaryValue(target: Step): string {
    switch (target) {
      case 'date': return answers.dateMode === 'exact' ? formatDate(answers.eventDate) || 'À préciser' : answers.dateMode === 'period' ? answers.eventPeriod || 'À préciser' : answers.dateMode === 'unknown' ? 'Pas encore fixée' : 'À préciser';
      case 'city': return answers.city || (answers.cityUnknown ? 'Ville non précisée' : 'À renseigner');
      case 'quantity': {
        if (!estimate || estimate.quantityMin === null || estimate.quantityMax === null) {
          if (answers.skippedSteps?.includes('quantity')) return 'Non renseignée';
          return answers.quantityMode === 'unknown' ? 'Quantité à définir' : 'À préciser';
        }
        return estimate.quantityMin === estimate.quantityMax
          ? `${estimate.quantityMin} invitation${estimate.quantityMin > 1 ? 's' : ''}${estimate.provisional ? ' · provisoire' : ''}`
          : `${estimate.quantityMin} à ${estimate.quantityMax} invitations`;
      }
      case 'venues': return answers.venues?.map((venue) => venue.name || venue.address || venue.time).filter(Boolean).join(' · ') || 'À préciser';
      case 'style': return [
        modelLabels.find((item) => item.value === answers.model)?.label,
        answers.colors,
        answers.displayNames ? `Prénoms : ${answers.displayNames}` : undefined,
        answers.invitationText ? 'Texte préparé' : undefined,
      ].filter(Boolean).join(' · ') || 'À préciser';
      case 'eventDetails': return [
        answers.program ? 'Programme renseigné' : undefined,
        answers.dressCode ? `Tenue : ${answers.dressCode}` : undefined,
        answers.drinks ? 'Boissons renseignées' : undefined,
        answers.music ? `Musique : ${answers.music}` : undefined,
      ].filter(Boolean).join(' · ') || 'À préciser';
      case 'guestDetails': return [
        formatDate(answers.rsvpDeadline) ? `Réponse avant le ${formatDate(answers.rsvpDeadline)}` : undefined,
        ({ ready: 'Liste prête', later: 'Liste à transmettre plus tard', not_needed: 'Pas de liste à gérer' } as Record<string, string>)[answers.guestListPlan || ''],
        answers.guestNotes ? 'Détails de liste ajoutés' : undefined,
        answers.notes ? 'Autres précisions ajoutées' : undefined,
      ].filter(Boolean).join(' · ') || 'À préciser';
      default: return '';
    }
  }

  function renderSummary() {
    const visibleSteps = modeSteps.filter((item) => item !== 'contact');
    return (
      <details className="mb-6 rounded-2xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-semibold">
          <span>Vérifier mes réponses</span>
          <span className="text-xs font-normal text-gray-500">{visibleSteps.length} étapes · modifiables</span>
        </summary>
        <div className="border-t border-gray-100 divide-y divide-gray-100 dark:border-gray-800 dark:divide-gray-800">
          {visibleSteps.map((item) => (
            <div key={item} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-gray-500">{questionTitles[item]}</p>
                <p className="mt-1 break-words text-sm text-gray-800 dark:text-gray-200">{summaryValue(item)}</p>
              </div>
              <button type="button" onClick={() => editStep(item)} className="min-h-10 shrink-0 px-2 text-xs font-semibold text-violet-700 underline dark:text-violet-300">
                Modifier
              </button>
            </div>
          ))}
        </div>
      </details>
    );
  }

  if (!hydrated) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-gray-500">Préparation de votre demande…</div>;
  }

  if (completedReference) {
    return (
      <main className="mx-auto w-full max-w-2xl px-5 py-12 sm:py-20">
        <div className="rounded-3xl border border-gray-200 bg-white p-7 text-center shadow-sm dark:border-gray-700 dark:bg-gray-900 sm:p-10">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200">
            <Check className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="mt-6 text-xs font-bold uppercase tracking-wider text-rose-500">Demande reçue</p>
          <h1 className="mt-2 text-3xl font-extrabold">Merci pour votre demande.</h1>
          <p className="mt-4 text-base leading-relaxed text-gray-600 dark:text-gray-300">
            Votre demande a bien été reçue. Un concepteur Eventia vous contactera pour discuter de votre mariage.
          </p>
          <p className="mt-5 text-sm text-gray-500">Référence : <span className="font-bold text-gray-800 dark:text-gray-200">{completedReference}</span></p>
        </div>
        <section className="mt-5 rounded-3xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-900 sm:p-8" aria-labelledby="submitted-estimate-title">
          <h2 id="submitted-estimate-title" className="text-xl font-bold">Votre estimation</h2>
          <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
            Calculée à partir des informations transmises, cette première estimation peut être révisée après échange sur votre projet et le nombre final d’invitations. Le tarif définitif vous sera confirmé avant tout engagement.
          </p>
          <div className="mt-5">{renderPrice()}</div>
        </section>
        <WhatsAppAction />
      </main>
    );
  }

  const side = editorial[mode ? step : 'date'];
  const progress = mode && currentIndex >= 0 ? currentIndex + 1 : 0;
  const progressMax = mode ? modeSteps.length : 1;

  return (
    <div className={`min-h-[calc(100dvh-58px)] bg-[#FDFBF7] text-gray-900 dark:bg-gray-950 dark:text-gray-100 ${!mode ? 'home' : ''}`}>
      <main className="mx-auto grid min-h-[calc(100dvh-58px)] max-w-6xl grid-cols-1 gap-8 px-5 pb-36 pt-6 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:pb-24 lg:pt-12">
        <aside className="hidden lg:sticky lg:top-8 lg:block lg:self-start">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-rose-500">Votre mariage</p>
          <StoryArt
            name={mode ? side.art : 'wedding'}
            alt=""
            className={`object-contain ${mode ? 'mb-7 h-52 w-full max-w-sm' : 'float-right -mr-2 -mt-2 h-24 w-28 lg:float-none lg:mb-7 lg:mr-0 lg:mt-0 lg:h-52 lg:w-full lg:max-w-sm'}`}
          />
          <h2 className={`max-w-md font-extrabold leading-tight tracking-tight ${mode ? 'text-3xl sm:text-4xl' : 'text-2xl lg:text-4xl'}`}>
            {mode ? side.title : 'Préparons vos invitations.'}
          </h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-gray-600 dark:text-gray-300">
            {mode ? side.body : 'Nous concevons votre invitation et vous accompagnons dans la préparation de votre réception.'}
          </p>
          <ul className="mt-5 hidden space-y-2 border-t border-gray-200 pt-4 text-sm dark:border-gray-800 lg:block">
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" /> Confirmation des présences</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" /> Gestion des invités et des tables</li>
            <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" /> Contrôle à l’accueil par QR code</li>
          </ul>
          <StoryCredit className="mt-4 hidden lg:block" />
        </aside>

        <section className="mx-auto w-full max-w-xl lg:pt-1">
          {!mode ? (
            <>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-rose-500">Demande de conception</p>
              <h1 ref={focusHeading} tabIndex={-1} className="mt-2 text-2xl font-extrabold leading-tight tracking-tight outline-none sm:text-3xl">
                Par où souhaitez-vous commencer ?
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
                Choisissez un parcours rapide ou détaillé. Le tarif de conception est de 0,40 $ par invitation. Votre estimation personnalisée s’affichera après réception de la demande et pourra être révisée après échange.
              </p>
              <div className="mt-6 space-y-3">
                <button type="button" onClick={() => begin('quick')} className="flex min-h-16 w-full items-center gap-3 rounded-xl bg-violet-600 px-5 py-3 text-left text-white transition-colors hover:bg-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Demande rapide</span>
                    <span className="mt-1 block text-xs leading-relaxed text-violet-100">4 étapes : date, ville, invitations et coordonnées. Estimation après réception.</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => begin('full')} className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-5 py-3 text-left text-gray-700 transition-colors hover:border-violet-400 hover:text-violet-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:text-violet-300">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Demande détaillée</span>
                    <span className="mt-1 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">8 étapes, avec lieux, style et préparation. Estimation après réception.</span>
                  </span>
                </button>
              </div>
              <Narration key="welcome" narration={ACQUISITION_NARRATIONS.welcome} onError={() => undefined} />
            </>
          ) : (
            <>
              <div className="mb-3 flex items-center justify-between gap-3 text-xs text-gray-500">
                <button type="button" onClick={back} className="inline-flex min-h-10 items-center gap-1 font-semibold text-violet-700 dark:text-violet-300">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Retour
                </button>
                <span>Étape {Math.max(progress, 1)} sur {progressMax}</span>
              </div>
              <div className="mb-7 h-1 overflow-hidden rounded-full bg-violet-100 dark:bg-gray-800" role="progressbar" aria-valuenow={progress} aria-valuemin={1} aria-valuemax={progressMax} aria-label="Progression du questionnaire">
                <div className="h-full rounded-full bg-violet-600 transition-[width]" style={{ width: `${Math.max(1, progress) / progressMax * 100}%` }} />
              </div>
              <h1 ref={focusHeading} tabIndex={-1} className="mb-2 text-[26px] font-extrabold leading-tight tracking-tight outline-none sm:text-3xl">
                {questionTitles[step]}
              </h1>
              {renderStep()}
              {step !== 'contact' && (
                <>
                  {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{error}</p>}
                  <button type="button" onClick={() => proceed()} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-violet-700">
                    Continuer
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <button type="button" onClick={skip} className="min-h-11 px-2 text-sm font-medium text-gray-500 underline underline-offset-4 dark:text-gray-400">Passer</button>
                    <button type="button" onClick={finishEarly} className="ml-auto min-h-11 px-2 text-right text-sm font-semibold text-violet-700 underline underline-offset-4 dark:text-violet-300">
                      Passer au contact
                    </button>
                  </div>
                </>
              )}
              {narration && <Narration key={availableNarration} narration={narration} onError={() => setError('La narration n’a pas pu être lue. Vous pouvez continuer sans audio.')} />}
            </>
          )}

          <div className="mt-6 border-t border-gray-200 pt-4 dark:border-gray-800">
            <MarketingConsent onChanged={() => setMarketingConsentUpdated((value) => value + 1)} />
            <span className="sr-only" aria-live="polite">{marketingConsentUpdated ? 'Préférence de mesure mise à jour.' : ''}</span>
          </div>
        </section>
      </main>

      {!mode && <WhatsAppAction />}
    </div>
  );
}
