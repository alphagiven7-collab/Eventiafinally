'use client';

import ResponsiveRecords from '@/components/admin/ResponsiveRecords';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { App, Button, Card, Progress, Skeleton, Table, Tag, Typography } from 'antd';
import type { TableColumnsType } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { createClient } from '@/lib/supabase/client';
import { isSupabaseReady } from '@/config/supabase';

type InvitationStats = {
  id: string;
  title: string;
  slug: string;
  event_type: string | null;
  event_date: string | null;
  is_published: boolean;
  is_blocked: boolean;
  view_count: number | null;
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  wedding: 'Mariage',
  mariage: 'Mariage',
  birthday: 'Anniversaire',
  anniversaire: 'Anniversaire',
  baby_shower: 'Baby shower',
  'baby shower': 'Baby shower',
  graduation: 'Diplôme',
  diploma: 'Diplôme',
  corporate: 'Événement professionnel',
  engagement: 'Fiançailles',
  religious: 'Événement religieux',
};

function eventTypeLabel(value?: string | null): string {
  if (!value) return 'Non précisé';
  return EVENT_TYPE_LABELS[value.toLowerCase()] || value;
}

function VisitesView() {
  const { message } = App.useApp();
  const [events, setEvents] = useState<InvitationStats[]>([]);
  const [loading, setLoading] = useState(isSupabaseReady());

  const load = useCallback(async () => {
    if (!isSupabaseReady()) return;
    setLoading(true);
    const { data, error } = await createClient()
      .from('events')
      .select('id, title, slug, event_type, event_date, is_published, is_blocked, view_count')
      .order('view_count', { ascending: false });

    if (error) {
      message.error(`Impossible de charger les statistiques de visites : ${error.message}`);
      setLoading(false);
      return;
    }

    setEvents((data || []) as InvitationStats[]);
    setLoading(false);
  }, [message]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const publicEvents = useMemo(
    () => events.filter((event) => event.is_published && !event.is_blocked),
    [events],
  );
  const totalViews = publicEvents.reduce((sum, event) => sum + (event.view_count || 0), 0);
  const viewedInvitations = publicEvents.filter((event) => (event.view_count || 0) > 0).length;
  const categoryViews = useMemo(() => {
    const totals = new Map<string, number>();
    publicEvents.forEach((event) => {
      const label = eventTypeLabel(event.event_type);
      totals.set(label, (totals.get(label) || 0) + (event.view_count || 0));
    });
    return [...totals.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  }, [publicEvents]);
  const maxCategoryViews = Math.max(1, ...categoryViews.map((item) => item.count));

  const columns: TableColumnsType<InvitationStats> = [
    {
      title: 'Invitation',
      key: 'invitation',
      render: (_, event) => (
        <div style={{ display: 'grid', gap: 2 }}>
          <Typography.Text strong>{event.title || 'Sans titre'}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {event.event_date ? new Date(event.event_date).toLocaleDateString('fr-FR') : 'Date non précisée'}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Type d’événement',
      dataIndex: 'event_type',
      key: 'event_type',
      render: (type: string | null) => eventTypeLabel(type),
    },
    {
      title: 'Statut',
      key: 'status',
      render: (_, event) => {
        if (event.is_blocked) return <Tag color="red">Bloquée</Tag>;
        if (event.is_published) return <Tag color="green">Publiée</Tag>;
        return <Tag color="gold">Brouillon</Tag>;
      },
    },
    {
      title: 'Ouvertures',
      dataIndex: 'view_count',
      key: 'view_count',
      width: 130,
      align: 'right',
      sorter: (a, b) => (a.view_count || 0) - (b.view_count || 0),
      defaultSortOrder: 'descend',
      render: (count: number | null) => <Typography.Text strong>{count || 0}</Typography.Text>,
    },
    {
      title: '',
      key: 'link',
      width: 140,
      render: (_, event) =>
        event.is_published && !event.is_blocked ? (
          <Link href={`/e/${event.slug}`} target="_blank">
            Voir l’invitation
          </Link>
        ) : (
          <Typography.Text type="secondary">Indisponible</Typography.Text>
        ),
    },
  ];

  if (!isSupabaseReady()) {
    return (
      <Typography.Text type="danger">La connexion à la base de données n’est pas configurée.</Typography.Text>
    );
  }

  return (
    <div style={{ maxWidth: 1200, display: 'grid', gap: 20 }}>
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
          <Typography.Title level={3} style={{ margin: 0 }}>
            Clics sur les invitations
          </Typography.Title>
          <Typography.Text type="secondary">
            Une ouverture est comptée lorsqu’une personne consulte une invitation publiée.
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>
          Actualiser
        </Button>
      </div>

      {loading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : (
        <>
          <div
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16 }}
          >
            <Card style={{ borderRadius: 16 }}>
              <Typography.Text type="secondary">Ouvertures au total</Typography.Text>
              <Typography.Title level={2} style={{ margin: '6px 0 0' }}>
                {totalViews.toLocaleString('fr-FR')}
              </Typography.Title>
            </Card>
            <Card style={{ borderRadius: 16 }}>
              <Typography.Text type="secondary">Invitations consultées</Typography.Text>
              <Typography.Title level={2} style={{ margin: '6px 0 0' }}>
                {viewedInvitations}{' '}
                <Typography.Text type="secondary" style={{ fontSize: 16, fontWeight: 400 }}>
                  / {publicEvents.length} publiées
                </Typography.Text>
              </Typography.Title>
            </Card>
          </div>

          <Card title="Ouvertures par type d’événement" style={{ borderRadius: 16 }}>
            {categoryViews.length === 0 ? (
              <Typography.Text type="secondary">
                Aucune invitation publiée à mesurer pour le moment.
              </Typography.Text>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {categoryViews.map((category) => (
                  <div
                    key={category.label}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) 50px',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <Typography.Text>{category.label}</Typography.Text>
                    <Progress
                      style={{ gridRow: 2, gridColumn: '1 / -1' }}
                      percent={Math.round((category.count / maxCategoryViews) * 100)}
                      showInfo={false}
                    />
                    <Typography.Text strong style={{ textAlign: 'right' }}>
                      {category.count.toLocaleString('fr-FR')}
                    </Typography.Text>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Détail par invitation" style={{ borderRadius: 16 }}>
            <ResponsiveRecords
              items={events}
              rowKey={(e) => e.id}
              renderCard={(event) => (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <strong>{event.title || 'Sans titre'}</strong>
                    <Tag color="purple">{event.view_count || 0} ouvertures</Tag>
                  </div>
                  <p className="text-sm text-gray-500">
                    {eventTypeLabel(event.event_type)} ·{' '}
                    {event.event_date
                      ? new Date(event.event_date).toLocaleDateString('fr-FR')
                      : 'Date à préciser'}
                  </p>
                  {event.is_published && !event.is_blocked ? (
                    <Link
                      className="inline-flex min-h-11 items-center text-sm font-semibold"
                      href={`/e/${event.slug}`}
                      target="_blank"
                    >
                      Voir l’invitation →
                    </Link>
                  ) : (
                    <Tag>Non accessible au public</Tag>
                  )}
                </>
              )}
            >
              <Table<InvitationStats>
                rowKey="id"
                columns={columns}
                dataSource={events}
                pagination={{ pageSize: 10, showSizeChanger: true }}
                scroll={{ x: 760 }}
                locale={{ emptyText: 'Aucune invitation enregistrée.' }}
              />{' '}
            </ResponsiveRecords>
          </Card>
        </>
      )}
    </div>
  );
}

export default function AdminVisitesPage() {
  return <VisitesView />;
}
