'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ThemeToggle } from '@/providers/theme-toggle';
import { useAdminWhatsAppState } from '@/components/account/FreeWhatsAppButton';
import { whatsAppChatUrl } from '@/lib/whatsapp/admin-contact';

const eventTypes = [
  'Mariage',
  'Anniversaire',
  'Baptême',
  'Baby shower',
  'Diplôme',
  'Autre événement',
];

export default function DemandePage() {
  const { phone, loading: adminPhoneLoading } = useAdminWhatsAppState();
  const [missingNumber, setMissingNumber] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get('name') || '').trim();
    const contactPhone = String(formData.get('phone') || '').trim();
    const eventDate = String(formData.get('date') || '');
    const eventType = String(formData.get('eventType') || '');
    const message = [
      'Bonjour, je souhaite créer une invitation avec Eventia.',
      '',
      `Nom : ${name}`,
      `Téléphone WhatsApp : ${contactPhone}`,
      `Date de l’événement : ${eventDate}`,
      `Type d’événement : ${eventType}`,
    ].join('\n');
    const url = whatsAppChatUrl(phone, message);

    if (!url) {
      setMissingNumber(true);
      return;
    }

    window.location.assign(url);
  }

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      <header className="border-b border-rose-100 bg-white/90 dark:border-gray-800 dark:bg-gray-900/90">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <Link href="/" className="text-base font-bold">Eventia</Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-rose-500">Votre projet d’événement</p>
        <h1 className="text-3xl font-extrabold leading-tight">Parlons de votre invitation</h1>
        <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
          Remplissez ces quelques informations. WhatsApp s’ouvrira avec un message prêt à envoyer à notre équipe.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5 rounded-3xl border border-gray-100 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:p-7">
          <div>
            <label htmlFor="name" className="mb-2 block text-sm font-semibold">Votre nom</label>
            <input
              id="name"
              name="name"
              autoComplete="name"
              required
              maxLength={100}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 dark:border-gray-700 dark:bg-gray-950 dark:focus:ring-violet-900"
              placeholder="Ex. Grâce Nzambe"
            />
          </div>

          <div>
            <label htmlFor="phone" className="mb-2 block text-sm font-semibold">Votre numéro WhatsApp</label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              required
              maxLength={30}
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 dark:border-gray-700 dark:bg-gray-950 dark:focus:ring-violet-900"
              placeholder="Ex. +243 000 000 000"
            />
          </div>

          <div>
            <label htmlFor="date" className="mb-2 block text-sm font-semibold">Date de votre événement</label>
            <input
              id="date"
              name="date"
              type="date"
              required
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 dark:border-gray-700 dark:bg-gray-950 dark:focus:ring-violet-900"
            />
          </div>

          <div>
            <label htmlFor="eventType" className="mb-2 block text-sm font-semibold">Type d’événement</label>
            <select
              id="eventType"
              name="eventType"
              required
              defaultValue=""
              className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 dark:border-gray-700 dark:bg-gray-950 dark:focus:ring-violet-900"
            >
              <option value="" disabled>Choisissez un type d’événement</option>
              {eventTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </div>

          {missingNumber && (
            <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
              Le numéro WhatsApp de l’équipe n’est pas disponible pour le moment. Réessayez plus tard ou contactez-nous depuis la page d’accueil.
            </p>
          )}

          <button
            type="submit"
            disabled={adminPhoneLoading}
            className="w-full rounded-xl bg-gradient-to-r from-[#25D366] to-[#128C7E] px-5 py-3.5 text-sm font-bold text-white shadow-md transition hover:brightness-105"
          >
            {adminPhoneLoading ? 'Chargement…' : 'Continuer sur WhatsApp'}
          </button>
          <p className="text-center text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            Votre message ne sera envoyé qu’après confirmation dans WhatsApp.
          </p>
        </form>
      </main>
    </div>
  );
}
