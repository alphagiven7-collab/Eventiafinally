'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LoaderCircle,
} from 'lucide-react';
import PostEstimateEvaluation from '@/components/acquisition/PostEstimateEvaluation';
import { planningHandoff, readPlanningEstimateContext } from '@/lib/guest-planning/model';
import { TEAM_WHATSAPP_URL } from '@/constants/contact';
import { StoryArt } from '@/components/brand/StoryArt';
import {
  activeAcquisitionAnswers,
  quantityInputFromAnswers,
  type AcquisitionAnswers,
} from '@/lib/acquisition/schema';
import { calculateAcquisitionEstimate, formatAcquisitionUsd } from '@/lib/acquisition/pricing';
import { normalizeAcquisitionPhone } from '@/lib/acquisition/phone';
import { acquisitionDraft, restoreAcquisitionDraft, type AcquisitionResumeStage } from '@/lib/acquisition/draft';
import { trackPixel, trackPixelCustom, trackSavedMetaLead } from '@/lib/analytics/pixel';

type ContactDetails = { name: string; phone: string };
type Stage = 'contact' | AcquisitionResumeStage | 'complete';
type QuestionId = 'invitationSendTiming' | 'quantity' | 'guestListPreparation';
type Question = {
  id: QuestionId;
  step: number;
  title: string;
  art: QuestionArt;
};
type QuestionArt = 'calendar' | 'guests';
type Option<T extends string | boolean> = { value: T; label: string };

const REQUEST_KEY = 'eventia-acquisition-request-key-v2';
const FLOW_STATE_KEY = 'eventia-acquisition-flow-v2';

