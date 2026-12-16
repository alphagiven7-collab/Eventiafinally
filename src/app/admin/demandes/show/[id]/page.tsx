'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import CommercialContact from '@/components/admin/CommercialContact';
import type { PlanningRow } from '@/lib/guest-planning/guidance';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Button, Card, Input, Select, Skeleton, Space, Tag, Tabs, Typography, message } from 'antd';
import { ArrowLeftOutlined, PhoneOutlined } from '@ant-design/icons';
import { DeleteAcquisitionRequestButton } from '@/components/admin/DeleteAcquisitionRequestButton';
import {
  acquisitionAmountLabel,
  acquisitionBriefLabels,
  acquisitionQuantityLabel,
  acquisitionReference,
  formatAcquisitionBriefValue,
} from '@/lib/acquisition/admin-presentation';

const { TextArea } = Input;

type Lead = { full_name: string; phone: string; phone_e164: string };
type Activity = {
  id: string;
  actor_id: string | null;
  activity_type: string;
  message: string | null;
  details: Record<string, unknown>;
  created_at: string;
};
type AcquisitionRequest = PlanningRow & {
  id: string;
  lead: Lead | Lead[] | null;
  mode: 'quick' | 'full';
  brief: Record<string, unknown>;
  price_version: string;
  unit_price_cents: number;
  quantity_min: number | null;
  quantity_max: number | null;
  estimate_min_cents: number | null;
  estimate_max_cents: number | null;
  provisional: boolean;
  commercial_status: string;
  production_status: string;
  payment_status: string;
  payment_received_cents: number | null;
  payment_currency: string | null;
  assigned_to: string | null;
  follow_up_at: string | null;
  submitted_at: string;
};
type Assignee = { id: string; full_name: string | null; email: string | null; role: string };

const commercialOptions = [
  { value: 'new', label: 'Nouveau' },
  { value: 'contacted', label: 'Contacté' },
  { value: 'discussion', label: 'En discussion' },
  { value: 'accepted', label: 'Accepté' },
  { value: 'lost', label: 'Perdu' },
];
const productionOptions = [
  { value: 'not_started', label: 'Pas commencé' },
  { value: 'draft_presented', label: 'Premier brouillon présenté' },
  { value: 'in_design', label: 'En conception' },
  { value: 'finalized', label: 'Finalisé' },
];
const paymentOptions = [
  { value: 'not_received', label: 'Non reçu' },
  { value: 'deposit_received', label: 'Acompte reçu' },
  { value: 'paid', label: 'Soldé' },
];
const paymentCurrencyOptions = [
  { value: 'USD', label: 'USD · Dollar américain' },
  { value: 'CDF', label: 'CDF · Franc congolais' },
];
function leadOf(value: AcquisitionRequest['lead']): Lead | null {
  return Array.isArray(value) ? value[0] || null : value;
}

function safeDateInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function parseReceivedAmount(value: string): number | null {
  const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents > 0 && cents <= 2_147_483_647 ? cents : null;
}

