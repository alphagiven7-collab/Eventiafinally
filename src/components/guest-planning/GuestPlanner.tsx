'use client';

import { useEffect, useRef, useState } from 'react';
import SyncGuestPlan from './SyncGuestPlan';
import Link from 'next/link';
import { GuestAvatar, GroupBadge, CeremonyBadge, EmptyGuestList } from './GuestVisuals';
import { useAuth } from '@/providers/auth-provider';
import ScheduleFields from './ScheduleFields';
import TablePlanner from './TablePlanner';
import GuestEntryForm from './GuestEntryForm';
import GuestTableSelect from './GuestTableSelect';
import {
  assignCeremonies,
  cleanSeating,
  generalSeating,
  placeGuests,
  ceremonyLabels,
  ceremonyKinds,
  emptyGuestPlan,
  guestPlanCsv,
  guestPlanSchema,
  planningEstimateContext,
  summarizeGuestPlan,
  updateSchedule,
  type CeremonyKind,
  type GuestPlan,
  type PlanningGuest,
  type SavedGuestPlan,
} from '@/lib/guest-planning/model';

const draftKey = 'eventia-guest-plan-auth-draft-v1';
const handoffKey = 'eventia-planning-handoff-v1';
const inputClass =
  'mt-2 min-h-12 w-full min-w-0 rounded-xl border border-gray-700 bg-gray-900 px-3 text-base text-white';
const buttonClass =
  'inline-flex min-h-12 items-center justify-center rounded-xl border border-violet-400/40 px-4 py-2 text-sm font-semibold text-violet-100 disabled:opacity-50';
const newGuest = (): PlanningGuest => ({
  id: crypto.randomUUID(),
  name: '',
  people: 1,
  phone: '',
  group: '',
  ceremonies: [],
  kind: 'person',
});