const questions: Question[] = [
  { id: 'invitationSendTiming', step: 1, title: 'Quand souhaitez-vous envoyer vos invitations ?', art: 'calendar' },
  { id: 'quantity', step: 2, title: 'Combien d’invitations prévoyez-vous d’envoyer ?', art: 'guests' },
  { id: 'guestListPreparation', step: 3, title: 'Avez-vous déjà préparé votre liste d’invités ?', art: 'guests' },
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

const invitationSendTimingOptions: readonly Option<NonNullable<AcquisitionAnswers['invitationSendTiming']>>[] = [
  { value: 'this_week', label: 'Dans la semaine' },
  { value: 'two_to_four_weeks', label: 'Dans 2 à 4 semaines' },
  { value: 'one_to_three_months', label: 'Dans 1 à 3 mois' },
  { value: 'later', label: 'Plus tard' },
  { value: 'undecided', label: 'Je ne sais pas encore' },
];
const guestListPreparationOptions: readonly Option<NonNullable<AcquisitionAnswers['guestListPreparation']>>[] = [
  { value: 'not_started', label: 'Pas encore' },
  { value: 'few_names', label: 'Je l’ai commencée' },
  { value: 'complete_with_phones', label: 'Elle est prête avec les numéros de téléphone' },
];

const stepKey: Record<QuestionId, keyof AcquisitionAnswers> = {
  invitationSendTiming: 'invitationSendTiming',
  quantity: 'quantityBand',
  guestListPreparation: 'guestListPreparation',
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
  const mainRef = useRef<HTMLElement>(null);
  const keyRef = useRef('');
  const metaLeadEventRef = useRef('');
  const savingRef = useRef(false);
  const contactAgreementRef = useRef(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const estimate = useMemo(() => calculateAcquisitionEstimate(quantityInputFromAnswers(answers)), [answers]);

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
    if (new URLSearchParams(window.location.search).get('from') !== 'list') return;
    try {
      const context = readPlanningEstimateContext(sessionStorage.getItem('eventia-planning-estimate-v1') || 'null');
      if (!context) return;
      // Explicit return from the list; no names or phone numbers are copied into browser recovery.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAnswers((current) => ({ ...current, eventType: 'wedding', weddingSchedule: context.schedule,
        quantityMode: 'exact', quantity: context.invitations, quantityBand: undefined,
        guestListPreparation: context.ready ? 'complete_with_phones' : 'few_names',
        skippedSteps: current.skippedSteps?.filter((step) => step !== 'quantity'),
      }));
      sessionStorage.removeItem('eventia-planning-estimate-v1');
    } catch { /* Optional context; the evaluation remains usable. */ }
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
    const main = mainRef.current;
    if (!main || stage === 'contact') return;
    main.scrollTo({ top: 0, behavior: 'instant' });
    main.querySelector<HTMLElement>('h1[tabindex="-1"]')?.focus({ preventScroll: true });
  }, [stage, questionIndex]);

  useEffect(() => {
    const updateViewport = () => {
      const viewport = window.visualViewport;
      const height = viewport?.height || window.innerHeight;
      const keyboard = Math.max(0, window.innerHeight - height - (viewport?.offsetTop || 0));
      setViewportHeight(height);
      setKeyboardOpen(keyboard > 120);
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
      reportError('Saisissez vos coordonnées pour recevoir une réponse.');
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
          mode: nextAnswers.planningGoal === 'create' ? 'full' : 'quick',
          answers: activeAcquisitionAnswers(nextAnswers, nextAnswers.planningGoal === 'create' ? 'full' : 'quick'),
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

  const persistStage = async (nextAnswers: AcquisitionAnswers, nextStage: AcquisitionResumeStage) => {
    if (!await saveRequest(nextAnswers)) return;
    setAnswers(nextAnswers); setStage(nextStage); setResumeStage(nextStage);
  };
  const requestHelp = async () => {
    const next: AcquisitionAnswers = { ...answers, planningGoal: 'help' };
    if (await saveRequest(next)) { setAnswers(next); completeEvaluation(); }
  };
  const openFreeList = async () => {
    const next = { ...answers, planningGoal: 'organize' as const };
    if (!await saveRequest(next)) return;
    setAnswers(next);
    try {
      sessionStorage.setItem('eventia-planning-handoff-v1', JSON.stringify(planningHandoff(answers.weddingSchedule || [], keyRef.current)));
    } catch { /* The list still works without automatic request linking. */ }
    window.location.assign('/ma-liste');
  };
  const currentQuestion = questions[questionIndex];
  const estimateText = estimate?.totalMaxCents != null ? formatAcquisitionUsd(estimate.totalMaxCents) : undefined;

  const renderQuestion = (): ReactNode => {
    if (currentQuestion.id === 'quantity') {
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {answers.quantity && !answers.quantityBand && <div className="space-y-3 rounded-xl border border-violet-600 p-4 sm:col-span-2"><p className="text-sm text-violet-100">Votre liste prévoit {answers.quantity} invitation(s), une par foyer. Ce nombre n’est pas une commande.</p><button type="button" className="min-h-12 w-full rounded-xl bg-violet-600 px-4 text-sm font-bold disabled:opacity-50" disabled={saving} onClick={() => void chooseAnswer('quantity', answers.quantity!)}>Utiliser le nombre de ma liste</button><p className="text-xs text-gray-400">Ou choisir une tranche ci-dessous.</p></div>}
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
        case 'invitationSendTiming':
          return <OptionChoices options={invitationSendTimingOptions} selected={answers.invitationSendTiming} onSelect={(value) => void chooseAnswer('invitationSendTiming', value)} saving={saving} />;
        case 'guestListPreparation':
          return <OptionChoices
            options={guestListPreparationOptions}
            selected={answers.guestListPreparation === 'almost_complete' ? 'few_names' : answers.guestListPreparation}
            onSelect={(value) => void chooseAnswer('guestListPreparation', value)}
            saving={saving}
          />;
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
                <h1 className="text-sm font-bold leading-snug text-violet-100 sm:text-base">Commander vos invitations</h1>
                <StoryArt name="welcome" alt="" className="h-16 w-20 shrink-0 object-contain" />
              </div>
              <p className="mt-3 text-sm leading-relaxed text-gray-300">Répondez à quelques questions pour commencer votre commande.</p>
              {reference && <p className="mt-3 text-sm text-violet-200">Votre demande a été retrouvée. Saisissez vos coordonnées pour la reprendre.</p>}
              <label className="mt-5 block text-sm font-semibold">
                Votre nom complet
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
              <p id="contact-purpose" className="mt-5 text-xs leading-relaxed text-gray-300">Votre demande ne vous engage pas. Aucun paiement n’est demandé ici. Notre équipe vous répondra sur WhatsApp après l’estimation.</p>
              {error && <ErrorMessage>{error}</ErrorMessage>}
              <p className="mt-5 text-xs leading-relaxed text-gray-500">Le suivi publicitaire est facultatif. Vous pouvez l’accepter ou le refuser dans vos préférences.</p>
            </form>
          )}

          {stage === 'questions' && (
            <QuestionPanel
              label="Votre demande"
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
                  <h1 tabIndex={-1} className="text-2xl font-extrabold outline-none sm:text-3xl">Votre estimation</h1>
                  <p className="mt-2 text-sm text-gray-300">Demande enregistrée. Référence : {reference}.</p>
                </div>
                <StoryArt name="envelope" alt="" className="h-16 w-20 shrink-0 object-contain" />
              </div>
              <div className="mt-5 rounded-2xl border border-violet-800 bg-violet-950/60 p-5">
                <p className="text-sm text-violet-200">Estimation indicative</p>
                <p className="mt-2 text-2xl font-extrabold text-white sm:text-3xl">{estimateText ? `Jusqu’à ${estimateText}` : 'À préciser ensemble'}</p>
                {answers.quantityBand === 'over_300' && <p className="mt-2 text-xs text-violet-200">Estimation calculée sur 350 invitations.</p>}
              </div>
              <p className="mt-4 text-sm leading-relaxed text-gray-300">Une estimation n’est pas une commande. Précisons maintenant vos cérémonies pour vous proposer la prochaine étape adaptée, sans choisir de modèle.</p>
              {error && <ErrorMessage>{error}</ErrorMessage>}
            </section>
          )}

          <PostEstimateEvaluation stage={stage} answers={answers} onChange={setAnswers} saving={saving} error={error}
            onFreeList={() => void openFreeList()} onPrepare={() => void persistStage({ ...answers, planningGoal: 'create' }, 'production')}
            onHelp={() => void requestHelp()} />

          {stage === 'complete' && (
            <section className="pt-12 text-center">
              <StoryArt name="photos" alt="" className="mx-auto mb-4 h-32 w-40 object-contain" />
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-violet-500/15 text-violet-300"><Check className="h-8 w-8" /></div>
              <h1 tabIndex={-1} className="mt-5 text-2xl font-extrabold outline-none sm:text-3xl">Merci, votre demande est enregistrée.</h1>
              <p className="mt-3 text-sm text-gray-300">Référence : {reference}. Notre équipe vous contactera sur WhatsApp. Votre demande n’est pas une commande confirmée.</p>
              <a className="mt-5 inline-flex min-h-12 items-center rounded-xl border border-violet-500 px-4 text-sm font-semibold text-violet-200" href={`${TEAM_WHATSAPP_URL}?text=${encodeURIComponent(`Bonjour, je souhaite échanger sur ma demande Eventia ${reference}.`)}`} target="_blank" rel="noopener noreferrer">Échanger avec Eventia</a>
            </section>
          )}
        </div>
      </main>

      {stage !== 'complete' && stage !== 'recommendation' && !keyboardOpen && (
        <footer
          className="fixed inset-x-0 bottom-0 z-20 border-t border-violet-900/70 bg-gray-950/95 px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur"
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
            {stage === 'ceremonies' && <div className="flex gap-2"><button className="min-h-12 rounded-xl border border-gray-700 px-3 text-sm" onClick={() => { setError(''); setStage('confirmation'); }}>Retour</button><button className="min-h-12 flex-1 rounded-xl bg-violet-600 px-4 text-sm font-bold disabled:opacity-50" disabled={saving} onClick={() => void persistStage({ ...answers, eventType: 'wedding' }, 'recommendation')}>{saving ? 'Enregistrement…' : 'Voir ma prochaine étape'}</button></div>}
            {stage === 'production' && <div className="flex gap-2"><button className="min-h-12 rounded-xl border border-gray-700 px-3 text-sm" disabled={saving} onClick={() => { setError(''); setStage('recommendation'); }}>Retour</button><button className="min-h-12 flex-1 rounded-xl bg-violet-600 px-4 py-3 text-sm font-bold disabled:opacity-50" disabled={saving} onClick={async () => { if (await saveRequest(answers)) completeEvaluation(); }}>Transmettre à l’équipe</button></div>}
            {stage === 'confirmation' && (
              <button type="button" onClick={() => { setError(''); setStage('ceremonies'); setResumeStage('ceremonies'); }} disabled={saving} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-violet-300/40 bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-3 text-base font-extrabold text-white shadow-lg shadow-violet-950/60 transition hover:brightness-110 disabled:opacity-50">
                Préciser mes cérémonies <ArrowRight className="h-5 w-5" />
              </button>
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
