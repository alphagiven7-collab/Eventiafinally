'use client';
import { useEffect, useRef, useState } from 'react';
import type { EventWithSettings, Guest } from '@/types';
import { previewTableCsv, tableCsvTemplate } from '@/lib/guests/table-csv';
import { createClient } from '@/lib/supabase/client';
import { listAllEventGuests } from '@/lib/guests/store';
export default function TableCsvUpdater({
  eventId,
  guests,
  tables,
  onUpdated,
  standalone = false,
}: {
  eventId: string;
  guests: Guest[];
  tables: NonNullable<EventWithSettings['tables']>;
  onUpdated: () => Promise<void>;
  standalone?: boolean;
}) {
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const uploadInput = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const preview = text ? previewTableCsv(text, guests, tables) : null;
  const download = () => {
    const url = URL.createObjectURL(new Blob([tableCsvTemplate(guests)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tables-invites.csv';
    a.click();
    URL.revokeObjectURL(url);
  };
  const apply = async () => {
    if (pending.current || !preview || preview.issues.length || !preview.changes.length) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    let done = 0;
    try {
      const client = createClient();
      const latest = await listAllEventGuests(client, eventId);
      if (latest.error) throw Error(latest.error);
      const settings = await client
        .from('event_settings')
        .select('payload')
        .eq('event_id', eventId)
        .maybeSingle();
      const currentTables = settings.data?.payload?.tables;
      if (
        settings.error ||
        !Array.isArray(currentTables) ||
        JSON.stringify(currentTables) !== JSON.stringify(tables)
      )
        throw Error('Les tables ont changé. Rechargez la page avant de confirmer.');
      const checked = previewTableCsv(text, latest.guests, tables);
      if (checked.issues.length || JSON.stringify(checked.changes) !== JSON.stringify(preview.changes))
        throw Error('La liste a changé. Rechargez-la puis vérifiez à nouveau le fichier.');
      // Each mutation is scoped to the selected invitation and original table.
      for (const change of checked.changes) {
        const old = latest.guests.find((g) => g.id === change.id)!;
        let query = client
          .from('guests')
          .update({ table_number: change.after })
          .eq('event_id', eventId)
          .eq('id', change.id);
        query = old.table_number
          ? query.eq('table_number', old.table_number)
          : query.or('table_number.is.null,table_number.eq.');
        const { data, error } = await query.select('id');
        if (error || data?.length !== 1)
          throw Error(
            'Import interrompu : une ligne a changé ou vos droits ne permettent pas sa modification.',
          );
        done++;
      }
      setText('');
      setMessage(`${done} table(s) d’invités mise(s) à jour. Aucune autre information modifiée.`);
    } catch (e) {
      setMessage(
        `${done} modification(s) enregistrée(s). ${e instanceof Error ? e.message : 'Import indisponible.'}`,
      );
    } finally {
      if (mounted.current)
        await onUpdated().catch(() => setMessage('Rechargez la liste pour vérifier les modifications.'));
      setBusy(false);
      pending.current = false;
    }
  };
  const Container = standalone ? 'section' : 'details';
  return (
    <Container className={standalone ? '' : 'mt-4 border-t border-gray-200 pt-3 dark:border-gray-700'}>
      {!standalone && (
        <summary className="cursor-pointer py-2 text-sm font-semibold">
          Mettre à jour les tables uniquement
        </summary>
      )}
      <div className="space-y-3 py-3 text-sm">
        <p>
          Invités existants uniquement. Les autres informations restent inchangées. Une table vide conserve le
          placement actuel.
        </p>
        <button type="button" disabled={busy} onClick={download} className="min-h-11 rounded-lg border px-3">
          Télécharger le modèle avec mes invités
        </button>
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => uploadInput.current?.click()}
            className="inline-flex min-h-11 items-center rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            Choisir mon CSV de tables
          </button>
          <input
            ref={uploadInput}
            aria-label="CSV de mise à jour des tables"
            disabled={busy}
            type="file"
            accept=".csv,text/csv"
            className="peer sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setText('');
              setMessage('');
              if (f.size > 2_000_000) {
                setMessage('Fichier limité à 2 Mo.');
                return;
              }
              setText(await f.text());
              setMessage('');
            }}
          />
          <p className="mt-2 text-xs text-gray-500">
            {text ? 'Fichier chargé : vérifiez les changements ci-dessous.' : 'CSV · 2 Mo maximum'}
          </p>
        </div>
        {preview && (
          <>
            <p>{preview.changes.length} changement(s) proposé(s).</p>
            {preview.issues.length > 0 && (
              <div role="alert" className="text-red-600">
                {preview.issues.slice(0, 20).map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
                <p>Corrigez le fichier avant de confirmer.</p>
              </div>
            )}
            <ul className="max-h-64 space-y-2 overflow-auto">
              {preview.changes.slice(0, 100).map((c) => (
                <li key={c.id}>
                  <strong>{c.name}</strong> : {c.before || 'Sans table'} → {c.after}
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy || preview.issues.length > 0 || !preview.changes.length}
              onClick={() => void apply()}
              className="min-h-11 rounded-lg bg-violet-600 px-4 text-white disabled:opacity-50"
            >
              {busy ? 'Mise à jour…' : 'Confirmer les changements de tables'}
            </button>
          </>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </Container>
  );
}
