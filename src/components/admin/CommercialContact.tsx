'use client';

import { useState } from 'react';
import { Button, Checkbox, Input, Segmented } from 'antd';
import { MessageCircle } from 'lucide-react';
import { commercialMessage, type CommercialEstimate } from '@/lib/acquisition/sales';
import { whatsAppChatUrl } from '@/lib/whatsapp/admin-contact';

/** Draft only. No automatic sending, claim of delivery or silent commercial status update. */
export default function CommercialContact({
  name,
  phone,
  request,
}: {
  name: string;
  phone: string;
  request: CommercialEstimate;
}) {
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState<'contact' | 'followup'>('contact'),
    [proposalSent, setProposalSent] = useState(false),
    [draft, setDraft] = useState<string | null>(null);
  const generated = commercialMessage(name, request, mode, proposalSent),
    text = draft ?? generated;
  const url = whatsAppChatUrl(phone, text);
  return (
    <section
      aria-label="Message commercial"
      className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-emerald-950">Contact client</h2>
          <p className="mt-1 text-xs text-gray-500">
            Message préparé depuis la quantité et l’estimation enregistrées.
          </p>
        </div>
        <Button icon={<MessageCircle size={16} />} disabled={!phone} onClick={() => setOpen(!open)}>
          {open ? 'Fermer le message' : 'Préparer le message WhatsApp'}
        </Button>
      </div>
      {open && (
        <div className="mt-4 space-y-3">
          <Segmented
            value={mode}
            options={[
              { value: 'contact', label: 'Premier contact' },
              { value: 'followup', label: 'Relance' },
            ]}
            onChange={(v) => {
              setMode(v === 'followup' ? 'followup' : 'contact');
              setDraft(null);
              setProposalSent(false);
            }}
          />
          {mode === 'followup' && (
            <Checkbox
              checked={proposalSent}
              onChange={(e) => {
                setProposalSent(e.target.checked);
                setDraft(null);
              }}
            >
              Une proposition a réellement été envoyée à ce client
            </Checkbox>
          )}
          <label className="block text-sm">
            Message à vérifier et modifier
            <Input.TextArea
              aria-label="Message à vérifier et modifier"
              rows={8}
              maxLength={6000}
              value={text}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDraft(null)}>Rétablir le message calculé</Button>
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer">
                <Button type="primary" disabled={!text.trim()}>
                  Ouvrir WhatsApp
                </Button>
              </a>
            )}
          </div>
          <p className="text-xs text-gray-500">
            Rien n’est envoyé automatiquement. Vérifiez le texte dans WhatsApp avant l’envoi. Ouvrir le lien
            ne marque pas le client comme contacté.
          </p>
        </div>
      )}
    </section>
  );
}
