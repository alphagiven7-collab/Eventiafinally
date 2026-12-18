'use client';
import { useRef, useState } from 'react';
import type { Guest } from '@/types';
import { createClient } from '@/lib/supabase/client';
import { listAllEventGuests } from '@/lib/guests/store';
import { previewTableRenames, applyTableRenames, tableRenameTemplate } from '@/lib/guests/table-rename-csv';

type Table = { name: string; seats: number };
export default function TableRenameCsv({
  eventId,
  tables,
  guests,
  onUpdated,
}: {
  eventId: string;
  tables: Table[];
  guests: Guest[];
  onUpdated: () => Promise<void>;
}) {
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false),
    [reloadRequired, setReloadRequired] = useState(false);
  const pending = useRef(false);
  const signature = JSON.stringify({ tables, guests: guests.map((g) => [g.id, g.table_number]) });
  const [fileSignature, setFileSignature] = useState('');
  const preview = text ? previewTableRenames(text, tables, guests) : null;
  const stale = fileSignature !== signature;
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([tableRenameTemplate(tables)], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'EVENTIA_RENOMMER_TABLES.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  const apply = async () => {
    if (pending.current || !confirmed || !preview?.changes.length || preview.fatal || stale || reloadRequired)
      return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const client = createClient(),
        latest = await listAllEventGuests(client, eventId);
      if (latest.error) throw Error('Impossible de relire les invités. Aucun renommage lancé.');
      const result = await applyTableRenames(client, eventId, text, preview, tables, latest.guests);
      setText('');
      setMessage(
        `${result.completed} table(s) renommée(s). ${preview.issues.length} ligne(s) ignorée(s). Capacités, invités, liens et réponses conservés.`,
      );
    } catch (error) {
      setReloadRequired(true);
      setMessage(
        error instanceof Error
          ? error.message
          : 'Résultat incertain. Rechargez pour vérifier avant de réessayer.',
      );
    } finally {
      setConfirmed(false);
      await onUpdated().catch(() => {
        setReloadRequired(true);
        setMessage('Rechargez la page pour vérifier les tables et placements enregistrés.');
      });
      setBusy(false);
      pending.current = false;
    }
  };
  return (
    <details className="rounded-xl border border-gray-300 p-3 text-sm dark:border-gray-600">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">
        Renommer les tables avec un CSV
      </summary>
      <div className="space-y-3 py-3">
        <p>
          Colonnes : ancien_nom,nouveau_nom. Les invités restent ensemble ; seules leurs tables changent de
          nom. Les capacités restent identiques. Aucune fusion ni permutation de noms existants.
        </p>
        <button type="button" disabled={busy} onClick={download} className="min-h-11 rounded-lg border px-3">
          Télécharger le modèle de renommage
        </button>
        <label className="block">
          Charger le CSV de renommage
          <input
            type="file"
            aria-label="CSV de renommage des tables"
            accept=".csv,text/csv"
            disabled={busy || reloadRequired}
            className="mt-2 block w-full"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setText('');
              setConfirmed(false);
              setMessage('');
              if (file.size > 2_000_000) {
                setMessage('Fichier limité à 2 Mo.');
                return;
              }
              try {
                setFileSignature(signature);
                setText(await file.text());
              } catch {
                setMessage('Lecture du fichier impossible.');
              }
            }}
          />
        </label>
        {preview && (
          <>
            <p className="font-semibold">
              {preview.changes.length} table(s) à renommer ·{' '}
              {preview.changes.reduce((n, c) => n + c.guests.length, 0)} placement(s) associé(s).
            </p>
            {preview.issues.length > 0 && (
              <div role="alert" className="text-red-600">
                <p>Ces lignes sont ignorées. Les correspondances valides restent applicables.</p>
                {preview.issues.map((issue, i) => (
                  <p key={i}>{issue}</p>
                ))}
              </div>
            )}
            {stale && (
              <p role="alert">La liste a changé. Rechargez le fichier pour vérifier un nouvel aperçu.</p>
            )}
            <ul className="max-h-64 space-y-2 overflow-auto">
              {preview.changes.map((c) => (
                <li key={c.before}>
                  <strong>
                    {c.before} → {c.after}
                  </strong>{' '}
                  · {c.guests.length} fiche(s)
                </li>
              ))}
            </ul>
            <p>
              Les tables sont traitées successivement. En cas d’interruption, certaines peuvent être déjà
              renommées : un message indique quoi vérifier avant de recommencer.
            </p>
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy || stale || reloadRequired}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              J’ai vérifié les correspondances de noms.
            </label>
            <button
              type="button"
              disabled={
                busy || !confirmed || stale || reloadRequired || !!preview.fatal || !preview.changes.length
              }
              onClick={() => void apply()}
              className="min-h-11 rounded-lg bg-violet-600 px-4 text-white disabled:opacity-50"
            >
              {busy ? 'Renommage…' : 'Confirmer le renommage des tables'}
            </button>
          </>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  );
}
