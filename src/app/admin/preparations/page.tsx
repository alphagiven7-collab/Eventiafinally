'use client';

import { useEffect, useState, type SetStateAction } from 'react';
import Link from 'next/link';
import DeleteRecords from '@/components/admin/DeleteRecords';
import {
  Checkbox,
  Grid,
  Alert,
  Button,
  Card,
  Input,
  Pagination,
  Select,
  Skeleton,
  Table,
  Tag,
  Typography,
} from 'antd';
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
  const screens = Grid.useBreakpoint();
  const refresh = () => {
    setSelected([]);
    setLoading(true);
    setRetry((v) => v + 1);
  };
  const [page, setPage] = useState(1),
    [filter, setFilter] = useState('all'),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<Preparation[]>([]),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const scope = JSON.stringify([page, filter, query]);
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const selected = selection.scope === scope ? selection.ids : [];
  const setSelected = (value: SetStateAction<string[]>) =>
    setSelection((previous) => ({
      scope,
      ids: typeof value === 'function' ? value(previous.scope === scope ? previous.ids : []) : value,
    }));
  useEffect(() => {
    let active = true;
    fetch(`/api/admin/preparations?${new URLSearchParams({ page: String(page), filter, search: query })}`, {
      cache: 'no-store',
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (active) {
          const lastPage = Math.max(1, Math.ceil(data.total / 20));
          if (page > lastPage) {
            setPage(lastPage);
            return;
          }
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
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <DeleteRecords kind="preparations" ids={selected} disabled={loading} onDeleted={refresh} />
          <Button onClick={() => setSelected([])}>Annuler la sélection</Button>
        </div>
      )}
      {loading ? (
        <Skeleton active />
      ) : (
        <Card styles={{ body: { padding: 0 } }}>
          {!screens.md ? (
            <div className="space-y-3 p-3">
              <Checkbox
                disabled={!rows.length}
                checked={rows.length > 0 && selected.length === rows.length}
                onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.owner_id) : [])}
              >
                Sélectionner cette page
              </Checkbox>
              {!rows.length && <p>Aucune préparation enregistrée.</p>}
              {rows.map((r) => (
                <article key={r.owner_id} className="space-y-3 rounded-xl border border-gray-200 p-3">
                  <Checkbox
                    aria-label={`Sélectionner ${r.full_name || 'la préparation'}`}
                    checked={selected.includes(r.owner_id)}
                    onChange={(e) =>
                      setSelected((v) =>
                        e.target.checked ? [...v, r.owner_id] : v.filter((id) => id !== r.owner_id),
                      )
                    }
                  >
                    <strong>{r.full_name || 'Compte sans nom'}</strong>
                  </Checkbox>
                  <p className="break-words text-sm">{r.phone || r.email}</p>
                  <p>
                    {r.people} personnes · {r.invitations} invitations prévues
                  </p>
                  <p>{r.next_date || 'Date à préciser'}</p>
                  <Tag color="purple">{guidanceLabels[r.category]}</Tag>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/admin/preparations/${r.owner_id}`}>
                      <Button>Ouvrir</Button>
                    </Link>
                    <DeleteRecords kind="preparations" ids={[r.owner_id]} onDeleted={refresh} />
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Table<Preparation>
              rowSelection={{ selectedRowKeys: selected, onChange: (keys) => setSelected(keys.map(String)) }}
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
                {
                  title: '',
                  key: 'actions',
                  render: (_, r) => (
                    <DeleteRecords kind="preparations" ids={[r.owner_id]} onDeleted={refresh} />
                  ),
                },
              ]}
            />
          )}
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
