import type { Metadata } from 'next';
import Link from 'next/link';
import { ThemeToggle } from '@/providers/theme-toggle';
import AcquisitionWizard from '@/components/acquisition/AcquisitionWizard';

export const metadata: Metadata = {
  title: 'Préparer une demande de conception',
  description: 'Présentez votre événement à l’équipe Eventia et recevez une estimation personnalisée pour vos invitations numériques.',
};

export default function DemandePage() {
  return (
    <div className="min-h-screen bg-[#FDFBF7] text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      <header className="relative z-10 border-b border-rose-100 bg-white/95 dark:border-gray-800 dark:bg-gray-900/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="text-lg font-extrabold tracking-tight text-gray-900 dark:text-gray-100">
            Eventia<span className="text-violet-600">.</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-gray-500 sm:inline">Demande de conception</span>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <AcquisitionWizard />
    </div>
  );
}
