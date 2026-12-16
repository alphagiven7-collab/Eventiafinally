import { CalendarDays, Church, Heart, Landmark, UserRound, UsersRound } from 'lucide-react';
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
      <svg aria-hidden="true" viewBox="0 0 144 104" className="mx-auto mb-3 h-20 w-28" fill="none">
        <circle cx="72" cy="52" r="48" fill="#8b5cf6" fillOpacity=".08" />
        <rect
          x="38"
          y="14"
          width="70"
          height="82"
          rx="12"
          fill="#111827"
          stroke="#a78bfa"
          strokeWidth="1.5"
        />
        <rect x="59" y="8" width="28" height="12" rx="5" fill="#7c3aed" />
        {[34, 55, 76].map((y, index) => (
          <g key={y}>
            <circle cx="53" cy={y} r="5" fill={index === 1 ? '#6ee7b7' : '#c4b5fd'} />
            <path
              d={`M65 ${y - 2}h26 M65 ${y + 4}h17`}
              stroke="#9ca3af"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
        ))}
        <circle cx="108" cy="78" r="16" fill="#7c3aed" />
        <path
          d="M101 78l5 5 9-10"
          stroke="white"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <h2 className="text-sm font-semibold text-white">Ajoutez vos premiers invités</h2>
      <p className="mx-auto mt-2 max-w-xs text-xs leading-relaxed text-gray-400">
        Une personne, un couple ou une famille. Le téléphone et les cérémonies restent facultatifs.
      </p>
    </div>
  );
}
