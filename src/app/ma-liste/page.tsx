import type { Metadata } from 'next';
import Link from 'next/link';
import OrganizerNavigation from '@/components/account/OrganizerNavigation';
import GuestPlanner from '@/components/guest-planning/GuestPlanner';

export const metadata: Metadata = {
  title: 'Ma liste d’invités gratuite',
  robots: { index: false, follow: false },
};
export default function GuestPlanningPage() {
  return (
    <div className="min-h-screen shrink-0 bg-gray-950 text-gray-100">
      <header className="border-b border-gray-800 px-5 py-3">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3">
          <Link href="/" className="text-lg font-extrabold">
            Eventia<span className="text-violet-400">.</span>
          </Link>
          <span className="text-xs text-violet-200">Organisation gratuite</span>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-5 py-5 pb-28">
        <div>
          <h1 className="mt-2 text-2xl font-extrabold">Ma liste d’invités</h1>
        </div>
        <GuestPlanner />
      </main>
      <OrganizerNavigation />
    </div>
  );
}
