'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, LoaderCircle } from 'lucide-react';
import { StoryArt, StoryCredit } from '@/components/brand/StoryArt';
import {
  activeAcquisitionAnswers,
  acquisitionAnswersSchema,
  answersForLocalDraft,
  quantityInputFromAnswers,
  type AcquisitionAnswers,
} from '@/lib/acquisition/schema';
import {
  calculateAcquisitionEstimate,
  formatAcquisitionUsd,
} from '@/lib/acquisition/pricing';
import { normalizeAcquisitionPhone } from '@/lib/acquisition/phone';
import { CONTACT_MESSAGE, TEAM_WHATSAPP_URL } from '@/constants/contact';
import { WhatsAppGlyph } from '@/components/landing/WhatsAppFloat';
import { trackPixel, trackPixelCustom, trackPixelOnce } from '@/lib/analytics/pixel';

type Mode = 'full';
type Step =
  | 'date' | 'city' | 'quantity'
  | 'preparations' | 'guestPreparation' | 'contact';

type ContactDetails = { name: string; phone: string; consent: boolean };
type UTM = { source?: string; medium?: string; campaign?: string; content?: string; term?: string };

const STORAGE_KEY = 'eventia-acquisition-draft-v1';
const STORAGE_MAX_AGE = 24 * 60 * 60 * 1000;
const CONSENT_KEY = 'eventia-marketing-consent';
const CONFIRMATION_CHECKLIST_KEY = 'eventia-acquisition-confirmation-checklist';
const CONFIRMATION_STATE_KEY = 'eventia-acquisition-confirmation';

type ChecklistKey =
  | 'budget'
  | 'venue'
  | 'providers'
  | 'guestList'
  | 'seating'
  | 'invitationStyle'
  | 'guestResponses'
  | 'date'
  | 'invitationsSent'
  | 'guestsConfirmed';

const checklistLabels: Record<ChecklistKey, string> = {
  budget: 'Budget prévisionnel défini',
  venue: 'Lieu de réception réservé',
  providers: 'Prestataires principaux réservés',
  guestList: 'Liste des invités préparée',
  seating: 'Plan de table préparé',
  invitationStyle: 'Style de l’invitation choisi',
  guestResponses: 'Suivi des confirmations prévu',
  date: 'Date du mariage définie',
  invitationsSent: 'Invitations prêtes à être envoyées',
  guestsConfirmed: 'Présences déjà confirmées',
};

const budgetOptions = [
  { value: 'defined', label: 'Déjà défini' },
  { value: 'in_progress', label: 'En cours' },
  { value: 'not_defined', label: 'Pas encore' },
] as const;

const venueOptions = [
  { value: 'reserved', label: 'Réservé' },
  { value: 'searching', label: 'En recherche' },
  { value: 'not_selected', label: 'Pas encore choisi' },
] as const;

const providerOptions = [
  { value: 'all_reserved', label: 'Tous' },
  { value: 'some_reserved', label: 'Certains' },
  { value: 'not_reserved', label: 'Aucun' },
] as const;

const guestListOptions = [
  { value: 'ready', label: 'Prête' },
  { value: 'in_progress', label: 'En cours' },
  { value: 'not_started', label: 'À préparer' },
] as const;

const seatingOptions = [
  { value: 'assigned', label: 'Oui' },
  { value: 'in_progress', label: 'En cours' },
  { value: 'not_started', label: 'Pas encore' },
] as const;

const questionTitles: Record<Step, string> = {
  date: 'Date du mariage',
  city: 'Ville du mariage',
  quantity: 'Nombre d’invitations',
  preparations: 'Préparatifs essentiels',
  guestPreparation: 'Liste des invités et tables',
  contact: 'Comment vous recontacter ?',
};