export default function AcquisitionRequestDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const savePending = useRef(false);
  const [request, setRequest] = useState<AcquisitionRequest | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [commercialStatus, setCommercialStatus] = useState('new');
  const [productionStatus, setProductionStatus] = useState('not_started');
  const [paymentStatus, setPaymentStatus] = useState('not_received');
  const [paymentReceived, setPaymentReceived] = useState('');
  const [paymentCurrency, setPaymentCurrency] = useState<string>();
  const [assignedTo, setAssignedTo] = useState<string | null>(null);
  const [followUpAt, setFollowUpAt] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [messageApi, contextHolder] = message.useMessage();

  const load = useCallback(async () => {
    try {
      const [detailResponse, teamResponse] = await Promise.all([
        fetch(`/api/acquisition/requests/${id}`, { cache: 'no-store' }),
        fetch('/api/acquisition/requests?assignees=1', { cache: 'no-store' }),
      ]);
      const detail = (await detailResponse.json()) as {
        request?: AcquisitionRequest;
        activities?: Activity[];
        error?: string;
      };
      const team = (await teamResponse.json()) as { assignees?: Assignee[]; error?: string };
      if (!detailResponse.ok) throw new Error(detail.error || 'Impossible de charger cette demande.');
      if (!teamResponse.ok) throw new Error(team.error || 'Impossible de charger l’équipe.');
      const record = detail.request;
      if (!record) throw new Error('Demande introuvable.');
      setRequest(record);
      setActivities(detail.activities || []);
      setAssignees(team.assignees || []);
      setCommercialStatus(record.commercial_status);
      setProductionStatus(record.production_status);
      setPaymentStatus(record.payment_status);
      setPaymentReceived(
        record.payment_received_cents == null
          ? ''
          : (record.payment_received_cents / 100).toFixed(2).replace('.', ','),
      );
      setPaymentCurrency(record.payment_currency || undefined);
      setAssignedTo(record.assigned_to);
      setFollowUpAt(safeDateInput(record.follow_up_at));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible de charger cette demande.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    // Load protected data after the page mounts; the state updates follow the network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const lead = request ? leadOf(request.lead) : null;

  const save = async () => {
    if (!request || savePending.current) return;
    let paymentChanges: { paymentReceivedCents?: number | null; paymentCurrency?: string | null } = {};
    if (paymentStatus === 'paid') {
      if (paymentReceived.trim() || paymentCurrency) {
        const cents = parseReceivedAmount(paymentReceived);
        if (cents === null || (paymentCurrency !== 'USD' && paymentCurrency !== 'CDF')) {
          setError(
            'Indiquez un montant encaissé positif avec au plus deux décimales et choisissez la devise, ou laissez les deux champs vides.',
          );
          return;
        }
        paymentChanges = { paymentReceivedCents: cents, paymentCurrency };
      } else if (request.payment_received_cents != null && request.payment_currency) {
        paymentChanges = { paymentReceivedCents: null, paymentCurrency: null };
      }
    }
    savePending.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/acquisition/requests/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commercialStatus,
          productionStatus,
          paymentStatus,
          ...paymentChanges,
          assignedTo,
          followUpAt: followUpAt ? new Date(`${followUpAt}T12:00:00.000Z`).toISOString() : null,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Impossible d’enregistrer le suivi.');
      setNote('');
      messageApi.success('Suivi de la demande enregistré.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible d’enregistrer le suivi.');
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  };

  if (loading) return <Skeleton active paragraph={{ rows: 10 }} />;
  if (!request)
    return (
      <div>
        {contextHolder}
        <Alert type="error" showIcon message={error || 'Demande introuvable.'} />
      </div>
    );

  const amount = acquisitionAmountLabel(request);
  const projectFields = [
    'displayNames',
    'weddingSchedule',
    'invitationSendTiming',
    'guestListPreparation',
    'venues',
    'planningGoal',
  ];

  return (
    <div style={{ maxWidth: 1120, display: 'grid', gap: 20 }}>
      {contextHolder}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div>
          <Link href="/admin/demandes">
            <Button type="link" icon={<ArrowLeftOutlined />} style={{ paddingLeft: 0 }}>
              Demandes clients
            </Button>
          </Link>
          <Typography.Title level={3} style={{ margin: 0 }}>
            {lead?.full_name || 'Prospect'} · {acquisitionReference(request.id)}
          </Typography.Title>
          <Typography.Text type="secondary">
            Reçue le {new Date(request.submitted_at).toLocaleString('fr-FR')}
          </Typography.Text>
        </div>
        <Space wrap>
          {lead?.phone_e164 && (
            <a href={`tel:${lead.phone_e164}`}>
              <Button icon={<PhoneOutlined />}>Appeler</Button>
            </a>
          )}

          <details>
            <summary className="cursor-pointer px-3 py-2 text-sm text-gray-500">Autres actions</summary>
            <DeleteAcquisitionRequestButton
              requestId={request.id}
              prospectName={lead?.full_name || 'Prospect'}
              disabled={saving}
              onDeleted={() => router.replace('/admin/demandes')}
            />
          </details>
        </Space>
      </div>

      {error && <Alert type="error" showIcon message={error} />}

      <Card style={{ borderRadius: 18, background: '#faf8ff' }}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Typography.Text type="secondary">Estimation indicative · non encaissée</Typography.Text>
            <Typography.Title level={3} style={{ margin: '4px 0' }}>
              {amount}
            </Typography.Title>
            <p className="text-sm text-gray-500">{acquisitionQuantityLabel(request)}</p>
          </div>
          <Space wrap>
            <Tag color="purple">
              {commercialOptions.find((o) => o.value === request.commercial_status)?.label ||
                request.commercial_status}
            </Tag>
            <Tag>
              {paymentOptions.find((o) => o.value === request.payment_status)?.label ||
                request.payment_status}
            </Tag>
          </Space>
        </div>
      </Card>
      <CommercialContact
        key={`${request.id}-${request.submitted_at}-${request.estimate_max_cents}-${request.commercial_status}`}
        name={lead?.full_name || ''}
        phone={lead?.phone_e164 || ''}
        request={request}
      />
      <Tabs
        items={[
          {
            key: 'project',
            label: 'Projet',
            children: (
              <>
                <Card
                  title="Réponses et informations déclarées"
                  extra={
                    <Tag color={request.mode === 'full' ? 'purple' : 'blue'}>
                      {request.mode === 'full' ? 'Dossier détaillé' : 'Évaluation'}
                    </Tag>
                  }
                  style={{ borderRadius: 16 }}
                >
                  <div style={{ display: 'grid', gap: 0 }}>
                    {Object.entries(request.brief)
                      .filter(([key]) => projectFields.includes(key))
                      .map(([key, value]) => (
                        <div
                          key={key}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
                            gap: 12,
                            borderBottom: '1px solid #f0f0f0',
                            padding: '11px 0',
                          }}
                        >
                          <Typography.Text type="secondary">
                            {acquisitionBriefLabels[key] || key}
                          </Typography.Text>
                          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                            {formatAcquisitionBriefValue(value, key)}
                          </div>
                        </div>
                      ))}
                    {Object.keys(request.brief).filter((key) => key !== 'skippedSteps').length === 0 && (
                      <Typography.Text type="secondary">Aucune précision métier renseignée.</Typography.Text>
                    )}
                    <details className="mt-4">
                      <summary className="cursor-pointer py-2 text-sm text-gray-500">
                        Toutes les autres réponses
                      </summary>
                      <dl className="mt-2 space-y-3">
                        {Object.entries(request.brief)
                          .filter(([key]) => key !== 'skippedSteps' && !projectFields.includes(key))
                          .map(([key, value]) => (
                            <div key={key}>
                              <dt className="text-xs text-gray-500">{acquisitionBriefLabels[key] || key}</dt>
                              <dd className="whitespace-pre-wrap break-words text-sm">
                                {formatAcquisitionBriefValue(value, key)}
                              </dd>
                            </div>
                          ))}
                      </dl>
                    </details>
                    <details className="mt-4">
                      <summary className="cursor-pointer text-xs text-gray-400">
                        Référence et informations techniques
                      </summary>
                      <p className="mt-2 text-xs">
                        {acquisitionReference(request.id)} · tarif {request.price_version} · reçue le{' '}
                        {new Date(request.submitted_at).toLocaleString('fr-FR')}
                      </p>
                    </details>
                  </div>
                </Card>
              </>
            ),
          },
          {
            key: 'guests',
            label: 'Invités et tables',
            children: (
              <Card>
                <p className="text-sm text-gray-500">
                  {request.list_invitations == null
                    ? 'Aucune liste de préparation liée à cette demande.'
                    : `${request.list_people} personnes uniques · ${request.list_invitations} invitations prévues.`}
                </p>
                <p className="mt-3 text-sm">
                  La liste et les tables sont consultables dans les préparations liées à ce dossier.
                </p>
                <Link href="/admin/preparations">
                  <Button className="mt-4">Ouvrir les préparations</Button>
                </Link>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-gray-500">Détail par cérémonie</summary>
                  {request.list_ceremony_counts?.map((c) => (
                    <p className="mt-2 text-sm" key={c.ceremony}>
                      {formatAcquisitionBriefValue(c.ceremony, 'ceremony')} · {c.people} personnes ·{' '}
                      {c.invitations} invitations prévues
                    </p>
                  ))}
                </details>
              </Card>
            ),
          },
          {
            key: 'followup',
            label: 'Suivi',
            children: (
              <>
                <Card title="Suivi commercial" style={{ borderRadius: 16 }}>
                  <details className="mb-4">
                    <summary className="cursor-pointer text-sm text-gray-500">
                      Conditions de conception
                    </summary>
                    <p className="mt-2 text-sm">
                      Une première version peut précéder l’acompte. Les modifications et la finalisation
                      attendent sa réception ; montant à convenir avec le client.
                    </p>
                  </details>
                  <div
                    style={{
                      display: 'grid',
                      gap: 14,
                      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
                    }}
                  >
                    <label>
                      État commercial
                      <Select
                        value={commercialStatus}
                        onChange={setCommercialStatus}
                        options={commercialOptions}
                        style={{ display: 'block', marginTop: 6, width: '100%' }}
                      />
                    </label>
                    <label>
                      Production
                      <Select
                        value={productionStatus}
                        onChange={setProductionStatus}
                        options={productionOptions}
                        style={{ display: 'block', marginTop: 6, width: '100%' }}
                      />
                    </label>
                    <label>
                      Paiement
                      <Select
                        value={paymentStatus}
                        onChange={setPaymentStatus}
                        options={paymentOptions}
                        style={{ display: 'block', marginTop: 6, width: '100%' }}
                      />
                    </label>
                    {paymentStatus === 'paid' && (
                      <>
                        <label>
                          Total réellement encaissé (facultatif)
                          <Input
                            value={paymentReceived}
                            onChange={(event) => setPaymentReceived(event.target.value)}
                            inputMode="decimal"
                            maxLength={11}
                            aria-describedby="payment-total-help"
                            style={{ display: 'block', marginTop: 6 }}
                          />
                          <Typography.Text id="payment-total-help" type="secondary">
                            Somme reçue, acomptes et solde compris. L’estimation est indiquée séparément.
                          </Typography.Text>
                        </label>
                        <label>
                          Devise du paiement (facultatif)
                          <Select
                            allowClear
                            value={paymentCurrency}
                            onChange={setPaymentCurrency}
                            options={paymentCurrencyOptions}
                            placeholder="Choisir la devise"
                            aria-label="Devise du paiement"
                            style={{ display: 'block', marginTop: 6, width: '100%' }}
                          />
                        </label>
                      </>
                    )}
                    <label>
                      Responsable
                      <Select
                        allowClear
                        value={assignedTo || undefined}
                        onChange={(value) => setAssignedTo(value || null)}
                        options={assignees.map((person) => ({
                          value: person.id,
                          label: person.full_name || person.email || person.id,
                        }))}
                        placeholder="Non attribué"
                        style={{ display: 'block', marginTop: 6, width: '100%' }}
                      />
                    </label>
                    <label>
                      Prochaine relance
                      <Input
                        type="date"
                        value={followUpAt}
                        onChange={(event) => setFollowUpAt(event.target.value)}
                        style={{ display: 'block', marginTop: 6 }}
                      />
                    </label>
                  </div>
                  <label style={{ display: 'block', marginTop: 16 }}>
                    Note interne
                    <TextArea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      maxLength={2000}
                      rows={3}
                      placeholder="Échange, informations à demander, prochaine action…"
                      style={{ marginTop: 6 }}
                    />
                  </label>
                  <Button
                    type="primary"
                    loading={saving}
                    onClick={() => void save()}
                    style={{ marginTop: 14 }}
                  >
                    Enregistrer le suivi
                  </Button>
                </Card>

                <details>
                  <summary className="cursor-pointer py-3 text-sm text-gray-500">
                    Historique des échanges et modifications
                  </summary>
                  <Card style={{ borderRadius: 16 }}>
                    {activities.length ? (
                      <div style={{ display: 'grid', gap: 14 }}>
                        {activities.map((activity) => (
                          <div key={activity.id} style={{ borderLeft: '2px solid #c4b5fd', paddingLeft: 12 }}>
                            <Typography.Text strong>
                              {activity.activity_type === 'submitted'
                                ? 'Demande reçue'
                                : activity.activity_type === 'note'
                                  ? 'Note interne'
                                  : 'Suivi mis à jour'}
                            </Typography.Text>
                            <Typography.Paragraph style={{ margin: '4px 0' }}>
                              {activity.message ||
                                (Object.keys(activity.details || {}).length
                                  ? formatAcquisitionBriefValue(activity.details)
                                  : '')}
                            </Typography.Paragraph>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {new Date(activity.created_at).toLocaleString('fr-FR')}
                            </Typography.Text>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <Typography.Text type="secondary">Aucune activité pour le moment.</Typography.Text>
                    )}
                  </Card>
                </details>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
