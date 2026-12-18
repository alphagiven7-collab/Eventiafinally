'use client';
import { useRef, useState } from 'react';
import { consolidateTables, saveConsolidatedTables } from '@/lib/guests/duplicate-tables';
import { createClient } from '@/lib/supabase/client';

type Table = { name: string; seats: number };
export default function DuplicateTableMerger({
  eventId,
  tables,
  onMerged,
}: {
  eventId: string;
  tables: Table[];
  onMerged: (tables: Table[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef(false);
  const preview = consolidateTables(tables);
  const signature = JSON.stringify(tables);
  const [approvedSignature, setApprovedSignature] = useState('');
  const apply = async () => {
    if (pending.current || !confirmed || approvedSignature !== signature || !preview.removed) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const result = await saveConsolidatedTables(createClient(), eventId, tables);
      if (result.error || !result.tables) {
        setMessage(result.error || 'Regroupement indisponible.');
        return;
      }
      onMerged(result.tables);
      setConfirmed(false);
      setMessage(
        'Tables regroupées. Aucun invité ni placement supprimé. Vous pouvez vérifier à nouveau votre CSV.',
      );
    } catch {
      setMessage(
        'Regroupement non confirmé. Rechargez la page pour vérifier l’état des tables avant de réessayer.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      {preview.removed > 0 && (
        <details className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">
            Regrouper les tables en double ({preview.removed})
          </summary>
          <p>
            Les différences d’accents, de majuscules et d’espaces, ainsi que Colossien/Colossiens et
            Philipien/Philippien, sont reconnues. Aucun invité ni placement n’est supprimé. Les doublons
            d’invités restent comptés.
          </p>
          <ul className="my-3 space-y-2">
            {preview.groups.map(({ members, kept }) => (
              <li key={kept.name}>
                {members.map((t) => `« ${t.name} » (${t.seats} places)`).join(' + ')} →{' '}
                <strong>
                  « {kept.name} » : {kept.seats} places
                </strong>
              </li>
            ))}
          </ul>
          <p>
            La plus grande capacité existante est conservée, sans addition. Les autres variantes
            orthographiques ne sont pas fusionnées automatiquement.
          </p>
          <label className="my-2 flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              disabled={busy}
              checked={confirmed && approvedSignature === signature}
              onChange={(e) => {
                setConfirmed(e.target.checked);
                setApprovedSignature(signature);
              }}
            />
            Je confirme le regroupement affiché, sans supprimer d’invités.
          </label>
          <button
            type="button"
            disabled={busy || !confirmed || approvedSignature !== signature}
            onClick={() => void apply()}
            className="min-h-11 rounded-lg bg-violet-600 px-3 text-white disabled:opacity-50"
          >
            {busy ? 'Regroupement…' : 'Confirmer le regroupement des tables'}
          </button>
        </details>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </>
  );
}
