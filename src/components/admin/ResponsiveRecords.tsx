'use client';
import { useState, type ReactNode } from 'react';
import { Grid, Pagination, Skeleton } from 'antd';
/** Tables on desktop, bounded pages of task-oriented cards on mobile. */
export default function ResponsiveRecords<T>({
  items,
  rowKey,
  renderCard,
  children,
  loading = false,
  empty = 'Aucun résultat.',
}: {
  items: T[];
  rowKey: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  children: ReactNode;
  loading?: boolean;
  empty?: string;
}) {
  const screens = Grid.useBreakpoint();
  const scope = items.map(rowKey).join(',');
  const [paging, setPaging] = useState({ scope: '', page: 1 });
  const page = paging.scope === scope ? Math.min(paging.page, Math.max(1, Math.ceil(items.length / 10))) : 1;
  if (screens.md) return children;
  if (loading)
    return (
      <div className="p-3">
        <Skeleton active />
      </div>
    );
  return (
    <div className="space-y-3 p-3">
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">{empty}</p>
      ) : (
        items.slice((page - 1) * 10, page * 10).map((item) => (
          <article
            key={rowKey(item)}
            className="min-w-0 space-y-3 break-words rounded-xl border border-gray-200 p-3"
          >
            {renderCard(item)}
          </article>
        ))
      )}
      <Pagination
        simple
        hideOnSinglePage
        showSizeChanger={false}
        current={page}
        total={items.length}
        pageSize={10}
        onChange={(page) => setPaging({ scope, page })}
      />
    </div>
  );
}
