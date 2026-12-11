'use client';

import { useRef, useState } from 'react';
import { Alert, Button, Modal } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { acquisitionReference } from '@/lib/acquisition/admin-presentation';

export function DeleteAcquisitionRequestButton({ requestId, prospectName, disabled, onDeleted }: {
  requestId: string;
  prospectName: string;
  disabled?: boolean;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  const remove = async () => {
    if (pending.current) return;
    pending.current = true;
    setDeleting(true);
    setError('');
    try {
      const response = await fetch(`/api/acquisition/requests/${requestId}`, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Impossible de supprimer cette demande.');
      setOpen(false);
      onDeleted();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La connexion a été interrompue. Réessayez.');
    } finally {
      pending.current = false;
      setDeleting(false);
    }
  };

  return (
    <>
      <Button danger icon={<DeleteOutlined />} disabled={disabled} onClick={() => { setError(''); setOpen(true); }}>
        Supprimer
      </Button>
      <Modal
        open={open}
        title="Supprimer cette demande ?"
        okText="Supprimer définitivement"
        cancelText="Annuler"
        okButtonProps={{ danger: true, loading: deleting }}
        cancelButtonProps={{ disabled: deleting }}
        closable={!deleting}
        maskClosable={!deleting}
        keyboard={!deleting}
        onOk={() => void remove()}
        onCancel={() => { if (!pending.current) setOpen(false); }}
      >
        <p>Demande <strong>{acquisitionReference(requestId)}</strong> de <strong>{prospectName || 'ce prospect'}</strong>.</p>
        <p>Cette action supprime définitivement la demande et tout son historique. La fiche du prospect et ses coordonnées restent en base.</p>
        {error && <Alert type="error" showIcon message={error} role="alert" />}
      </Modal>
    </>
  );
}
