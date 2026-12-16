'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/providers/auth-provider';
import ScheduleFields from './ScheduleFields';
import GuestEntryForm from './GuestEntryForm';
import {
  assignCeremonies,
  ceremonyLabels,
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
});

export default function GuestPlanner() {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id;
  const [plan, setPlan] = useState<GuestPlan>(emptyGuestPlan);
  const [version, setVersion] = useState(0);
  const [linkedRequest, setLinkedRequest] = useState<string | null>(null);
  const [requestKey, setRequestKey] = useState<string>();
  const [guest, setGuest] = useState<PlanningGuest | null>(null);
  const [scheduleExpanded, setScheduleExpanded] = useState(true);
  const [filter, setFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<CeremonyKind[]>([]);
  const [pendingDraft, setPendingDraft] = useState<GuestPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [claimUnavailable, setClaimUnavailable] = useState(false);
  const [authPrompt, setAuthPrompt] = useState(false);
  const busy = useRef(false);
  const summary = summarizeGuestPlan(plan);
  const groups = [...new Set(plan.guests.map((item) => item.group).filter(Boolean))].sort();
  const visibleGuests = plan.guests.filter(
    (item) =>
      (!groupFilter || item.group === groupFilter) &&
      (filter === 'all' ||
        (filter === 'unassigned'
          ? !item.ceremonies.length
          : item.ceremonies.includes(filter as CeremonyKind))),
  );

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadFailed(false);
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
      try {
        if (userId) {
          const response = await fetch('/api/guest-planning', { cache: 'no-store' });
          const result = (await response.json()) as { plan?: SavedGuestPlan | null; error?: string };
          if (!response.ok) throw new Error(result.error || 'Chargement impossible.');
          if (!active) return;
          if (result.plan) {
            const checked = guestPlanSchema.parse(result.plan.document);
            setPlan(checked);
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
          setError(reason instanceof Error ? reason.message : 'Chargement impossible.');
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
      if (dirty) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (next: GuestPlan) => {
    setPlan(next);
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
      const result = (await response.json()) as { plan?: SavedGuestPlan; error?: string };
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
      setDirty(false);
      window.location.assign(`${path}?redirect=%2Fma-liste`);
    } catch {
      setError('Le stockage de cet onglet est indisponible. Exportez votre liste avant de vous connecter.');
    }
  };
  const submitGuest = () => {
    if (!guest) return;
    const next = { ...plan, guests: [...plan.guests.filter((item) => item.id !== guest.id), guest] };
    const parsed = guestPlanSchema.safeParse(next);
    if (!parsed.success) {
      setError(
        'Vérifiez le nom, le nombre de personnes, le téléphone et les cérémonies (1 000 foyers maximum).',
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
        <p>{error}</p>
        <button className={buttonClass} onClick={() => window.location.reload()}>
          Réessayer le chargement
        </button>
        <p className="text-sm text-gray-300">
          Aucune liste existante ne sera remplacée tant que le chargement n’a pas réussi.
        </p>
      </div>
    );

  return (
    <fieldset disabled={saving} className="min-w-0 space-y-6">
      <div className="rounded-2xl border border-violet-400/20 bg-violet-950/40 p-4 text-sm leading-relaxed text-gray-200">
        Gratuit pour organiser. <strong>Aucun envoi ni lien d’invitation n’est créé ici.</strong> L’envoi est
        payant.
        {!user && (
          <p className="mt-2">
            Sans sauvegarde, la liste sera perdue en quittant cette page. Un compte gratuit permet de la
            conserver.
          </p>
        )}
      </div>
      {pendingDraft && (
        <div className="space-y-3 rounded-xl border border-amber-400/40 p-4">
          <p>Un brouillon de connexion est disponible. Votre liste enregistrée n’a pas été remplacée.</p>
          <button
            className={buttonClass}
            onClick={() => {
              if (
                window.confirm(
                  'Remplacer le contenu affiché par le brouillon de cet onglet ? La sauvegarde nécessitera une confirmation séparée.',
                )
              ) {
                change(pendingDraft);
                setPendingDraft(null);
              }
            }}
          >
            Reprendre ce brouillon
          </button>{' '}
          <button
            className={buttonClass}
            onClick={() => {
              setPendingDraft(null);
              sessionStorage.removeItem(draftKey);
            }}
          >
            Garder la liste enregistrée
          </button>
        </div>
      )}
      <details
        className="rounded-2xl border border-gray-700 p-4"
        open={scheduleExpanded}
        onToggle={(event) => setScheduleExpanded(event.currentTarget.open)}
      >
        <summary className="cursor-pointer py-1 font-bold">Mes cérémonies et leurs dates</summary>
        <div className="mt-4">
          <ScheduleFields
            value={plan.schedule}
            disabled={saving || Boolean(guest)}
            onChange={(schedule) => {
              const removed = plan.schedule.some(
                (item) => !schedule.some((next) => next.ceremony === item.ceremony),
              );
              if (
                removed &&
                plan.guests.length &&
                !window.confirm(
                  'Retirer cette cérémonie désaffectera les invités concernés, sans supprimer leurs fiches. Continuer ?',
                )
              )
                return;
              change(updateSchedule(plan, schedule));
              setFilter('all');
              setSelected([]);
              setBulk([]);
            }}
          />
        </div>
      </details>
      <section aria-label="Résumé de ma liste" className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-gray-900 p-4">
          <strong className="text-2xl">{summary.people}</strong>
          <p className="text-sm text-gray-300">personnes uniques</p>
        </div>
        <div className="rounded-xl bg-gray-900 p-4">
          <strong className="text-2xl">{summary.invitations}</strong>
          <p className="text-sm text-gray-300">
            {summary.invitations === 1 ? 'invitation prévue / foyer' : 'invitations prévues / foyers'}
          </p>
        </div>
        {summary.ceremonies.map((item) => (
          <div className="col-span-2 rounded-xl border border-gray-700 p-3 text-sm" key={item.ceremony}>
            <strong>{ceremonyLabels[item.ceremony]}</strong> · {item.date || 'Date à préciser'}
            <p className="mt-1 text-gray-300">
              {item.people} {item.people === 1 ? 'personne' : 'personnes'} · {item.invitations}{' '}
              {item.invitations === 1 ? 'invitation prévue' : 'invitations prévues'}
            </p>
          </div>
        ))}
      </section>
      <p className="text-xs leading-relaxed text-gray-400">
        Un foyer représente une invitation prévue. Les totaux par cérémonie ne s’additionnent pas : une même
        personne peut participer à plusieurs cérémonies. Ces comptes ne constituent pas une facturation.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          className={`${buttonClass} bg-violet-600`}
          disabled={saving || Boolean(guest)}
          onClick={() => {
            setGuest(newGuest());
            setError('');
          }}
        >
          Ajouter un invité / foyer
        </button>
        <button className={buttonClass} disabled={saving || Boolean(guest)} onClick={() => void save()}>
          {saving ? 'Enregistrement…' : 'Enregistrer ma liste'}
        </button>
        <button className={buttonClass} onClick={exportCsv}>
          Exporter ma liste
        </button>
      </div>
      <p role="status" className="text-sm text-violet-200">
        {message ||
          (dirty
            ? 'Modifications non enregistrées.'
            : version
              ? 'Liste enregistrée.'
              : 'Liste pas encore enregistrée.')}
      </p>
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
            setMessage('Vous pouvez maintenant enregistrer sans rattacher la demande.');
            try {
              sessionStorage.removeItem(handoffKey);
            } catch {
              /* Optional. */
            }
          }}
        >
          Continuer avec une liste indépendante
        </button>
      )}
      {authPrompt && (
        <section
          className="space-y-3 rounded-2xl border border-violet-400 p-4"
          aria-label="Sauvegarder ma liste privée"
        >
          <h2 className="font-bold">Conservez votre liste dans votre compte gratuit</h2>
          <p className="text-sm text-gray-300">
            En continuant, vous autorisez la conservation temporaire de ce brouillon dans cet onglet pendant
            une heure pour terminer la connexion. Sur un appareil partagé, exportez votre liste et fermez
            l’onglet après utilisation.
          </p>
          <button className={buttonClass} onClick={() => continueAuth('/auth/register')}>
            Créer mon accès et conserver le brouillon
          </button>{' '}
          <button className={buttonClass} onClick={() => continueAuth('/auth/login')}>
            Me connecter et conserver le brouillon
          </button>{' '}
          <button className={buttonClass} onClick={() => setAuthPrompt(false)}>
            Continuer sans sauvegarder
          </button>
        </section>
      )}
      {guest && (
        <GuestEntryForm
          guest={guest}
          setGuest={setGuest}
          plan={plan}
          onSubmit={submitGuest}
          onCancel={() => setGuest(null)}
        />
      )}
      <div className="space-y-3">
        <label className="block text-sm">
          Afficher les invités
          <select
            className={inputClass}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setSelected([]);
            }}
          >
            <option value="all">Toutes les cérémonies</option>
            <option value="unassigned">Affectation à préciser</option>
            {plan.schedule.map(({ ceremony }) => (
              <option value={ceremony} key={ceremony}>
                {ceremonyLabels[ceremony]}
              </option>
            ))}
          </select>
        </label>
        {groups.length > 0 && (
          <label className="block text-sm">
            Groupe
            <select
              className={inputClass}
              value={groupFilter}
              onChange={(event) => {
                setGroupFilter(event.target.value);
                setSelected([]);
              }}
            >
              <option value="">Tous les groupes</option>
              {groups.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
          </label>
        )}
        {visibleGuests.length > 0 && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={visibleGuests.every((item) => selected.includes(item.id))}
              onChange={(event) =>
                setSelected(event.target.checked ? visibleGuests.map((item) => item.id) : [])
              }
            />
            Sélectionner les foyers affichés
          </label>
        )}
        <p className="text-sm text-gray-300">
          {summary.unassigned} foyer(s) à affecter · {summary.missingPhones} téléphone(s) à compléter
        </p>
        {selected.length > 0 && (
          <fieldset className="rounded-xl border border-violet-700 p-3">
            <legend>{selected.length} fiche(s) sélectionnée(s)</legend>
            <p className="text-xs text-gray-300">Remplacer leurs affectations par :</p>
            {plan.schedule.map(({ ceremony }) => (
              <label className="flex min-h-11 items-center gap-2 text-sm" key={ceremony}>
                <input
                  type="checkbox"
                  checked={bulk.includes(ceremony)}
                  onChange={(event) =>
                    setBulk(
                      event.target.checked ? [...bulk, ceremony] : bulk.filter((item) => item !== ceremony),
                    )
                  }
                />
                {ceremonyLabels[ceremony]}
              </label>
            ))}
            <button
              className={buttonClass}
              disabled={saving || Boolean(guest)}
              onClick={() => {
                change(assignCeremonies(plan, selected, bulk));
                setSelected([]);
                setBulk([]);
              }}
            >
              Appliquer aux fiches sélectionnées
            </button>
          </fieldset>
        )}
        {!plan.guests.length && (
          <p className="rounded-xl border border-dashed border-gray-700 p-6 text-center text-gray-300">
            Commencez par les personnes que vous connaissez déjà. Vous pourrez compléter les détails plus
            tard.
          </p>
        )}
        {visibleGuests.map((item) => (
          <article key={item.id} className="rounded-xl border border-gray-700 p-4">
            <label className="flex min-h-11 items-center gap-3 break-words font-semibold">
              <input
                type="checkbox"
                checked={selected.includes(item.id)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id),
                  )
                }
              />
              {item.name}
            </label>
            <p className="text-sm text-gray-300">
              {item.people} personne(s) · {item.group || 'Sans groupe'}
            </p>
            <p className="mt-2 text-xs text-violet-200">
              {item.ceremonies.map((kind) => ceremonyLabels[kind]).join(' · ') || 'Affectation à préciser'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                className={buttonClass}
                disabled={saving || Boolean(guest)}
                onClick={() => setGuest({ ...item })}
              >
                Modifier {item.name}
              </button>
              <button
                className={buttonClass}
                disabled={saving}
                onClick={() => {
                  if (window.confirm(`Retirer ${item.name} de votre liste ?`)) {
                    change({ ...plan, guests: plan.guests.filter((entry) => entry.id !== item.id) });
                    setSelected(selected.filter((id) => id !== item.id));
                  }
                }}
              >
                Retirer
              </button>
            </div>
          </article>
        ))}
      </div>
      <div className="border-t border-gray-800 pt-5">
        <h2 className="font-bold">Prêt à préparer vos invitations ?</h2>
        <p className="mt-2 text-sm text-gray-300">
          L’organisation reste gratuite. Discutez de la création avec l’équipe lorsque vous le souhaitez.
        </p>
        <Link
          className={`${buttonClass} mt-3`}
          href="/demande?from=list"
          onClick={() => {
            try {
              sessionStorage.setItem(
                'eventia-planning-estimate-v1',
                JSON.stringify(planningEstimateContext(plan)),
              );
            } catch {
              /* The evaluation can still be completed manually. */
            }
          }}
        >
          Faire le point avec Eventia
        </Link>
      </div>
    </fieldset>
  );
}
