'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Button, Card, Input, Select, Skeleton, Table, Tag, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { formatAcquisitionUsd } from '@/lib/acquisition/pricing';

type Lead = { full_name: string; phone: string; phone_e164: string };
type AcquisitionRequest = {
  id: string;
  mode: 'quick' | 'full';
  brief: Record<string, unknown>;
  quantity_min: number | null;
  quantity_max: number | null;
  estimate_min_cents: number | null;
  estimate_max_cents: number | null;
  provisional: boolean;
  commercial_status: string;
  production_status: string;
  payment_status: string;
  submitted_at: string;
  lead: Lead | Lead[] | null;
};

const commercialLabels: Record<string, string> = {
  new: 'Nouveau',
  contacted: 'Contacté',
  discussion: 'En discussion',
  accepted: 'Accepté',
  lost: 'Perdu',
};

function leadOf(value: AcquisitionRequest['lead']): Lead | null {
  return Array.isArray(value) ? value[0] || null : value;
}

function referenceOf(id: string): string {
  return `EVT-${id.replaceAll('-', '').slice(0, 8).toUpperCase()}`;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

function amountLabel(request: AcquisitionRequest): string {
  if (request.estimate_min_cents === null || request.estimate_max_cents === null) return 'À préciser';
  if (request.estimate_min_cents === request.estimate_max_cents) {
    return `${formatAcquisitionUsd(request.estimate_min_cents)}${request.provisional ? ' · provisoire' : ''}`;
  }
  return `${formatAcquisitionUsd(request.estimate_min_cents)} – ${formatAcquisitionUsd(request.estimate_max_cents)}`;
}

export default function AcquisitionRequestsPage() {
  const [requests, setRequests] = useState<AcquisitionRequest[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    void fetch(`/api/acquisition/requests?${params.toString()}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json() as { requests?: AcquisitionRequest[]; error?: string };
        if (!response.ok) throw new Error(result.error || 'Impossible de charger les demandes.');
        if (active) setRequests(result.requests || []);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Impossible de charger les demandes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [status]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    if (!query) return requests;
    return requests.filter((request) => {
      const lead = leadOf(request.lead);
      const text = [
        request.id,
        lead?.full_name,
        lead?.phone,
        request.brief.eventType,
        request.brief.city,
      ].filter((value) => typeof value === 'string').join(' ').toLocaleLowerCase('fr');
      return text.includes(query);
    });
  }, [requests, search]);

  return (
    <div style={{ maxWidth: 1120, display: 'grid', gap: 20 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>Demandes clients</Typography.Title>
          <Typography.Text type="secondary">Projets transmis à l’équipe Eventia · estimation distincte des paiements reçus.</Typography.Text>
        </div>
        <Tag color="purple" style={{ margin: 0, padding: '6px 10px', borderRadius: 10 }}>
          {requests.length} demande{requests.length > 1 ? 's' : ''}
        </Tag>
      </div>

      <Card style={{ borderRadius: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nom, téléphone, événement ou ville"
            style={{ maxWidth: 360, borderRadius: 10 }}
          />
          <Select
            allowClear
            value={status}
            onChange={(value) => {
              setError('');
              setLoading(true);
              setStatus(value);
            }}
            placeholder="Tous les statuts"
            style={{ minWidth: 190 }}
            options={Object.entries(commercialLabels).map(([value, label]) => ({ value, label }))}
          />
        </div>
      </Card>

      {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}
      {loading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : (
        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 16, overflow: 'hidden' }}>
          <Table<AcquisitionRequest>
            rowKey="id"
            dataSource={filtered}
            pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
            scroll={{ x: 880 }}
            locale={{ emptyText: 'Aucune demande reçue.' }}
            columns={[
              {
                title: 'Prospect',
                key: 'lead',
                render: (_, request) => {
                  const lead = leadOf(request.lead);
                  return (
                    <Link href={`/admin/demandes/show/${request.id}`} style={{ color: 'inherit' }}>
                      <strong>{lead?.full_name || 'Nom indisponible'}</strong>
                      <br />
                      <Typography.Text type="secondary">{lead?.phone || '—'}</Typography.Text>
                    </Link>
                  );
                },
              },
              {
                title: 'Projet',
                key: 'project',
                render: (_, request) => (
                  <span>
                    {typeof request.brief.eventType === 'string' ? request.brief.eventType : 'Événement à préciser'}
                    <br />
                    <Typography.Text type="secondary">{request.mode === 'full' ? 'Complète' : 'Rapide'} · {typeof request.brief.city === 'string' ? request.brief.city : 'Ville inconnue'}</Typography.Text>
                  </span>
                ),
              },
              {
                title: 'Estimation · non encaissée',
                key: 'estimate',
                render: (_, request) => amountLabel(request),
              },
              {
                title: 'Suivi commercial',
                dataIndex: 'commercial_status',
                key: 'status',
                render: (value: string) => <Tag color={value === 'new' ? 'blue' : value === 'lost' ? 'default' : 'purple'}>{commercialLabels[value] || value}</Tag>,
              },
              {
                title: 'Paiement',
                dataIndex: 'payment_status',
                key: 'payment',
                render: (value: string) => value === 'paid' ? 'Soldé' : value === 'deposit_received' ? 'Acompte reçu' : 'Non reçu',
              },
              {
                title: 'Reçue le',
                dataIndex: 'submitted_at',
                key: 'date',
                render: (value: string) => dateLabel(value),
              },
              {
                title: '',
                key: 'action',
                render: (_, request) => (
                  <Link href={`/admin/demandes/show/${request.id}`}>
                    <Button type="link">Ouvrir · {referenceOf(request.id)}</Button>
                  </Link>
                ),
              },
            ]}
          />
        </Card>
      )}
    </div>
  );
}