export default function GuestPlanner() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const [plan, setPlan] = useState<GuestPlan>(emptyGuestPlan);
  const [version, setVersion] = useState(0);
  const [linkedRequest, setLinkedRequest] = useState<string | null>(null);
  const [requestKey, setRequestKey] = useState<string>();
  const [guest, setGuest] = useState<PlanningGuest | null>(null);
  const [view, setView] = useState<'guests' | 'tables'>('guests');
  const [scheduleExpanded, setScheduleExpanded] = useState(false);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);
  const [batchMode, setBatchMode] = useState(false);
  const [filter, setFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<CeremonyKind[]>([]);
  const [pendingDraft, setPendingDraft] = useState<GuestPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [temporary, setTemporary] = useState(false);
  const recoveryRef = useRef<GuestPlan>(emptyGuestPlan);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [claimUnavailable, setClaimUnavailable] = useState(false);
  const [authPrompt, setAuthPrompt] = useState(false);
  const busy = useRef(false);
  const leavingForAuth = useRef(false);
  const summary = summarizeGuestPlan(plan);
  const groups = [...new Set(plan.guests.map((item) => item.group).filter(Boolean))].sort();
  const visibleGuests = plan.guests.filter(
    (item) =>
      (!groupFilter || item.group === groupFilter) &&
      `${item.name} ${item.group}`.toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr')) &&
      (filter === 'all' ||
        (filter === 'unassigned'
          ? !item.ceremonies.length
          : item.ceremonies.includes(filter as CeremonyKind))),
  );

  const displayedGuests = visibleGuests.slice(0, visibleCount);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadFailed(false);
      setSetupRequired(false);
      setTemporary(false);
      setError('');
      // Do not carry a signed-in owner's list into another account in the same tab.
      setPlan(emptyGuestPlan);
      setVersion(0);
      setLinkedRequest(null);
      setRequestKey(undefined);
      setPendingDraft(null);
      setGuest(null);
      setSelected([]);
      setDirty(false);
      let draft: GuestPlan | null = null;
      let handoffSchedule = emptyGuestPlan.schedule;
      try {
        const raw = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
        if (raw?.expiresAt > Date.now()) {
          const parsed = guestPlanSchema.safeParse(raw.document);
          if (parsed.success) draft = parsed.data;
        } else sessionStorage.removeItem(draftKey);
        const handoff = JSON.parse(sessionStorage.getItem(handoffKey) || 'null');
        if (handoff?.expiresAt > Date.now()) {
          const parsed = guestPlanSchema.safeParse({ schedule: handoff.schedule, guests: [] });
          if (parsed.success) handoffSchedule = parsed.data.schedule;
          if (typeof handoff.requestKey === 'string') setRequestKey(handoff.requestKey);
        } else sessionStorage.removeItem(handoffKey);
      } catch {
        /* Browser storage is optional. */
      }
      recoveryRef.current = draft || { schedule: handoffSchedule, guests: [] };
      try {
        if (userId) {
          const response = await fetch('/api/guest-planning', { cache: 'no-store' });
          const result = (await response.json().catch(() => ({
            error: 'Le service de listes n’a pas répondu correctement. Réessayez pour retrouver votre liste.',
          }))) as {
            plan?: SavedGuestPlan | null;
            error?: string;
            code?: string;
          };
          if (!response.ok) {
            if (active) setSetupRequired(result.code === 'planning_setup_required');
            throw new Error(result.error || 'Chargement impossible.');
          }
          if (!active) return;
          if (result.plan) {
            const checked = guestPlanSchema.safeParse(result.plan.document);
            if (!checked.success)
              throw new Error(
                'Le format de votre liste enregistrée n’a pas pu être lu. Aucune modification n’a été effectuée. Contactez l’équipe pour la retrouver.',
              );
            setPlan(checked.data);
            setVersion(result.plan.version);
            setLinkedRequest(result.plan.request_id);
            if (result.plan.request_id) setRequestKey(undefined);
            setPendingDraft(draft);
          } else {
            setPlan(draft || { schedule: handoffSchedule, guests: [] });
            setDirty(Boolean(draft));
          }
        } else if (active) {
          setPlan(draft || { schedule: handoffSchedule, guests: [] });
          setDirty(Boolean(draft));
        }
      } catch (reason) {
        if (active) {
          setError(
            reason instanceof TypeError
              ? 'Connexion interrompue. Réessayez pour retrouver votre liste enregistrée.'
              : reason instanceof Error
                ? reason.message
                : 'Chargement impossible.',
          );
          setLoadFailed(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [authLoading, userId]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty && !leavingForAuth.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (next: GuestPlan) => {
    setPlan(cleanSeating(next));
    setDirty(true);
    setMessage('');
  };
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([guestPlanCsv(plan)], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'ma-liste-eventia.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const save = async () => {
    if (busy.current || loading || loadFailed) return;
    if (temporary) {
      setError(
        'Cette liste temporaire ne peut pas être sauvegardée en ligne. Exportez-la avant de quitter la page.',
      );
      return;
    }
    if (!user) {
      setAuthPrompt(true);
      return;
    }
    busy.current = true;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/guest-planning', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          document: plan,
          expectedVersion: version,
          ...(!linkedRequest && requestKey ? { requestKey } : {}),
        }),
      });
      const result = (await response.json()) as { plan?: SavedGuestPlan; error?: string; code?: string };
      if (!response.ok && result.code === 'planning_setup_required') setSetupRequired(true);
      if (response.status === 403) setClaimUnavailable(true);
      if (!response.ok || !result.plan) throw new Error(result.error || 'Sauvegarde non confirmée.');
      setVersion(result.plan.version);
      setLinkedRequest(result.plan.request_id);
      setDirty(false);
      setMessage('Votre liste privée est enregistrée dans votre compte.');
      try {
        sessionStorage.removeItem(draftKey);
        sessionStorage.removeItem(handoffKey);
      } catch {
        /* Saved on the server. */
      }
      setRequestKey(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sauvegarde interrompue.');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  const continueAuth = (path: string) => {
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ document: plan, expiresAt: Date.now() + 60 * 60 * 1000 }),
      );
      leavingForAuth.current = true;
      setDirty(false);
      window.location.assign(`${path}?redirect=%2Fma-liste`);
    } catch {
      leavingForAuth.current = false;
      setError('Le stockage de cet onglet est indisponible. Exportez votre liste avant de vous connecter.');
    }
  };
  const submitGuest = () => {
    if (!guest) return;
    const next = cleanSeating({
      ...plan,
      schedule: [
        ...plan.schedule,
        ...guest.ceremonies
          .filter((c) => !plan.schedule.some((s) => s.ceremony === c))
          .map((ceremony) => ({ ceremony, date: null })),
      ],
      guests: [...plan.guests.filter((item) => item.id !== guest.id), guest],
    });
    const parsed = guestPlanSchema.safeParse(next);
    if (!parsed.success) {
      setError(
        'Vérifiez le nom, le nombre de personnes, le téléphone et les cérémonies (1 000 invitations prévues maximum).',
      );
      return;
    }
    change(parsed.data);
    setGuest(null);
    setError('');
  };

  if (authLoading || loading)
    return (
      <p role="status" className="py-10 text-gray-300">
        Ouverture de votre liste…
      </p>
    );
  if (loadFailed)
    return (
      <div role="alert" className="space-y-4 py-8">
        <h2 className="font-bold">
          {setupRequired
            ? 'Sauvegarde en ligne non activée'
            : 'Votre liste enregistrée n’a pas pu être ouverte'}
        </h2>
        <p className="text-sm text-gray-300">{error}</p>
        <button className={buttonClass} onClick={() => window.location.reload()}>
          Réessayer d’ouvrir ma liste
        </button>
        <p className="text-sm text-gray-300">
          Pour éviter d’effacer une liste existante, aucune sauvegarde ne sera effectuée depuis cet écran.
        </p>
        <button
          className={buttonClass}
          onClick={() => {
            setPlan(recoveryRef.current);
            setTemporary(true);
            setLoadFailed(false);
            setError('');
          }}
        >
          Créer une liste temporaire sans sauvegarde
        </button>
        <p className="text-xs text-gray-400">
          Mode temporaire : aucune liste de votre compte ne sera remplacée. Exportez votre travail avant de
          quitter la page.
        </p>
      </div>
    );

  return (
    <fieldset disabled={saving} className="min-w-0 space-y-4">
      {temporary && (
        <p role="status" className="rounded-xl border border-amber-400/30 p-3 text-sm text-amber-100">
          Liste temporaire : sauvegarde en ligne désactivée. Exportez-la avant de quitter cette page ; les
          listes de votre compte ne seront pas modifiées.
        </p>
      )}
      {!guest && (
        <>
          <div
            aria-label="Mon compte et ma sauvegarde"
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span className="text-xs text-gray-400">
              {temporary
                ? 'Non enregistrée'
                : user
                  ? dirty
                    ? 'Modifications non enregistrées'
                    : version
                      ? 'Liste enregistrée'
                      : 'Connecté'
                  : 'Sans compte : liste non sauvegardée'}
            </span>
            <div className="flex gap-3">
              <button
                className="min-h-11 text-violet-200 underline"
                disabled={temporary}
                onClick={() => (user ? void save() : setAuthPrompt(!authPrompt))}
              >
                {temporary ? 'Sauvegarde indisponible' : saving ? 'Enregistrement…' : 'Sauvegarder'}
              </button>
              {!user && !temporary && (
                <button
                  className="min-h-11 text-violet-200 underline"
                  onClick={() => setAuthPrompt(!authPrompt)}
                >
                  Se connecter
                </button>
              )}
            </div>
          </div>
          {authPrompt && !user && (
            <div
              className="mt-4 space-y-3 border-t border-gray-700 pt-4"
              aria-label="Sauvegarder ma liste privée"
            >
              <h3 className="font-bold">Retrouvez votre liste après connexion</h3>
              <p className="text-sm text-gray-300">
                En continuant, vous acceptez de garder votre brouillon dans cet onglet pendant une heure, le
                temps de créer votre accès ou de vous connecter. Après connexion, confirmez la sauvegarde.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  className={`${buttonClass} bg-violet-600`}
                  onClick={() => continueAuth('/auth/register')}
                >
                  Créer mon compte gratuit
                </button>
                <button className={buttonClass} onClick={() => continueAuth('/auth/login')}>
                  Me connecter
                </button>
                <button className="min-h-11 text-sm text-gray-300" onClick={() => setAuthPrompt(false)}>
                  Continuer sans compte
                </button>
              </div>
              <p className="text-xs text-gray-400">
                Sur un appareil partagé, fermez l’onglet après utilisation. Sans sauvegarde, la liste est
                perdue en quittant la page.
              </p>
            </div>
          )}
          {pendingDraft && (
            <section className="space-y-3 rounded-xl border border-amber-400/40 p-4">
              <p>Votre brouillon est prêt. Il n’a pas remplacé votre liste enregistrée.</p>
              <button
                className={buttonClass}
                onClick={() => {
                  if (
                    window.confirm(
                      'Reprendre le brouillon à la place du contenu affiché ? Votre liste enregistrée ne sera remplacée qu’après sauvegarde.',
                    )
                  ) {
                    change(pendingDraft);
                    setPendingDraft(null);
                  }
                }}
              >
                Reprendre mon brouillon
              </button>
              <button
                className={buttonClass}
                onClick={() => {
                  setPendingDraft(null);
                  sessionStorage.removeItem(draftKey);
                }}
              >
                Garder ma liste enregistrée
              </button>
            </section>
          )}
          {temporary && (
            <button className={buttonClass} onClick={exportCsv}>
              Exporter la liste temporaire
            </button>
          )}
          {message && (
            <p role="status" className="text-sm text-violet-200">
              {message}
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-rose-400/40 bg-rose-950/40 p-3">
          {error}
        </p>
      )}
      {claimUnavailable && (
        <button
          className={buttonClass}
          onClick={() => {
            setRequestKey(undefined);
            setClaimUnavailable(false);
            setError('');
            try {
              sessionStorage.removeItem(handoffKey);
            } catch {
              /* Optional. */
            }
          }}
        >
          Enregistrer sans rattacher la demande
        </button>
      )}
      {guest ? (
        <GuestEntryForm
          guest={guest}
          setGuest={setGuest}
          plan={plan}
          onSubmit={submitGuest}
          onCancel={() => setGuest(null)}
        />
      ) : (
        <>
          <Link
            aria-label="Commander mes invitations"
            className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/5 px-4 py-3 text-sm font-semibold text-violet-200"
            href="/demande?from=list"
            onClick={(event) => {
              if (
                dirty &&
                !window.confirm(
                  'Votre liste n’est pas enregistrée. Conserver un brouillon dans cet onglet pendant une heure pour commencer votre commande et reprendre la liste ensuite ?',
                )
              ) {
                event.preventDefault();
                return;
              }
              try {
                if (dirty)
                  sessionStorage.setItem(
                    draftKey,
                    JSON.stringify({ document: plan, expiresAt: Date.now() + 60 * 60 * 1000 }),
                  );
                sessionStorage.setItem(
                  'eventia-planning-estimate-v1',
                  JSON.stringify(planningEstimateContext(plan)),
                );
                leavingForAuth.current = true;
                setDirty(false);
              } catch {
                event.preventDefault();
                setError(
                  'Le brouillon n’a pas pu être conservé. Exportez votre liste avant de commencer la commande.',
                );
              }
            }}
          >
            Commander mes invitations<span aria-hidden="true">→</span>
          </Link>
          {userId && !temporary && (
            <SyncGuestPlan
              key={userId}
              userId={userId}
              version={version}
              dirty={dirty}
              schedule={plan.schedule}
            />
          )}
          <nav aria-label="Vue de la liste" className="flex gap-2">
            {(['guests', 'tables'] as const).map((tab) => (
              <button
                key={tab}
                className={`${buttonClass} ${view === tab ? 'bg-violet-600' : ''}`}
                onClick={() => setView(tab)}
              >
                {tab === 'guests' ? 'Invités' : 'Tables'}
              </button>
            ))}
          </nav>
          {view === 'tables' ? (
            <TablePlanner plan={plan} onChange={change} />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-gray-300">
                  <strong className="text-white">{summary.people}</strong> personnes ·{' '}
                  <strong className="text-white">{summary.invitations}</strong>{' '}
                  {summary.invitations === 1 ? 'invitation prévue' : 'invitations prévues'}
                </p>
                <button
                  aria-label="Ajouter des invités"
                  className={`${buttonClass} bg-violet-600`}
                  onClick={() => {
                    setGuest(newGuest());
                    setError('');
                  }}
                >
                  + Ajouter
                </button>
              </div>
              <label className="block text-sm">
                <span className="sr-only">Rechercher un invité ou une famille</span>
                <input
                  type="search"
                  placeholder="Rechercher un invité, une famille…"
                  className={inputClass}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setVisibleCount(50);
                    setSelected([]);
                  }}
                />
              </label>
              <details className="rounded-xl border border-gray-800 px-4">
                <summary className="min-h-12 cursor-pointer py-3 text-sm text-violet-200">
                  Filtrer par cérémonie ou famille
                </summary>
                <div className="grid gap-3 pb-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    Cérémonie
                    <select
                      className={inputClass}
                      value={filter}
                      onChange={(event) => {
                        setFilter(event.target.value);
                        setSelected([]);
                      }}
                    >
                      <option value="all">Toutes les cérémonies</option>
                      <option value="unassigned">Cérémonie à préciser</option>
                      {plan.schedule.map(({ ceremony }) => (
                        <option key={ceremony} value={ceremony}>
                          {ceremonyLabels[ceremony]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    Famille ou groupe
                    <select
                      className={inputClass}
                      value={groupFilter}
                      onChange={(event) => {
                        setGroupFilter(event.target.value);
                        setSelected([]);
                      }}
                    >
                      <option value="">Toutes les familles et groupes</option>
                      {groups.map((group) => (
                        <option key={group} value={group}>
                          {group}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-4 text-sm">
                  <button
                    className="min-h-11 text-violet-200 underline underline-offset-4"
                    onClick={() => {
                      setBatchMode(!batchMode);
                      setSelected([]);
                      setBulk([]);
                    }}
                  >
                    {batchMode ? 'Terminer la sélection' : 'Organiser plusieurs invités'}
                  </button>
                </div>
              </details>
              {batchMode && (
                <section
                  className="space-y-3 rounded-xl border border-violet-800 p-4"
                  aria-label="Affectation groupée"
                >
                  <p className="text-sm text-gray-300">
                    Sélectionnez les fiches à répartir. Une personne peut participer à plusieurs cérémonies.
                  </p>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={
                        displayedGuests.length > 0 &&
                        displayedGuests.every((item) => selected.includes(item.id))
                      }
                      onChange={(event) =>
                        setSelected(event.target.checked ? displayedGuests.map((item) => item.id) : [])
                      }
                    />
                    Sélectionner les invités affichés
                  </label>
                  {selected.length > 0 && (
                    <fieldset>
                      <legend className="text-sm">
                        {selected.length} fiche(s) : remplacer les cérémonies par
                      </legend>
                      {plan.schedule.map(({ ceremony }) => (
                        <label key={ceremony} className="flex min-h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={bulk.includes(ceremony)}
                            onChange={(event) =>
                              setBulk(
                                event.target.checked
                                  ? [...bulk, ceremony]
                                  : bulk.filter((entry) => entry !== ceremony),
                              )
                            }
                          />
                          {ceremonyLabels[ceremony]}
                        </label>
                      ))}
                      <button
                        className={buttonClass}
                        onClick={() => {
                          change(assignCeremonies(plan, selected, bulk));
                          setSelected([]);
                          setBulk([]);
                        }}
                      >
                        Appliquer aux invités sélectionnés
                      </button>
                    </fieldset>
                  )}
                </section>
              )}
              <section className="space-y-3" aria-label="Ma liste d’invités">
                {!plan.guests.length && <EmptyGuestList />}
                {plan.guests.length > 0 && !visibleGuests.length && (
                  <p className="py-5 text-sm text-gray-300">
                    Aucun invité ne correspond à ces filtres.{' '}
                    <button
                      type="button"
                      className="min-h-11 px-2 text-violet-200 underline"
                      onClick={() => {
                        setSearch('');
                        setFilter('all');
                        setGroupFilter('');
                      }}
                    >
                      Réinitialiser les filtres
                    </button>
                  </p>
                )}
                {displayedGuests.map((item) => (
                  <article
                    key={item.id}
                    className="rounded-2xl border border-gray-800 bg-gray-900/40 p-4 transition-colors hover:border-violet-500/30"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <GuestAvatar guest={item} />
                      <div className="min-w-0 flex-1">
                        {batchMode ? (
                          <label className="flex min-h-11 items-center gap-3 break-words font-semibold">
                            <input
                              type="checkbox"
                              checked={selected.includes(item.id)}
                              onChange={(event) =>
                                setSelected(
                                  event.target.checked
                                    ? [...selected, item.id]
                                    : selected.filter((id) => id !== item.id),
                                )
                              }
                            />
                            {item.name}
                          </label>
                        ) : (
                          <h3 className="break-words font-semibold">{item.name}</h3>
                        )}
                        <p className="mt-1 text-sm text-gray-400">
                          {item.people} {item.people === 1 ? 'personne' : 'personnes'}
                          {item.group && (
                            <span className="ml-2 inline-block">
                              <GroupBadge name={item.group} />
                            </span>
                          )}
                        </p>
                      </div>
                      <button
                        className="min-h-11 shrink-0 px-2 text-sm text-violet-200"
                        onClick={() => setGuest({ ...item })}
                        aria-label={`Modifier ${item.name}`}
                      >
                        Modifier
                      </button>
                    </div>
                    <GuestTableSelect
                      plan={plan}
                      section={generalSeating(plan)}
                      guest={item}
                      onMove={(tableId) => {
                        change(placeGuests(plan, generalSeating(plan), [item.id], tableId));
                        setMessage(`Placement de ${item.name} mis à jour. Pensez à sauvegarder votre liste.`);
                      }}
                      onCreate={() => setView('tables')}
                    />
                    {item.ceremonies.length > 0 && (
                      <p className="mt-2 flex flex-wrap gap-1.5">
                        {item.ceremonies.map((kind) => (
                          <CeremonyBadge key={kind} ceremony={kind} />
                        ))}
                      </p>
                    )}
                    <details className="mt-2">
                      <summary className="min-h-11 cursor-pointer py-3 text-xs text-gray-400">
                        Plus d’options
                      </summary>
                      <fieldset className="py-2">
                        <legend className="text-xs text-gray-400">Cérémonies (facultatif)</legend>
                        {ceremonyKinds.map((ceremony) => (
                          <label key={ceremony} className="flex min-h-11 items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={item.ceremonies.includes(ceremony)}
                              onChange={(e) => {
                                const ceremonies = e.target.checked
                                  ? [...item.ceremonies, ceremony]
                                  : item.ceremonies.filter((c) => c !== ceremony);
                                change({
                                  ...plan,
                                  schedule:
                                    e.target.checked && !plan.schedule.some((s) => s.ceremony === ceremony)
                                      ? [...plan.schedule, { ceremony, date: null }]
                                      : plan.schedule,
                                  guests: plan.guests.map((g) =>
                                    g.id === item.id ? { ...g, ceremonies } : g,
                                  ),
                                });
                              }}
                            />
                            {ceremonyLabels[ceremony]}
                          </label>
                        ))}
                      </fieldset>
                      <button
                        className="min-h-11 text-sm text-rose-200"
                        onClick={() => {
                          if (window.confirm(`Retirer ${item.name} de votre liste ?`)) {
                            change({ ...plan, guests: plan.guests.filter((entry) => entry.id !== item.id) });
                            setSelected(selected.filter((id) => id !== item.id));
                          }
                        }}
                      >
                        Retirer de la liste
                      </button>
                    </details>
                  </article>
                ))}
                {visibleGuests.length > visibleCount && (
                  <button className={buttonClass} onClick={() => setVisibleCount(visibleCount + 50)}>
                    Afficher 50 autres fiches ({visibleCount} / {visibleGuests.length})
                  </button>
                )}
              </section>
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-sm text-gray-400">
                  Plus d’options de la liste
                </summary>
                <button className={buttonClass} onClick={() => setScheduleExpanded(!scheduleExpanded)}>
                  Cérémonies et dates (facultatif)
                </button>
                {scheduleExpanded && (
                  <section className="rounded-2xl border border-gray-700 p-4" aria-label="Mes cérémonies">
                    <h2 className="mb-4 font-bold">Mes cérémonies</h2>
                    <ScheduleFields
                      value={plan.schedule}
                      onComplete={() => setScheduleExpanded(false)}
                      onChange={(schedule) => {
                        const removed = plan.schedule.some(
                          (item) => !schedule.some((entry) => entry.ceremony === item.ceremony),
                        );
                        if (
                          removed &&
                          plan.guests.length &&
                          !window.confirm(
                            'Retirer cette cérémonie supprimera uniquement ses tables et affectations spécifiques. Le placement principal et les invités seront conservés. Continuer ?',
                          )
                        )
                          return;
                        change(updateSchedule(plan, schedule));
                        setFilter('all');
                        setSelected([]);
                        setBulk([]);
                      }}
                    />
                  </section>
                )}
              </details>
            </>
          )}
          <details className="rounded-xl border border-gray-800 p-4">
            <summary className="min-h-11 cursor-pointer py-2 text-sm text-violet-200">
              Résumé et export
            </summary>
            <section aria-label="Résumé de ma liste" className="mt-3 space-y-3 text-sm text-gray-300">
              {summary.ceremonies.map((item) => (
                <div key={item.ceremony} className="rounded-xl bg-gray-900 p-3">
                  <strong>{ceremonyLabels[item.ceremony]}</strong> · {item.date || 'Date à préciser'}
                  <p className="mt-1">
                    {item.people} personnes · {item.invitations}{' '}
                    {item.invitations === 1 ? 'invitation prévue' : 'invitations prévues'}
                  </p>
                </div>
              ))}
              <p>
                {summary.unassigned} fiche(s) sans cérémonie (facultatif) · {summary.missingPhones} téléphone(s) à compléter,
                si nécessaire.
              </p>
              <p className="text-xs text-gray-400">
                Une fiche personne, couple ou famille représente une invitation prévue. Une même personne peut
                participer à plusieurs cérémonies sans être comptée plusieurs fois au total. Ces comptes ne
                sont pas une facturation.
              </p>
              <button className={buttonClass} onClick={exportCsv}>
                Exporter ma liste
              </button>
            </section>
          </details>
          <p className="text-xs leading-relaxed text-gray-400">
            Organisation gratuite. Aucun envoi ni lien d’invitation n’est créé ici ; l’envoi est payant.
          </p>
        </>
      )}
    </fieldset>
  );
}
