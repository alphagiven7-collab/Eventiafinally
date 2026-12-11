'use client';

import { toTimeInput } from '@/lib/utils';
import { useState, useEffect, useCallback, useId, useMemo, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useToast } from '@/components/ui';
import { useAuth, SUPABASE_REQUIRED } from '@/providers/auth-provider';
import PhotoUploader from '@/components/ui/photo-uploader';
import { trackPixelCustom } from '@/lib/analytics/pixel';
import { ShareInvitationDialog } from '@/components/share/ShareInvitationDialog';
import InvitationExperience from '@/components/invitation/InvitationExperience';
import { compressImageFile, formatDataUrlSize, shareJpegDataUrl, shrinkDataUrl } from '@/lib/utils/image-compression';
import {
  Music,
  Upload,
  X,
  Eye,
  EyeOff,
  ArrowLeft,
  ExternalLink,
  MessageCircle,
  Heart,
  Mail,
  Camera,
  Calendar,
  Sparkles,
  Sun,
  Moon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import {
  CardTextAlign,
  CardTextWeight,
  EventWithSettings,
  HeroTextColor,
  HeroTextPosition,
  HeroTextSize,
  CardTheme,
  HeroTextStyle,
  InvitationModel,
  ProgramItem,
  PracticalInfoItem,
  DrinkItem,
} from '@/types';
import { buttonFromPair, cardTextOf, CARD_THEMES, COLOR_HARMONIES, familyMotifsVisible, INVITATION_CARDS, heroBrightnessOf, heroTextOf, invitationModel } from '@/lib/invitation/appearance';
import { DRINK_CATEGORIES, normalizeDrinkCategory } from '@/lib/invitation/drinks';
import { coverPhotoOf, coverPositionOf } from '@/lib/invitation/cover';
import { getEventBySlug } from '@/data/events';
import { isSupabaseReady } from '@/config/supabase';
import { createClient } from '@/lib/supabase/client';
import { fetchInvitationBySlug, publishInvitation } from '@/lib/events/store';
import { isCurrentSuperAdmin } from '@/lib/admin/session';
import { clearCreationDraft, readCreationDraft, writeCreationDraft } from '@/lib/drafts/local-draft';
import { useHydrated } from '@/hooks/useHydrated';

/* ─────────────────────────────────────────────
   Section collapsible réutilisable
   ───────────────────────────────────────────── */
function Section({
  title,
  subtitle,
  icon,
  children,
  defaultOpen = false,
}: {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={contentId}
        className="w-full flex items-center justify-between p-5 text-left hover:bg-gray-50 dark:hover:bg-gray-750 transition"
      >
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 flex items-center justify-center flex-shrink-0">
              {icon}
            </span>
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">{title}</h2>
          </div>
          {subtitle && !open && (
            <p className="text-[11px] text-gray-400 dark:text-gray-500 ml-9">{subtitle}</p>
          )}
        </div>
        <svg
          className={`w-4 h-4 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <div id={contentId} className="px-5 pb-5 border-t border-gray-100 dark:border-gray-700">
          {subtitle && (
            <p className="text-[11px] text-gray-400 dark:text-gray-500 italic mb-2 -mx-5 px-5 py-2.5 bg-gray-50/50 dark:bg-gray-700/30">
              {subtitle}
            </p>
          )}
          {children}
        </div>
      )}
    </section>
  );
}

/* ─────────────────────────────────────────────
   Composant champ texte réutilisable
   ───────────────────────────────────────────── */
const TEXT_STYLE_OPTIONS = [
  ['classic', 'Classique'],
  ['elegant', 'Élégant'],
  ['modern', 'Moderne'],
  ['straight', 'Capitales'],
  ['script', 'Manuscrit'],
  ['signature', 'Signature'],
] as const;

function CardThemeSwatch({ theme, ink, light }: { theme: CardTheme; ink: string; light: string }) {
  const frame = { height: 64 } as const;
  if (theme === 'deco') {
    return (
      <div className="relative overflow-hidden rounded-xl" style={{ ...frame, background: '#12141c' }}>
        <div className="absolute inset-1.5 rounded-sm border" style={{ borderColor: '#d9b86c' }} />
        <div className="absolute inset-2.5 rounded-sm border" style={{ borderColor: 'rgba(217,184,108,.5)' }} />
        <div className="absolute inset-x-0 top-3.5 text-center text-[13px] font-semibold" style={{ color: '#e8c97a', fontFamily: 'Georgia, serif' }}>A · E</div>
        <div className="absolute inset-x-6 bottom-4 h-1 rounded" style={{ background: 'rgba(244,236,216,.55)' }} />
      </div>
    );
  }
  if (theme === 'envelope') {
    return (
      <div className="relative overflow-hidden rounded-xl" style={{ ...frame, background: '#efe4d0' }}>
        <div className="absolute inset-x-0 top-0 h-9" style={{ background: '#f8f1e3', clipPath: 'polygon(0 0,100% 0,50% 100%)' }} />
        <div className="absolute left-1/2 top-6 h-5 w-5 -translate-x-1/2 rounded-full" style={{ background: '#8a2f2f', boxShadow: '0 1px 3px rgba(0,0,0,.35)' }} />
      </div>
    );
  }
  if (theme === 'botanical') {
    return (
      <div className="relative overflow-hidden rounded-xl" style={{ ...frame, background: `radial-gradient(circle at 0 0, ${light}55, transparent 60%), #fffaf0` }}>
        <svg viewBox="0 0 120 64" className="absolute inset-0 h-full w-full" fill="none" stroke={ink} strokeWidth="1" strokeLinecap="round">
          <path d="M4 4C20 20 34 28 56 30" opacity=".7" />
          <path d="M14 12c4-6 10-6 12-2-4 4-8 5-12 2zM26 20c4-6 10-6 12-2-4 4-8 5-12 2zM38 26c4-6 10-6 12-2-4 4-8 5-12 2z" fill={light} fillOpacity=".5" />
          <path d="M116 60C100 44 86 36 64 34" opacity=".7" />
          <path d="M106 52c-4 6-10 6-12 2 4-4 8-5 12-2zM94 44c-4 6-10 6-12 2 4-4 8-5 12-2z" fill={light} fillOpacity=".5" />
        </svg>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-xl border" style={{ ...frame, background: '#fffdfa', borderColor: `${ink}33` }}>
      <div className="absolute inset-1.5 rounded-lg border" style={{ borderColor: `${ink}33` }} />
      <div className="absolute inset-x-0 top-4 mx-auto h-px w-10" style={{ background: light }} />
    </div>
  );
}

function ChoiceRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={`px-3 py-2 rounded-full text-xs font-medium border transition ${
              value === id
                ? 'border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900'
                : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function ColorChoice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const safe = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#5b21b6';
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 dark:border-gray-700 px-3 py-2">
      <span className="text-xs font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <span className="flex items-center gap-2">
        <span className="text-[11px] uppercase text-gray-400">{safe}</span>
        <input
          type="color"
          value={safe}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-10 cursor-pointer border-0 bg-transparent p-0"
          aria-label={label}
        />
      </span>
    </label>
  );
}

function Field({
  label,
  help,
  value,
  onChange,
  type = 'text',
  placeholder,
  required,
  rows,
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
  rows?: number;
}) {
  const base =
    'w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-rose-400 outline-none transition';
  return (
    <div>
      <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      {help && (
        <p className="text-[10px] text-gray-400 dark:text-gray-500 mb-1.5 leading-relaxed">
          {help}
        </p>
      )}
      {rows ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={rows}
          className={`${base} resize-none`}
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={base}
        />
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────
   Uploader audio local
   ───────────────────────────────────────────── */
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

function AudioUploader({
  value,
  saved,
  onChange,
  onClear,
}: {
  value: string;
  saved?: boolean;
  onChange: (dataUrl: string) => void;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');

  const handleFile = async (file: File) => {
    setError('');
    const audioName = /\.(mp3|m4a|aac|wav|ogg|mp4|webm)$/i.test(file.name);
    const audioType = file.type.startsWith('audio/') || file.type === 'video/mp4';
    if (!audioName && !audioType) {
      setError('Choisissez un fichier MP3, M4A ou WAV.');
      return;
    }
    if (file.size <= 0) {
      setError('Ce morceau est protégé. Choisissez un fichier MP3 dans Fichiers.');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      const mega = (file.size / (1024 * 1024)).toFixed(1).replace('.', ',');
      setError(`Ce fichier fait ${mega} Mo. L'invitation accepte une musique jusqu'à 5 Mo.`);
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string' && reader.result.startsWith('data:')) resolve(reader.result);
          else reject(new Error('empty'));
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      setFileName(file.name);
      onChange(dataUrl);
    } catch {
      setError('La lecture du fichier a échoué. Réessayez avec un MP3.');
    }
    setUploading(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="space-y-2">
      {value || saved ? (
        <div className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl border border-gray-100 dark:border-gray-600 min-w-0">
          <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center flex-shrink-0">
            <Music className="w-5 h-5 text-blue-600 dark:text-blue-300" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-gray-700 dark:text-gray-300 truncate">
              {fileName || (saved && !value ? 'Musique enregistrée' : 'Musique importée')}
            </p>
            {value ? (
              <audio src={value} controls className="w-full max-w-full h-8 mt-1" />
            ) : (
              <p className="text-[10px] text-gray-400 mt-1">La musique démarre à l&apos;ouverture de l&apos;invitation.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onChange('');
              onClear?.();
              setFileName('');
              setError('');
            }}
            className="p-2 text-violet-700 hover:bg-violet-50 dark:hover:bg-violet-900/20 rounded-lg transition"
            aria-label="Retirer la musique"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <label className="relative block w-full cursor-pointer">
          <input
            ref={inputRef}
            type="file"
            accept=".mp3,.m4a,.aac,.wav,.ogg,.mp4,.webm,audio/*"
            className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
          <span className="flex items-center gap-3 p-4 border-2 border-dashed border-violet-300 dark:border-violet-700 rounded-xl text-left">
            <span className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center flex-shrink-0">
              {uploading ? (
                <span className="w-5 h-5 border-2 border-violet-600 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Upload className="w-5 h-5 text-blue-600 dark:text-blue-300" />
              )}
            </span>
            <span>
              <span className="block text-xs font-semibold text-gray-800 dark:text-gray-100">
                {uploading ? 'Import en cours...' : 'Importer une musique'}
              </span>
              <span className="block text-[10px] text-gray-400 dark:text-gray-500">
                MP3, M4A ou WAV, 5 Mo maximum. Un titre protégé du téléphone ne peut pas être lu.
              </span>
            </span>
          </span>
        </label>
      )}
      {error && <p className="text-xs text-violet-700 dark:text-violet-300">{error}</p>}
    </div>
  );
}

/* ─────────────────────────────────────────────
   Uploader image unique avec réduction & conversion automatique
   ───────────────────────────────────────────── */
function SingleImageUploader({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (dataUrl: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      const dataUrl = await compressImageFile(file, {
        maxWidthOrHeight: 900,
        quality: 0.7,
        maxBytes: 80 * 1024,
      });
      onChange(dataUrl);
    } catch {
      alert("Erreur lors de l'import de l'image.");
    }
    setUploading(false);
    if (inputRef.current) inputRef.current.value = '';
  };

  const sizeInfo = formatDataUrlSize(value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
          {label}
        </label>
        {sizeInfo && (
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
            Prête ({sizeInfo})
          </span>
        )}
      </div>
      {help && (
        <p className="text-[10px] text-gray-400 dark:text-gray-500 leading-relaxed">
          {help}
        </p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
        }}
      />
      {value ? (
        <div className="space-y-2">
          <div className="relative rounded-xl overflow-hidden border border-gray-200 dark:border-gray-600 h-40 bg-gray-100 dark:bg-gray-800">
            <img src={value} alt={label} className="w-full h-full object-cover" />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="flex-1 py-2 px-3 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-800 dark:text-gray-200 rounded-lg text-xs font-medium transition"
            >
              {uploading ? 'Conversion...' : 'Changer la photo'}
            </button>
            <button
              type="button"
              onClick={() => onChange('')}
              className="py-2 px-3 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-lg text-xs font-medium transition"
            >
              Supprimer
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="w-full flex flex-col items-center gap-2 p-5 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl cursor-pointer hover:border-rose-300 hover:bg-rose-50/50 dark:hover:bg-rose-900/10 transition"
        >
          <div className="w-10 h-10 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center">
            {uploading ? (
              <div className="w-5 h-5 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
            ) : (
              <Upload className="w-5 h-5 text-blue-600 dark:text-blue-300" />
            )}
          </div>
          <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
            {uploading ? 'On prépare la photo...' : 'Touchez pour ajouter une photo'}
          </p>
          <p className="text-[10px] text-gray-400 dark:text-gray-500">
            Elle s&apos;affiche plus vite une fois prête
          </p>
        </button>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────
   Éditeur de programme (liste dynamique)
   ───────────────────────────────────────────── */
function ProgramEditor({
  items,
  onChange,
}: {
  items: ProgramItem[];
  onChange: (items: ProgramItem[]) => void;
}) {
  const addItem = () => onChange([...items, { time: '', title: '', color: 'pink' }]);
  const updateItem = (i: number, field: keyof ProgramItem, val: string) => {
    const copy = [...items];
    copy[i] = { ...copy[i], [field]: val };
    onChange(copy);
  };
  const removeItem = (i: number) => onChange(items.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-2.5 mt-2">
      {items.map((item, i) => (
        <div
          key={i}
          className="flex gap-2 items-center p-2.5 bg-gray-50 dark:bg-gray-700/50 rounded-xl border border-gray-100 dark:border-gray-600"
        >
          <input
            type="text"
            value={item.time}
            onChange={(e) => updateItem(i, 'time', e.target.value)}
            placeholder="16h00"
            className="w-20 px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
          />
          <input
            type="text"
            value={item.title}
            onChange={(e) => updateItem(i, 'title', e.target.value)}
            placeholder="Cérémonie, cocktail, dîner"
            className="flex-1 px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
          />
          <select
            value={item.color}
            onChange={(e) => updateItem(i, 'color', e.target.value)}
            className="px-2 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
          >
            <option value="pink">Rose</option>
            <option value="blue">Bleu</option>
            <option value="green">Vert</option>
            <option value="purple">Violet</option>
          </select>
          <button
            type="button"
            onClick={() => removeItem(i)}
            className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addItem}
        className="w-full py-2.5 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-xs font-medium text-gray-500 dark:text-gray-400 hover:border-rose-300 hover:text-rose-500 transition"
      >
        + Ajouter un moment
      </button>
    </div>
  );
}

/* ─────────────────────────────────────────────
   Éditeur d'infos pratiques (liste dynamique)
   ───────────────────────────────────────────── */
function PracticalInfoEditor({
  items,
  onChange,
}: {
  items: PracticalInfoItem[];
  onChange: (items: PracticalInfoItem[]) => void;
}) {
  const addItem = () => onChange([...items, { icon: 'car', title: '', text: '' }]);
  const updateItem = (i: number, field: keyof PracticalInfoItem, val: string) => {
    const copy = [...items];
    copy[i] = { ...copy[i], [field]: val };
    onChange(copy);
  };
  const removeItem = (i: number) => onChange(items.filter((_, idx) => idx !== i));

  return (
    <div className="space-y-2.5 mt-2">
      {items.map((item, i) => (
        <div
          key={i}
          className="p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl border border-gray-100 dark:border-gray-600 space-y-2"
        >
          <div className="flex gap-2 items-center">
            <select
              value={item.icon}
              onChange={(e) => updateItem(i, 'icon', e.target.value)}
              className="px-2 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            >
              <option value="car">Accès / Parking</option>
              <option value="bed">Hébergement</option>
              <option value="wine">Réception</option>
            </select>
            <input
              type="text"
              value={item.title}
              onChange={(e) => updateItem(i, 'title', e.target.value)}
              placeholder="Parking gratuit"
              className="flex-1 px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
            />
            <button
              type="button"
              onClick={() => removeItem(i)}
              className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition"
            >
              ✕
            </button>
          </div>
          <textarea
            value={item.text}
            onChange={(e) => updateItem(i, 'text', e.target.value)}
            placeholder="Où se garer, où dormir, ce qu'il faut savoir"
            rows={2}
            className="w-full px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 resize-none"
          />
        </div>
      ))}
      <button
        type="button"
        onClick={addItem}
        className="w-full py-2.5 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-xs font-medium text-gray-500 dark:text-gray-400 hover:border-rose-300 hover:text-rose-500 transition"
      >
        + Ajouter une info
      </button>
    </div>
  );
}

/* ─────────────────────────────────────────────
   Palettes d'harmonies rapides
   ───────────────────────────────────────────── */
const TEXT_WEIGHT_OPTIONS = [
  ['fine', 'Fin'],
  ['clear', 'Net'],
  ['strong', 'Fort'],
] as const;

/* ═══════════════════════════════════════════════
   PAGE PRINCIPALE
   ═══════════════════════════════════════════════ */
function EditEventContent() {
  const params = useParams();
  const router = useRouter();
  const { addToast } = useToast();
  const { user } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const slug = params.slug as string;

  const [event, setEvent] = useState<EventWithSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(false);

  useEffect(() => {
    const onTheme = (themeEvent: Event) => {
      const next = (themeEvent as CustomEvent<string>).detail;
      if (next === 'dark' || next === 'light') setTheme(next);
    };
    window.addEventListener('invitia-theme-change', onTheme);
    return () => window.removeEventListener('invitia-theme-change', onTheme);
  }, [setTheme]);

  // ── 1. L'essentiel (Qui, Quand, Où) ──
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [coupleLeft, setCoupleLeft] = useState('');
  const [coupleRight, setCoupleRight] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('');
  const [editorMode, setEditorMode] = useState<'simple' | 'advanced' | null>(() => {
    if (typeof window === 'undefined') return null;
    const saved = localStorage.getItem('eventia_editor_mode');
    return saved === 'simple' || saved === 'advanced' ? saved : null;
  });
  const advanced = editorMode === 'advanced';
  const chooseEditorMode = (mode: 'simple' | 'advanced') => {
    setEditorMode(mode);
    localStorage.setItem('eventia_editor_mode', mode);
  };
  const [location, setLocation] = useState('');
  const [address, setAddress] = useState('');
  const [mapLink, setMapLink] = useState('');
  const [venueMapImage, setVenueMapImage] = useState('');

  // ── 2. Texte de la carte & Couleurs ──
  const [inviteIntro, setInviteIntro] = useState('');
  const [inviteSecondary, setInviteSecondary] = useState('');
  const [cardKicker, setCardKicker] = useState('On vous invite');
  const [cardGreeting, setCardGreeting] = useState('Bonjour');
  const [cardTheme, setCardTheme] = useState<CardTheme>('classic');
  const [cardStyle, setCardStyle] = useState<HeroTextStyle>('classic');
  const [cardMessageStyle, setCardMessageStyle] = useState<HeroTextStyle>('classic');
  const [cardSize, setCardSize] = useState<HeroTextSize>('normal');
  const [cardAlign, setCardAlign] = useState<CardTextAlign>('center');
  const [cardWeight, setCardWeight] = useState<CardTextWeight>('clear');
  const [heroBand, setHeroBand] = useState(false);
  const [mainText, setMainText] = useState('');
  const [reserveText, setReserveText] = useState('');
  const [declineText, setDeclineText] = useState('');
  const [confirmedText, setConfirmedText] = useState('');
  const [rsvpPrompt, setRsvpPrompt] = useState('');
  const [rsvpDeadlineText, setRsvpDeadlineText] = useState('');
  const [qrDisplayMode, setQrDisplayMode] = useState<'immediate' | 'after-confirmation'>('after-confirmation');
  const [primaryColor, setPrimaryColor] = useState('#5b21b6');
  const [accentColor, setAccentColor] = useState('#2563eb');
  const [rsvpButtonColor, setRsvpButtonColor] = useState('#7c3aed');

  // ── 3. Photos & Musique ──
  const [heroImage, setHeroImage] = useState('');
  const [coverPosition, setCoverPosition] = useState({ x: 50, y: 50 });
  const [coverPhotos, setCoverPhotos] = useState<string[]>([]);
  const [secGallery, setSecGallery] = useState(true);
  const [galleryKicker, setGalleryKicker] = useState('Ensemble');
  const [galleryTitle, setGalleryTitle] = useState('Nos photos');
  const [galleryFlowText, setGalleryFlowText] = useState('La suite de nos souvenirs');
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [musicUrl, setMusicUrl] = useState('');
  const [musicHasFile, setMusicHasFile] = useState(false);
  const [musicVolume, setMusicVolume] = useState(35);

  // ── 4. Programme, Tenue & Infos ──
  const [secCountdown, setSecCountdown] = useState(true);
  const [programSectionTitle, setProgramSectionTitle] = useState('');
  const [program, setProgram] = useState<ProgramItem[]>([]);
  const [drinks, setDrinks] = useState<DrinkItem[]>([]);
  const [secDressCode, setSecDressCode] = useState(true);
  const [secGuestbook, setSecGuestbook] = useState(false);
  const [dressCodeTitle, setDressCodeTitle] = useState('');
  const [dressCodeColor, setDressCodeColor] = useState('#c06c84');
  const [dressImages, setDressImages] = useState<string[]>([]);
  const [practicalSectionTitle, setPracticalSectionTitle] = useState('');
  const [practicalInfo, setPracticalInfo] = useState<PracticalInfoItem[]>([]);

  // ── 5. Notre histoire & Contact (optionnels) ──
  const [aboutTitle, setAboutTitle] = useState('');
  const [aboutStory1, setAboutStory1] = useState('');
  const [aboutStory2, setAboutStory2] = useState('');
  const [aboutImage, setAboutImage] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [donationLink, setDonationLink] = useState('');
  const [whatsappDonation, setWhatsappDonation] = useState('');
  const [whatsappDonationMessage, setWhatsappDonationMessage] = useState('');
  const [invitationTemplate, setInvitationTemplate] = useState<InvitationModel>('ecran');
  const [showFamilyMotifs, setShowFamilyMotifs] = useState(false);
  const [heroPosition, setHeroPosition] = useState<HeroTextPosition>('center');
  const [heroSize, setHeroSize] = useState<HeroTextSize>('normal');
  const [heroStyle, setHeroStyle] = useState<HeroTextStyle>('classic');
  const [heroColor, setHeroColor] = useState<HeroTextColor>('white');
  const [heroBrightness, setHeroBrightness] = useState(50);
  const [textRelief, setTextRelief] = useState(true);
  const [textReliefColor, setTextReliefColor] = useState('#1e293b');
  const [hiddenCards, setHiddenCards] = useState<string[]>([]);
  const [cardPhotos, setCardPhotos] = useState<Record<string, string>>({});
  const [groomMotifImage, setGroomMotifImage] = useState('');
  const [brideMotifImage, setBrideMotifImage] = useState('');
  const [rsvpDeadline, setRsvpDeadline] = useState('');
  const [leaveAsk, setLeaveAsk] = useState(false);
  const hydrated = useHydrated();
  const fromAdmin = hydrated && new URLSearchParams(window.location.search).get('from') === 'admin';
  const [blocked, setBlocked] = useState(false);

  /* ── Chargement de l'événement ── */
  useEffect(() => {
    let cancelled = false;

    async function loadEvent() {
      const draft = await readCreationDraft();
      const sameDraft = draft && draft.slug === slug ? draft : null;

      if (isSupabaseReady() && user?.id) {
        try {
          const hosted = await fetchInvitationBySlug(createClient(), slug, { includeMusic: false });
          if (cancelled) return;
          if (hosted && hosted.user_id && hosted.user_id !== user.id) {
            const admin = await isCurrentSuperAdmin(user.id);
            if (!admin) {
              setBlocked(true);
              setLoading(false);
              return;
            }
            if (!cancelled) populateFields(hosted);
            return;
          }
          if (sameDraft && (!hosted || sameDraft.savedAt >= (hosted?.updated_at || ''))) {
            const attached = await publishInvitation(createClient(), {
              ...sameDraft.event,
              user_id: user.id,
              is_published: hosted?.is_published ?? false,
            });
            if (!attached.error) {
              await clearCreationDraft();
              const fresh = await fetchInvitationBySlug(createClient(), slug, { includeMusic: false });
              if (fresh && !cancelled) {
                populateFields(fresh);
                addToast('success', 'Votre brouillon est rattaché à votre compte.');
                return;
              }
            }
          }
          if (hosted) {
            if (sameDraft) await clearCreationDraft();
            populateFields(hosted);
            return;
          }
        } catch {
          // Le brouillon local reste disponible.
        }
      }

      if (sameDraft && !cancelled) {
        populateFields(sameDraft.event);
        return;
      }

      if (user?.id) {
        const demo = getEventBySlug(slug);
        if (demo && !cancelled) {
          populateFields(demo);
          return;
        }
      }

      if (!cancelled) setLoading(false);
    }

    function populateFields(evt: EventWithSettings) {
      setEvent(evt);
      setTitle(evt.title || '');
      setSubtitle(evt.subtitle || '');
      setCoupleLeft(evt.coupleLeft || '');
      setCoupleRight(evt.coupleRight || '');
      setEventDate(evt.event_date ? new Date(evt.event_date).toISOString().split('T')[0] : '');
      setEventTime(toTimeInput(evt.event_time) || evt.event_time || '');
      setLocation(evt.venue || evt.location || '');
      setAddress(evt.venueDetails?.address || evt.address || '');
      setMapLink(evt.links?.map || evt.mapLink || '');
      setVenueMapImage(evt.venueDetails?.mapImage || evt.mapImage || '');

      setHeroImage(coverPhotoOf(evt));
      setCoverPosition(coverPositionOf(evt.coverPosition));
      setCoverPhotos(evt.bestPhotos || (evt.cover_image ? [evt.cover_image] : []));
      setGalleryKicker(evt.galleryKicker ?? 'Ensemble');
      setGalleryTitle(evt.galleryTitle ?? 'Nos photos');
      setGalleryFlowText(evt.galleryFlowText ?? 'La suite de nos souvenirs');
      setInviteIntro(evt.inviteIntro || '{couple} ont le plaisir de vous inviter à leur mariage. Votre présence rendra cette journée encore plus belle.');
      setInviteSecondary(evt.inviteSecondary || '');
      setCardKicker(evt.cardKicker === undefined ? 'On vous invite' : evt.cardKicker);
      setCardGreeting(evt.cardGreeting === undefined ? 'Bonjour' : evt.cardGreeting);
      const card = cardTextOf(evt.cardText);
      setCardTheme(card.theme);
      setCardStyle(card.style);
      setCardMessageStyle(card.messageStyle);
      setCardSize(card.size);
      setCardAlign(card.align);
      setCardWeight(card.weight);
      setMainText(evt.mainText || '');
      setReserveText(evt.reserveText || '');
      setDeclineText(evt.declineText || '');
      setConfirmedText(evt.confirmedText || '');
      setRsvpPrompt(evt.rsvpPrompt || '');
      setRsvpDeadlineText(evt.rsvpDeadlineText || '');
      setQrDisplayMode(evt.qrDisplayMode || 'after-confirmation');

      setPrimaryColor(evt.branding?.primaryColor || '#5b21b6');
      setAccentColor(evt.branding?.accentColor || '#2563eb');
      setRsvpButtonColor(evt.rsvpButtonColor || '#7c3aed');

      setAboutTitle(evt.aboutTitle || '');
      setAboutStory1(evt.aboutStory1 || '');
      setAboutStory2(evt.aboutStory2 || '');
      setAboutImage(evt.aboutImage || '');

      setProgramSectionTitle(evt.programSectionTitle || '');
      setProgram(evt.program || []);
      setDrinks(evt.drinks || []);
      setDressCodeTitle(evt.dressCodeTitle || '');
      setDressCodeColor(evt.dressCodeColor || evt.branding?.accentColor || '#c06c84');
      setDressImages(evt.dressImages || []);
      setPracticalSectionTitle(evt.practicalSectionTitle || '');
      setPracticalInfo(evt.practicalInfo || []);

      setMusicEnabled(evt.ambiance?.enabled || false);
      setMusicUrl(evt.ambiance?.musicUrl || '');
      setMusicHasFile(Boolean(evt.ambiance?.hasFile) || (evt.ambiance?.musicUrl || '').startsWith('data:'));
      setMusicVolume(Math.round((evt.ambiance?.volume || 0.35) * 100));

      setSupportEmail(evt.links?.supportEmail || evt.supportEmail || '');
      setDonationLink(evt.links?.donation || '');
      setWhatsappDonation(evt.links?.whatsappDonation || evt.whatsappDonationPhone || '');
      setWhatsappDonationMessage(evt.links?.donationWhatsAppMessage || '');

      setInvitationTemplate(invitationModel(evt.invitationTemplate));
      setShowFamilyMotifs(familyMotifsVisible(evt));
      const hero = heroTextOf(evt.heroText);
      setHeroPosition(hero.position);
      setHeroSize(hero.size);
      setHeroStyle(hero.style);
      setHeroColor(hero.color);
      setHeroBand(evt.heroBand === true);
      setHeroBrightness(heroBrightnessOf(evt.heroBrightness));
      setTextRelief(evt.textRelief !== false);
      setTextReliefColor(evt.textReliefColor || '#1e293b');
      setHiddenCards((evt.hiddenCards || []).filter((id) => id !== 'rsvp'));
      setCardPhotos(evt.cardPhotos || {});
      setGroomMotifImage(evt.groomMotifImage || '');
      setBrideMotifImage(evt.brideMotifImage || '');
      setRsvpDeadline(evt.rsvpDeadline ? evt.rsvpDeadline.slice(0, 10) : '');
      setSecGallery(evt.sections?.gallery !== false);
      setSecCountdown(evt.sections?.countdown !== false);
      setSecDressCode(evt.sections?.dressCode !== false);
      setSecGuestbook(evt.sections?.guestbook === true);
      setLoading(false);
    }

    loadEvent();
    return () => {
      cancelled = true;
    };
  }, [slug, user?.id, addToast]);

  /* ── Objet événement construit en direct (pour l'aperçu ET la sauvegarde) ── */
  const liveEvent = useMemo<EventWithSettings | null>(() => {
    if (!event) return null;
    const primaryCover = heroImage;
    const namedTitle = [coupleLeft.trim(), coupleRight.trim()].filter(Boolean).join(' & ');
    const photoTitle = title.trim() || namedTitle || 'Votre mariage';
    return {
      ...event,
      title: photoTitle,
      subtitle: subtitle || undefined,
      coupleLeft: coupleLeft || undefined,
      coupleRight: coupleRight || undefined,
      event_date: eventDate ? new Date(eventDate).toISOString() : event.event_date,
      event_time: eventTime || undefined,
      location: location || 'Lieu de réception',
      venue: location || undefined,
      address: address || undefined,
      cover_image: primaryCover,
      hero_image: primaryCover || undefined,
      heroImage: primaryCover,
      coverPosition,
      coverPhotoCleared: !primaryCover,
      bestPhotos: coverPhotos,
      galleryKicker,
      galleryTitle,
      galleryFlowText,
      textRelief,
      textReliefColor,
      inviteIntro: inviteIntro || undefined,
      inviteSecondary: inviteSecondary.trim() ? inviteSecondary : undefined,
      cardKicker,
      cardGreeting,
      cardText: {
        theme: cardTheme,
        style: cardStyle,
        messageStyle: cardMessageStyle,
        size: cardSize,
        align: cardAlign,
        weight: cardWeight,
      },
      heroBand,
      mainText: mainText || undefined,
      reserveText: reserveText.trim() || undefined,
      declineText: declineText.trim() || undefined,
      confirmedText: confirmedText.trim() || undefined,
      rsvpPrompt: rsvpPrompt.trim() || undefined,
      rsvpDeadlineText: rsvpDeadlineText || undefined,
      rsvpButtonColor: rsvpButtonColor || undefined,
      qrDisplayMode,
      branding: {
        ...event.branding,
        primaryColor,
        accentColor,
        heroImage: primaryCover,
        welcomeImage: primaryCover,
        ogShareImage: primaryCover,
      },
      aboutTitle: aboutTitle || undefined,
      aboutStory1: aboutStory1 || undefined,
      aboutStory2: aboutStory2 || undefined,
      aboutImage: aboutImage || undefined,
      programSectionTitle: programSectionTitle || undefined,
      program: program.length > 0 ? program : undefined,
      drinks: drinks.filter((drink) => drink.name.trim()).length > 0 ? drinks.filter((drink) => drink.name.trim()) : undefined,
      venueDetails: {
        ...event.venueDetails,
        lat: event.venueDetails?.lat || '',
        lng: event.venueDetails?.lng || '',
        title: location || 'Lieu de réception',
        address: address || '',
        mapImage: venueMapImage || '',
      },
      dressCodeTitle: dressCodeTitle || undefined,
      dressCodeColor,
      dressImages: dressImages.length > 0 ? dressImages : undefined,
      practicalSectionTitle: practicalSectionTitle || undefined,
      practicalInfo: practicalInfo.length > 0 ? practicalInfo : undefined,
      ambiance: {
        enabled: musicEnabled,
        musicUrl,
        volume: musicVolume / 100,
        hasFile: musicHasFile || musicUrl.startsWith('data:'),
      },
      links: {
        ...event.links,
        map: mapLink || undefined,
        supportEmail: supportEmail || undefined,
        donation: donationLink || undefined,
        whatsappDonation: whatsappDonation || undefined,
        donationWhatsAppMessage: whatsappDonationMessage || undefined,
      },
      supportEmail: supportEmail || undefined,
      mapLink: mapLink || undefined,
      sections: {
        gallery: secGallery,
        countdown: secCountdown,
        dressCode: secDressCode,
        quiz: event.sections?.quiz || false,
        donation: Boolean(donationLink || whatsappDonation),
        guestbook: secGuestbook,
      },
      invitationTemplate,
      showFamilyMotifs,
      hiddenCards,
      cardPhotos,
      heroText: {
        position: heroPosition,
        size: heroSize,
        style: heroStyle,
        color: heroColor,
      },
      heroBrightness,
      groomMotifImage: groomMotifImage || undefined,
      brideMotifImage: brideMotifImage || undefined,
      rsvpDeadline: rsvpDeadline || undefined,
      guestLimit: event.guestLimit ?? 3,
      guestPack: event.guestPack,
    };
  }, [
    event,
    title,
    subtitle,
    coupleLeft,
    coupleRight,
    eventDate,
    eventTime,
    location,
    address,
    mapLink,
    venueMapImage,
    heroImage,
    coverPosition,
    coverPhotos,
    galleryKicker,
    galleryTitle,
    galleryFlowText,
    inviteIntro,
    inviteSecondary,
    cardKicker,
    cardGreeting,
    cardTheme,
    cardStyle,
    cardMessageStyle,
    cardSize,
    cardAlign,
    cardWeight,
    heroBand,
    mainText,
    aboutTitle,
    aboutStory2,
    programSectionTitle,
    practicalSectionTitle,
    whatsappDonationMessage,
    qrDisplayMode,
    reserveText,
    declineText,
    confirmedText,
    rsvpPrompt,
    rsvpDeadlineText,
    rsvpButtonColor,
    primaryColor,
    accentColor,
    aboutStory1,
    aboutImage,
    program,
    drinks,
    dressCodeTitle,
    dressCodeColor,
    dressImages,
    practicalInfo,
    musicEnabled,
    musicUrl,
    musicHasFile,
    musicVolume,
    supportEmail,
    donationLink,
    whatsappDonation,
    secGallery,
    secCountdown,
    secDressCode,
    secGuestbook,
    invitationTemplate,
    showFamilyMotifs,
    hiddenCards,
    cardPhotos,
    heroPosition,
    heroSize,
    heroStyle,
    heroColor,
    heroBrightness,
    textRelief,
    textReliefColor,
    groomMotifImage,
    brideMotifImage,
    rsvpDeadline,
  ]);

  useEffect(() => {
    if (user?.id || !liveEvent) return;
    const handle = window.setTimeout(() => {
      void writeCreationDraft({
        slug: liveEvent.slug,
        event: { ...liveEvent, updated_at: new Date().toISOString() },
        savedAt: new Date().toISOString(),
      });
    }, 400);
    return () => window.clearTimeout(handle);
  }, [user?.id, liveEvent]);

  /* ── Sauvegarde sur Supabase ── */
  const handleSave = useCallback(
    async (mode: 'draft' | 'preview' | 'publish' = 'draft') => {
      if (!liveEvent) return false;
      if (!user?.id) {
        await writeCreationDraft({
          slug: liveEvent.slug,
          event: { ...liveEvent, updated_at: new Date().toISOString() },
          savedAt: new Date().toISOString(),
        });
        if (mode === 'preview') {
          setShowMobilePreview(true);
          addToast('success', 'Aperçu disponible sur cet appareil.');
          return true;
        }
        if (!eventDate || !location.trim()) {
          addToast('error', 'La date et le lieu sont obligatoires.');
          return false;
        }
        router.push(`/auth/register?redirect=${encodeURIComponent(`/create/${liveEvent.slug}/edit`)}`);
        addToast('success', 'Vos informations sont conservées. Créez un compte pour enregistrer l’invitation.');
        return false;
      }
      if (!eventDate || !location.trim()) {
        addToast('error', 'La date et le lieu sont obligatoires.');
        return false;
      }
      if (!isSupabaseReady()) {
        addToast('error', SUPABASE_REQUIRED);
        return false;
      }

      setSaving(true);
      try {
      const rawMap = liveEvent.venueDetails?.mapImage || liveEvent.mapImage || '';
      const shrinkCache = shrinkCacheStore;
      const optimizedImage = (value: string | undefined, maxBytes: number): Promise<string | undefined> => {
        if (!value || !value.startsWith('data:image')) return Promise.resolve(value);
        const key = `${maxBytes}:${value}`;
        const cached = shrinkCache.get(key);
        if (cached) return cached;
        const pending = shrinkDataUrl(value, maxBytes);
        pending.catch(() => shrinkCache.delete(key));
        if (shrinkCache.size > 40) shrinkCache.clear();
        shrinkCache.set(key, pending);
        return pending;
      };
      const optimizedList = async (images: string[] | undefined) => {
        if (!images?.length) return images;
        return Promise.all(images.map((image) => optimizedImage(image, 70 * 1024) as Promise<string>));
      };
      const [
        hero,
        about,
        map,
        cover,
        welcome,
        ogImage,
        groom,
        bride,
        bestPhotos,
        dressImages,
        cardPhotoList,
      ] = await Promise.all([
        optimizedImage(liveEvent.heroImage, 90 * 1024),
        optimizedImage(liveEvent.aboutImage, 80 * 1024),
        optimizedImage(rawMap, 80 * 1024),
        optimizedImage(liveEvent.cover_image, 90 * 1024),
        optimizedImage(liveEvent.branding?.welcomeImage, 90 * 1024),
        optimizedImage(liveEvent.branding?.ogShareImage, 90 * 1024),
        optimizedImage(liveEvent.groomMotifImage, 80 * 1024),
        optimizedImage(liveEvent.brideMotifImage, 80 * 1024),
        optimizedList(liveEvent.bestPhotos),
        optimizedList(liveEvent.dressImages),
        Promise.all(
          Object.entries(liveEvent.cardPhotos || {}).map(async ([k, v]) => [k, await optimizedImage(v, 80 * 1024)] as const),
        ),
      ] as const);
      const prepared: EventWithSettings = {
        ...liveEvent,
        user_id: liveEvent.user_id || user.id,
        is_published: mode === 'publish' || Boolean(liveEvent.is_published),
        updated_at: new Date().toISOString(),
        heroImage: hero,
        hero_image: hero,
        aboutImage: about,
        mapImage: map,
        cover_image: cover,
        groomMotifImage: groom || undefined,
        brideMotifImage: bride || undefined,
        bestPhotos,
        dressImages,
        cardPhotos: Object.fromEntries(cardPhotoList.filter(([, v]) => v)) as Record<string, string>,
        branding: liveEvent.branding
          ? {
              ...liveEvent.branding,
              heroImage: hero || liveEvent.branding.heroImage,
              welcomeImage: welcome || liveEvent.branding.welcomeImage,
              ogShareImage: ogImage || liveEvent.branding.ogShareImage,
            }
          : liveEvent.branding,
        venueDetails: liveEvent.venueDetails
          ? { ...liveEvent.venueDetails, mapImage: map || '' }
          : liveEvent.venueDetails,
      };
      let shareCover = '';
      const shareSource = hero || '';
      if (shareSource.startsWith('data:image')) {
        try {
          shareCover = await shareJpegDataUrl(shareSource);
        } catch {
          shareCover = '';
        }
      } else if (/^https:\/\//i.test(shareSource)) {
        shareCover = shareSource;
      }
      const result = await publishInvitation(createClient(), prepared, { shareCover });
      setSaving(false);

      if (result.error) {
        addToast('error', result.error);
        return false;
      }

      setEvent(prepared);
      if (mode === 'publish') {
        trackPixelCustom('InvitationPublished');
        addToast('success', 'Invitation publiée.');
        setShareOpen(true);
        return true;
      }
      if (mode === 'preview') {
        addToast('success', 'Aperçu enregistré. La publication n’a pas changé.');
        window.open(`/e/${liveEvent.slug}`, '_blank', 'noopener');
        return true;
      }
      addToast('success', prepared.is_published ? 'Invitation enregistrée.' : 'Brouillon enregistré.');
      return true;
      } catch {
        addToast('error', 'L’enregistrement a échoué. Vos modifications sont conservées ici ; réessayez.');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [liveEvent, eventDate, location, user, addToast, router]
  );

  const handleInviteGuest = useCallback(() => {
    if (!user?.id) {
      addToast('info', 'Enregistrez ou publiez d’abord l’invitation pour ajouter des invités et envoyer les liens.');
      return;
    }
    if (!event?.id || !isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    router.push(`/dashboard/invites?event=${encodeURIComponent(event.id)}&tool=add`);
  }, [user, event, addToast, router]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="w-12 h-12 border-4 border-rose-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (blocked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 p-6">
        <div className="text-center max-w-sm">
          <p className="text-lg font-bold text-gray-900 dark:text-gray-100">Cette invitation n&apos;est pas la vôtre.</p>
          <button type="button" onClick={() => router.push('/dashboard')} className="mt-4 text-violet-700 dark:text-violet-300 hover:underline">
            Retour à mes mariages
          </button>
        </div>
      </div>
    );
  }

  if (!event || !liveEvent) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="text-center">
          <p className="text-xl text-gray-500 dark:text-gray-400">On ne trouve pas cette invitation</p>
          <button
            type="button"
            onClick={() => router.push(user ? '/dashboard' : '/create/wedding')}
            className="mt-4 text-violet-700 dark:text-violet-300 hover:underline"
          >
            {user ? 'Retour aux mariages' : 'Créer une invitation'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-gradient-to-b from-rose-50/70 via-white to-slate-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950 font-sans transition-colors">
      {/* Header sticky */}
      <header className="sticky top-0 z-50 bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl border-b border-rose-100 dark:border-gray-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => setLeaveAsk(true)}
              className="inline-flex w-full sm:w-auto min-h-11 items-center justify-center gap-2 px-4 py-2 rounded-xl border border-violet-300 bg-white text-violet-700 text-sm font-semibold hover:bg-violet-50 dark:bg-gray-900 dark:text-violet-200 dark:border-violet-700"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              {fromAdmin ? 'Retour à l’administration' : 'Retour aux mariages'}
            </button>
            <button
              type="button"
              onClick={() => void handleSave('publish')}
              disabled={saving}
              className="inline-flex w-full sm:w-auto min-h-11 items-center justify-center px-4 py-2 rounded-xl bg-violet-600 text-white text-sm font-bold hover:bg-violet-700 disabled:opacity-50"
            >
              {event.is_published ? 'Mettre à jour et partager' : 'Publier et partager'}
            </button>
          </div>
          <p className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">
            {user
              ? 'Tant que c’est un brouillon, le lien ne s’ouvre que sur cet appareil. Publiez pour que les autres puissent le voir.'
              : 'Vous pouvez préparer la carte sans compte. Pour l’enregistrer ou la publier, créez un compte. Le brouillon reste ici.'}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-gray-900 dark:text-gray-100 truncate">
              {title || event.title}
            </h1>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              {event.is_published ? 'Publiée' : 'Brouillon'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = resolvedTheme === 'dark' ? 'light' : 'dark';
                setTheme(next);
                try {
                  localStorage.setItem('invitia_theme', next);
                  localStorage.setItem('theme', next);
                } catch {}
                window.dispatchEvent(new CustomEvent('invitia-theme-change', { detail: next }));
              }}
              className="p-2 border border-gray-200 dark:border-gray-700 text-blue-600 dark:text-blue-300 rounded-xl hover:bg-blue-50 dark:hover:bg-blue-950/40 transition"
              title="Basculer le mode sombre"
              aria-label="Basculer le mode sombre"
            >
              {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowMobilePreview((v) => !v)}
              className="lg:hidden px-3 py-2 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-medium flex items-center gap-1.5 hover:bg-gray-50 dark:hover:bg-gray-800 transition"
            >
              {showMobilePreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showMobilePreview ? 'Modifier' : 'Aperçu'}</span>
            </button>
            <a
              href={`/e/${event.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Voir l’invitation</span>
            </a>
            <button
              type="button"
              onClick={handleInviteGuest}
              aria-label="Gérer les invités et envoyer les liens"
              className="px-3 py-2 border border-emerald-200 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs font-medium flex items-center gap-1.5 hover:bg-emerald-100 transition"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Invités et liens</span>
            </button>
          </div>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start min-w-0">
        {/* Colonne de gauche : les 5 sections de personnalisation */}
        <main
          className={`min-w-0 lg:col-span-7 space-y-4 ${
            showMobilePreview ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-100 dark:bg-gray-800 px-4 py-3">
            <p className="text-xs text-gray-600 dark:text-gray-300">{advanced ? 'Mode avancé' : 'Mode simple'}</p>
            <button type="button" onClick={() => chooseEditorMode(advanced ? 'simple' : 'advanced')} className="min-h-10 text-xs font-semibold text-violet-700 dark:text-violet-300">
              {advanced ? 'Passer en mode simple' : 'Afficher les réglages avancés'}
            </button>
          </div>

          <Section
            title="Informations principales"
            subtitle="Noms, date, heure et lieu de votre mariage."
            icon={<Heart className="w-4 h-4" />}
            defaultOpen
          >
            <div className="space-y-4 pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field
                  label="Prénom 1"
                  help="Facultatif. Laissez vide pour ne pas afficher de prénoms."
                  value={coupleLeft}
                  onChange={setCoupleLeft}
                  placeholder="Marie"
                />
                <Field
                  label="Prénom 2"
                  help="Facultatif."
                  value={coupleRight}
                  onChange={setCoupleRight}
                  placeholder="Pierre"
                />
              </div>
              <Field
                label="Titre du mariage"
                help="Le grand titre affiché sur la photo d’accueil."
                value={title}
                onChange={setTitle}
                placeholder="Notre journée"
              />
{advanced && (
              <Field
                label="Sous-titre"
                value={subtitle}
                onChange={setSubtitle}
                placeholder="Nous avons hâte de vous voir"
              />
)}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field
                  label="Date"
                  value={eventDate}
                  onChange={setEventDate}
                  type="date"
                  required
                />
                <Field
                  label="Heure"
                  help="Affichée à côté de la date sur la carte."
                  value={eventTime}
                  onChange={setEventTime}
                  type="time"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field
                  label="Nom du lieu"
                  value={location}
                  onChange={setLocation}
                  required
                  placeholder="Salle des fêtes, Yaoundé"
                />
                <Field
                  label="Adresse"
                  value={address}
                  onChange={setAddress}
                  placeholder="12 avenue des Palmiers"
                />
              </div>
              <Field
                label="Lien Google Maps (facultatif)"
                value={mapLink}
                onChange={setMapLink}
                placeholder="https://maps.google.com/…"
                help="Collez le lien de partage Google Maps. Le bouton « Itinéraire » de l’invitation l’ouvrira. Sans lien, il utilise le nom du lieu et l’adresse."
              />
            </div>
          </Section>

          <Section title="Photo de couverture" subtitle="La photo principale de votre invitation." icon={<Camera className="w-4 h-4" />} defaultOpen>
            <div className="space-y-4 pt-4">
              <SingleImageUploader
                label="Photo de couverture"
                help="La photo affichée en haut de votre invitation. Vous pouvez la remplacer ou la retirer."
                value={heroImage}
                onChange={(image) => { setHeroImage(image); setCoverPosition({ x: 50, y: 50 }); }}
              />

              {heroImage && (
                <div className="space-y-3">
                  <div className="relative mx-auto aspect-[4/5] max-h-80 w-full max-w-64 overflow-hidden rounded-xl bg-gray-100">
                    <img src={heroImage} alt="Cadrage de la couverture" className="h-full w-full object-cover" style={{ objectPosition: `${coverPosition.x}% ${coverPosition.y}%` }} />
                  </div>
                  <p className="text-xs text-gray-500">Ajustez la position de la photo. Le cadrage final dépend du modèle et de l’écran.</p>
                  {(['x', 'y'] as const).map((axis) => (
                    <label key={axis} className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                      {axis === 'x' ? 'Position horizontale' : 'Position verticale'}
                      <input type="range" min={0} max={100} value={coverPosition[axis]} onChange={(e) => setCoverPosition((current) => ({ ...current, [axis]: Number(e.target.value) }))} className="mt-2 w-full accent-violet-600" />
                    </label>
                  ))}
                  <button type="button" onClick={() => setCoverPosition({ x: 50, y: 50 })} className="min-h-10 text-xs font-semibold text-violet-600 dark:text-violet-300">Recentrer la photo</button>
                </div>
              )}

            </div>
          </Section>

          <Section title="Message d’invitation" subtitle="Le texte adressé à vos invités. Les prénoms sont ajoutés automatiquement." icon={<Mail className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
              <Field
                label="Introduction"
                help="Laissez vide pour masquer cette ligne."
                value={cardKicker}
                onChange={setCardKicker}
                placeholder="On vous invite"
              />
              <Field
                label="Salutation"
                help="Le prénom de l’invité s’ajoute après, quand le lien est personnel. Laissez vide pour masquer la salutation."
                value={cardGreeting}
                onChange={setCardGreeting}
                placeholder="Bonjour"
              />
              <Field
                label="Message"
                help="Tapez {couple} pour insérer les prénoms. Sans prénom, « nous » est utilisé."
                value={inviteIntro}
                onChange={setInviteIntro}
                rows={3}
                placeholder="{couple} ont le plaisir de vous inviter à leur mariage."
              />
              <Field
                label="Message complémentaire"
                help="Laissez vide pour n’afficher qu’un seul message."
                value={inviteSecondary}
                onChange={setInviteSecondary}
                rows={3}
                placeholder="La fête continue après la cérémonie."
              />

              {mainText && <Field label="Texte additionnel" value={mainText} onChange={setMainText} rows={3} help="Texte conservé depuis votre invitation existante." />}

            </div>
          </Section>

          <Section
            title="Confirmation de présence"
            subtitle="Date limite et présentation des réponses de vos invités."
            icon={<MessageCircle className="w-4 h-4" />}
          >
            <div className="space-y-4 pt-4">
              <Field
                label="Date limite de réponse"
                value={rsvpDeadline}
                onChange={setRsvpDeadline}
                type="date"
              />
              <p className="text-xs text-gray-500">La date limite est facultative. Laissez les textes vides pour garder ceux par défaut.</p>
              <Field
                label="Bouton pour confirmer"
                value={reserveText}
                onChange={setReserveText}
                placeholder="Oui, je viens"
                help="Ce texte apparaît sur le bouton du haut et sur celui du bas de l’invitation."
              />
              <Field
                label="Bouton pour refuser"
                value={declineText}
                onChange={setDeclineText}
                placeholder="Non, je ne pourrai pas"
              />
              <Field
                label="Texte une fois confirmé"
                value={confirmedText}
                onChange={setConfirmedText}
                placeholder="C’est confirmé"
              />
              <Field
                label="Phrase au-dessus des boutons"
                value={rsvpPrompt}
                onChange={setRsvpPrompt}
                placeholder="Dites oui maintenant. Votre carte d'entrée apparaît juste après."
              />
              {advanced && (
              <Field
                label="La phrase pour la date limite"
                value={rsvpDeadlineText}
                onChange={setRsvpDeadlineText}
                placeholder="Répondez avant le 15 mai"
              />
              )}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">Affichage du QR</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setQrDisplayMode('immediate')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                      qrDisplayMode === 'immediate'
                        ? 'border-violet-500 bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-200'
                        : 'border-gray-200 bg-white text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'
                    }`}
                  >
                    Afficher sans confirmation
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrDisplayMode('after-confirmation')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${
                      qrDisplayMode === 'after-confirmation'
                        ? 'border-violet-500 bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-200'
                        : 'border-gray-200 bg-white text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'
                    }`}
                  >
                    Afficher après confirmation
                  </button>
                </div>
                <p className="text-xs text-gray-500">
                  Le QR peut être affiché avant la réponse sans enregistrer de RSVP. Un refus masque toujours la carte.
                </p>
              </div>
            </div>
          </Section>

          <Section title="Apparence" subtitle="Modèle, couleurs et typographies de votre invitation." icon={<Sparkles className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4">
              <button
                type="button"
                onClick={() => setInvitationTemplate('ecran')}
                className={`text-left rounded-2xl border p-3 ${
                  invitationTemplate === 'ecran'
                    ? 'border-violet-400 bg-violet-50 dark:bg-violet-950/30'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="h-20 rounded-lg bg-[#eceff3] overflow-hidden mb-3">
                  <div className="h-11 bg-gradient-to-b from-slate-500 to-slate-800" />
                  <div className="-mt-3 mx-3 h-9 bg-white rounded-lg shadow-sm" />
                </div>
                <p className="text-sm font-bold text-gray-900 dark:text-gray-100">Écran</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Grande photo en haut, sections en cartes blanches.</p>
              </button>
              <button
                type="button"
                onClick={() => setInvitationTemplate('fairepart')}
                className={`text-left rounded-2xl border p-3 ${
                  invitationTemplate === 'fairepart'
                    ? 'border-violet-400 bg-violet-50 dark:bg-violet-950/30'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="h-20 rounded-sm bg-[#fbf7ef] border border-[#c9b89a] shadow-[0_0_0_3px_#fbf7ef,0_0_0_4px_#b7a484] mb-3 px-3 pt-2">
                  <div className="h-7 bg-[#d9cbb6] mx-4" />
                  <p className="mt-1 text-center text-[10px] text-[#6b5344]" style={{ fontFamily: 'Georgia, serif' }}>Marie & Pierre</p>
                </div>
                <p className="text-sm font-bold text-gray-900 dark:text-gray-100">Faire-part</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Fond ivoire et petite photo, façon faire-part imprimé.</p>
              </button>
              <button
                type="button"
                onClick={() => setInvitationTemplate('photos')}
                className={`text-left rounded-2xl border p-3 sm:col-span-2 ${
                  invitationTemplate === 'photos'
                    ? 'border-violet-400 bg-violet-50 dark:bg-violet-950/30'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="h-20 rounded-lg overflow-hidden mb-3 relative bg-cover bg-center" style={{ backgroundImage: 'linear-gradient(180deg, rgba(255,252,248,0.2), rgba(255,252,248,0.55)), url(https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=600&q=60)' }}>
                  <div className="absolute left-6 right-6 top-3 h-7 rounded-md bg-white/75 backdrop-blur-sm" />
                  <div className="absolute left-10 right-10 bottom-2 h-6 rounded-md bg-white/75 backdrop-blur-sm" />
                </div>
                <p className="text-sm font-bold text-gray-900 dark:text-gray-100">Photos</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Comme Écran, avec la photo en fond derrière les cartes.</p>
              </button>
            </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Deux couleurs liées
                </label>
                <p className="text-[10px] text-gray-400 dark:text-gray-500 mb-2">
                  L’encre porte les noms, la date et le cadre. La lumière lave le fond et les filets. Le bouton mélange les deux.
                </p>
                <div className="flex flex-wrap gap-2">
                  {COLOR_HARMONIES.map((preset) => {
                    const isSelected =
                      primaryColor.toLowerCase() === preset.ink.toLowerCase() &&
                      accentColor.toLowerCase() === preset.light.toLowerCase();
                    return (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setPrimaryColor(preset.ink);
                          setAccentColor(preset.light);
                          setRsvpButtonColor(buttonFromPair(preset.ink, preset.light));
                        }}
                        className={`flex items-center gap-2 px-3 py-2 rounded-full text-xs font-medium border transition ${
                          isSelected
                            ? 'border-gray-900 dark:border-white bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                            : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:border-gray-400'
                        }`}
                      >
                        <span className="flex overflow-hidden rounded-full border border-white/50">
                          <span className="w-2.5 h-3.5" style={{ backgroundColor: preset.ink }} />
                          <span className="w-2.5 h-3.5" style={{ backgroundColor: preset.light }} />
                        </span>
                        <span>{preset.name}</span>
                      </button>
                    );
                  })}
                </div>
                <div
                  className="mt-3 grid grid-cols-2 overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-700"
                  aria-hidden="true"
                >
                  <div className="px-3 py-3 text-xs font-semibold text-white" style={{ backgroundColor: primaryColor }}>
                    Encre
                  </div>
                  <div className="px-3 py-3 text-xs font-semibold text-gray-900" style={{ backgroundColor: accentColor }}>
                    Lumière
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 mt-3">
                  <ColorChoice
                    label="Encre"
                    value={primaryColor}
                    onChange={(ink) => {
                      setPrimaryColor(ink);
                      setRsvpButtonColor(buttonFromPair(ink, accentColor));
                    }}
                  />
                  <ColorChoice
                    label="Lumière"
                    value={accentColor}
                    onChange={(light) => {
                      setAccentColor(light);
                      setRsvpButtonColor(buttonFromPair(primaryColor, light));
                    }}
                  />
                </div>
              </div>


<div className="space-y-2">
                <div>
                  <p className="text-xs font-medium text-gray-700 dark:text-gray-300">Thème de la carte du message</p>
                  <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                    La présentation de la carte principale. Les couleurs de votre palette sont reprises automatiquement.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {CARD_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setCardTheme(theme.id)}
                      aria-pressed={cardTheme === theme.id}
                      className={`rounded-2xl border p-2 text-left transition ${
                        cardTheme === theme.id
                          ? 'border-violet-500 ring-2 ring-violet-200 dark:ring-violet-900'
                          : 'border-gray-200 dark:border-gray-700'
                      }`}
                    >
                      <CardThemeSwatch theme={theme.id} ink={primaryColor} light={accentColor} />
                      <span className="mt-2 block text-xs font-bold text-gray-900 dark:text-gray-100">{theme.label}</span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-gray-500 dark:text-gray-400">{theme.hint}</span>
                    </button>
                  ))}
                </div>
                {invitationTemplate === 'fairepart' && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">Le modèle « Faire-part » garde sa carte d’origine. Choisissez un autre modèle pour voir ces thèmes.</p>
                )}
              </div>

{advanced && (<>
              <ChoiceRow
                label="Style des prénoms"
                value={cardStyle}
                onChange={setCardStyle}
                options={TEXT_STYLE_OPTIONS}
              />
              <ChoiceRow
                label="Style du message"
                value={cardMessageStyle}
                onChange={setCardMessageStyle}
                options={TEXT_STYLE_OPTIONS}
              />
              <ChoiceRow
                label="Épaisseur"
                value={cardWeight}
                onChange={setCardWeight}
                options={TEXT_WEIGHT_OPTIONS}
              />
              <ChoiceRow
                label="Taille du texte de la carte"
                value={cardSize}
                onChange={setCardSize}
                options={[['small', 'Petit'], ['normal', 'Normal'], ['large', 'Grand']] as const}
              />
              <ChoiceRow
                label="Alignement"
                value={cardAlign}
                onChange={setCardAlign}
                options={[['center', 'Centré'], ['left', 'À gauche']] as const}
              />
              <div className="space-y-3 rounded-2xl border border-gray-200 dark:border-gray-700 p-3">
                <div>
                  <p className="text-xs font-medium text-gray-700 dark:text-gray-300">Le texte sur la photo</p>
                  <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
                    Classique, Élégant et Moderne restent nets. Capitales est droit. Manuscrit et Signature sont des écritures, sans ombre floue.
                  </p>
                </div>
                <ChoiceRow
                  label="Place"
                  value={heroPosition}
                  onChange={setHeroPosition}
                  options={[['top', 'Haut'], ['center', 'Milieu'], ['bottom', 'Bas']] as const}
                />
                <ChoiceRow
                  label="Taille"
                  value={heroSize}
                  onChange={setHeroSize}
                  options={[['small', 'Petit'], ['normal', 'Normal'], ['large', 'Grand']] as const}
                />
                <ChoiceRow
                  label="Style"
                  value={heroStyle}
                  onChange={setHeroStyle}
                  options={TEXT_STYLE_OPTIONS}
                />
                <ChoiceRow
                  label="Couleur"
                  value={heroColor}
                  onChange={setHeroColor}
                  options={[['white', 'Blanc'], ['black', 'Noir'], ['gold', 'Or']] as const}
                />
                <div className="flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-xs font-medium text-gray-700 dark:text-gray-300">Cadre sur la photo</span>
                    <span className="block text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">Décochez pour afficher le titre directement sur la photo.</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={heroBand}
                    onChange={(e) => setHeroBand(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                  />
                </div>
                <label className="block">
                  <span className="flex items-center justify-between text-xs font-medium text-gray-700 dark:text-gray-300">
                    <span>Lumière de la photo</span>
                    <span className="tabular-nums text-gray-500">{heroBrightness}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={heroBrightness}
                    onChange={(e) => setHeroBrightness(Number(e.target.value))}
                    className="mt-2 w-full accent-violet-600"
                  />
                  <span className="mt-1 flex justify-between text-[10px] text-gray-400">
                    <span>Plus sombre</span>
                    <span>Plus claire</span>
                  </span>
                </label>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Contour léger pour mieux lire les titres</span>
                  <input
                    type="checkbox"
                    checked={textRelief}
                    onChange={(e) => setTextRelief(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                  />
                </div>
                {textRelief && (
                  <ColorChoice
                    label="Couleur du relief"
                    value={textReliefColor}
                    onChange={setTextReliefColor}
                  />
                )}
              </div>

            <label className="mt-4 flex items-start gap-3 rounded-xl border border-gray-200 dark:border-gray-700 px-3 py-3">
              <input
                type="checkbox"
                checked={showFamilyMotifs}
                onChange={(e) => setShowFamilyMotifs(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-violet-600 rounded cursor-pointer"
              />
              <span>
                <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">Afficher les motifs des familles</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Sur Écran et Photos, ce sont deux cartes. Sur Faire-part, ils encadrent la page. Vous pouvez les cacher et les remettre : les photos restent.
                </span>
              </span>
            </label>
            {showFamilyMotifs && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
                <SingleImageUploader
                  label="Famille de l'homme"
                  help="Le motif ou tissu de la famille. Vous pouvez le changer ou le retirer."
                  value={groomMotifImage}
                  onChange={setGroomMotifImage}
                />
                <SingleImageUploader
                  label="Famille de la femme"
                  help="Le motif ou tissu de la famille. Vous pouvez le changer ou le retirer."
                  value={brideMotifImage}
                  onChange={setBrideMotifImage}
                />
              </div>
            )}
          <Section
            title="Photos de fond des cartes"
            subtitle="Ajoutez une photo derrière chaque carte, ou cachez celles que vous ne voulez pas."
            icon={<Sparkles className="w-4 h-4" />}
          >
            <div className="space-y-3">
              {INVITATION_CARDS.filter((card) => card.id !== 'rsvp').map((card) => {
                const visible = !hiddenCards.includes(card.id);
                return (
                  <div key={card.id} className="rounded-xl border border-gray-200 dark:border-gray-700 px-3 py-3 space-y-3">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{card.label}</span>
                      <span className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                        {visible ? 'Affichée' : 'Cachée'}
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={(e) =>
                            setHiddenCards((prev) =>
                              e.target.checked ? prev.filter((id) => id !== card.id) : [...prev, card.id],
                            )
                          }
                          className="w-4 h-4 accent-violet-600 rounded cursor-pointer"
                        />
                      </span>
                    </label>
                    {visible && (
                      <SingleImageUploader
                        label="Photo de fond"
                        help="Un voile clair est posé dessus pour garder le texte lisible."
                        value={cardPhotos[card.id] || ''}
                        onChange={(v) =>
                          setCardPhotos((prev) => {
                            const next = { ...prev };
                            if (v) next[card.id] = v;
                            else delete next[card.id];
                            return next;
                          })
                        }
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
</>)}
            </div>
          </Section>

          <Section
            title="Informations complémentaires"
            subtitle="Programme, tenue, boissons et informations pratiques."
            icon={<Calendar className="w-4 h-4" />}
          >
            <div className="space-y-5 pt-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-700">
                <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                  Montrer le compte à rebours
                </span>
                <input
                  type="checkbox"
                  checked={secCountdown}
                  onChange={(e) => setSecCountdown(e.target.checked)}
                  className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Le programme
                </label>
                <ProgramEditor items={program} onChange={setProgram} />
              </div>

              <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-2">
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Les boissons
                </label>
                <p className="text-[10px] text-gray-400">Sans boisson, cette section n’apparaît pas. Le choix de chaque invité s’affiche sur la page Invités. Classez les boissons par catégorie.</p>
                {drinks.map((drink, index) => (
                  <div key={drink.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                    <input
                      value={drink.name}
                      onChange={(e) => {
                        const next = [...drinks];
                        next[index] = { ...drink, name: e.target.value };
                        setDrinks(next);
                      }}
                      placeholder="Champagne"
                      aria-label="Nom de la boisson"
                      className="min-w-0 px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    />
                    <input
                      value={drink.desc}
                      onChange={(e) => {
                        const next = [...drinks];
                        next[index] = { ...drink, desc: e.target.value };
                        setDrinks(next);
                      }}
                      placeholder="Un mot court"
                      aria-label="Description de la boisson"
                      className="min-w-0 px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    />
                    <button type="button" onClick={() => setDrinks(drinks.filter((_, i) => i !== index))} className="px-2 text-red-400" aria-label={`Supprimer ${drink.name || 'cette boisson'}`}>✕</button>
                    <select
                      value={normalizeDrinkCategory(drink.category)}
                      onChange={(e) => {
                        const next = [...drinks];
                        next[index] = { ...drink, category: normalizeDrinkCategory(e.target.value) };
                        setDrinks(next);
                      }}
                      aria-label={`Catégorie de ${drink.name || 'la boisson'}`}
                      className="col-span-2 min-w-0 px-2.5 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                    >
                      {DRINK_CATEGORIES.map((category) => (
                        <option key={category.id} value={category.id}>{category.label}</option>
                      ))}
                    </select>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setDrinks([...drinks, { id: crypto.randomUUID(), name: '', desc: '', emoji: '', category: 'other' }])}
                  className="w-full py-2.5 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-xs font-medium text-gray-500 dark:text-gray-400"
                >
                  + Ajouter une boisson
                </button>
              </div>

              <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                    Montrer la tenue
                  </span>
                  <input
                    type="checkbox"
                    checked={secDressCode}
                    onChange={(e) => setSecDressCode(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                  />
                </div>
                {secDressCode && (
                  <div className="space-y-3">
                    <Field
                      label="Quelle tenue ?"
                      value={dressCodeTitle}
                      onChange={setDressCodeTitle}
                      placeholder="Tenue de fête. Blanc et doré."
                    />
                    <ColorChoice
                      label="Couleur du thème de la tenue"
                      value={dressCodeColor}
                      onChange={setDressCodeColor}
                    />
                    <PhotoUploader
                      onPhotosChange={setDressImages}
                      existingPhotos={dressImages}
                      maxPhotos={6}
                      label="Photos d'idées de tenue"
                    />
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-gray-100 dark:border-gray-700">
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Ce qu’il faut savoir
                </label>
                <PracticalInfoEditor items={practicalInfo} onChange={setPracticalInfo} />
              </div>
            </div>
          </Section>

          <Section title="Galerie photos" subtitle="Les photos supplémentaires, dans l’ordre de votre choix." icon={<Camera className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
              <div className="pt-2 border-t border-gray-100 dark:border-gray-700">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                    Afficher la galerie
                  </span>
                  <input
                    type="checkbox"
                    checked={secGallery}
                    onChange={(e) => setSecGallery(e.target.checked)}
                    className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                  />
                </div>
                {secGallery && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field
                        label="Petit texte de la galerie"
                        value={galleryKicker}
                        onChange={setGalleryKicker}
                        placeholder="Ensemble"
                      />
                      <Field
                        label="Titre de la galerie"
                        value={galleryTitle}
                        onChange={setGalleryTitle}
                        placeholder="Nos photos"
                      />
                    </div>
                    <Field
                      label="Texte au-dessus des photos qui défilent"
                      help="Laissez vide pour masquer cette ligne."
                      value={galleryFlowText}
                      onChange={setGalleryFlowText}
                      placeholder="La suite de nos souvenirs"
                    />
                    <PhotoUploader
                      onPhotosChange={setCoverPhotos}
                      existingPhotos={coverPhotos}
                      maxPhotos={12}
                      label="Photos supplémentaires"
                      onUseAsCover={(image) => { setHeroImage(image); setCoverPosition({ x: 50, y: 50 }); }}
                      coverPhoto={heroImage}
                    />
                  </div>
                )}
              </div>


            </div>
          </Section>

          <Section title="Musique" subtitle="Une musique pour accompagner votre invitation." icon={<Music className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
              <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-3">
                <label className="flex items-center justify-between gap-3 min-h-11">
                  <span>
                    <span className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                      Une musique à l&apos;ouverture
                    </span>
                    <span className="block text-[10px] text-gray-400">
                      Selon l’appareil, un appui sur le bouton de lecture peut être nécessaire.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={musicEnabled}
                    onChange={(e) => setMusicEnabled(e.target.checked)}
                    className="w-5 h-5 accent-violet-600 rounded cursor-pointer"
                  />
                </label>
                <AudioUploader
                  value={musicUrl}
                  saved={musicHasFile && !musicUrl}
                  onChange={(url) => {
                    setMusicUrl(url);
                    if (url) {
                      setMusicEnabled(true);
                      setMusicHasFile(true);
                    }
                  }}
                  onClear={() => setMusicHasFile(false)}
                />
              </div>

            </div>
          </Section>

          <Section title="Notre histoire" subtitle="Un texte et une photo pour raconter votre histoire." icon={<Heart className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
              <Field
                label="Votre histoire"
                value={aboutStory1}
                onChange={setAboutStory1}
                rows={4}
                placeholder="Racontez en quelques lignes votre histoire ou celle du mariage."
              />
              <SingleImageUploader
                label="Une photo pour cette histoire"
                value={aboutImage}
                onChange={setAboutImage}
              />

{aboutStory2 && <Field label="Suite de votre histoire" value={aboutStory2} onChange={setAboutStory2} rows={3} />}
            </div>
          </Section>

          <Section title="Cadeaux et contact" subtitle="Liste de cadeaux et coordonnées." icon={<Mail className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
              <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-4">
                <Field
                  label="Lien de la cagnotte ou de la liste"
                  value={donationLink}
                  onChange={setDonationLink}
                  placeholder="https://..."
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field
                    label="WhatsApp"
                    value={whatsappDonation}
                    onChange={setWhatsappDonation}
                    placeholder="+237 6 00 00 00 00"
                  />
                  <Field
                    label="E-mail"
                    value={supportEmail}
                    onChange={setSupportEmail}
                    type="email"
                    placeholder="vous@email.com"
                  />
                </div>
              </div>

            </div>
          </Section>

          <Section title="Livre d’or" subtitle="Les messages laissés par vos invités." icon={<Mail className="w-4 h-4" />}>
            <div className="space-y-4 pt-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="block text-xs font-medium text-gray-700 dark:text-gray-300">Montrer le livre d’or</span>
                  <span className="block text-[10px] text-gray-400">Messages laissés par les invités. Décochez pour masquer la section.</span>
                </div>
                <input
                  type="checkbox"
                  checked={secGuestbook}
                  onChange={(e) => setSecGuestbook(e.target.checked)}
                  className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                />
              </div>

            </div>
          </Section>

          {/* Boutons d'action en bas */}
          <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => handleSave('draft')}
              disabled={saving}
              className="py-3.5 px-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100 rounded-2xl font-semibold text-sm disabled:opacity-50"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            <button
              type="button"
              onClick={() => handleSave('preview')}
              disabled={saving}
              className="py-3.5 px-4 border border-violet-300 text-violet-700 dark:text-violet-300 rounded-2xl font-semibold text-sm disabled:opacity-50"
            >
              Aperçu
            </button>
            <button
              type="button"
              onClick={() => void handleSave('publish')}
              disabled={saving}
              className="py-3.5 px-4 bg-violet-600 text-white rounded-2xl font-bold text-sm disabled:opacity-50"
            >
              {event.is_published ? 'Mettre à jour et partager' : 'Publier et partager'}
            </button>
          </div>
        </main>

        {/* Colonne de droite : Aperçu en direct du modèle */}
        <aside
          className={`min-w-0 lg:col-span-5 lg:sticky lg:top-20 ${
            showMobilePreview ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="bg-white dark:bg-gray-800 rounded-3xl border border-gray-200 dark:border-gray-700 shadow-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 dark:bg-gray-900 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <span className="ml-2 text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                  Aperçu
                </span>
              </div>
              <a
                href={`/e/${event.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-violet-700 dark:text-violet-300 font-medium hover:underline"
              >
                Ouvrir ↗
              </a>
            </div>
            <div className="max-h-[78vh] overflow-y-auto">
              <InvitationExperience event={liveEvent} guestName="Invité(e)" rememberAnswer={false} />
            </div>
          </div>
        </aside>
      </div>
      {leaveAsk && (
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center p-4" onClick={() => setLeaveAsk(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Quitter cette page ?</h2>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-2">Enregistrez avant de quitter, sinon vos dernières modifications seront perdues.</p>
            <div className="flex flex-col gap-2 mt-4">
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  if (!user && liveEvent) {
                    await writeCreationDraft({
                      slug: liveEvent.slug,
                      event: liveEvent,
                      savedAt: new Date().toISOString(),
                    });
                    setLeaveAsk(false);
                    router.push('/create/wedding');
                    return;
                  }
                  const saved = await handleSave('draft');
                  if (!saved) return;
                  setLeaveAsk(false);
                  router.push(fromAdmin ? '/admin/evenements' : '/dashboard');
                }}
                className="py-3 bg-violet-600 text-white rounded-xl text-sm font-bold disabled:opacity-50"
              >
                {saving ? 'Enregistrement...' : 'Enregistrer et quitter'}
              </button>
              <button
                type="button"
                onClick={() => router.push(user ? '/dashboard' : '/create/wedding')}
                className="py-3 border border-gray-200 dark:border-gray-600 rounded-xl text-sm"
              >
                Quitter sans enregistrer
              </button>
              <button type="button" onClick={() => setLeaveAsk(false)} className="py-3 text-sm text-gray-500">
                Rester
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareInvitationDialog
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        slug={liveEvent.slug}
        title={liveEvent.title || 'Notre mariage'}
        eventId={event.id}
      />
    </div>
  );
}

// Les photos déjà compressées ne sont pas recompressées à chaque enregistrement.
const shrinkCacheStore = new Map<string, Promise<string>>();

export default function EditEventPage() {
  return <EditEventContent />;
}
