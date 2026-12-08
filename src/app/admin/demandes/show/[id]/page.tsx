'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Alert, Button, Card, Input, Select, Skeleton, Space, Tag, Typography, message } from 'antd';
import { ArrowLeftOutlined, PhoneOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { formatAcquisitionUsd } from '@/lib/acquisition/pricing';
import { TEAM_WHATSAPP_DIGITS } from '@/constants/contact';
import { whatsAppChatUrl } from '@/lib/whatsapp/admin-contact';

const { TextArea } = Input;

type Lead = { full_name: string; phone: string; phone_e164: string };
type Activity = { id: string; actor_id: string | null; activity_type: string; message: string | null; details: Record<string, unknown>; created_at: string };
type AcquisitionRequest = {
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
const briefLabels: Record<string, string> = {
  eventType: 'Événement',
  dateMode: 'Type de date',
  eventDate: 'Date',
  eventPeriod: 'Période envisagée',
  city: 'Ville',
  cityUnknown: 'Ville inconnue',
  budgetStatus: 'Budget prévisionnel',
  venueStatus: 'Réservation du lieu',
  venueAddress: 'Adresse du lieu',
  providerStatus: 'Prestataires principaux',
  guestListStatus: 'Liste d’invités',
  seatingStatus: 'Répartition par tables',
  quantityMode: 'Mode de quantité',
  quantity: 'Invitations',
  people: 'Personnes',
  couples: 'Couples',
  couplesUnknown: 'Couples inconnus',
  quantityMin: 'Minimum',
  quantityMax: 'Maximum',
  startTiming: 'Démarrage souhaité',
  ceremonies: 'Cérémonies',
  venues: 'Lieux et horaires',
  model: 'Modèle souhaité',
  colors: 'Couleurs',
  displayNames: 'Noms à afficher',
  age: 'Âge',
  eventTheme: 'Thème',
  organization: 'Organisation',
  speakers: 'Intervenants',
  photoNotes: 'Photos',
  invitationText: 'Texte',
  program: 'Programme',
  dressCode: 'Tenue',
  drinks: 'Boissons',
  music: 'Musique',
  rsvpDeadline: 'Date limite RSVP',
  guestListPlan: 'Liste d’invités',
  guestNotes: 'Invités et tables',
  notes: 'Précisions',
  preferredContactDate: 'Jour souhaité pour être contacté(e)',
  preferredContactTime: 'Heure souhaitée pour être contacté(e)',
};
const briefValueLabels: Record<string, Record<string, string>> = {
  budgetStatus: { defined: 'Déjà défini', in_progress: 'En cours', not_defined: 'Pas encore' },
  venueStatus: { reserved: 'Réservé', searching: 'En recherche', not_selected: 'Pas encore choisi' },
  providerStatus: { all_reserved: 'Tous réservés', some_reserved: 'Certains réservés', not_reserved: 'Aucun réservé' },
  guestListStatus: { ready: 'Prête', in_progress: 'En cours', not_started: 'À préparer' },
  seatingStatus: { assigned: 'Déjà répartis', in_progress: 'En cours', not_started: 'Pas encore' },
};

function leadOf(value: AcquisitionRequest['lead']): Lead | null {
  return Array.isArray(value) ? value[0] || null : value;
}

function referenceOf(id: string): string {
  return `EVT-${id.replaceAll('-', '').slice(0, 8).toUpperCase()}`;
}

function formatValue(value: unknown, field?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (Array.isArray(value)) {
    return value.map((item) => typeof item === 'object' && item !== null
      ? Object.entries(item).map(([key, child]) => `${briefLabels[key] || key} : ${formatValue(child, key)}`).join(' · ')
      : formatValue(item, field)).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value).map(([key, child]) => `${briefLabels[key] || key} : ${formatValue(child, key)}`).join('\n');
  }
  if (typeof value === 'string' && field && briefValueLabels[field]?.[value]) return briefValueLabels[field][value];
  return String(value);
}

function safeDateInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

export default function AcquisitionRequestDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const [request, setRequest] = useState<AcquisitionRequest | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [commercialStatus, setCommercialStatus] = useState('new');
  const [productionStatus, setProductionStatus] = useState('not_started');
  const [paymentStatus, setPaymentStatus] = useState('not_received');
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
      const detail = await detailResponse.json() as { request?: AcquisitionRequest; activities?: Activity[]; error?: string };
      const team = await teamResponse.json() as { assignees?: Assignee[]; error?: string };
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
  const whatsappUrl = useMemo(() => lead
    ? whatsAppChatUrl(TEAM_WHATSAPP_DIGITS, [
        `Bonjour ${lead.full_name},`,
        'Je vous contacte au sujet de votre demande de conception Eventia.',
        `Référence : ${request ? referenceOf(request.id) : ''}`,
      ].join('\n'))
    : null, [lead, request]);

  const save = async () => {
    if (!request) return;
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
          assignedTo,
          followUpAt: followUpAt ? new Date(`${followUpAt}T12:00:00.000Z`).toISOString() : null,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Impossible d’enregistrer le suivi.');
      setNote('');
      messageApi.success('Suivi de la demande enregistré.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Impossible d’enregistrer le suivi.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Skeleton active paragraph={{ rows: 10 }} />;
  if (!request) return <div>{contextHolder}<Alert type="error" showIcon message={error || 'Demande introuvable.'} /></div>;

  const amount = request.estimate_min_cents === null || request.estimate_max_cents === null
    ? 'À préciser'
    : request.estimate_min_cents === request.estimate_max_cents
      ? `${formatAcquisitionUsd(request.estimate_min_cents)}${request.provisional ? ' · estimation provisoire' : ''}`
      : `${formatAcquisitionUsd(request.estimate_min_cents)} – ${formatAcquisitionUsd(request.estimate_max_cents)}`;

  return (
    <div style={{ maxWidth: 1120, display: 'grid', gap: 20 }}>
      {contextHolder}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <Link href="/admin/demandes"><Button type="link" icon={<ArrowLeftOutlined />} style={{ paddingLeft: 0 }}>Demandes clients</Button></Link>
          <Typography.Title level={3} style={{ margin: 0 }}>{lead?.full_name || 'Prospect'} · {referenceOf(request.id)}</Typography.Title>
          <Typography.Text type="secondary">Reçue le {new Date(request.submitted_at).toLocaleString('fr-FR')}</Typography.Text>
        </div>
        <Space wrap>
          {lead?.phone_e164 && <a href={`tel:${lead.phone_e164}`}><Button icon={<PhoneOutlined />}>Appeler</Button></a>}
          {whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noreferrer"><Button type="primary" icon={<WhatsAppOutlined />} style={{ background: '#128C7E' }}>Contacter sur WhatsApp</Button></a>}
        </Space>
      </div>

      {error && <Alert type="error" showIcon message={error} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <Card title="Coordonnées" style={{ borderRadius: 16 }}>
          <Typography.Paragraph style={{ marginBottom: 8 }}><strong>{lead?.full_name || '—'}</strong></Typography.Paragraph>
          <Typography.Paragraph style={{ marginBottom: 0 }}>{lead?.phone || '—'}</Typography.Paragraph>
        </Card>
        <Card title="Estimation · non encaissée" style={{ borderRadius: 16 }}>
          <Typography.Title level={3} style={{ margin: 0 }}>{amount}</Typography.Title>
          <Typography.Text type="secondary">
            {request.quantity_min === null ? 'Quantité à préciser' : request.quantity_min === request.quantity_max
              ? `${request.quantity_min} invitation${request.quantity_min > 1 ? 's' : ''} × ${formatAcquisitionUsd(request.unit_price_cents)}`
              : `${request.quantity_min} à ${request.quantity_max} invitations`}
            {' · tarif '}{request.price_version}
          </Typography.Text>
          <div style={{ marginTop: 10 }}><Tag color={request.payment_status === 'paid' ? 'green' : request.payment_status === 'deposit_received' ? 'gold' : 'default'}>
            {request.payment_status === 'paid' ? 'Soldé' : request.payment_status === 'deposit_received' ? 'Acompte reçu' : 'Aucun paiement reçu'}
          </Tag></div>
        </Card>
      </div>

      <Card title="Brief transmis" extra={<Tag color={request.mode === 'full' ? 'purple' : 'blue'}>{request.mode === 'full' ? 'Demande complète' : 'Demande rapide'}</Tag>} style={{ borderRadius: 16 }}>
        <div style={{ display: 'grid', gap: 0 }}>
          {Object.entries(request.brief)
            .filter(([key]) => key !== 'skippedSteps')
            .map(([key, value]) => (
              <div key={key} style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 0.35fr) minmax(0, 1fr)', gap: 12, borderBottom: '1px solid #f0f0f0', padding: '11px 0' }}>
                <Typography.Text type="secondary">{briefLabels[key] || key}</Typography.Text>
                <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{formatValue(value, key)}</div>
              </div>
            ))}
          {Object.keys(request.brief).filter((key) => key !== 'skippedSteps').length === 0 && <Typography.Text type="secondary">Aucune précision métier renseignée.</Typography.Text>}
        </div>
      </Card>

      <Card title="Suivi commercial" style={{ borderRadius: 16 }}>
        <Alert
          type="info"
          showIcon
          message="Règle de conception"
          description="Une première version peut être présentée avant le paiement de l’acompte. Après présentation, ne pas poursuivre les modifications ni la finalisation avant sa réception. Son montant est à convenir avec le client."
          style={{ marginBottom: 18 }}
        />
        <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label>État commercial<Select value={commercialStatus} onChange={setCommercialStatus} options={commercialOptions} style={{ display: 'block', marginTop: 6, width: '100%' }} /></label>
          <label>Production<Select value={productionStatus} onChange={setProductionStatus} options={productionOptions} style={{ display: 'block', marginTop: 6, width: '100%' }} /></label>
          <label>Paiement<Select value={paymentStatus} onChange={setPaymentStatus} options={paymentOptions} style={{ display: 'block', marginTop: 6, width: '100%' }} /></label>
          <label>Responsable<Select allowClear value={assignedTo || undefined} onChange={(value) => setAssignedTo(value || null)} options={assignees.map((person) => ({ value: person.id, label: person.full_name || person.email || person.id }))} placeholder="Non attribué" style={{ display: 'block', marginTop: 6, width: '100%' }} /></label>
          <label>Prochaine relance<Input type="date" value={followUpAt} onChange={(event) => setFollowUpAt(event.target.value)} style={{ display: 'block', marginTop: 6 }} /></label>
        </div>
        <label style={{ display: 'block', marginTop: 16 }}>
          Note interne
          <TextArea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={3} placeholder="Échange, informations à demander, prochaine action…" style={{ marginTop: 6 }} />
        </label>
        <Button type="primary" loading={saving} onClick={() => void save()} style={{ marginTop: 14 }}>Enregistrer le suivi</Button>
      </Card>

      <Card title="Historique" style={{ borderRadius: 16 }}>
        {activities.length ? (
          <div style={{ display: 'grid', gap: 14 }}>
            {activities.map((activity) => (
              <div key={activity.id} style={{ borderLeft: '2px solid #c4b5fd', paddingLeft: 12 }}>
                <Typography.Text strong>
                  {activity.activity_type === 'submitted' ? 'Demande reçue' : activity.activity_type === 'note' ? 'Note interne' : 'Suivi mis à jour'}
                </Typography.Text>
                <Typography.Paragraph style={{ margin: '4px 0' }}>
                  {activity.message || (Object.keys(activity.details || {}).length ? formatValue(activity.details) : '')}
                </Typography.Paragraph>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>{new Date(activity.created_at).toLocaleString('fr-FR')}</Typography.Text>
              </div>
            ))}
          </div>
        ) : <Typography.Text type="secondary">Aucune activité pour le moment.</Typography.Text>}
      </Card>
    </div>
  );
}
