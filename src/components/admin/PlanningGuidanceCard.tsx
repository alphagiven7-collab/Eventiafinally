'use client';

import { Card, Tag, Typography } from 'antd';
import { ceremonyLabels, type CeremonyKind } from '@/lib/guest-planning/model';
import {
  guidanceLabels,
  overviewFromRow,
  planningGuidance,
  type PlanningRow,
} from '@/lib/guest-planning/guidance';

export default function PlanningGuidanceCard({
  request,
}: {
  request: PlanningRow & { brief: Record<string, unknown> };
}) {
  const overview = overviewFromRow(request);
  const guidance = planningGuidance(request.brief, overview);
  return (
    <Card
      title="Accompagnement recommandé"
      extra={<Tag color="purple">{guidanceLabels[guidance.category]}</Tag>}
      style={{ borderRadius: 16 }}
    >
      <Typography.Paragraph strong>{guidance.action}</Typography.Paragraph>
      <Typography.Paragraph type="secondary">
        Suggestion basée sur les réponses et la liste enregistrée, pas une qualification automatique de vente.
        Le suivi commercial reste sous votre contrôle.
      </Typography.Paragraph>
      <ul style={{ paddingLeft: 20 }}>
        {guidance.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      {overview && (
        <Typography.Paragraph>
          {overview.invitations} invitations prévues · {overview.people} personnes uniques ·{' '}
          {overview.unassigned} fiches invités à affecter · {overview.missingPhones} téléphones à compléter.
        </Typography.Paragraph>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        {guidance.schedule.map((item) => {
          const count = request.list_ceremony_counts?.find((entry) => entry.ceremony === item.ceremony);
          return (
            <div key={item.ceremony} style={{ border: '1px solid #a78bfa55', borderRadius: 12, padding: 12 }}>
              <strong>{ceremonyLabels[item.ceremony as CeremonyKind]}</strong>
              <p style={{ margin: '6px 0' }}>{item.date || 'Date à préciser'}</p>
              {count && (
                <span>
                  {count.people} personnes · {count.invitations} invitations prévues
                </span>
              )}
            </div>
          );
        })}
      </div>
      <Typography.Paragraph type="secondary" style={{ margin: '16px 0 0' }}>
        À valider avant création : noms à afficher, dates, heures et lieux. Les personnes présentes à
        plusieurs cérémonies ne doivent pas être comptées plusieurs fois au total. Les invitations prévues ne
        sont pas des invitations facturées.
      </Typography.Paragraph>
    </Card>
  );
}