const editorial: Record<Step, { title: string; body: string; art: 'wedding' | 'calendar' | 'guests' | 'photos' | 'share' | 'welcome' }> = {
  date: { title: 'Votre calendrier', body: 'Cette date nous aide à orienter la préparation.', art: 'calendar' },
  city: { title: 'Votre lieu de réception', body: 'La ville suffit pour commencer.', art: 'calendar' },
  quantity: { title: 'Votre nombre d’invités', body: 'Une estimation approximative suffit.', art: 'guests' },
  preparations: { title: 'Ce qui est déjà prêt', body: 'Quelques repères pour mieux vous accompagner.', art: 'calendar' },
  guestPreparation: { title: 'Vos invités', body: 'Liste et tables peuvent être finalisées plus tard.', art: 'guests' },
  contact: { title: 'Échangeons sur votre projet', body: 'Eventia vous recontactera avec les prochaines étapes.', art: 'welcome' },
};

function stepsFor(): Step[] {
  return [
    'date', 'city', 'quantity',
    'preparations' as const,
    'guestPreparation' as const,
    'contact',
  ];
}

function formatDate(value?: string): string {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fr-FR');
}

function selectedLabel(options: readonly { value: string; label: string }[], value?: string): string | undefined {
  return options.find((option) => option.value === value)?.label;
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

function StatusQuestion<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value?: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-gray-800 dark:text-gray-200">{label}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map((option) => (
          <Choice
            key={option.value}
            title={option.label}
            selected={value === option.value}
            onClick={() => onChange(option.value)}
          />
        ))}
      </div>
    </fieldset>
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
  maxLength,
  required = false,
}: {
  label: string;
  value: string | number | undefined;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  maxLength?: number;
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
        maxLength={maxLength}
        required={required}
        className="mt-2 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-base font-normal text-gray-900 outline-none transition focus:border-violet-500 focus:ring-2 focus:ring-violet-200 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:ring-violet-900"
      />
    </label>
  );
}

