'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Card, Input, Pagination, Select, Skeleton, Table, Tag, Typography } from 'antd';
import { guidanceLabels, type GuidanceCategory } from '@/lib/guest-planning/guidance';
import { ceremonyLabels, type WeddingSchedule } from '@/lib/guest-planning/model';
type Preparation = {
  owner_id: string;
  request_id: string | null;
  order_created_at: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  invitations: number;
  people: number;
  next_date: string | null;
  category: GuidanceCategory;
  follow_up_at: string | null;
  schedule: WeddingSchedule;
};
export default function PreparationsPage() {
  const [page, setPage] = useState(1),
    [filter, setFilter] = useState('all'),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<Preparation[]>([]),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    fetch(`/api/admin/preparations?${new URLSearchParams({ page: String(page), filter, search: query })}`, {
      cache: 'no-store',
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (active) {
          setRows(data.items);
          setTotal(data.total);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, filter, query, retry]);
  return (
    <div className="space-y-5">
      <div>
        <Typography.Title level={3}>Préparations gratuites</Typography.Title>
        <Typography.Text type="secondary">
          Listes enregistrées, distinctes des commandes et des paiements.
        </Typography.Text>
      </div>
      <Card>
        <form
          className="flex flex-wrap gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search);
            setPage(1);
            setLoading(true);
            setRetry(retry + 1);
          }}
        >
          <Input
            aria-label="Rechercher une préparation"
            style={{ maxWidth: 320 }}
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nom, email ou téléphone"
          />
          <Button htmlType="submit">Rechercher</Button>
          <details>
            <summary className="cursor-pointer py-2 text-sm text-gray-500">Filtres</summary>
            <Select
              aria-label="Filtrer les préparations"
              value={filter}
              style={{ minWidth: 240 }}
              options={[
                { value: 'all', label: 'Toutes les préparations' },
                ...Object.entries(guidanceLabels).map(([value, label]) => ({ value, label })),
                { value: 'unknown_dates', label: 'Dates à préciser' },
                { value: 'help', label: 'Demande d’aide' },
                { value: 'overdue', label: 'Relances dues' },
              ]}
              onChange={(v) => {
                setFilter(v);
                setPage(1);
                setLoading(true);
              }}
            />
          </details>
        </form>
      </Card>
      {error && (
        <Alert
          type="error"
          message={error}
          action={
            <Button
              onClick={() => {
                setLoading(true);
                setRetry(retry + 1);
              }}
            >
              Réessayer
            </Button>
          }
        />
      )}
      {loading ? (
        <Skeleton active />
      ) : (
        <Card styles={{ body: { padding: 0 } }}>
          <Table<Preparation>
            rowKey="owner_id"
            dataSource={rows}
            pagination={false}
            scroll={{ x: 850 }}
            columns={[
              {
                title: 'Contact',
                key: 'contact',
                render: (_, r) => (
                  <Link href={`/admin/preparations/${r.owner_id}`}>
                    <strong>{r.full_name || 'Compte sans nom'}</strong>
                    <br />
                    {r.phone || r.email}
                    {r.order_created_at && (
                      <>
                        <br />
                        <Tag>Commande créée</Tag>
                      </>
                    )}
                  </Link>
                ),
              },
              {
                title: 'Cérémonies',
                key: 'ceremonies',
                render: (_, r) => (
                  <span>
                    {r.next_date || 'Date à préciser'}
                    <br />
                    <Typography.Text type="secondary">
                      {r.schedule.map((s) => ceremonyLabels[s.ceremony]).join(' · ') || 'Non précisées'}
                    </Typography.Text>
                  </span>
                ),
              },
              {
                title: 'Liste',
                key: 'counts',
                render: (_, r) => (
                  <span>
                    {r.people} personnes
                    <br />
                    {r.invitations} invitations prévues
                  </span>
                ),
              },
              {
                title: 'Situation',
                key: 'advice',
                render: (_, r) => <Tag color="purple">{guidanceLabels[r.category]}</Tag>,
              },
              {
                title: 'Relance',
                key: 'followup',
                render: (_, r) =>
                  r.follow_up_at ? new Date(r.follow_up_at).toLocaleDateString('fr-FR') : '—',
              },
            ]}
          />
          <Pagination
            style={{ padding: 16 }}
            current={page}
            pageSize={20}
            total={total}
            showSizeChanger={false}
            hideOnSinglePage
            onChange={(p) => {
              setPage(p);
              setLoading(true);
            }}
          />
        </Card>
      )}
    </div>
  );
}
