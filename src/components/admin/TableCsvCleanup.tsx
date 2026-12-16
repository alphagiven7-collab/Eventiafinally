'use client';
import { useRef, useState } from 'react';
import type { Guest, GuestFamilySide } from '@/types';
import { previewTableCleanup } from '@/lib/guests/table-cleanup';
import { createClient } from '@/lib/supabase/client';
import { listAllEventGuests } from '@/lib/guests/store';
export default function TableCsvCleanup({
  eventId,
  guests,
  onUpdated,
  onBusyChange,
}: {
  eventId: string;
  guests: Guest[];
  onUpdated: () => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [side, setSide] = useState<GuestFamilySide | ''>(''),
    [text, setText] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [ack, setAck] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null),
    lock = useRef(false);
  const preview =
    text && side
      ? previewTableCleanup(
          text,
          guests.filter((g) => g.event_id === eventId),
          side,
        )
      : null;
  const apply = async () => {
    if (
      lock.current ||
      !side ||
      !preview ||
      preview.fatal ||
      preview.issues.length ||
      !confirmed ||
      ack !== 'RETIRER' ||
      !preview.changes.length
    )
      return;
    lock.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setMessage('');
    let done = 0;
    try {
      const client = createClient();
      const latest = await listAllEventGuests(client, eventId);
      if (latest.error) throw Error(latest.error);
      const checked = previewTableCleanup(text, latest.guests, side);
      if (JSON.stringify(checked) !== JSON.stringify(preview))
        throw Error('La liste a changé. Vérifiez à nouveau l’aperçu.');
      for (const g of checked.changes) {
        const { data, error } = await client
          .from('guests')
          .update({ table_number: null })
          .eq('event_id', eventId)
          .eq('family_side', side)
          .eq('id', g.id)
          .eq('name', g.name)
          .eq('table_number', g.table)
          .select('id');
        if (error || data?.length !== 1)
          throw Error('Une fiche a changé ou ne peut pas être modifiée. Opération interrompue.');
        done++;
      }
      setText('');
      setMessage(
        `${done} invité(s) retiré(s) de leur table. Toutes les fiches, liens et réponses sont conservés.`,
      );
    } catch (e) {
      setMessage(`${done} retrait(s) enregistré(s). ${e instanceof Error ? e.message : 'Réessayez.'}`);
    } finally {
      await onUpdated().catch(() => setMessage('Rechargez la liste pour vérifier les retraits.'));
      setBusy(false);
      onBusyChange?.(false);
      lock.current = false;
      setConfirmed(false);
      setAck('');
    }
  };
  return (
    <section className="space-y-4">
      <p className="text-sm">
        Ce nettoyage retire uniquement les placements des invités absents du CSV, dans le côté choisi. Il ne
        modifie pas les tables des invités présents dans le fichier.
      </p>
      <label className="block text-sm font-semibold">
        Côté à vérifier
        <select
          aria-label="Côté familial à nettoyer"
          disabled={busy}
          value={side}
          onChange={(e) => {
            setSide(e.target.value as GuestFamilySide | '');
            setText('');
            setConfirmed(false);
            setAck('');
            setMessage('');
          }}
          className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900"
        >
          <option value="">Choisir le côté</option>
          <option value="groom">Côté du marié</option>
          <option value="bride">Côté de la mariée</option>
        </select>
      </label>
      <button
        type="button"
        disabled={!side || busy}
        onClick={() => input.current?.click()}
        className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
      >
        Charger le CSV de référence
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        aria-label="CSV de référence du côté choisi"
        className="sr-only"
        disabled={busy}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          setText('');
          setConfirmed(false);
          setAck('');
          if (!f) return;
          if (f.size > 2000000) {
            setMessage('Fichier limité à 2 Mo.');
            return;
          }
          setMessage('');
          setText(await f.text());
        }}
      />
      {preview && (
        <>
          <p className="text-sm font-semibold">
            {preview.matched} invité(s) retrouvé(s) · {preview.changes.length} placement(s) à retirer
          </p>
          {preview.issues.length > 0 && (
            <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p>Corrigez ces correspondances avant tout retrait :</p>
              {preview.issues.slice(0, 20).map((s, i) => (
                <p key={i}>{s}</p>
              ))}
            </div>
          )}
          {preview.fatal && (
            <p role="alert" className="text-sm text-red-700">
              Aucune correspondance fiable. Aucun retrait autorisé.
            </p>
          )}
          <ul className="max-h-64 space-y-2 overflow-auto text-sm">
            {preview.changes.map((g) => (
              <li key={g.id}>
                <strong>{g.name}</strong> · {g.table} → Sans table
              </li>
            ))}
          </ul>
          {!preview.fatal && !preview.issues.length && preview.changes.length > 0 && (
            <>
              <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                <input
                  className="mt-1 h-5 w-5 shrink-0"
                  type="checkbox"
                  disabled={busy}
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                Ce CSV contient la liste complète de référence du côté choisi, et j’ai vérifié les noms à
                retirer.
              </label>
              <label className="block text-sm">
                Saisissez RETIRER
                <input
                  aria-label="Confirmation du retrait des tables"
                  disabled={busy}
                  value={ack}
                  onChange={(e) => setAck(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-gray-900"
                />
              </label>
              <button
                type="button"
                disabled={busy || !confirmed || ack !== 'RETIRER'}
                onClick={() => void apply()}
                className="min-h-11 rounded-xl bg-rose-700 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy ? 'Retrait en cours…' : `Retirer les ${preview.changes.length} placement(s)`}
              </button>
            </>
          )}
          <p className="text-xs text-gray-500">
            L’autre côté et les invités sans côté renseigné restent inchangés.
          </p>
        </>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