function WhatsAppAction() {
  const [bubbleOpen, setBubbleOpen] = useState(true);

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 sm:bottom-6 sm:right-6">
      {bubbleOpen && (
        <div className="relative max-w-36 rounded-full bg-white px-3 py-2 text-xs font-semibold text-gray-800 shadow-md ring-1 ring-black/5 dark:bg-gray-900 dark:text-gray-100 dark:ring-white/10">
          Discuter avec nous
          <button
            type="button"
            onClick={() => setBubbleOpen(false)}
            aria-label="Fermer"
            className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-gray-100 text-[10px] text-gray-500 dark:bg-gray-700 dark:text-gray-300"
          >
            ×
          </button>
        </div>
      )}
      <a
        href={`${TEAM_WHATSAPP_URL}?text=${encodeURIComponent(CONTACT_MESSAGE)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Discuter avec nous sur WhatsApp"
        className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white shadow-lg shadow-emerald-600/20 transition hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 active:scale-95"
      >
        <WhatsAppGlyph className="h-6 w-6" />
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
  const [completedAt, setCompletedAt] = useState<number | null>(null);
  const [checklist, setChecklist] = useState<Partial<Record<ChecklistKey, boolean>>>({});
  const [confirmationVisible, setConfirmationVisible] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [marketingConsentUpdated, setMarketingConsentUpdated] = useState(0);
  const [website, setWebsite] = useState('');
  const history = useRef<Step[]>([]);
  const attemptKey = useRef('');
  const focusHeading = useRef<HTMLHeadingElement>(null);
  const modeSteps = useMemo(() => mode ? stepsFor() : [], [mode]);
  const currentIndex = modeSteps.indexOf(step);
  const estimate = calculateAcquisitionEstimate(quantityInputFromAnswers(answers));

  useEffect(() => {
    try {
      const completedRaw = window.sessionStorage.getItem(CONFIRMATION_STATE_KEY);
      if (completedRaw) {
        const completed = JSON.parse(completedRaw) as {
          reference?: unknown;
          submittedAt?: unknown;
          mode?: unknown;
          answers?: unknown;
        };
        if (
          typeof completed.reference === 'string'
          && typeof completed.submittedAt === 'number'
          && (completed.mode === 'quick' || completed.mode === 'full')
        ) {
          const parsedAnswers = acquisitionAnswersSchema.safeParse(completed.answers);
          if (parsedAnswers.success) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setCompletedReference(completed.reference);
            setCompletedAt(completed.submittedAt);
            setAnswers(parsedAnswers.data);
            setMode('full');
            setHydrated(true);
            return;
          }
        }
        window.sessionStorage.removeItem(CONFIRMATION_STATE_KEY);
      }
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
            const restoredAnswers = answersForLocalDraft(parsed.data);
            if (restoredAnswers.dateMode === 'period') {
              restoredAnswers.dateMode = 'unknown';
              delete restoredAnswers.eventDate;
            }
            if (restoredAnswers.quantityMode === 'unknown') delete restoredAnswers.quantityMode;
            setAnswers(restoredAnswers);
            setMode('full');
            if ('step' in draft && typeof draft.step === 'string') {
              const savedStep = draft.step as Step;
              if (stepsFor().includes(savedStep) && savedStep !== 'contact') {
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
    if (!completedReference) return;
    const automatic: Partial<Record<ChecklistKey, boolean>> = {
      date: answers.dateMode === 'exact' && Boolean(answers.eventDate),
      budget: answers.budgetStatus !== undefined,
      venue: answers.venueStatus === 'reserved',
      providers: answers.providerStatus === 'all_reserved' || answers.providerStatus === 'some_reserved',
      guestList: answers.guestListStatus === 'ready',
      seating: answers.seatingStatus === 'assigned',
      invitationStyle: false,
      guestResponses: false,
      invitationsSent: false,
      guestsConfirmed: false,
    };
    try {
      const saved = window.localStorage.getItem(`${CONFIRMATION_CHECKLIST_KEY}:${completedReference}`);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Record<ChecklistKey, boolean>>;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setChecklist({ ...automatic, ...parsed });
        return;
      }
    } catch {
      // The checklist remains usable in memory when browser storage is unavailable.
    }
    setChecklist(automatic);
  }, [answers, completedReference]);

  useEffect(() => {
    if (!completedReference) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConfirmationVisible(true);
    const timeout = window.setTimeout(() => setConfirmationVisible(false), 4000);
    return () => window.clearTimeout(timeout);
  }, [completedReference]);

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

  const begin = () => {
    setMode('full');
    setAnswers((current) => ({
      ...current,
      eventType: 'wedding',
    }));
    setStep('date');
    history.current = [];
    trackPixelCustom('AcquisitionRouteSelected', { route: 'full' });
    trackPixelCustom('AcquisitionStarted');
  };

  const proceed = useCallback((target?: Step) => {
    setError('');
    if (step === 'quantity' && answers.quantityMode && answers.quantityMode !== 'unknown') {
      if (answers.quantityMode === 'exact' && answers.quantity === undefined) {
        setError('Indiquez un nombre approximatif ou passez cette question.');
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
        setError('Indiquez un nombre approximatif de personnes ou passez cette question.');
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
      setCompletedAt(Date.now());
      try {
        window.sessionStorage.setItem(CONFIRMATION_STATE_KEY, JSON.stringify({
          reference: result.reference,
          submittedAt: Date.now(),
          mode: mode || 'quick',
          answers: submittedAnswers,
        }));
      } catch {
        // The confirmation remains available in memory if session storage is unavailable.
      }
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

        <div className="mt-4 rounded-xl bg-violet-50 p-4 text-sm leading-relaxed text-violet-950 dark:bg-violet-950/40 dark:text-violet-100">
          Un nombre approximatif suffit. Vous pouvez aussi passer cette question et le préciser plus tard.
        </div>
      </div>
    );
  };

  const renderPreparations = () => {
    return (
      <div className="space-y-5">
        <p className="text-sm text-gray-600 dark:text-gray-300">Ces repères nous aident à comprendre ce qui est déjà organisé et ce qu’il reste à préparer.</p>
        <StatusQuestion
          label="Votre budget prévisionnel est-il défini ?"
          value={answers.budgetStatus}
          options={budgetOptions}
          onChange={(value) => setAnswer('budgetStatus', value)}
        />
        <StatusQuestion
          label="Le lieu de réception est-il déjà réservé ?"
          value={answers.venueStatus}
          options={venueOptions}
          onChange={(value) => {
            setAnswer('venueStatus', value);
            if (value !== 'reserved') setAnswer('venueAddress', undefined);
          }}
        />
        {answers.venueStatus === 'reserved' && (
          <Field
            label="Adresse complète du lieu de réception"
            value={answers.venueAddress}
            onChange={(value) => setAnswer('venueAddress', value || undefined)}
            maxLength={300}
          />
        )}
        <StatusQuestion
          label="Vos prestataires principaux (traiteur, photo/vidéo, musique) sont-ils réservés ?"
          value={answers.providerStatus}
          options={providerOptions}
          onChange={(value) => setAnswer('providerStatus', value)}
        />
      </div>
    );
  };

  const renderGuestPreparation = () => {
    return (
      <div className="space-y-5">
        <StatusQuestion
          label="Votre liste d’invités est-elle prête ?"
          value={answers.guestListStatus}
          options={guestListOptions}
          onChange={(value) => setAnswer('guestListStatus', value)}
        />
        <StatusQuestion
          label="Les invités sont-ils déjà répartis par table ?"
          value={answers.seatingStatus}
          options={seatingOptions}
          onChange={(value) => setAnswer('seatingStatus', value)}
        />
      </div>
    );
  };

  const renderStep = (): ReactNode => {
    switch (step) {
      case 'date':
        return (
          <div className="space-y-2">
            <Choice title="Je connais la date" selected={answers.dateMode === 'exact'} onClick={() => {
              setAnswer('dateMode', 'exact');
              setAnswer('eventPeriod', undefined);
            }} />
            {answers.dateMode === 'exact' && <Field label="Date du mariage" type="date" value={answers.eventDate} onChange={(value) => setAnswer('eventDate', value || undefined)} />}
            <Choice title="La date n’est pas encore définie" selected={answers.dateMode === 'unknown'} onClick={() => {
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
      case 'preparations':
        return renderPreparations();
      case 'guestPreparation':
        return renderGuestPreparation();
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
          </>
        );
    }
  };

  function summaryValue(target: Step): string {
    switch (target) {
      case 'date': return answers.dateMode === 'exact' ? formatDate(answers.eventDate) || 'À préciser' : answers.dateMode === 'unknown' ? 'Pas encore définie' : 'À préciser';
      case 'city': return answers.city || (answers.cityUnknown ? 'Ville non précisée' : 'À renseigner');
      case 'quantity': {
        if (!estimate || estimate.quantityMin === null || estimate.quantityMax === null) {
          if (answers.skippedSteps?.includes('quantity') || !answers.quantityMode || answers.quantityMode === 'unknown') return 'Non renseignée';
          return 'À préciser';
        }
        return estimate.quantityMin === estimate.quantityMax
          ? `${estimate.quantityMin} invitation${estimate.quantityMin > 1 ? 's' : ''}${estimate.provisional ? ' · provisoire' : ''}`
          : `${estimate.quantityMin} à ${estimate.quantityMax} invitations`;
      }
      case 'preparations': return [
        answers.budgetStatus ? `Budget : ${selectedLabel(budgetOptions, answers.budgetStatus)}` : undefined,
        answers.venueStatus ? `Lieu : ${selectedLabel(venueOptions, answers.venueStatus)}` : undefined,
        answers.venueAddress,
        answers.providerStatus ? `Prestataires : ${selectedLabel(providerOptions, answers.providerStatus)}` : undefined,
      ].filter(Boolean).join(' · ') || 'À préciser';
      case 'guestPreparation': return [
        answers.guestListStatus ? `Liste : ${selectedLabel(guestListOptions, answers.guestListStatus)}` : undefined,
        answers.seatingStatus ? `Tables : ${selectedLabel(seatingOptions, answers.seatingStatus)}` : undefined,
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

  const exactWeddingDate = answers.dateMode === 'exact' && answers.eventDate
    ? new Date(`${answers.eventDate}T12:00:00`)
    : null;
  const hasValidWeddingDate = exactWeddingDate && !Number.isNaN(exactWeddingDate.getTime());
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const daysRemaining = hasValidWeddingDate
    ? Math.ceil((exactWeddingDate.getTime() - today.getTime()) / (24 * 60 * 60 * 1000))
    : null;
  const weddingAdvice = daysRemaining === null
    ? ''
    : daysRemaining > 180
      ? 'Votre mariage est encore loin. Prenez le temps de poser les grandes décisions, sans précipitation.'
      : daysRemaining > 60
        ? 'Une bonne organisation aujourd’hui vous permettra de profiter pleinement de votre mariage demain, avec moins de stress et davantage de sérénité.'
        : daysRemaining >= 0
          ? 'Les grandes décisions sont prises. Concentrez-vous maintenant sur les confirmations et les informations utiles à vos invités.'
          : 'Cette date est déjà passée. Nous pouvons vous accompagner sur une nouvelle invitation ou mettre à jour les informations.';
  const timelineProgress = hasValidWeddingDate && completedAt
    ? (() => {
        const start = completedAt;
        const end = exactWeddingDate.getTime();
        if (end <= start) return 100;
        const elapsed = Math.max(0, today.getTime() - start);
        const total = end - start;
        return Math.min(100, Math.max(0, Math.round(elapsed / total * 100)));
      })()
    : 0;
  const applicableChecklistKeys: ChecklistKey[] = [
    'budget',
    'venue',
    'providers',
    'guestList',
    'seating',
    'invitationStyle',
    'guestResponses',
    'invitationsSent',
    'guestsConfirmed',
    ...(hasValidWeddingDate ? ['date'] as ChecklistKey[] : []),
  ];
  const checkedChecklistCount = applicableChecklistKeys.filter((key) => checklist[key]).length;
  const checklistProgress = applicableChecklistKeys.length
    ? Math.round(checkedChecklistCount / applicableChecklistKeys.length * 100)
    : 0;

  const toggleChecklist = (key: ChecklistKey) => {
    setChecklist((current) => {
      const next = { ...current, [key]: !current[key] };
      try {
        window.localStorage.setItem(
          `${CONFIRMATION_CHECKLIST_KEY}:${completedReference}`,
          JSON.stringify(next),
        );
      } catch {
        // Storage is optional; the checklist remains usable for the current page.
      }
      return next;
    });
  };

  if (!hydrated) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-gray-500">Préparation de votre demande…</div>;
  }

  if (completedReference) {
    return (
      <main className="mx-auto w-full max-w-2xl px-5 py-6 sm:py-8">
        {confirmationVisible && (
          <div role="status" className="fixed left-1/2 top-16 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-2 rounded-full bg-violet-700 px-4 py-3 text-sm font-semibold text-white shadow-lg">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            Demande reçue · Référence {completedReference}
          </div>
        )}
        <div className="mb-4 flex items-center justify-between gap-4 border-b border-gray-200 pb-4 dark:border-gray-800">
          <p className="text-sm text-gray-600 dark:text-gray-300">Votre estimation indicative</p>
          <p className="shrink-0 text-lg font-extrabold text-violet-700 dark:text-violet-300">
            {estimate?.totalMinCents === null || !estimate
              ? 'À préciser'
              : estimate.totalMinCents === estimate.totalMaxCents
                ? formatAcquisitionUsd(estimate.totalMinCents)
                : `${formatAcquisitionUsd(estimate.totalMinCents)} – ${formatAcquisitionUsd(estimate.totalMaxCents || 0)}`}
          </p>
        </div>
        {hasValidWeddingDate && (
          <section className="mt-5 rounded-3xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-900 sm:p-8" aria-labelledby="wedding-calendar-title">
            <p className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-300">Votre calendrier</p>
            <h2 id="wedding-calendar-title" className="mt-2 text-xl font-bold">
              {exactWeddingDate?.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </h2>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
              {daysRemaining !== null && daysRemaining >= 0
                ? `${daysRemaining} jour${daysRemaining > 1 ? 's' : ''} restant${daysRemaining > 1 ? 's' : ''}`
                : 'La date est déjà passée'}
            </p>
            <div className="mt-5 h-2 overflow-hidden rounded-full bg-violet-100 dark:bg-gray-800" aria-label="Progression temporelle jusqu’au mariage">
              <div className="h-full rounded-full bg-violet-600 transition-[width]" style={{ width: `${timelineProgress}%` }} />
            </div>
            <p className="mt-4 text-sm leading-relaxed text-gray-600 dark:text-gray-300">{weddingAdvice}</p>
          </section>
        )}
        <section className="mt-5 rounded-3xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-900 sm:p-8" aria-labelledby="preparation-checklist-title">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-300">Vos préparatifs</p>
              <h2 id="preparation-checklist-title" className="mt-2 text-xl font-bold">Checklist de préparation</h2>
            </div>
            <span className="rounded-full bg-violet-100 px-3 py-1 text-sm font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-200">
              {checklistProgress} %
            </span>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-violet-100 dark:bg-gray-800" aria-label={`Progression des préparatifs : ${checklistProgress} %`}>
            <div className="h-full rounded-full bg-violet-600 transition-[width]" style={{ width: `${checklistProgress}%` }} />
          </div>
          <div className="mt-5 space-y-2">
            {applicableChecklistKeys.map((key) => (
              <label key={key} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-gray-200 px-4 py-3 text-sm text-gray-800 dark:border-gray-700 dark:text-gray-200">
                <input
                  type="checkbox"
                  checked={Boolean(checklist[key])}
                  onChange={() => toggleChecklist(key)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-violet-600"
                />
                <span>{checklistLabels[key]}</span>
              </label>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            Cette checklist reste indicative et facultative. Elle ne bloque aucune demande.
          </p>
        </section>
        <section className="mt-5 rounded-3xl bg-violet-950 p-6 text-white sm:p-8" aria-labelledby="eventia-recommendation-title">
          <p className="text-xs font-bold uppercase tracking-wider text-violet-200">La recommandation Eventia</p>
          <h2 id="eventia-recommendation-title" className="mt-2 text-xl font-bold">Des invitations au service de toute votre réception</h2>
          <p className="mt-3 text-sm leading-relaxed text-violet-100">
            Une bonne organisation commence par des invitations bien préparées. Eventia vous aide à personnaliser vos invitations, organiser votre liste d’invités, répartir vos tables, suivre les confirmations de présence et faciliter l’accueil de vos invités. Profitez pleinement de votre mariage, chaque détail compte.
          </p>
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
                Préparez votre mariage
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
                Réunissez les informations essentielles en quelques étapes.
              </p>
              <button type="button" onClick={begin} className="mt-6 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-violet-700">
                Commencer
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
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
              <StoryArt
                name={side.art}
                alt=""
                className="mb-3 h-20 w-full object-contain lg:hidden"
              />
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
            </>
          )}

          <div className="mt-6 border-t border-gray-200 pt-4 dark:border-gray-800">
            <MarketingConsent onChanged={() => setMarketingConsentUpdated((value) => value + 1)} />
            <span className="sr-only" aria-live="polite">{marketingConsentUpdated ? 'Préférence de mesure mise à jour.' : ''}</span>
            {!mode && (
              <Link
                href="/exemples"
                className="mt-4 flex min-h-14 items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left text-sm font-semibold text-gray-800 transition hover:border-violet-400 hover:text-violet-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
              >
                <StoryArt name="envelope" alt="" className="h-12 w-16 shrink-0 object-contain" />
                <span className="min-w-0 flex-1">
                  <span className="block">Voir les invitations créées avec Eventia</span>
                  <span className="mt-0.5 block text-xs font-normal text-gray-500 dark:text-gray-400">Découvrez des idées pour votre mariage</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      </main>

      {!mode && <WhatsAppAction />}
    </div>
  );
}
