'use client';

import { useEffect, useMemo, useState, type SetStateAction } from 'react';
import Link from 'next/link';
import { guidanceLabels, type GuidanceCategory, type PlanningRow } from '@/lib/guest-planning/guidance';
import { ceremonyKinds, ceremonyLabels, type CeremonyKind } from '@/lib/guest-planning/model';
import DeleteRecords from '@/components/admin/DeleteRecords';
import {
  Button,
  Card,
  Checkbox,
  Grid,
  Input,
  Pagination,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import {
  acquisitionReference,
  acquisitionAmountLabel,
  acquisitionQuantityLabel,
  formatAcquisitionBriefValue,
} from '@/lib/acquisition/admin-presentation';
import { customerNextAction } from '@/lib/acquisition/admin-summary';

type Lead = { full_name: string; phone: string; phone_e164: string };
type AcquisitionRequest = PlanningRow & {
  follow_up_at: string | null;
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

export default function AcquisitionRequestsPage() {
  const screens = Grid.useBreakpoint();
  const [requests, setRequests] = useState<AcquisitionRequest[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>();
  const [guidance, setGuidance] = useState<GuidanceCategory>();
  const [ceremony, setCeremony] = useState<CeremonyKind>();
  const [unknownDates, setUnknownDates] = useState(false);
  const [soon, setSoon] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const scope = JSON.stringify([page, search, status, guidance, ceremony, overdue, unknownDates, soon, sort]);
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const selected = selection.scope === scope ? selection.ids : [];
  const setSelected = (value: SetStateAction<string[]>) =>
    setSelection((previous) => ({
      scope,
      ids: typeof value === 'function' ? value(previous.scope === scope ? previous.ids : []) : value,
    }));
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (guidance) params.set('guidance', guidance);
    if (ceremony) params.set('ceremony', ceremony);
    if (overdue) params.set('overdue', '1');
    if (unknownDates) params.set('dates', 'unknown');
    if (soon) params.set('sending', 'soon');
    params.set('sort', sort);
    params.set('page', String(page));
    params.set('pageSize', '20');
    void fetch(`/api/acquisition/requests?${params.toString()}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = (await response.json()) as {
          requests?: AcquisitionRequest[];
          total?: number;
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || 'Impossible de charger les demandes.');
        if (active) {
          const count = result.total || 0;
          setTotal(count);
          const lastPage = Math.max(1, Math.ceil(count / 20));
          if (page > lastPage) {
            setPage(lastPage);
            return;
          }
          setRequests(result.requests || []);
        }
      })
      .catch((reason: unknown) => {
        if (active)
          setError(reason instanceof Error ? reason.message : 'Impossible de charger les demandes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status, guidance, ceremony, overdue, unknownDates, soon, sort, page, reloadVersion]);

  const refresh = () => {
    setSelected([]);
    setError('');
    setLoading(true);
    setReloadVersion((value) => value + 1);
  };

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    if (!query) return requests;
    return requests.filter((request) => {
      const lead = leadOf(request.lead);
      const text = [
        request.id,
        acquisitionReference(request.id),
        lead?.full_name,
        lead?.phone,
        request.brief.eventType,
        request.brief.city,
      ]
        .filter((value) => typeof value === 'string')
        .join(' ')
        .toLocaleLowerCase('fr');
      return text.includes(query);
    });
  }, [requests, search]);

  return (
    <div style={{ maxWidth: 1120, display: 'grid', gap: 20 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            Demandes clients
          </Typography.Title>
          <Typography.Text type="secondary">Commandes et demandes à traiter</Typography.Text>
        </div>
        <Tag color="purple" style={{ margin: 0, padding: '6px 10px', borderRadius: 10 }}>
          {total} demande{total > 1 ? 's' : ''}
        </Tag>
      </div>

      <Card style={{ borderRadius: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher dans cette page"
            aria-label="Rechercher un nom, téléphone, événement, ville ou référence dans cette page"
            style={{ maxWidth: 360, borderRadius: 10 }}
          />
          <details>
            <summary className="cursor-pointer py-2 text-sm text-gray-500">Filtres et tri</summary>
            <div className="mt-3 flex flex-wrap gap-3">
              <Select
                allowClear
                value={status}
                onChange={(value) => {
                  setError('');
                  setLoading(true);
                  setPage(1);
                  setStatus(value);
                }}
                placeholder="Tous les statuts"
                style={{ minWidth: 190 }}
                options={Object.entries(commercialLabels).map(([value, label]) => ({ value, label }))}
              />
              <Select
                allowClear
                aria-label="Filtrer par accompagnement"
                value={guidance}
                placeholder="Tous les accompagnements"
                style={{ minWidth: 230 }}
                options={Object.entries(guidanceLabels).map(([value, label]) => ({ value, label }))}
                onChange={(value) => {
                  setGuidance(value);
                  setPage(1);
                  setLoading(true);
                  setError('');
                }}
              />
              <details style={{ flexBasis: '100%' }}>
                <summary style={{ cursor: 'pointer', padding: '8px 0' }}>
                  Dates, cérémonies et relances
                </summary>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, paddingTop: 8 }}>
                  <Select
                    allowClear
                    aria-label="Filtrer par cérémonie"
                    value={ceremony}
                    placeholder="Toutes les cérémonies"
                    style={{ minWidth: 200 }}
                    options={ceremonyKinds.map((value) => ({ value, label: ceremonyLabels[value] }))}
                    onChange={(value) => {
                      setCeremony(value);
                      setPage(1);
                      setLoading(true);
                      setError('');
                    }}
                  />
                  <Select
                    aria-label="Ordre des demandes"
                    value={sort}
                    style={{ minWidth: 210 }}
                    options={[
                      { value: 'recent', label: 'Demandes récentes' },
                      { value: 'ceremony', label: 'Prochaine cérémonie' },
                    ]}
                    onChange={(value) => {
                      setSort(value);
                      setPage(1);
                      setLoading(true);
                      setError('');
                    }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={overdue}
                      onChange={(event) => {
                        setOverdue(event.target.checked);
                        setPage(1);
                        setLoading(true);
                        setError('');
                      }}
                    />
                    Relances dues
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={unknownDates}
                      onChange={(event) => {
                        setUnknownDates(event.target.checked);
                        setPage(1);
                        setLoading(true);
                        setError('');
                      }}
                    />
                    Dates à préciser
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={soon}
                      onChange={(event) => {
                        setSoon(event.target.checked);
                        setPage(1);
                        setLoading(true);
                        setError('');
                      }}
                    />
                    Envoi souhaité sous 4 semaines
                  </label>
                </div>
              </details>
            </div>
          </details>
        </div>
      </Card>

      {error && (
        <div role="alert" style={{ color: '#b42318' }}>
          {error} <Button onClick={refresh}>Réessayer</Button>
        </div>
      )}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <DeleteRecords kind="requests" ids={selected} disabled={loading} onDeleted={refresh} />
          <Button onClick={() => setSelected([])}>Annuler la sélection</Button>
        </div>
      )}
      {loading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : (
        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 16, overflow: 'hidden' }}>
          {!screens.md ? (
            <div className="space-y-3 p-3">
              <Checkbox
                disabled={!filtered.length}
                checked={filtered.length > 0 && selected.length === filtered.length}
                onChange={(e) => setSelected(e.target.checked ? filtered.map((r) => r.id) : [])}
              >
                Sélectionner cette page
              </Checkbox>
              {!filtered.length && <p>Aucune demande reçue.</p>}
              {filtered.map((r) => (
                <article key={r.id} className="space-y-3 rounded-xl border border-gray-200 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <Checkbox
                      aria-label={`Sélectionner ${leadOf(r.lead)?.full_name || 'la demande'}`}
                      checked={selected.includes(r.id)}
                      onChange={(e) =>
                        setSelected((v) => (e.target.checked ? [...v, r.id] : v.filter((id) => id !== r.id)))
                      }
                    >
                      <strong>{leadOf(r.lead)?.full_name || 'Nom indisponible'}</strong>
                    </Checkbox>
                    <Tag>{commercialLabels[r.commercial_status] || r.commercial_status}</Tag>
                  </div>
                  <p className="text-sm">{leadOf(r.lead)?.phone}</p>
                  <p>
                    <strong>{acquisitionAmountLabel(r)}</strong> · {acquisitionQuantityLabel(r)}
                  </p>
                  <p className="text-sm">
                    {customerNextAction(r.commercial_status, r.payment_status, r.follow_up_at)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/admin/demandes/show/${r.id}`}>
                      <Button>Ouvrir</Button>
                    </Link>
                    <DeleteRecords kind="requests" ids={[r.id]} onDeleted={refresh} />
                  </div>
                </article>
              ))}
              <Pagination
                simple
                current={page}
                pageSize={20}
                total={total}
                hideOnSinglePage
                showSizeChanger={false}
                onChange={(p) => {
                  setLoading(true);
                  setPage(p);
                }}
              />
            </div>
          ) : (
            <Table<AcquisitionRequest>
              rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys.map(String)) }}
              rowKey="id"
              dataSource={filtered}
              pagination={{
                current: page,
                pageSize: 20,
                total,
                hideOnSinglePage: true,
                showSizeChanger: false,
                onChange: (nextPage) => {
                  setLoading(true);
                  setPage(nextPage);
                },
              }}
              scroll={{ x: 1000 }}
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
                  title: 'Quantité',
                  key: 'quantity',
                  render: (_, request) => (
                    <span className="text-sm">{acquisitionQuantityLabel(request)}</span>
                  ),
                },
                {
                  title: 'Estimation · non encaissée',
                  key: 'estimate',
                  render: (_, request) => acquisitionAmountLabel(request),
                },
                {
                  title: 'Suivi commercial',
                  dataIndex: 'commercial_status',
                  key: 'status',
                  render: (value: string) => (
                    <Tag color={value === 'new' ? 'blue' : value === 'lost' ? 'default' : 'purple'}>
                      {commercialLabels[value] || value}
                    </Tag>
                  ),
                },
                {
                  title: 'Envoi souhaité',
                  key: 'sending',
                  render: (_, request) =>
                    formatAcquisitionBriefValue(request.brief.invitationSendTiming, 'invitationSendTiming'),
                },
                {
                  title: 'Prochaine action',
                  key: 'next',
                  render: (_, request) => (
                    <span className="text-sm">
                      {customerNextAction(
                        request.commercial_status,
                        request.payment_status,
                        request.follow_up_at,
                      )}
                    </span>
                  ),
                },
                {
                  title: '',
                  key: 'action',
                  render: (_, request) => (
                    <Space wrap>
                      <Link href={`/admin/demandes/show/${request.id}`}>
                        <Button type="link">Ouvrir</Button>
                      </Link>
                      <DeleteRecords kind="requests" ids={[request.id]} onDeleted={refresh} />
                    </Space>
                  ),
                },
              ]}
            />
          )}
        </Card>
      )}
    </div>
  );
}
