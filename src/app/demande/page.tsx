import type { Metadata } from 'next';
import Link from 'next/link';
import { ThemeToggle } from '@/providers/theme-toggle';
import AcquisitionFlow from '@/components/acquisition/AcquisitionFlow';

export const metadata: Metadata = {
  title: 'Votre invitation numérique de mariage',
  description: 'Présentez votre événement à l’équipe Eventia et recevez une estimation personnalisée pour vos invitations numériques.',
};

export default function DemandePage() {
  return (
    <div className="flex h-dvh shrink-0 flex-col overflow-hidden bg-[#FDFBF7] text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      <header className="relative z-10 h-14 shrink-0 border-b border-rose-100 bg-white/95 dark:border-gray-800 dark:bg-gray-900/95">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="text-lg font-extrabold tracking-tight text-gray-900 dark:text-gray-100">
            Eventia<span className="text-violet-600">.</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-gray-500 sm:inline">Invitation numérique</span>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <AcquisitionFlow />
    </div>
  );
}
