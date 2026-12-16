import { CalendarDays, Church, Heart, Landmark, UserRound, UsersRound } from 'lucide-react';
import { StoryArt } from '@/components/brand/StoryArt';
import { guestKind, type PlanningGuest, type CeremonyKind } from '@/lib/guest-planning/model';

export function GuestAvatar({ guest }: { guest: PlanningGuest }) {
  const kind = guestKind(guest),
    Icon = kind === 'person' ? UserRound : kind === 'couple' ? Heart : UsersRound;
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-300"
    >
      <Icon size={19} strokeWidth={1.7} />
    </span>
  );
}
const groupColors = [
  'border-violet-400/20 bg-violet-500/10 text-violet-200',
  'border-sky-400/20 bg-sky-500/10 text-sky-200',
  'border-amber-400/20 bg-amber-500/10 text-amber-200',
  'border-emerald-400/20 bg-emerald-500/10 text-emerald-200',
];
export function GroupBadge({ name }: { name: string }) {
  const hash = [...name].reduce((s, c) => s + c.charCodeAt(0), 0);
  return (
    <span
      className={`inline-flex max-w-full break-words rounded-md border px-2 py-1 text-[11px] ${groupColors[hash % groupColors.length]}`}
    >
      {name}
    </span>
  );
}
export function CeremonyBadge({ ceremony }: { ceremony: CeremonyKind }) {
  const Icon = ceremony === 'civil' ? Landmark : ceremony === 'religious' ? Church : CalendarDays;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-gray-800/60 px-2 py-1 text-[11px] text-gray-300">
      <Icon aria-hidden="true" size={12} />
      {ceremony === 'civil' ? 'Civil' : ceremony === 'religious' ? 'Religieux' : 'Coutumier'}
    </span>
  );
}
export function EmptyGuestList() {
  return (
    <div className="rounded-2xl border border-dashed border-gray-700 px-5 py-6 text-center">
      <StoryArt name="guests" alt="" className="mx-auto mb-3 h-24 w-32 object-contain" />
      <h2 className="text-sm font-semibold text-white">Ajoutez vos premiers invités</h2>
      <p className="mx-auto mt-2 max-w-xs text-xs leading-relaxed text-gray-400">
        Une personne, un couple ou une famille. Le téléphone et les cérémonies restent facultatifs.
      </p>
    </div>
  );
}
