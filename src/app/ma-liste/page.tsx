import type { Metadata } from 'next';
import Link from 'next/link';
import GuestPlanner from '@/components/guest-planning/GuestPlanner';

export const metadata: Metadata = {
  title: 'Ma liste d’invités gratuite',
  robots: { index: false, follow: false },
};
export default function GuestPlanningPage() {
  return (
    <div className="min-h-screen shrink-0 bg-gray-950 text-gray-100">
      <header className="border-b border-gray-800 px-5 py-4">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3">
          <Link href="/" className="text-lg font-extrabold">
            Eventia<span className="text-violet-400">.</span>
          </Link>
          <Link href="/dashboard" className="text-sm text-violet-200">
            Mon espace
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-5 px-5 py-7">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-300">
            Avançons à votre rythme
          </p>
          <h1 className="mt-2 text-2xl font-extrabold">Ma liste d’invités</h1>
          <p className="mt-2 text-sm text-gray-300">
            Une seule liste, plusieurs cérémonies, chaque invité à sa place.
          </p>
        </div>
        <GuestPlanner />
      </main>
    </div>
  );
}
