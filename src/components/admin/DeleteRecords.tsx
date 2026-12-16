'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Input, Modal } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
type Preview = { items: { id: string; name: string }[]; clients: number; events: number };
export default function DeleteRecords({
  kind,
  ids,
  onDeleted,
  disabled = false,
}: {
  kind: 'requests' | 'preparations';
  ids: string[];
  onDeleted: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [clients, setClients] = useState(false),
    [preview, setPreview] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [ack, setAck] = useState('');
  const pending = useRef(false);
  const selection = ids.join(',');
  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch('/api/admin/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, ids: selection.split(','), clients, confirmed: false }),
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (active) setPreview(d);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [open, clients, kind, selection]);
  const remove = async () => {
    if (pending.current || !preview || ack !== 'SUPPRIMER') return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/admin/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          ids: selection.split(','),
          clients,
          confirmed: true,
          acknowledgement: ack,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setOpen(false);
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Suppression indisponible.');
    } finally {
      setBusy(false);
      pending.current = false;
    }
  };
  return (
    <>
      <Button
        danger
        icon={<DeleteOutlined />}
        disabled={disabled || !ids.length}
        onClick={() => {
          setClients(false);
          setPreview(null);
          setError('');
          setAck('');
          setOpen(true);
        }}
      >
        {ids.length > 1 ? `Supprimer la sélection (${ids.length})` : 'Supprimer'}
      </Button>
      <Modal
        title="Vérifier la suppression"
        open={open}
        onCancel={() => {
          if (!pending.current) setOpen(false);
        }}
        onOk={() => void remove()}
        okText="Supprimer définitivement"
        cancelText="Annuler"
        okButtonProps={{ danger: true, disabled: !preview || ack !== 'SUPPRIMER', loading: busy }}
        cancelButtonProps={{ disabled: busy }}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
      >
        <p>
          {ids.length} {kind === 'requests' ? 'demande(s)' : 'préparation(s)'} sélectionnée(s).
        </p>
        <Checkbox
          disabled={busy}
          checked={clients}
          onChange={(e) => {
            setClients(e.target.checked);
            setPreview(null);
            setError('');
            setAck('');
          }}
        >
          Supprimer aussi le compte client lié et toutes ses données
        </Checkbox>
        <p className="my-3 text-sm">
          {clients
            ? 'Comptes explicitement liés uniquement : leurs invitations, invités, listes et données associées seront supprimés, même après paiement. Les statistiques anonymes des événements célébrés sont conservées. Les fichiers stockés sont mis en attente de nettoyage sécurisé.'
            : 'Seules les fiches sélectionnées et leur suivi seront supprimés. Comptes, invitations et autres fiches conservés.'}
        </p>
        {preview && (
          <>
            <ul className="max-h-40 overflow-auto">
              {preview.items.map((i) => (
                <li key={i.id}>{i.name}</li>
              ))}
            </ul>
            {clients && (
              <p>
                <strong>
                  {preview.clients} compte(s) lié(s) · {preview.events} invitation(s)
                </strong>
                . Les fiches sans compte lié ne suppriment aucun compte.
              </p>
            )}
            <label className="mt-3 block">
              Saisissez SUPPRIMER pour confirmer
              <Input
                aria-label="Confirmation de suppression"
                autoComplete="off"
                disabled={busy}
                value={ack}
                onChange={(e) => setAck(e.target.value)}
              />
            </label>
          </>
        )}
        {error && <Alert className="mt-3" role="alert" type="error" message={error} />}
      </Modal>
    </>
  );
}
