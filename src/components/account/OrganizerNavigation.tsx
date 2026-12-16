'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Users, CalendarDays, CircleUser } from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import { useSendingAccess } from '@/hooks/useSendingAccess';
export default function OrganizerNavigation() {
  const { user } = useAuth(),
    pathname = usePathname(),
    { allowed } = useSendingAccess();
  if (!user) return null;
  const items = [
    { href: '/dashboard', label: 'Mariages', Icon: CalendarDays },
    ...(allowed ? [{ href: '/dashboard/invites', label: 'Envoi', Icon: Users }] : []),
    { href: '/ma-liste', label: 'Ma liste', Icon: Users },
    { href: '/profile', label: 'Profil', Icon: CircleUser },
  ];
  return (
    <nav
      aria-label="Navigation du compte"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] text-gray-700 backdrop-blur lg:hidden dark:border-gray-700 dark:bg-gray-900/95 dark:text-gray-300"
    >
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length},minmax(0,1fr))` }}>
        {items.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? 'page' : undefined}
            className={`flex min-h-14 flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold ${pathname === href ? 'text-violet-600 dark:text-violet-300' : ''}`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
