'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import {
  formatUsd,
  GUEST_PACKS,
  DISCOUNTED_PRICE_PER_GUEST_USD,
  GUEST_DISCOUNT_PERCENT,
  GUEST_DISCOUNT_THRESHOLD,
  guestCapacity,
  packTotalUsd,
  PRICE_PER_GUEST_USD,
  TRIAL_INVITATIONS,
} from '@/constants/pricing';
import { ThemeToggle } from '@/providers/theme-toggle';
import { useAuth } from '@/providers/auth-provider';
import { adminPaymentMessage, whatsAppChatUrl } from '@/lib/whatsapp/admin-contact';
import { useAdminWhatsApp } from '@/components/account/FreeWhatsAppButton';
import { trackMetaContact } from '@/lib/analytics/pixel';

export default function PricingPage() {
  const { user } = useAuth();
  const phone = useAdminWhatsApp();
  const [guests, setGuests] = useState(100);
  const [missingNumber, setMissingNumber] = useState(false);
  const count = Math.max(0, Math.floor(Number.isFinite(guests) ? guests : 0));
  const total = useMemo(() => packTotalUsd(count), [count]);
  const unit = formatUsd(PRICE_PER_GUEST_USD);
  const name = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '';
  const paymentUrl = whatsAppChatUrl(phone, adminPaymentMessage(count, user?.email, name));

  const openWhatsApp = (url: string | null) => {
    if (!url) {
      setMissingNumber(true);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    trackMetaContact();
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      <header className="sticky top-0 z-50 bg-white/90 dark:bg-gray-900/90 backdrop-blur border-b border-rose-100 dark:border-gray-800">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/" className="text-sm font-bold">Eventia</Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/dashboard" className="px-3 py-2 text-xs font-semibold bg-violet-600 text-white rounded-xl">
              Mariages
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 pb-24 space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-rose-500 mb-2">Offres</p>
          <h1 className="text-3xl font-extrabold">{unit} par invitation</h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            Les {TRIAL_INVITATIONS} invitations d&apos;essai s&apos;ajoutent au forfait choisi. Une invitation peut être destinée à une personne, un couple ou une famille.
          </p>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
            À partir de la {GUEST_DISCOUNT_THRESHOLD + 1}e invitation, chaque invitation supplémentaire bénéficie de {GUEST_DISCOUNT_PERCENT} % de réduction, soit {formatUsd(DISCOUNTED_PRICE_PER_GUEST_USD)}.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {GUEST_PACKS.map((pack) => (
            <button
              key={pack}
              type="button"
              onClick={() => setGuests(pack)}
              className={`min-h-12 text-left rounded-2xl border p-3 bg-white dark:bg-gray-900 ${
                count === pack ? 'border-rose-400' : 'border-gray-200 dark:border-gray-700'
              }`}
            >
              <p className="text-xs font-semibold">{pack} invitations</p>
              <p className="text-lg font-extrabold mt-1">{formatUsd(packTotalUsd(pack))}</p>
              <p className="text-[10px] text-gray-500 mt-1">+ {TRIAL_INVITATIONS} d&apos;essai</p>
            </button>
          ))}
        </div>

        <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
          <label htmlFor="guest-count" className="block text-xs font-semibold text-gray-500 mb-2">
            Nombre d&apos;invitations du forfait
          </label>
          <input
            id="guest-count"
            type="number"
            min={1}
            inputMode="numeric"
            value={guests}
            onChange={(e) => setGuests(Number(e.target.value))}
            className="w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl text-lg bg-gray-50 dark:bg-gray-800 outline-none focus:ring-2 focus:ring-rose-400"
          />
          <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">
            Tarif : {unit} par invitation jusqu’à {GUEST_DISCOUNT_THRESHOLD}, puis {formatUsd(DISCOUNTED_PRICE_PER_GUEST_USD)} par invitation supplémentaire.
            {count > 200 ? '. Au-delà de 200, le total suit le nombre choisi.' : ''}
          </p>
          <p className="text-4xl font-extrabold mt-1">{formatUsd(total)}</p>
          <p className="mt-2 pr-16 text-xs text-gray-500">
            {count} invitations payées + {TRIAL_INVITATIONS} d&apos;essai = {guestCapacity(count)} invitations.
            Confirmez votre commande et le paiement avec notre équipe sur WhatsApp.
          </p>
          {missingNumber && (
            <p className="mt-3 text-sm text-rose-600">
              Le contact WhatsApp est momentanément indisponible. Réessayez plus tard.
            </p>
          )}
          <button
            type="button"
            onClick={() => openWhatsApp(paymentUrl)}
            className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-sm font-bold text-white"
            style={{ backgroundColor: '#25D366' }}
          >
            Commander sur WhatsApp · {formatUsd(total)}
          </button>
          <ul className="mt-4 space-y-2 pr-16 text-sm">
            {[
              'Réponses des invités, tables et cartes d’entrée avec QR code',
              'Trois modèles d’invitation',
              'Brouillon, aperçu, puis publication',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Check className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
          <Link
            href="/dashboard"
            className="mt-3 inline-flex min-h-12 w-[calc(100%-4.5rem)] items-center justify-center rounded-xl bg-violet-600 py-3 text-sm font-bold text-white"
          >
            Retourner aux mariages
          </Link>
        </div>
      </main>
    </div>
  );
}
