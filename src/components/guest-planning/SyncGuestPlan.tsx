'use client';
import { useEffect, useRef, useState } from 'react';
import { ceremonyLabels, type WeddingSchedule } from '@/lib/guest-planning/model';
import type { ImportPreview } from '@/lib/guest-planning/admin';
import TaskDialog from '@/components/admin/TaskDialog';
import Link from 'next/link';
type SyncPreview = ImportPreview & {
  signature: string;
  matched: number;
  matchedGuests: { source: string; target: string; name: string }[];
};
type Target = { id: string; title: string; guest_limit: number; event_date: string | null };
export default function SyncGuestPlan({
  version,
  dirty,
  schedule,
  userId,
}: {
  version: number;
  dirty: boolean;
  schedule: WeddingSchedule;
  userId: string;
}) {
  const [targets, setTargets] = useState<{ owner: string; items: Target[] }>({ owner: '', items: [] }),
    [open, setOpen] = useState(false),
    [ceremony, setCeremony] = useState(''),
    [target, setTarget] = useState(''),
    [preview, setPreview] = useState<SyncPreview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    const load = () => {
      void fetch('/api/guest-planning/sync', { cache: 'no-store' })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const d = await r.json();
          if (active) setTargets({ owner: userId, items: d.events });
        })
        .catch(() => {
          if (active) setTargets({ owner: userId, items: [] });
        });
    };
    load();
    window.addEventListener('focus', load);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
    };
  }, [userId]);
  const validPreview =
    preview &&
    preview.version === version &&
    preview.eventId === target &&
    preview.ceremony === ceremony &&
    !dirty;
  const act = async (confirmed: boolean) => {
    if (lock.current || dirty || !version || !target || !ceremony || (confirmed && !validPreview)) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/guest-planning/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: target,
          ceremony,
          version,
          confirmed,
          ...(confirmed && preview ? { previewSignature: preview.signature } : {}),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setPreview(d.result);
      setDone(confirmed);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : 'Action indisponible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (targets.owner !== userId || !targets.items.length) return null;
  const input = 'min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900';
  return (
    <>
      <button
        type="button"
        className="min-h-12 rounded-xl border border-violet-400 px-4 text-sm font-semibold text-violet-100"
        onClick={() => {
          setOpen(true);
          setPreview(null);
          setDone(false);
          setError('');
        }}
      >
        Synchroniser mes invités
      </button>
      {open && (
        <TaskDialog
          title="Synchroniser vers une invitation"
          onClose={() => {
            if (!lock.current) setOpen(false);
          }}
        >
          <div className="space-y-4">
            <p className="text-sm">
              Ajoutez les invités de cette liste à votre invitation débloquée. Les invités déjà transférés,
              leurs liens et leurs réponses ne sont pas remplacés. Aucun invité n’est supprimé.
            </p>
            {(dirty || !version) && (
              <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Enregistrez d’abord votre liste, puis revenez vérifier la synchronisation.
              </p>
            )}
            <label className="block text-sm">
              Cérémonie
              <select
                aria-label="Cérémonie à synchroniser"
                className={input}
                value={ceremony}
                disabled={busy}
                onChange={(e) => {
                  setCeremony(e.target.value);
                  setPreview(null);
                  setDone(false);
                }}
              >
                <option value="">Choisir la cérémonie</option>
                {schedule.map((s) => (
                  <option key={s.ceremony} value={s.ceremony}>
                    {ceremonyLabels[s.ceremony]}
                    {s.date ? ` · ${s.date}` : ''}
                  </option>
                ))}
              </select>
            </label>
            {!schedule.length && (
              <p role="status" className="text-sm">
                Ajoutez une cérémonie dans les options de votre liste et affectez-lui les invités avant de
                synchroniser.
              </p>
            )}
            <label className="block text-sm">
              Invitation débloquée
              <select
                aria-label="Invitation de destination"
                className={input}
                value={target}
                disabled={busy}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setPreview(null);
                  setDone(false);
                }}
              >
                <option value="">Choisir l’invitation</option>
                {targets.items.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                    {t.event_date ? ` · ${new Date(t.event_date).toLocaleDateString('fr-FR')}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy || dirty || !version || !target || !ceremony}
              onClick={() => void act(false)}
            >
              Vérifier avant synchronisation
            </button>
            {validPreview && (
              <div className="space-y-3 rounded-xl border border-gray-200 p-3">
                <p className="font-semibold">
                  {preview.added} à ajouter · {preview.skipped} déjà transféré(s) · {preview.matched}{' '}
                  existant(s) à rattacher
                </p>
                <p className="text-xs">
                  {preview.existing} / {preview.limit} invitations utilisées avant cet ajout.
                </p>
                <ul className="max-h-56 space-y-2 overflow-auto text-sm">
                  {preview.guests.map((g, i) => (
                    <li key={i}>
                      {g.name} · {g.people} personne(s){g.table ? ` · ${g.table}` : ''}
                    </li>
                  ))}
                </ul>
                {preview.matched > 0 && (
                  <div className="text-sm">
                    <p>
                      Ces invités existent déjà : seul leur rattachement sera enregistré, sans modifier leur
                      fiche.
                    </p>
                    <ul>
                      {preview.matchedGuests.map((g) => (
                        <li key={g.source}>{g.name}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {preview.newTables.length > 0 && (
                  <p className="text-xs">
                    Tables à ajouter : {preview.newTables.map((t) => t.name).join(' · ')}
                  </p>
                )}
                {done ? (
                  <>
                    <p role="status" className="text-sm font-semibold text-green-700">
                      Synchronisation terminée.
                    </p>
                    <Link
                      className="inline-flex min-h-11 items-center text-sm font-semibold text-violet-700"
                      href={`/dashboard/invites?event=${target}`}
                    >
                      Ouvrir ma liste d’envoi →
                    </Link>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy || !(preview.added + preview.matched)}
                    onClick={() => void act(true)}
                    className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Confirmer la synchronisation
                  </button>
                )}
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        </TaskDialog>
      )}
    </>
  );
}
