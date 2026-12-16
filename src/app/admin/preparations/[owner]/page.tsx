'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import ResponsiveRecords from '@/components/admin/ResponsiveRecords';
import Link from 'next/link';
import { Alert, Button, Card, Checkbox, Input, Select, Skeleton, Table, Tabs, Tag, Typography } from 'antd';
import {
  ceremonyLabels,
  summarizeGuestPlan,
  tableOccupancy,
  type GuestPlan,
  type PlanningGuest,
} from '@/lib/guest-planning/model';
import CommercialContact from '@/components/admin/CommercialContact';
import { calculateAcquisitionEstimate } from '@/lib/acquisition/pricing';
import { acquisitionAmountLabel, acquisitionQuantityLabel } from '@/lib/acquisition/admin-presentation';
import { planningGuidance } from '@/lib/guest-planning/guidance';
import { acquisitionBriefLabels, formatAcquisitionBriefValue } from '@/lib/acquisition/admin-presentation';
import type { ImportPreview } from '@/lib/guest-planning/admin';
type Detail = {
  plan: {
    owner_id: string;
    document: GuestPlan;
    version: number;
    request_id: string | null;
    updated_at: string;
  };
  profile: { full_name: string; email: string };
  followup: { assigned_to: string | null; follow_up_at: string | null } | null;
  order: {
    id: string;
    quantity_min: number | null;
    quantity_max: number | null;
    estimate_min_cents: number | null;
    estimate_max_cents: number | null;
    provisional: boolean;
    brief: Record<string, unknown>;
    commercial_status: string;
    payment_status: string;
    lead: { full_name: string; phone: string } | { full_name: string; phone: string }[];
  } | null;
  team: { id: string; full_name: string }[];
  events: { id: string; title: string; guest_limit: number | null; is_blocked: boolean }[];
  imports: { ceremony: string; event_id: string }[];
  activities: {
    id: string;
    kind: string;
    note: string | null;
    details: Record<string, unknown>;
    created_at: string;
  }[];
};
export default function PreparationDetail() {
  const { owner } = useParams<{ owner: string }>();
  const [data, setData] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const [tab, setTab] = useState('summary'),
    [search, setSearch] = useState(''),
    [family, setFamily] = useState(''),
    [ceremony, setCeremony] = useState(''),
    [target, setTarget] = useState(''),
    [preview, setPreview] = useState<ImportPreview | null>(null);
  const [assignee, setAssignee] = useState<string | null>(null),
    [followup, setFollowup] = useState(''),
    [note, setNote] = useState(''),
    [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [orderOpen, setOrderOpen] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/preparations/${owner}`, { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setData(d);
      setAssignee(d.followup?.assigned_to || null);
      setFollowup(d.followup?.follow_up_at?.slice(0, 10) || '');
      const lead = Array.isArray(d.order?.lead) ? d.order.lead[0] : d.order?.lead;
      setName(lead?.full_name || d.profile.full_name || '');
      setPhone(lead?.phone || '');
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chargement impossible.');
    }
  }, [owner]);
  useEffect(() => {
    // Protected data is loaded asynchronously; no synchronous render-derived state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const pending = useRef(false);
  const act = async (body: Record<string, unknown>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const r = await fetch(`/api/admin/preparations/${owner}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await r.json();
      if (!r.ok) throw Error(result.error);
      if (body.action === 'preview') setPreview(result.result);
      else {
        setPreview(null);
        setStatus('Action enregistrée.');
        await load();
      }
      return { ok: true, value: result.result };
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action interrompue.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  if (!data)
    return (
      <div>
        {error ? (
          <Alert
            type="error"
            message={error}
            action={<Button onClick={() => void load()}>Réessayer</Button>}
          />
        ) : (
          <Skeleton active />
        )}
      </div>
    );
  const plan = data.plan.document,
    summary = summarizeGuestPlan(plan),
    guidance = planningGuidance(data.order?.brief || {}, {
      invitations: summary.invitations,
      people: summary.people,
      unassigned: summary.unassigned,
      missingPhones: summary.missingPhones,
      schedule: plan.schedule,
    });
  const savedLead = Array.isArray(data.order?.lead) ? data.order.lead[0] : data.order?.lead;
  const currentEstimate = summary.invitations
    ? calculateAcquisitionEstimate({ mode: 'exact', quantity: summary.invitations })
    : null;
  const estimateRequest = data.order || {
    id: data.plan.owner_id,
    brief: { weddingSchedule: plan.schedule },
    quantity_min: currentEstimate?.quantityMin ?? null,
    quantity_max: currentEstimate?.quantityMax ?? null,
    estimate_min_cents: currentEstimate?.totalMinCents ?? null,
    estimate_max_cents: currentEstimate?.totalMaxCents ?? null,
    provisional: true,
  };
  const guests = plan.guests.filter(
    (g) =>
      (!family || g.group === family) &&
      (!ceremony || g.ceremonies.includes(ceremony as (typeof g.ceremonies)[number])) &&
      `${g.name} ${g.group}`.toLocaleLowerCase('fr').includes(search.toLocaleLowerCase('fr')),
  );
  const sections = [
    {
      key: 'summary',
      label: 'Résumé',
      children: (
        <Card>
          <p>
            {summary.people} personnes uniques · {summary.invitations} invitations prévues
          </p>
          <p className="mt-3">
            {data.profile.email} · {phone || 'Téléphone à préciser'}
          </p>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-gray-500">Détail de l’accompagnement</summary>
            <p className="mt-2 text-sm">{guidance.action}</p>
          </details>
          <details className="mt-4">
            <summary>Réponses déclarées à l’évaluation</summary>
            <dl className="mt-3 space-y-3">
              {Object.entries(data.order?.brief || {})
                .filter(([key]) => key !== 'skippedSteps')
                .map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-sm text-gray-500">{acquisitionBriefLabels[key] || key}</dt>
                    <dd className="whitespace-pre-wrap break-words">
                      {formatAcquisitionBriefValue(value, key)}
                    </dd>
                  </div>
                ))}
            </dl>
          </details>
          {data.order && (
            <p className="mt-4">
              <Link href={`/admin/demandes/show/${data.order.id}`}>
                Ouvrir le suivi commercial · {data.order.commercial_status} · paiement{' '}
                {data.order.payment_status}
              </Link>
            </p>
          )}
          <details className="mt-4">
            <summary className="cursor-pointer py-2 text-sm text-gray-500">
              Créer ou rattacher une commande
            </summary>
            <Button
              className="mt-4"
              onClick={() => {
                setOrderOpen(!orderOpen);
                setConfirmed(false);
              }}
            >
              Créer une commande à partir de cette préparation
            </Button>
            {orderOpen && (
              <div className="mt-4 space-y-3">
                <Alert
                  type="info"
                  message="Confirmer la demande commerciale ne marque aucun paiement et ne débloque aucune invitation."
                />
                <p>
                  {summary.invitations} invitations prévues ·{' '}
                  {plan.schedule.map((s) => ceremonyLabels[s.ceremony]).join(' / ') ||
                    'Cérémonies à préciser'}
                </p>
                <label className="block">
                  Nom du contact
                  <Input
                    value={name}
                    disabled={Boolean(data.order)}
                    maxLength={100}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="block">
                  Téléphone international
                  <Input
                    value={phone}
                    disabled={Boolean(data.order)}
                    maxLength={30}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
                <Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}>
                  Le client a demandé à être contacté pour cette commande ; coordonnées vérifiées.
                </Checkbox>
                <Button
                  disabled={!confirmed}
                  loading={busy}
                  onClick={() =>
                    void act({
                      action: 'order',
                      version: data.plan.version,
                      name,
                      phone,
                      confirmed: true,
                    })
                  }
                >
                  Confirmer la demande commerciale
                </Button>
              </div>
            )}
          </details>
        </Card>
      ),
    },
    {
      key: 'guests',
      label: 'Invités',
      children: (
        <Card>
          <p className="mb-4 text-sm">
            Données privées : consultation réservée aux super-administrateurs pour l’accompagnement.
          </p>
          <div className="mb-4 flex flex-wrap gap-3">
            <Input
              placeholder="Rechercher un invité"
              aria-label="Rechercher un invité"
              style={{ maxWidth: 280 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              allowClear
              placeholder="Famille / groupe"
              style={{ minWidth: 180 }}
              value={family || undefined}
              onChange={(v) => setFamily(v || '')}
              options={[...new Set(plan.guests.map((g) => g.group).filter(Boolean))].map((value) => ({
                value,
                label: value,
              }))}
            />
            <Select
              allowClear
              placeholder="Cérémonie"
              style={{ minWidth: 180 }}
              value={ceremony || undefined}
              onChange={(v) => setCeremony(v || '')}
              options={plan.schedule.map((s) => ({
                value: s.ceremony,
                label: ceremonyLabels[s.ceremony],
              }))}
            />
          </div>
          <ResponsiveRecords
            items={guests}
            rowKey={(g) => g.id}
            renderCard={(g) => (
              <>
                <strong>{g.name}</strong>
                <p className="text-sm">
                  {g.people} personne(s){g.group ? ` · ${g.group}` : ''}
                </p>
                <p className="text-sm text-gray-500">
                  {g.ceremonies.map((c) => ceremonyLabels[c]).join(' · ') || 'Cérémonies non précisées'}
                </p>
                {g.phone && (
                  <details>
                    <summary className="min-h-11 cursor-pointer py-3 text-sm">Coordonnées</summary>
                    <p>{g.phone}</p>
                  </details>
                )}
              </>
            )}
          >
            <Table<PlanningGuest>
              rowKey="id"
              dataSource={guests}
              scroll={{ x: 650 }}
              columns={[
                { title: 'Invité', dataIndex: 'name' },
                { title: 'Personnes', dataIndex: 'people' },
                { title: 'Famille / groupe', dataIndex: 'group' },
                { title: 'Téléphone', dataIndex: 'phone' },
                {
                  title: 'Cérémonies',
                  key: 'ceremonies',
                  render: (_, g) => g.ceremonies.map((c) => ceremonyLabels[c]).join(' · '),
                },
              ]}
            />{' '}
          </ResponsiveRecords>
        </Card>
      ),
    },
    {
      key: 'tables',
      label: 'Cérémonies et tables',
      children: (
        <div className="space-y-4">
          {plan.schedule.map((s) => {
            const placement = plan.seating?.find((p) => p.ceremony === s.ceremony);
            return (
              <Card key={s.ceremony} title={ceremonyLabels[s.ceremony]}>
                <p>{s.date || 'Date inconnue'}</p>
                {placement?.enabled ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {placement.tables.map((t) => (
                      <div key={t.id} className="rounded-xl border border-violet-200 p-3">
                        <strong>{t.name}</strong>
                        <p>
                          {tableOccupancy(plan, placement, t.id)}
                          {t.capacity !== null ? ` / ${t.capacity}` : ''} places
                        </p>
                        <ul>
                          {placement.assignments
                            .filter((a) => a.tableId === t.id)
                            .map((a) => (
                              <li key={a.guestId}>{plan.guests.find((g) => g.id === a.guestId)?.name}</li>
                            ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-gray-500">Placement désactivé ; aucune table requise.</p>
                )}
              </Card>
            );
          })}
        </div>
      ),
    },
    {
      key: 'followup',
      label: 'Suivi',
      children: (
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <label>
              Responsable
              <Select
                allowClear
                style={{ width: '100%' }}
                value={assignee || undefined}
                onChange={(v) => setAssignee(v || null)}
                options={data.team.map((t) => ({ value: t.id, label: t.full_name }))}
              />
            </label>
            <label>
              Prochaine relance
              <Input type="date" value={followup} onChange={(e) => setFollowup(e.target.value)} />
            </label>
          </div>
          <label className="mt-4 block">
            Note interne
            <Input.TextArea
              rows={3}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <Button
            loading={busy}
            className="mt-4"
            onClick={() =>
              void act({
                action: 'followup',
                assignedTo: assignee,
                followUpAt: followup ? `${followup}T12:00:00.000Z` : null,
                note,
              }).then((result) => {
                if (result?.ok) setNote('');
              })
            }
          >
            Enregistrer le suivi
          </Button>
          <h3 className="mt-6 font-bold">Historique</h3>
          {data.activities.map((a) => (
            <div key={a.id} className="mt-3 border-l-2 border-violet-300 pl-3">
              <p>
                {new Date(a.created_at).toLocaleString('fr-FR')} ·{' '}
                {a.kind === 'import'
                  ? 'Import vers invitation'
                  : a.kind === 'order'
                    ? 'Demande commerciale'
                    : 'Suivi'}
              </p>
              <p>{a.note}</p>
              {a.kind === 'import' && (
                <p>
                  {String(a.details.added)} ajouté(s) · {String(a.details.skipped)} déjà transféré(s)
                </p>
              )}
            </div>
          ))}
        </Card>
      ),
    },
    {
      key: 'import',
      label: 'Import vers invitation',
      children: (
        <Card>
          <Alert
            type="info"
            message="Import contrôlé : aucune synchronisation automatique."
            description="Commande acceptée et acompte ou solde reçu, invitation débloquée du même propriétaire requis. Choisissez une invitation distincte pour chaque cérémonie. Les invités déjà transférés, même supprimés ensuite, ne sont ni recréés ni écrasés."
          />
          <div className="mt-4 space-y-3">
            <label className="block">
              Cérémonie
              <Select
                style={{ width: '100%' }}
                value={ceremony || undefined}
                onChange={(v) => {
                  setCeremony(v);
                  setPreview(null);
                  setConfirmed(false);
                }}
                options={plan.schedule.map((s) => ({
                  value: s.ceremony,
                  label: ceremonyLabels[s.ceremony],
                }))}
              />
            </label>
            <label className="block">
              Invitation cible
              <Select
                style={{ width: '100%' }}
                value={target || undefined}
                onChange={(v) => {
                  setTarget(v);
                  setPreview(null);
                  setConfirmed(false);
                }}
                options={data.events.map((e) => ({
                  value: e.id,
                  label: `${e.title}${e.is_blocked ? ' · bloquée' : (e.guest_limit || 3) <= 3 ? ' · à débloquer' : ''}`,
                }))}
              />
            </label>
            <p>
              <Link href="/admin/evenements">Gérer les invitations et leurs droits</Link>
              {data.order && (
                <>
                  {' '}
                  · <Link href={`/admin/demandes/show/${data.order.id}`}>Vérifier commande et paiement</Link>
                </>
              )}
            </p>
            <Button
              loading={busy}
              disabled={!ceremony || !target}
              onClick={() =>
                void act({ action: 'preview', version: data.plan.version, ceremony, eventId: target })
              }
            >
              Vérifier l’import
            </Button>
            {preview && (
              <div className="space-y-3">
                <Tag color="purple">{preview.title}</Tag>
                <p>
                  {preview.added} invitation(s) à ajouter · {preview.skipped} déjà transférée(s) ·{' '}
                  {preview.existing} existante(s) / {preview.limit} autorisées
                </p>
                <p>
                  Les tables sans capacité indiquée recevront le nombre de places importées. Les tables
                  existantes ne seront pas modifiées.
                </p>
                <ResponsiveRecords
                  items={preview.guests.map((g, index) => ({ ...g, previewKey: String(index) }))}
                  rowKey={(g) => g.previewKey}
                  renderCard={(g) => (
                    <>
                      <strong>{g.name}</strong>
                      <p className="text-sm">
                        {g.people} personne(s) · {g.table || 'Sans table'}
                      </p>
                    </>
                  )}
                >
                  <Table
                    rowKey={(_, index) => String(index)}
                    dataSource={preview.guests}
                    scroll={{ x: 500 }}
                    columns={[
                      { title: 'Invité', dataIndex: 'name' },
                      { title: 'Personnes', dataIndex: 'people' },
                      { title: 'Table', dataIndex: 'table', render: (v) => v || 'Sans table' },
                    ]}
                  />{' '}
                </ResponsiveRecords>
                <Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}>
                  Je confirme les destinataires, la cérémonie et les tables de cet import.
                </Checkbox>
                <Button
                  type="primary"
                  disabled={!confirmed || !preview.added}
                  loading={busy}
                  onClick={() =>
                    void act({
                      action: 'import',
                      version: preview.version,
                      ceremony: preview.ceremony,
                      eventId: preview.eventId,
                      confirmed: true,
                    })
                  }
                >
                  Confirmer l’import
                </Button>
              </div>
            )}
          </div>
        </Card>
      ),
    },
  ];
  return (
    <div className="space-y-5">
      <Link href="/admin/preparations">← Préparations gratuites</Link>
      <div>
        <Typography.Title level={3}>{data.profile.full_name || 'Préparation'}</Typography.Title>
        <Typography.Text type="secondary">
          {data.profile.email} · liste enregistrée le {new Date(data.plan.updated_at).toLocaleString('fr-FR')}
        </Typography.Text>
      </div>
      {error && <Alert type="error" message={error} />} {status && <Alert type="success" message={status} />}
      <Card style={{ borderRadius: 18, background: '#faf8ff' }}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Typography.Text type="secondary">
              {data.order ? 'Estimation enregistrée' : 'Simulation sur la liste actuelle, à confirmer'}
            </Typography.Text>
            <Typography.Title level={3} style={{ margin: '4px 0' }}>
              {acquisitionAmountLabel(estimateRequest)}
            </Typography.Title>
            <p className="text-sm text-gray-500">{acquisitionQuantityLabel(estimateRequest)}</p>
          </div>
          <Tag>{data.order ? 'Dossier commercial lié' : 'Préparation uniquement'}</Tag>
        </div>
      </Card>
      {data.order ? (
        <CommercialContact
          key={`${data.order.id}-${data.order.estimate_max_cents}`}
          name={savedLead?.full_name || data.profile.full_name || ''}
          phone={phone}
          request={data.order}
        />
      ) : (
        <p className="text-sm text-gray-500">
          Pour contacter ce client au sujet d’un prix, rattachez d’abord sa demande commerciale avec les
          coordonnées vérifiées.
        </p>
      )}
      <Tabs
        activeKey={tab}
        onChange={(key) => {
          setTab(key);
          setPreview(null);
          setConfirmed(false);
        }}
        items={[
          { key: 'summary', label: 'Projet', children: sections.find((s) => s.key === 'summary')?.children },
          {
            key: 'guests',
            label: 'Invités et tables',
            children: (
              <>
                {sections.find((s) => s.key === 'guests')?.children}
                <details className="mt-4">
                  <summary className="cursor-pointer py-3 text-sm text-gray-500">
                    Cérémonies et répartition des tables
                  </summary>
                  {sections.find((s) => s.key === 'tables')?.children}
                </details>
              </>
            ),
          },
          {
            key: 'followup',
            label: 'Suivi',
            children: (
              <>
                {sections.find((s) => s.key === 'followup')?.children}
                <details className="mt-4">
                  <summary className="cursor-pointer py-3 text-sm text-gray-500">
                    Importer vers une invitation
                  </summary>
                  {sections.find((s) => s.key === 'import')?.children}
                </details>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
