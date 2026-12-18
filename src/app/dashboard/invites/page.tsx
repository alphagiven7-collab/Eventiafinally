'use client';

import { trackPixelCustom } from '@/lib/analytics/pixel';
import { useState, useEffect, useRef, useMemo, useDeferredValue } from 'react';
import ProtectedRoute from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui';
import { EventWithSettings, Guest, GuestFamilySide, GuestStatus } from '@/types';
import { fetchInvitationBySlug, fromDatabase, listInvitations, publishInvitation } from '@/lib/events/store';
import { isCurrentSuperAdmin } from '@/lib/admin/session';
import {
  addGuest,
  addGuests,
  deleteGuest,
  deleteGuests,
  guestInvitePath,
  listAllEventGuests,
  updateGuest,
  updateGuestsFamilySide,
  updateGuestsGroup,
  updateGuestsTable,
  type GuestDraft,
} from '@/lib/guests/store';
import TaskDialog from '@/components/admin/TaskDialog';
import TableCsvCleanup from '@/components/admin/TableCsvCleanup';
import TableCsvUpdater from '@/components/admin/TableCsvUpdater';
import TableRenameCsv from '@/components/admin/TableRenameCsv';
import DuplicateTableMerger from '@/components/admin/DuplicateTableMerger';
import { parseGuestCsv } from '@/lib/guests/csv';
import { isSupabaseReady } from '@/config/supabase';
import { createClient } from '@/lib/supabase/client';
import { guestCapacity, TRIAL_INVITATIONS } from '@/constants/pricing';
import {
  duplicateIdsToRemove,
  isCoupleName,
  normalizeGuestName,
  normalizeTableName,
  tableNameKey,
  tableChoicesFor,
  tableChoiceValue,
  seatsAtTable,
} from '@/lib/guests/seating';
import { SUPABASE_REQUIRED } from '@/providers/auth-provider';
import AdminLayout from '@/components/admin/AdminLayout';
import {
  Armchair,
  Wine,
  Users,
  Download,
  MessageCircle,
  Check,
  X,
  Pencil,
  QrCode,
  Trash2,
  Mail,
  ChevronDown,
  Share2,
} from 'lucide-react';

type Tab = 'guests' | 'tables' | 'sending' | 'more';
type MoreView = 'overview' | 'drinks' | 'rsvps' | 'exports' | 'duplicates';
type GuestTool = 'add' | 'import';

function drinkLabel(guest: Guest, names: ReadonlyMap<string, string>): string {
  return (guest.drink_preferences || '')
    .split(',')
    .map((id) => names.get(id.trim()) || '')
    .filter(Boolean)
    .join(', ');
}

function tableKey(name: string | null | undefined): string {
  return tableNameKey(name);
}

function normalizeGuestGroup(group?: string | null): string {
  return (group || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
}

function familyLabel(side?: GuestFamilySide): string {
  if (side === 'groom') return 'Côté du marié';
  if (side === 'bride') return 'Côté de la mariée';
  return 'Côté non précisé';
}

function csvCell(value: string | number): string {
  return `"${String(value).replaceAll('"', '""')}"`;
}

const MAX_WHATSAPP_SHARE_URL_LENGTH = 1800;
const GUESTS_PER_PAGE = 50;

function buildWhatsAppShareBatches(
  eventTitle: string,
  guests: { name: string; table_number?: string; link: string }[],
): string[] {
  const heading = `Bonjour, voici les liens personnels des invités pour « ${eventTitle} » :\n\n`;
  const batches: string[] = [];
  let current = heading;

  for (const guest of guests) {
    const name = guest.name.replace(/\s+/g, ' ').trim();
    const table = guest.table_number?.trim();
    const entry = `• ${name}${table ? ` · Table ${table}` : ''}\n${guest.link}`;
    const separator = current === heading ? '' : '\n\n';
    const candidate = `${current}${separator}${entry}`;
    const candidateUrl = `https://wa.me/?text=${encodeURIComponent(candidate)}`;

    if (current !== heading && candidateUrl.length > MAX_WHATSAPP_SHARE_URL_LENGTH) {
      batches.push(current);
      current = `${heading}${entry}`;
    } else {
      current = candidate;
    }
  }

  if (current !== heading) batches.push(current);
  return batches;
}

function GuestMessage({ message }: { message?: string }) {
  const text = message?.trim();
  if (!text) return null;
  const preview = text.replace(/\s+/g, ' ');

  return (
    <details className="group mt-1 max-w-prose rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-xs text-amber-900 dark:text-amber-100">
        <span className="shrink-0 font-semibold">Message</span>
        <span className="min-w-0 flex-1 truncate text-amber-900/75 dark:text-amber-100/75">{preview}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-t border-amber-200 px-2.5 py-2 text-xs leading-relaxed text-amber-950 dark:border-amber-800 dark:text-amber-100">
        {text}
      </p>
    </details>
  );
}

interface GuestAddFormProps {
  capacity: number;
  guestCount: number;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onTableChange: (table: string) => void;
  onSubmit: (draft: GuestDraft) => Promise<boolean>;
  tableNumber: string;
  tableChoiceLabel: (name: string) => string;
  tables: NonNullable<EventWithSettings['tables']>;
}

function GuestAddForm({
  capacity,
  guestCount,
  inputRef,
  onTableChange,
  onSubmit,
  tableNumber,
  tableChoiceLabel,
  tables,
}: GuestAddFormProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [familySide, setFamilySide] = useState<GuestFamilySide | ''>('');
  const [couple, setCouple] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const saved = await onSubmit({
        name,
        phone,
        tableNumber,
        familySide: familySide || undefined,
        adults: couple || isCoupleName(name) ? 2 : 1,
      });
      if (!saved) return;
      setName('');
      setPhone('');
      onTableChange('');
      setFamilySide('');
      setCouple(false);
      inputRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const tableChoices = tableChoicesFor(tables, tableNumber);

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-violet-200 dark:border-violet-900 p-3 space-y-2"
    >
      <p className="text-xs text-gray-600 dark:text-gray-300">
        Écrivez le nom, puis validez. Le téléphone et la table sont facultatifs.
      </p>
      <div className="flex gap-2">
        <input
          id="guest-name"
          ref={inputRef}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Nom de l'invité"
          aria-label="Nom de l'invité"
          className="min-w-0 flex-1 min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
        />
        <button
          type="submit"
          disabled={saving}
          className="shrink-0 min-h-11 px-4 bg-violet-600 text-white rounded-xl text-sm font-semibold hover:bg-violet-700 transition disabled:opacity-60"
        >
          {saving ? 'Ajout…' : 'Ajouter'}
        </button>
      </div>
      <div className="flex gap-2">
        <select
          aria-label="Table du nouvel invité"
          value={tableChoiceValue(tables, tableNumber)}
          onChange={(event) => onTableChange(event.target.value)}
          className="min-w-0 flex-1 min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
        >
          <option value="">Sans table</option>
          {tableChoices.map((tableName) => (
            <option key={tableName} value={tableName}>
              {tableChoiceLabel(tableName)}
            </option>
          ))}
        </select>
        <input
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="Tél. facultatif"
          inputMode="tel"
          aria-label="Téléphone, facultatif"
          className="min-w-0 w-[42%] min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
        />
      </div>
      <select
        aria-label="Côté familial du nouvel invité"
        value={familySide}
        onChange={(event) => setFamilySide(event.target.value as GuestFamilySide | '')}
        className="w-full min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
      >
        <option value="">Côté familial non précisé</option>
        <option value="groom">Famille du marié</option>
        <option value="bride">Famille de la mariée</option>
      </select>
      <label className="flex items-center gap-2 min-h-11 text-xs text-gray-700 dark:text-gray-200">
        <input
          type="checkbox"
          checked={couple || isCoupleName(name)}
          onChange={(event) => setCouple(event.target.checked)}
          className="w-5 h-5 accent-violet-600"
        />
        Couple : une seule invitation, 2 places à table
      </label>
      <p className="text-[11px] text-gray-500 dark:text-gray-400">
        Seul le nom est obligatoire. {guestCount}/{capacity} invitations, dont {TRIAL_INVITATIONS}{' '}
        d&apos;essai. Un couple compte pour une seule invitation.
      </p>
    </form>
  );
}

function GuestManagementContent() {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [events, setEvents] = useState<EventWithSettings[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [loadedGuests, setGuests] = useState<Guest[]>([]);
  const guests = useMemo(
    () => loadedGuests.filter((g) => g.event_id === selectedEventId),
    [loadedGuests, selectedEventId],
  );
  const [guestSelection, setGuestSelection] = useState<{ eventId: string; ids: Set<string> }>({
    eventId: '',
    ids: new Set(),
  });
  const [shareBatchIndex, setShareBatchIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<Tab>('guests');
  const [moreView, setMoreView] = useState<MoreView | null>(null);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [guestPage, setGuestPage] = useState(0);
  const [newTable, setNewTable] = useState('');
  const [editingTableName, setEditingTableName] = useState<{ currentName: string; value: string } | null>(
    null,
  );
  const [renamingTable, setRenamingTable] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'confirmed' | 'declined'>('all');
  const [withoutTableOnly, setWithoutTableOnly] = useState(false);
  const [groupFilter, setGroupFilter] = useState('');
  const [familyFilter, setFamilyFilter] = useState<'all' | GuestFamilySide | 'unassigned'>('all');
  const [bulkFamilySide, setBulkFamilySide] = useState<GuestFamilySide | 'unassigned' | ''>('');
  const [bulkGroupTarget, setBulkGroupTarget] = useState('');
  const [bulkNewGroupName, setBulkNewGroupName] = useState('');
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [tableImportOpen, setTableImportOpen] = useState(false);
  const [openTool, setOpenTool] = useState<GuestTool | null>(null);
  const [editingGuest, setEditingGuest] = useState<Guest | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [detailsReady, setDetailsReady] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const eventsRef = useRef(events);
  useEffect(() => {
    eventsRef.current = events;
  }, [events]);
  const [shareOrigin] = useState(() => (typeof window !== 'undefined' ? window.location.origin : ''));

  const [removingDuplicates, setRemovingDuplicates] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [zipFailures, setZipFailures] = useState<{ name: string; reason: string }[]>([]);
  const zipLock = useRef(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [tableName, setTableName] = useState('');
  const [tableSeats, setTableSeats] = useState('8');
  const [csvPreview, setCsvPreview] = useState<null | {
    ready: GuestDraft[];
    bad: { line: number; text: string; reason: string }[];
    duplicates: string[];
    missingTables: string[];
    tableCapacities: Record<string, number>;
  }>(null);
  const [csvSource, setCsvSource] = useState('');
  const [importFamilySide, setImportFamilySide] = useState<GuestFamilySide | ''>('');

  // WhatsApp template
  const [waTemplate, setWaTemplate] = useState('Bonjour {nom}, voici votre invitation personnelle : {lien}');

  // Charger les événements
  useEffect(() => {
    async function load() {
      if (!user?.id) {
        setLoading(false);
        return;
      }
      try {
        if (!isSupabaseReady()) {
          setEvents([]);
          setLoading(false);
          return;
        }
        const evts = await listInvitations(createClient(), user.id);
        const params = new URLSearchParams(window.location.search);
        const requested = params.get('event');
        let available = evts;
        const match = evts.find((event) => event.id === requested);
        if (requested && !match && (await isCurrentSuperAdmin(user.id))) {
          const { data } = await createClient().from('events').select('*').eq('id', requested).maybeSingle();
          if (data) available = [fromDatabase(data), ...evts];
        }
        const superAdmin = await isCurrentSuperAdmin(user.id);
        available = available.filter((e) => superAdmin || (!e.isBlocked && Number(e.guestLimit) > 3));
        setEvents(available);
        const chosen = available.find((event) => event.id === requested);
        if (chosen) setSelectedEventId(chosen.id);
        else if (available.length > 0) setSelectedEventId(available[0].id);
        if (params.get('tab') === 'rsvps') {
          setActiveTab('more');
          setMoreView('rsvps');
        }
        const requestedTool = params.get('tool');
        if (requestedTool === 'add' || requestedTool === 'import') {
          setActiveTab('guests');
          setOpenTool(requestedTool);
        }
      } catch {
        setLoadError('Impossible de charger vos invitations. Réessayez.');
      }
      setLoading(false);
    }
    load();
  }, [user?.id]);

  useEffect(() => {
    const selected = eventsRef.current.find((event) => event.id === selectedEventId);
    if (!selected?.slug || !isSupabaseReady()) return;
    let cancelled = false;
    setDetailsReady(false);
    fetchInvitationBySlug(createClient(), selected.slug, { includeMusic: false }).then((full) => {
      if (cancelled || !full) return;
      setEvents((current) => current.map((event) => (event.id === full.id ? { ...event, ...full } : event)));
      setDetailsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedEventId]);

  // Charger les invités enregistrés pour cette invitation
  useEffect(() => {
    if (!selectedEventId) return;
    let cancelled = false;
    async function loadGuests() {
      if (!isSupabaseReady()) {
        if (!cancelled) setGuests([]);
        return;
      }
      const result = await listAllEventGuests(createClient(), selectedEventId);
      if (cancelled) return;
      if (result.error) addToast('error', result.error);
      setGuests(result.guests);
    }
    loadGuests();
    return () => {
      cancelled = true;
    };
  }, [selectedEventId, addToast]);

  const selectedEvent = events.find((event) => event.id === selectedEventId);
  const drinkNames = useMemo(
    () => new Map((selectedEvent?.drinks || []).map((drink) => [drink.id, drink.name])),
    [selectedEvent?.drinks],
  );
  const eventGuests = useMemo(
    () => guests.filter((guest) => guest.event_id === selectedEventId),
    [guests, selectedEventId],
  );
  const stats = useMemo(
    () => ({
      total: eventGuests.length,
      confirmed: eventGuests.filter((guest) => guest.status === 'confirmed').length,
      declined: eventGuests.filter((guest) => guest.status === 'declined').length,
      pending: eventGuests.filter((guest) => guest.status === 'pending').length,
      adults: eventGuests.reduce((sum, guest) => sum + (guest.adults || 1), 0),
      children: eventGuests.reduce((sum, guest) => sum + (guest.children || 0), 0),
    }),
    [eventGuests],
  );
  const { groupOptions, groupCounts } = useMemo(() => {
    const groups = new Map<string, { name: string; count: number }>();
    for (const guest of eventGuests) {
      const name = guest.group?.trim().replace(/\s+/g, ' ');
      if (!name) continue;
      const key = normalizeGuestGroup(name);
      const current = groups.get(key);
      if (current) current.count += 1;
      else groups.set(key, { name, count: 1 });
    }
    const sortedGroups = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    return {
      groupOptions: sortedGroups.map((group) => group.name),
      groupCounts: new Map(sortedGroups.map((group) => [normalizeGuestGroup(group.name), group.count])),
    };
  }, [eventGuests]);
  const activeGroupFilter = groupOptions.some(
    (group) => normalizeGuestGroup(group) === normalizeGuestGroup(groupFilter),
  )
    ? groupFilter
    : '';
  const familyFilteredGuests = useMemo(
    () =>
      eventGuests.filter((guest) => {
        if (familyFilter === 'all') return true;
        if (familyFilter === 'unassigned') return !guest.family_side;
        return guest.family_side === familyFilter;
      }),
    [eventGuests, familyFilter],
  );
  const familyCounts = useMemo(
    () => ({
      all: eventGuests.length,
      groom: eventGuests.filter((guest) => guest.family_side === 'groom').length,
      bride: eventGuests.filter((guest) => guest.family_side === 'bride').length,
      unassigned: eventGuests.filter((guest) => !guest.family_side).length,
    }),
    [eventGuests],
  );
  const filteredGuests = useMemo(() => {
    const query = deferredSearch.trim().toLocaleLowerCase('fr');
    return familyFilteredGuests
      .filter((guest) => {
        if (activeGroupFilter && normalizeGuestGroup(guest.group) !== normalizeGuestGroup(activeGroupFilter))
          return false;
        if (filter !== 'all' && guest.status !== filter) return false;
        if (withoutTableOnly && guest.table_number?.trim()) return false;
        if (!query) return true;
        return (
          guest.name.toLocaleLowerCase('fr').includes(query) ||
          (guest.phone || '').includes(query) ||
          (guest.email || '').toLocaleLowerCase('fr').includes(query) ||
          (tableKey(query) !== '' && tableKey(guest.table_number).includes(tableKey(query))) ||
          drinkLabel(guest, drinkNames).toLocaleLowerCase('fr').includes(query)
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [activeGroupFilter, deferredSearch, drinkNames, familyFilteredGuests, filter, withoutTableOnly]);
  const pageCount = Math.max(1, Math.ceil(filteredGuests.length / GUESTS_PER_PAGE));
  const currentGuestPage = Math.min(guestPage, pageCount - 1);
  const displayedGuests = filteredGuests.slice(
    currentGuestPage * GUESTS_PER_PAGE,
    (currentGuestPage + 1) * GUESTS_PER_PAGE,
  );
  const selectedGuestIds = useMemo(
    () => (guestSelection.eventId === selectedEventId ? guestSelection.ids : new Set<string>()),
    [guestSelection, selectedEventId],
  );
  const selectedGuests = useMemo(() => {
    if (guestSelection.eventId !== selectedEventId) return [];
    return guests.filter((guest) => guest.event_id === selectedEventId && guestSelection.ids.has(guest.id));
  }, [guestSelection, guests, selectedEventId]);
  const visibleSelectedGuests = useMemo(
    () => filteredGuests.filter((guest) => selectedGuestIds.has(guest.id)),
    [filteredGuests, selectedGuestIds],
  );
  const filteredGuestsSelected = useMemo(
    () => filteredGuests.length > 0 && filteredGuests.every((guest) => selectedGuestIds.has(guest.id)),
    [filteredGuests, selectedGuestIds],
  );

  const personalLink = (guest: Guest) => {
    const slug = events.find((event) => event.id === selectedEventId)?.slug || '';
    return `${shareOrigin}${guestInvitePath(slug, guest)}`;
  };

  const shareOrCopy = async (title: string, text: string): Promise<boolean> => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text });
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return false;
        addToast('error', 'Le menu de partage n’a pas pu être ouvert.');
        return false;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      addToast('success', 'Message copié. Collez-le dans WhatsApp ou WhatsApp Business.');
      return true;
    } catch {
      const copied = window.prompt('Copiez ce message pour le partager :', text);
      if (copied === null) return false;
      addToast('success', 'Message prêt à être partagé.');
      return true;
    }
  };

  const whatsAppShareHref = (text: string, phone?: string) => {
    const digits = (phone || '').replace(/[^0-9]/g, '');
    const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
    return `${base}?text=${encodeURIComponent(text)}`;
  };

  const bulkShareMessages = selectedEvent
    ? buildWhatsAppShareBatches(
        selectedEvent.title,
        selectedGuests.map((guest) => ({
          name: guest.name,
          table_number: guest.table_number,
          link: personalLink(guest),
        })),
      )
    : [];
  const openBulkWhatsAppBatch = (index: number) => {
    const message = bulkShareMessages[index];
    if (!message) return;
    window.open(whatsAppShareHref(message), '_blank', 'noopener,noreferrer');
    setShareBatchIndex(index + 1);
  };
  const shareBulkBatch = async (index: number) => {
    const message = bulkShareMessages[index];
    if (!message) return;
    if (await shareOrCopy(`Liens invités — ${selectedEvent?.title || 'Eventia'}`, message)) {
      setShareBatchIndex(index + 1);
    }
  };
  const shareGuest = (guest: Guest) => {
    const text = waTemplate.replaceAll('{nom}', guest.name).replaceAll('{lien}', personalLink(guest));
    return shareOrCopy(`Invitation — ${guest.name}`, text);
  };
  const toggleGuestSelection = (guest: Guest) => {
    const currentIds = guestSelection.eventId === selectedEventId ? guestSelection.ids : new Set<string>();
    const nextIds = new Set(currentIds);
    if (nextIds.has(guest.id)) nextIds.delete(guest.id);
    else nextIds.add(guest.id);
    setGuestSelection({ eventId: selectedEventId, ids: nextIds });
    setShareBatchIndex(0);
  };
  const toggleFilteredGuestSelection = () => {
    const currentIds = guestSelection.eventId === selectedEventId ? guestSelection.ids : new Set<string>();
    const nextIds = new Set(currentIds);
    if (filteredGuestsSelected) filteredGuests.forEach((guest) => nextIds.delete(guest.id));
    else filteredGuests.forEach((guest) => nextIds.add(guest.id));
    setGuestSelection({ eventId: selectedEventId, ids: nextIds });
    setShareBatchIndex(0);
  };
  const applyBulkFamilySide = async () => {
    if (!selectedEventId || visibleSelectedGuests.length === 0 || !bulkFamilySide || bulkUpdating) return;
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const side = bulkFamilySide === 'unassigned' ? null : bulkFamilySide;
    const label = side ? familyLabel(side) : 'aucun côté familial';
    if (!window.confirm(`Affecter ${visibleSelectedGuests.length} invité(s) à « ${label} » ?`)) return;

    setBulkUpdating(true);
    try {
      const result = await updateGuestsFamilySide(
        createClient(),
        selectedEventId,
        visibleSelectedGuests.map((guest) => guest.id),
        side,
      );
      if (result.guests.length > 0) {
        const updatedGuests = new Map(result.guests.map((guest) => [guest.id, guest]));
        setGuests((current) => current.map((guest) => updatedGuests.get(guest.id) || guest));
      }
      if (result.error) {
        addToast('error', result.error);
        return;
      }
      setBulkFamilySide('');
      addToast('success', `Côté familial mis à jour pour ${result.guests.length} invité(s).`);
    } catch (error) {
      addToast(
        'error',
        error instanceof Error ? error.message : 'Le côté familial n’a pas pu être enregistré.',
      );
    } finally {
      setBulkUpdating(false);
    }
  };
  const applyBulkGroup = async () => {
    if (!selectedEventId || visibleSelectedGuests.length === 0 || bulkUpdating) return;
    const group =
      bulkGroupTarget === '__no_group__'
        ? null
        : bulkGroupTarget === '__new_group__'
          ? bulkNewGroupName.trim()
          : bulkGroupTarget;
    if (!group && bulkGroupTarget !== '__no_group__') return;
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const label = group ? `au groupe « ${group} »` : 'sans groupe';
    if (!window.confirm(`Affecter ${visibleSelectedGuests.length} invité(s) ${label} ?`)) return;

    setBulkUpdating(true);
    try {
      const result = await updateGuestsGroup(
        createClient(),
        selectedEventId,
        visibleSelectedGuests.map((guest) => guest.id),
        group,
      );
      if (result.guests.length > 0) {
        const updatedGuests = new Map(result.guests.map((guest) => [guest.id, guest]));
        setGuests((current) => current.map((guest) => updatedGuests.get(guest.id) || guest));
      }
      if (result.error) {
        addToast('error', result.error);
        return;
      }
      setBulkGroupTarget('');
      setBulkNewGroupName('');
      addToast('success', `Groupe mis à jour pour ${result.guests.length} invité(s).`);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : 'Le groupe n’a pas pu être enregistré.');
    } finally {
      setBulkUpdating(false);
    }
  };

  useEffect(() => {
    if (openTool !== 'add' || loading) return;
    const frame = window.requestAnimationFrame(() => nameInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [openTool, loading]);

  const tables = selectedEvent?.tables || [];
  const seatsUsed = (name: string) =>
    guests.reduce(
      (sum, guest) => (tableKey(guest.table_number) === tableKey(name) ? sum + seatsAtTable(guest) : sum),
      0,
    );
  const tableChoiceLabel = (name: string) => {
    const table = tables.find((item) => tableKey(item.name) === tableKey(name));
    return table ? `${name} · ${seatsUsed(name)}/${table.seats} places` : `${name} · à configurer`;
  };
  const csvTableAssignments = (csvPreview?.ready || []).reduce<Record<string, number>>((counts, guest) => {
    if (guest.tableNumber) counts[guest.tableNumber] = (counts[guest.tableNumber] || 0) + 1;
    return counts;
  }, {});
  const unregisteredTables = [
    ...new Map(
      guests
        .map((guest) => guest.table_number?.trim())
        .filter(
          (name): name is string =>
            Boolean(name) && !tables.some((table) => tableKey(table.name) === tableKey(name)),
        )
        .map((name) => [tableKey(name), name]),
    ).values(),
  ];
  const duplicateIds = useMemo(() => duplicateIdsToRemove(guests), [guests]);
  const duplicateGroups = (() => {
    const grouped = new Map<string, Guest[]>();
    for (const guest of guests) {
      const key = normalizeGuestName(guest.name);
      if (!key) continue;
      const list = grouped.get(key) ?? [];
      list.push(guest);
      grouped.set(key, list);
    }
    return [...grouped.values()].filter((group) => group.length > 1);
  })();

  const saveTables = async (next: { name: string; seats: number }[]): Promise<boolean> => {
    if (!selectedEvent || !user?.id || !isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return false;
    }
    if (!detailsReady) {
      addToast('error', 'L’invitation est encore en chargement.');
      return false;
    }
    const result = await publishInvitation(createClient(), {
      ...selectedEvent,
      tables: next,
      is_published: selectedEvent.is_published,
    });
    if (result.error) {
      addToast('error', result.error);
      return false;
    }
    setEvents((current) =>
      current.map((event) => (event.id === selectedEvent.id ? { ...event, tables: next } : event)),
    );
    return true;
  };

  const renameTable = async (currentName: string) => {
    if (!editingTableName || editingTableName.currentName !== currentName || renamingTable) return;
    const name = normalizeTableName(editingTableName.value);
    if (!name) {
      addToast('error', 'Indiquez un nom de table.');
      return;
    }
    if (
      tables.some(
        (table) => tableKey(table.name) === tableKey(name) && tableKey(table.name) !== tableKey(currentName),
      )
    ) {
      addToast('error', 'Une table porte déjà ce nom.');
      return;
    }
    if (name === currentName) {
      setEditingTableName(null);
      return;
    }
    if (!selectedEvent || !isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }

    const assigned = guests.filter((guest) => tableKey(guest.table_number) === tableKey(currentName));
    const nextTables = tables.map((table) => (table.name === currentName ? { ...table, name } : table));
    setRenamingTable(true);
    try {
      const guestResult = await updateGuestsTable(
        createClient(),
        selectedEvent.id,
        assigned.map((guest) => guest.id),
        name,
      );
      if (guestResult.error) {
        if (guestResult.guests.length > 0) {
          const rollback = await updateGuestsTable(
            createClient(),
            selectedEvent.id,
            guestResult.guests.map((guest) => guest.id),
            currentName,
          );
          if (rollback.error)
            addToast(
              'error',
              `Le renommage a échoué et certaines attributions n’ont pas pu être rétablies : ${rollback.error}`,
            );
        }
        addToast('error', guestResult.error);
        return;
      }

      if (!(await saveTables(nextTables))) {
        const rollback = await updateGuestsTable(
          createClient(),
          selectedEvent.id,
          assigned.map((guest) => guest.id),
          currentName,
        );
        if (rollback.error)
          addToast(
            'error',
            `Le renommage a échoué et certaines attributions n’ont pas pu être rétablies : ${rollback.error}`,
          );
        return;
      }

      const updatedGuests = new Map(guestResult.guests.map((guest) => [guest.id, guest]));
      setGuests((current) => current.map((guest) => updatedGuests.get(guest.id) || guest));
      setEditingTableName(null);
      addToast('success', `Table renommée en « ${name} ».`);
    } catch (error) {
      addToast('error', error instanceof Error ? error.message : 'La table n’a pas pu être renommée.');
    } finally {
      setRenamingTable(false);
    }
  };

  const [publishing, setPublishing] = useState(false);
  const publishNow = async () => {
    if (!selectedEvent || !user?.id || !isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    setPublishing(true);
    try {
      const full = await fetchInvitationBySlug(createClient(), selectedEvent.slug);
      if (!full) {
        setPublishing(false);
        addToast('error', 'Invitation introuvable. Réessayez.');
        return;
      }
      if (!full.event_date || !full.location?.trim()) {
        addToast('error', 'Complétez la date et le lieu dans la personnalisation avant de publier.');
        return;
      }
      const result = await publishInvitation(createClient(), { ...full, is_published: true });
      setPublishing(false);
      if (result.error) {
        addToast('error', result.error);
        return;
      }
      setEvents((current) =>
        current.map((event) => (event.id === selectedEvent.id ? { ...event, is_published: true } : event)),
      );
      trackPixelCustom('InvitationPublished');
      addToast('success', 'Invitation publiée. Ajoutez votre invité pour lui envoyer son lien.');
      // Keep the current task; publishing from Envois must not open the add form.
      if (activeTab !== 'sending') setActiveTab('guests');
    } catch {
      addToast('error', 'La publication a échoué. Réessayez.');
    } finally {
      setPublishing(false);
    }
  };

  // Ajouter un invité
  const handleAddGuest = async (draft: GuestDraft): Promise<boolean> => {
    if (!draft.name.trim()) {
      addToast('error', 'Le nom est obligatoire.');
      return false;
    }
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return false;
    }
    const result = await addGuest(createClient(), selectedEventId, {
      ...draft,
    });
    if (result.error || !result.guest) {
      addToast('error', result.error || 'Invité non enregistré');
      return false;
    }
    setGuests((current) => [result.guest!, ...current]);
    setGuestPage(0);
    addToast('success', `${result.guest.name} ajouté(e). Le lien personnel est prêt.`);
    return true;
  };

  const assignTable = async (guest: Guest, tableNumber: string) => {
    const previous = guest.table_number;
    const optimistic = { ...guest, table_number: tableNumber || undefined };
    setGuests((list) => list.map((item) => (item.id === guest.id ? optimistic : item)));
    if (!isSupabaseReady()) {
      setGuests((list) => list.map((item) => (item.id === guest.id ? guest : item)));
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const result = await updateGuest(createClient(), optimistic);
    if (result.error || !result.guest) {
      setGuests((list) =>
        list.map((item) => (item.id === guest.id ? { ...item, table_number: previous } : item)),
      );
      addToast('error', result.error || 'Table non enregistrée');
      return;
    }
    setGuests((list) => list.map((item) => (item.id === guest.id ? result.guest! : item)));
  };

  const assignFamilySide = async (guest: Guest, familySide: GuestFamilySide | '') => {
    const previous = guest.family_side;
    const updated = { ...guest, family_side: familySide || undefined };
    setGuests((current) => current.map((item) => (item.id === guest.id ? updated : item)));
    if (!isSupabaseReady()) {
      setGuests((current) => current.map((item) => (item.id === guest.id ? guest : item)));
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const result = await updateGuest(createClient(), updated);
    if (result.error || !result.guest) {
      setGuests((current) =>
        current.map((item) => (item.id === guest.id ? { ...item, family_side: previous } : item)),
      );
      addToast('error', result.error || 'Côté familial non enregistré');
      return;
    }
    setGuests((current) => current.map((item) => (item.id === guest.id ? result.guest! : item)));
  };

  const handleRemoveDuplicates = async () => {
    if (duplicateIds.length === 0 || !isSupabaseReady()) {
      if (!isSupabaseReady()) addToast('error', SUPABASE_REQUIRED);
      return;
    }
    setRemovingDuplicates(true);
    const removed = new Set<string>();
    for (const id of duplicateIds) {
      const result = await deleteGuest(createClient(), id);
      if (result.error) {
        setRemovingDuplicates(false);
        addToast('error', result.error);
        if (removed.size > 0) setGuests((current) => current.filter((guest) => !removed.has(guest.id)));
        return;
      }
      removed.add(id);
    }
    setGuests((current) => current.filter((guest) => !removed.has(guest.id)));
    setRemovingDuplicates(false);
    addToast('success', removed.size > 1 ? `${removed.size} doublons retirés.` : '1 doublon retiré.');
  };

  // Supprimer un invité
  const handleDelete = async (id: string) => {
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const result = await deleteGuest(createClient(), id);
    if (result.error) {
      addToast('error', result.error);
      return;
    }
    setGuests((current) => current.filter((guest) => guest.id !== id));
    setGuestSelection((current) => {
      if (current.eventId !== selectedEventId || !current.ids.has(id)) return current;
      const ids = new Set(current.ids);
      ids.delete(id);
      return { ...current, ids };
    });
    addToast('success', 'Invité supprimé');
  };

  const handleDeleteSelected = async () => {
    if (!selectedEventId || selectedGuests.length === 0 || bulkDeleting) return;
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const confirmed = window.confirm(
      `Supprimer définitivement les ${selectedGuests.length} invité(s) sélectionné(s) ? Cette action est irréversible.`,
    );
    if (!confirmed) return;

    setBulkDeleting(true);
    try {
      const ids = selectedGuests.map((guest) => guest.id);
      const result = await deleteGuests(createClient(), selectedEventId, ids);
      if (result.error) {
        addToast('error', result.error);
        return;
      }
      const deletedIds = new Set(ids);
      setGuests((current) => current.filter((guest) => !deletedIds.has(guest.id)));
      setGuestSelection({ eventId: selectedEventId, ids: new Set() });
      setShareBatchIndex(0);
      addToast('success', `${ids.length} invité(s) supprimé(s).`);
    } catch (error) {
      addToast(
        'error',
        error instanceof Error ? error.message : 'Les invités sélectionnés n’ont pas pu être supprimés.',
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  // Modifier statut
  const handleStatusChange = async (id: string, status: GuestStatus) => {
    const current = guests.find((guest) => guest.id === id);
    if (!current || !isSupabaseReady()) return;
    const result = await updateGuest(createClient(), { ...current, status });
    if (result.error || !result.guest) {
      addToast('error', result.error || 'Statut non enregistré');
      return;
    }
    setGuests((list) => list.map((guest) => (guest.id === id ? result.guest! : guest)));
  };

  // Sauvegarder édition
  const handleSaveEdit = async () => {
    if (!editingGuest) return;
    if (!editingGuest.name.trim()) {
      addToast('error', 'Le nom est obligatoire.');
      return;
    }
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    const result = await updateGuest(createClient(), editingGuest);
    if (result.error || !result.guest) {
      addToast('error', result.error || 'Invité non enregistré');
      return;
    }
    setGuests((list) => list.map((guest) => (guest.id === result.guest!.id ? result.guest! : guest)));
    setEditingGuest(null);
    addToast('success', 'Invité enregistré');
  };

  const capacity = selectedEvent
    ? (selectedEvent.guestLimit ?? guestCapacity(selectedEvent.guestPack))
    : guestCapacity();
  const withoutTable = useMemo(() => guests.filter((guest) => !guest.table_number?.trim()), [guests]);
  const tableChoices = (current?: string) => tableChoicesFor(tables, current);

  const previewCsvText = (text: string, defaultSide = importFamilySide) => {
    const parsed = parseGuestCsv(
      text,
      guests
        .filter((guest) => guest.event_id === selectedEventId)
        .map((guest) => ({ name: guest.name, family_side: guest.family_side })),
      defaultSide || undefined,
    );
    const knownTables = new Map(tables.map((table) => [tableKey(table.name), table.name]));
    const ready = parsed.ready.map((guest) => {
      if (!guest.tableNumber) return guest;
      const key = tableKey(guest.tableNumber);
      return { ...guest, tableNumber: knownTables.get(key) || normalizeTableName(guest.tableNumber) };
    });
    const missingTables = [
      ...new Map(
        ready
          .map((guest) => guest.tableNumber)
          .filter((name): name is string => Boolean(name) && !knownTables.has(tableKey(name)))
          .map((name) => [tableKey(name), name]),
      ).values(),
    ];
    const tableCapacities = Object.fromEntries(missingTables.map((name) => [name, 8]));
    const { bad, duplicates } = parsed;
    if (ready.length + bad.length + duplicates.length === 0) {
      setCsvPreview(null);
      return;
    }
    setCsvPreview({ ready, bad, duplicates, missingTables, tableCapacities });
  };

  const handlePreviewCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setCsvSource(text);
    previewCsvText(text);
  };

  const changeImportFamilySide = (side: GuestFamilySide | '') => {
    setImportFamilySide(side);
    if (csvSource) previewCsvText(csvSource, side);
  };

  const confirmCsvImport = async () => {
    if (!csvPreview || !isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    if (
      csvPreview.missingTables.some(
        (name) => !Number.isInteger(csvPreview.tableCapacities[name]) || csvPreview.tableCapacities[name] < 1,
      )
    ) {
      addToast('error', 'Indiquez une capacité valide pour chaque nouvelle table.');
      return;
    }
    if (csvPreview.missingTables.length > 0) {
      const nextTables = [
        ...tables,
        ...csvPreview.missingTables.map((name) => ({ name, seats: csvPreview.tableCapacities[name] })),
      ];
      if (!(await saveTables(nextTables))) return;
    }
    const result = await addGuests(createClient(), selectedEventId, csvPreview.ready, capacity);
    if (result.guests.length > 0) {
      setGuests((current) => [...result.guests, ...current]);
    }
    if (result.error) {
      addToast(
        'error',
        result.guests.length > 0
          ? `${result.guests.length} invité(s) enregistré(s). ${result.error}`
          : result.error,
      );
    } else {
      addToast('success', `${result.guests.length} invités enregistrés.`);
    }
    setCsvPreview(null);
  };

  // Export CSV
  const handleExportCSV = () => {
    const header =
      [
        'nom',
        'telephone',
        'groupe',
        'cote_famille',
        'email',
        'statut',
        'adultes',
        'enfants',
        'table',
        'boissons',
        'message',
      ]
        .map(csvCell)
        .join(',') + '\n';
    const rows = guests
      .map((guest) =>
        [
          guest.name,
          guest.phone || '',
          guest.group || '',
          guest.family_side ? familyLabel(guest.family_side) : '',
          guest.email || '',
          guest.status,
          guest.adults || 1,
          guest.children || 0,
          guest.table_number || '',
          drinkLabel(guest, drinkNames),
          guest.message || '',
        ]
          .map(csvCell)
          .join(','),
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invites-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    addToast('success', 'Export CSV téléchargé');
  };

  // Export JSON
  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(guests, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invites-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast('success', 'Export JSON téléchargé');
  };

  const exportAllPdfs = async () => {
    if (zipLock.current) return;
    const selected = events.find((event) => event.id === selectedEventId);
    if (!user?.id || !selected) {
      addToast('error', 'Choisissez un mariage avant d’exporter les PDF.');
      return;
    }
    if (selected.user_id && selected.user_id !== user.id) {
      addToast('error', 'Vous ne pouvez exporter que les invités de vos mariages.');
      return;
    }
    if (!isSupabaseReady()) {
      addToast('error', SUPABASE_REQUIRED);
      return;
    }
    zipLock.current = true;
    setPdfOpen(true);
    setZipFailures([]);
    setZipProgress({ done: 0, total: guests.length });
    try {
      const loaded = await listAllEventGuests(createClient(), selected.id);
      if (loaded.error) {
        addToast('error', loaded.error);
        return;
      }
      if (loaded.guests.length === 0) {
        addToast('error', 'Aucun invité enregistré pour cette invitation.');
        return;
      }
      setZipProgress({ done: 0, total: loaded.guests.length });
      const { generateInvitationsZip, downloadBlob } = await import('@/lib/invitation/pdf');
      const result = await generateInvitationsZip(
        selected,
        loaded.guests.map((guest) => ({
          id: guest.id,
          token: guest.token,
          name: guest.name,
          table: guest.table_number,
        })),
        (done, total) => setZipProgress({ done, total }),
      );
      if (result.failures.length > 0) {
        setZipFailures(result.failures);
        addToast(
          'error',
          `${result.failures.length} PDF n’ont pas pu être créés. L’archive n’a pas été téléchargée.`,
        );
        return;
      }
      downloadBlob(result.blob, result.filename);
      addToast('success', `${loaded.guests.length} PDF réunis dans le fichier ZIP.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'L’export PDF a échoué.';
      addToast('error', message);
    } finally {
      zipLock.current = false;
      setZipProgress(null);
    }
  };

  const pdfZipControls = (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 space-y-2">
      <button
        type="button"
        onClick={() => setPdfOpen((open) => !open)}
        aria-expanded={pdfOpen}
        aria-controls="invitation-pdf-downloads"
        className="flex min-h-11 w-full items-center justify-between gap-3 text-sm font-semibold text-gray-800 dark:text-gray-100"
      >
        <span className="flex items-center gap-2">
          <Download className="h-4 w-4" /> Télécharger les PDF
        </span>
        <span className="flex items-center gap-2">
          {zipProgress && (
            <span role="status" className="text-xs">
              {zipProgress.done} / {zipProgress.total}
            </span>
          )}
          <ChevronDown className={`h-4 w-4 transition ${pdfOpen ? 'rotate-180' : ''}`} />
        </span>
      </button>
      <div id="invitation-pdf-downloads" hidden={!pdfOpen} className="space-y-3 pt-2">
        <p className="text-xs text-gray-600 dark:text-gray-300">
          {guests.length} PDF {guests.length > 1 ? 'seront générés' : 'sera généré'}, un par invité de la
          liste complète du mariage sélectionné, même si un filtre est actif.
        </p>
        <button
          type="button"
          onClick={() => void exportAllPdfs()}
          disabled={Boolean(zipProgress) || guests.length === 0 || !detailsReady}
          className="w-full min-h-12 px-4 rounded-xl bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 transition disabled:opacity-60"
        >
          {zipProgress ? `${zipProgress.done} / ${zipProgress.total}` : 'Télécharger tous les PDF (ZIP)'}
        </button>
        {zipFailures.length > 0 && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 space-y-2">
            <p className="font-semibold">
              Ces invitations n’ont pas été créées. L’archive n’a pas été téléchargée.
            </p>
            <ul className="space-y-1">
              {zipFailures.map((failure) => (
                <li key={`${failure.name}-${failure.reason}`}>
                  {failure.name} : {failure.reason}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => void exportAllPdfs()}
              disabled={Boolean(zipProgress)}
              className="min-h-10 px-3 rounded-lg bg-red-700 text-white font-semibold"
            >
              Relancer l’export
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const statusLabel = (s: GuestStatus) => {
    if (s === 'confirmed') return '✅ Confirmé';
    if (s === 'declined') return '❌ Refus';
    return '⏳ En attente';
  };

  const statusColor = (s: GuestStatus) => {
    if (s === 'confirmed') return 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400';
    if (s === 'declined') return 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400';
    return 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400';
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="w-12 h-12 border-4 border-violet-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!selectedEvent)
    return (
      <AdminLayout>
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800">
          <h1 className="text-lg font-bold">Gestion des invités</h1>
          <p role={loadError ? 'alert' : undefined}>
            {loadError || 'Aucune invitation accessible pour le moment.'}
          </p>
          <a
            className="inline-flex min-h-11 items-center text-sm font-semibold text-violet-700"
            href="/dashboard"
          >
            Retour à mes mariages
          </a>
          {loadError && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-11 rounded-lg border px-4"
            >
              Réessayer
            </button>
          )}
        </section>
      </AdminLayout>
    );

  return (
    <AdminLayout>
      <div className="space-y-3">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">Gestion des invités</h1>
        <label className="block text-xs text-gray-500">
          Invitation
          <select
            aria-label="Invitation à gérer"
            value={selectedEventId}
            disabled={bulkUpdating || bulkDeleting || Boolean(zipProgress)}
            onChange={(e) => {
              setSelectedEventId(e.target.value);
              setGuestSelection({ eventId: e.target.value, ids: new Set() });
              setShareBatchIndex(0);
              setNewTable('');
              setTableName('');
              setEditingTableName(null);
              setTableImportOpen(false);
              setCleanupOpen(false);
              setTableSearch('');
              setOpenTool(null);
              setEditingGuest(null);
              setCsvPreview(null);
              setCsvSource('');
              setGuestPage(0);
              setSearch('');
              setGroupFilter('');
              setFamilyFilter('all');
              setFilter('all');
              setWithoutTableOnly(false);
            }}
            className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
          >
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title}
              </option>
            ))}
          </select>
        </label>

        <nav
          aria-label="Gestion des invités"
          className="grid grid-cols-4 gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-700 dark:bg-gray-800"
        >
          {(
            [
              { id: 'guests', label: 'Invités', Icon: Users },
              { id: 'tables', label: 'Tables', Icon: Armchair },
              { id: 'sending', label: 'Envois', Icon: MessageCircle },
              { id: 'more', label: 'Plus', Icon: ChevronDown },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={activeTab === id ? 'page' : undefined}
              onClick={() => {
                setActiveTab(id);
                setOpenTool(null);
                setTableImportOpen(false);
                setMoreView(null);
              }}
              className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold ${activeTab === id ? 'bg-violet-600 text-white' : 'text-gray-600 dark:text-gray-300'}`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>

        {activeTab === 'more' && moreView !== null && (
          <button
            type="button"
            onClick={() => setMoreView(null)}
            className="min-h-11 text-sm font-semibold text-violet-700 dark:text-violet-300"
          >
            ← Tous les outils
          </button>
        )}
        {/* ═══════ VUE D'ENSEMBLE ═══════ */}
        {activeTab === 'more' && moreView === 'overview' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                {
                  label: 'Total invités',
                  value: stats.total,
                  color: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400',
                },
                {
                  label: 'Confirmés',
                  value: stats.confirmed,
                  color: 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400',
                },
                {
                  label: 'Refus',
                  value: stats.declined,
                  color: 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400',
                },
                {
                  label: 'En attente',
                  value: stats.pending,
                  color: 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600 dark:text-yellow-400',
                },
                {
                  label: 'Adultes',
                  value: stats.adults,
                  color: 'bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400',
                },
                {
                  label: 'Enfants',
                  value: stats.children,
                  color: 'bg-pink-50 dark:bg-pink-900/20 text-pink-600 dark:text-pink-400',
                },
                {
                  label: 'Places',
                  value: `${stats.total}/${capacity}`,
                  color: 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300',
                },
              ].map((s) => (
                <div key={s.label} className={`rounded-2xl p-4 ${s.color}`}>
                  <p className="text-2xl font-bold">{s.value}</p>
                  <p className="text-xs font-medium opacity-80">{s.label}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'tables' && (
          <section className="space-y-3">
            <DuplicateTableMerger
              key={selectedEventId}
              eventId={selectedEventId}
              tables={tables}
              onMerged={(next) => setEvents((current) => current.map((event) =>
                event.id === selectedEventId ? { ...event, tables: next } : event,
              ))}
            />
            <TableRenameCsv
              key={`rename-${selectedEventId}`}
              eventId={selectedEventId}
              tables={tables}
              guests={guests}
              onUpdated={async () => {
                if (!selectedEvent) return;
                const client = createClient();
                const [full, result] = await Promise.all([
                  fetchInvitationBySlug(client, selectedEvent.slug),
                  listAllEventGuests(client, selectedEventId),
                ]);
                if (!full || result.error) throw Error('Actualisation impossible.');
                setEvents(current => current.map(event => event.id === selectedEventId ? { ...event, tables: full.tables } : event));
                setGuests(result.guests);
              }}
            />
            <label className="block text-sm font-semibold">
              Rechercher une table
              <input
                type="search"
                aria-label="Rechercher une table"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Nom ou numéro de table"
                className="mt-1 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-base text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
              />
            </label>
            <button
              type="button"
              onClick={() => setCleanupOpen(true)}
              className="min-h-11 rounded-xl border border-gray-200 px-4 text-sm font-semibold dark:border-gray-700"
            >
              Retirer les absents du CSV des tables
            </button>
            {cleanupOpen && (
              <TaskDialog
                title="Nettoyer les placements depuis un CSV"
                onClose={() => {
                  if (!cleanupBusy) setCleanupOpen(false);
                }}
              >
                <TableCsvCleanup
                  onBusyChange={setCleanupBusy}
                  key={selectedEventId}
                  eventId={selectedEventId}
                  guests={guests}
                  onUpdated={async () => {
                    const r = await listAllEventGuests(createClient(), selectedEventId);
                    if (r.error) throw Error(r.error);
                    setGuests(r.guests);
                  }}
                />
              </TaskDialog>
            )}

            <button
              type="button"
              onClick={() => setTableImportOpen(true)}
              className="min-h-11 rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold dark:border-gray-700 dark:bg-gray-800"
            >
              Importer les tables (CSV)
            </button>
            {tableImportOpen && (
              <TaskDialog
                title="Mettre à jour les tables uniquement"
                onClose={() => setTableImportOpen(false)}
              >
                <TableCsvUpdater
                  onCreateTables={saveTables}
                  standalone
                  key={selectedEventId}
                  eventId={selectedEventId}
                  guests={guests}
                  tables={tables}
                  onUpdated={async () => {
                    const result = await listAllEventGuests(createClient(), selectedEventId);
                    if (result.error) throw Error(result.error);
                    setGuests(result.guests);
                  }}
                />
              </TaskDialog>
            )}
            <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">Plan de table</h2>
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    Répartissez les invités et suivez les places occupées par table.
                  </p>
                </div>
                <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700 dark:bg-violet-900/30 dark:text-violet-200">
                  {tables.length} table(s)
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
                <input
                  value={tableName}
                  onChange={(event) => setTableName(event.target.value)}
                  placeholder="Nom de la table"
                  aria-label="Nom de la nouvelle table"
                  className="min-h-11 min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                />
                <input
                  value={tableSeats}
                  onChange={(event) => setTableSeats(event.target.value)}
                  type="number"
                  min={1}
                  step={1}
                  placeholder="Places"
                  aria-label="Capacité de la nouvelle table"
                  className="min-h-11 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const name = normalizeTableName(tableName);
                    const seats = Number(tableSeats);
                    if (!name || !Number.isInteger(seats) || seats < 1) {
                      addToast('error', 'Indiquez un nom et une capacité valide.');
                      return;
                    }
                    if (tables.some((table) => tableKey(table.name) === tableKey(name))) {
                      addToast('error', 'Cette table existe déjà.');
                      return;
                    }
                    void saveTables([...tables, { name, seats }]).then((saved) => {
                      if (saved) {
                        setTableName('');
                        addToast('success', `Table « ${name} » créée.`);
                      }
                    });
                  }}
                  className="min-h-11 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"
                >
                  Créer la table
                </button>
              </div>
            </div>

            {tableSearch.trim() &&
              !tables.some((t) => tableKey(t.name).includes(tableKey(tableSearch))) &&
              !unregisteredTables.some((t) => tableKey(t).includes(tableKey(tableSearch))) && (
                <p role="status" className="py-4 text-sm text-gray-500">
                  Aucune table trouvée.
                </p>
              )}
            {tables
              .filter((table) => tableKey(table.name).includes(tableKey(tableSearch)))
              .map((table) => {
                const assigned = guests.filter(
                  (guest) => tableKey(guest.table_number) === tableKey(table.name),
                );
                const used = assigned.reduce((sum, guest) => sum + seatsAtTable(guest), 0);
                const overCapacity = used > table.seats;
                return (
                  <article
                    key={table.name}
                    className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        {editingTableName?.currentName === table.name ? (
                          <div className="flex min-w-0 items-center gap-2">
                            <input
                              autoFocus
                              value={editingTableName.value}
                              onChange={(event) =>
                                setEditingTableName({ ...editingTableName, value: event.target.value })
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  void renameTable(table.name);
                                }
                                if (event.key === 'Escape') setEditingTableName(null);
                              }}
                              aria-label={`Nouveau nom pour ${table.name}`}
                              className="min-h-10 min-w-0 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                            />
                            <button
                              type="button"
                              onClick={() => void renameTable(table.name)}
                              disabled={renamingTable}
                              aria-label={`Enregistrer le nouveau nom de ${table.name}`}
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white disabled:opacity-50"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTableName(null)}
                              disabled={renamingTable}
                              aria-label="Annuler le renommage"
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 text-gray-600 dark:border-gray-600 dark:text-gray-200"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex min-w-0 items-center gap-2">
                            <h3 className="truncate font-semibold text-gray-900 dark:text-gray-100">
                              {table.name}
                            </h3>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingTableName({ currentName: table.name, value: table.name })
                              }
                              aria-label={`Renommer la table ${table.name}`}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-violet-700 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-violet-300"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                        <p
                          className={`mt-0.5 text-xs font-medium ${overCapacity ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-300'}`}
                        >
                          {used} / {table.seats} places occupées · {assigned.length} invitation(s)
                          {overCapacity ? ' · capacité dépassée' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                          Capacité
                          <input
                            key={`${table.name}-${table.seats}`}
                            type="number"
                            min={1}
                            step={1}
                            defaultValue={table.seats}
                            aria-label={`Capacité de la table ${table.name}`}
                            onBlur={(event) => {
                              const seats = Number(event.currentTarget.value);
                              if (!Number.isInteger(seats) || seats < 1 || seats === table.seats) return;
                              void saveTables(
                                tables.map((item) => (item.name === table.name ? { ...item, seats } : item)),
                              );
                            }}
                            className="w-20 rounded-lg border border-gray-200 bg-gray-50 px-2 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void saveTables(tables.filter((item) => item.name !== table.name))}
                          className="min-h-10 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-900/20"
                        >
                          Retirer
                        </button>
                      </div>
                    </div>
                    {assigned.length > 0 ? (
                      <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-700">
                        {assigned.map((guest) => (
                          <li
                            key={guest.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                          >
                            <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-gray-200">
                              {guest.name}
                              <span className="ml-2 text-xs text-gray-400">
                                {seatsAtTable(guest)} place(s)
                              </span>
                            </span>
                            <select
                              aria-label={`Changer la table de ${guest.name}`}
                              value={tableChoiceValue(tables, guest.table_number)}
                              onChange={(event) => void assignTable(guest, event.target.value)}
                              className="min-h-10 max-w-48 rounded-lg border border-gray-200 bg-gray-50 px-2 text-xs text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                            >
                              <option value="">Sans table</option>
                              {tableChoices(guest.table_number).map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                            </select>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-3 text-xs text-gray-400">Aucun invité attribué à cette table.</p>
                    )}
                  </article>
                );
              })}

            {unregisteredTables
              .filter((name) => tableKey(name).includes(tableKey(tableSearch)))
              .map((name) => (
                <div
                  key={name}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20"
                >
                  <div>
                    <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">
                      {name} · table à configurer
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-200">
                      {seatsUsed(name)} place(s) déjà attribuée(s)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void saveTables([...tables, { name, seats: Math.max(8, seatsUsed(name)) }])
                    }
                    className="min-h-10 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    Créer cette table
                  </button>
                </div>
              ))}

            {withoutTable.length > 0 && !tableSearch.trim() && (
              <div className="rounded-2xl border border-gray-100 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Invités sans table · {withoutTable.length}
                </h3>
                <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-700">
                  {withoutTable.map((guest) => (
                    <li
                      key={guest.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-gray-200">
                        {guest.name}
                      </span>
                      <select
                        aria-label={`Attribuer une table à ${guest.name}`}
                        value=""
                        onChange={(event) => void assignTable(guest, event.target.value)}
                        className="min-h-10 max-w-48 rounded-lg border border-gray-200 bg-gray-50 px-2 text-xs text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                      >
                        <option value="">Choisir une table</option>
                        {tables.map((table) => (
                          <option key={table.name} value={table.name}>
                            {table.name} · {seatsUsed(table.name)}/{table.seats}
                          </option>
                        ))}
                      </select>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {activeTab === 'more' && moreView === 'drinks' && (
          <section className="space-y-3">
            <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-gray-100">
                <Wine className="h-5 w-5 text-violet-600" /> Choix des boissons
              </h2>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Les boissons sélectionnées par les invités depuis leur lien personnel.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {(selectedEvent?.drinks || []).map((drink) => {
                  const count = guests.filter((guest) =>
                    (guest.drink_preferences || '').split(',').includes(drink.id),
                  ).length;
                  return (
                    <div key={drink.id} className="rounded-xl bg-violet-50 p-3 dark:bg-violet-900/20">
                      <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                        {drink.name}
                      </p>
                      <p className="mt-1 text-xs text-violet-700 dark:text-violet-300">{count} choix</p>
                    </div>
                  );
                })}
              </div>
              {(selectedEvent?.drinks || []).length === 0 && (
                <p className="mt-3 rounded-xl bg-gray-50 p-3 text-sm text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                  Aucune boisson n&apos;est configurée pour cette invitation.
                </p>
              )}
            </div>
            <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                Réponses par invité
              </h3>
              {guests.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">Aucun invité dans cette liste.</p>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                  {guests.map((guest) => {
                    const chosen = drinkLabel(guest, drinkNames);
                    return (
                      <li
                        key={guest.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
                      >
                        <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                          {guest.name}
                        </span>
                        <span
                          className={`text-xs ${chosen ? 'text-violet-700 dark:text-violet-300' : 'text-gray-400'}`}
                        >
                          {chosen || 'Aucun choix communiqué'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        )}

        {(activeTab === 'guests' || activeTab === 'sending') && (
          <section
            className="space-y-3"
            aria-label={activeTab === 'sending' ? 'Envois des invitations' : 'Liste des invités'}
          >
            {activeTab === 'guests' && !openTool && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setOpenTool('add')}
                  className="min-h-11 flex-1 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white"
                >
                  Ajouter un invité
                </button>
                <button
                  type="button"
                  onClick={() => setOpenTool('import')}
                  className="min-h-11 rounded-xl border border-gray-200 px-4 text-sm dark:border-gray-700"
                >
                  Importer des invités
                </button>
              </div>
            )}
            {activeTab === 'guests' && openTool && (
              <TaskDialog
                title={openTool === 'add' ? 'Ajouter un invité' : 'Importer des invités'}
                onClose={() => setOpenTool(null)}
              >
                {activeTab === 'guests' && openTool === 'add' && (
                  <GuestAddForm
                    capacity={capacity}
                    guestCount={guests.length}
                    inputRef={nameInputRef}
                    onTableChange={setNewTable}
                    onSubmit={handleAddGuest}
                    tableNumber={newTable}
                    tableChoiceLabel={tableChoiceLabel}
                    tables={tables}
                  />
                )}

                {openTool === 'import' && (
                  <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4">
                    <details className="my-3 text-xs">
                      <summary className="min-h-11 cursor-pointer py-3">Aide et format CSV</summary>{' '}
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-3">
                        Colonnes reconnues :{' '}
                        <code className="bg-gray-100 dark:bg-gray-700 px-1 rounded">
                          nom, telephone, groupe, cote_famille, email, table
                        </code>
                        . Pour <code>cote_famille</code>, indiquez « marié » ou « mariée ». Les séparateurs ,
                        et ; sont acceptés.
                      </p>
                    </details>
                    <label className="mb-3 block text-xs text-gray-700 dark:text-gray-200">
                      Côté par défaut si le CSV n&apos;a pas de colonne « cote_famille »
                      <select
                        value={importFamilySide}
                        onChange={(event) =>
                          changeImportFamilySide(event.target.value as GuestFamilySide | '')
                        }
                        className="mt-1 w-full min-h-10 rounded-lg border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                      >
                        <option value="">Ne pas préciser</option>
                        <option value="groom">Famille du marié</option>
                        <option value="bride">Famille de la mariée</option>
                      </select>
                    </label>
                    <label className="inline-flex min-h-11 items-center px-4 py-2.5 bg-violet-600 text-white rounded-xl text-xs font-medium cursor-pointer hover:bg-violet-700 transition">
                      Choisir mon CSV d’invités
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={handlePreviewCSV}
                      />
                    </label>
                    {csvPreview && (
                      <div className="mt-4 rounded-xl border border-gray-200 dark:border-gray-600 p-3 space-y-2 text-xs">
                        <p className="font-semibold text-gray-900 dark:text-gray-100">
                          {csvPreview.ready.length} ligne(s) prête(s) à importer
                        </p>
                        {Object.keys(csvTableAssignments).length > 0 && (
                          <p className="text-gray-600 dark:text-gray-300">
                            Attributions du fichier :{' '}
                            {Object.entries(csvTableAssignments)
                              .map(([name, count]) => `${name} (${count})`)
                              .join(' · ')}
                          </p>
                        )}
                        {csvPreview.missingTables.length > 0 && (
                          <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 p-3 space-y-2">
                            <p className="font-semibold text-blue-900 dark:text-blue-200">
                              {csvPreview.missingTables.length} nouvelle(s) table(s) détectée(s)
                            </p>
                            <p className="text-blue-800 dark:text-blue-300">
                              Elles seront créées avec leur capacité avant d&apos;enregistrer les invités.
                              Vous pourrez modifier ces capacités ensuite.
                            </p>
                            {csvPreview.missingTables.map((name) => (
                              <label
                                key={name}
                                className="flex items-center justify-between gap-3 text-gray-700 dark:text-gray-200"
                              >
                                <span className="truncate">{name}</span>
                                <span className="inline-flex items-center gap-2 shrink-0">
                                  <span>Places</span>
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label={`Capacité de la table ${name}`}
                                    value={csvPreview.tableCapacities[name] || ''}
                                    onChange={(event) => {
                                      const seats = Number(event.target.value);
                                      setCsvPreview((current) =>
                                        current
                                          ? {
                                              ...current,
                                              tableCapacities: { ...current.tableCapacities, [name]: seats },
                                            }
                                          : current,
                                      );
                                    }}
                                    className="w-20 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-2 py-1.5 text-sm"
                                  />
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                        {csvPreview.duplicates.length > 0 && (
                          <p className="text-amber-700 dark:text-amber-300">
                            Doublons écartés : {csvPreview.duplicates.join(', ')}
                          </p>
                        )}
                        {csvPreview.bad.length > 0 && (
                          <ul className="text-red-600 space-y-1">
                            {csvPreview.bad.map((row) => (
                              <li key={`${row.line}-${row.text}`}>
                                Ligne {row.line} : {row.reason}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={csvPreview.ready.length === 0}
                            onClick={() => void confirmCsvImport()}
                            className="px-3 py-2 bg-violet-600 text-white rounded-lg font-semibold disabled:opacity-50"
                          >
                            Importer ces lignes
                          </button>
                          <button
                            type="button"
                            onClick={() => setCsvPreview(null)}
                            className="px-3 py-2 border rounded-lg"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </TaskDialog>
            )}
            {!openTool && (
              <>
                {activeTab === 'sending' && (
                  <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4">
                    <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-2">
                      Message WhatsApp
                    </h2>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2">
                      Variables : <strong>{'{nom}'}</strong> et <strong>{'{lien}'}</strong>
                    </p>
                    <textarea
                      value={waTemplate}
                      onChange={(e) => setWaTemplate(e.target.value)}
                      rows={2}
                      className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100 resize-none"
                    />
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setGuestPage(0);
                    }}
                    placeholder="Rechercher un invité"
                    className="min-w-0 flex-1 px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                  />
                </div>
                <details className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800">
                  <summary className="min-h-11 cursor-pointer text-sm font-semibold">
                    Filtres
                    {withoutTableOnly || filter !== 'all' || activeGroupFilter || familyFilter !== 'all'
                      ? ' · actifs'
                      : ''}
                  </summary>
                  <div className="grid gap-3 pt-3">
                    {' '}
                    <label className="flex min-h-11 items-center gap-3 text-sm text-gray-800 dark:text-gray-100">
                      <input
                        type="checkbox"
                        checked={withoutTableOnly}
                        onChange={(e) => {
                          setWithoutTableOnly(e.target.checked);
                          setGuestPage(0);
                          setGuestSelection({ eventId: selectedEventId, ids: new Set() });
                        }}
                        className="h-5 w-5 accent-violet-600"
                      />
                      Sans table
                    </label>
                    <select
                      value={filter}
                      onChange={(e) => {
                        setFilter(e.target.value as 'all' | 'pending' | 'confirmed' | 'declined');
                        setGuestPage(0);
                      }}
                      aria-label="Filtrer par statut"
                      className="min-w-0 w-full px-2 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                    >
                      <option value="all">Tous</option>
                      <option value="pending">En attente</option>
                      <option value="confirmed">Confirmés</option>
                      <option value="declined">Refus</option>
                    </select>
                    {groupOptions.length > 0 && (
                      <select
                        value={activeGroupFilter}
                        onChange={(e) => {
                          setGroupFilter(e.target.value);
                          setGuestPage(0);
                        }}
                        aria-label="Filtrer par groupe"
                        className="min-w-0 w-full px-2 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                      >
                        <option value="">Tous les groupes</option>
                        {groupOptions.map((group) => (
                          <option key={normalizeGuestGroup(group)} value={group}>
                            {group} · {groupCounts.get(normalizeGuestGroup(group)) || 0}
                          </option>
                        ))}
                      </select>
                    )}
                    <div
                      role="group"
                      aria-label="Filtrer par côté familial"
                      className="flex flex-wrap gap-1 rounded-xl border border-gray-100 bg-white p-1 dark:border-gray-700 dark:bg-gray-800"
                    >
                      {(
                        [
                          ['all', `Tous · ${familyCounts.all}`],
                          ['groom', `Côté du marié · ${familyCounts.groom}`],
                          ['bride', `Côté de la mariée · ${familyCounts.bride}`],
                          ['unassigned', `Non classés · ${familyCounts.unassigned}`],
                        ] as const
                      ).map(([side, label]) => (
                        <button
                          key={side}
                          type="button"
                          aria-pressed={familyFilter === side}
                          onClick={() => {
                            setFamilyFilter(side);
                            setGuestPage(0);
                          }}
                          className={`min-h-10 shrink-0 rounded-lg px-3 text-xs font-semibold transition ${
                            familyFilter === side
                              ? 'bg-violet-600 text-white'
                              : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('all');
                        setWithoutTableOnly(false);
                        setGroupFilter('');
                        setFamilyFilter('all');
                        setSearch('');
                        setGuestPage(0);
                      }}
                      className="min-h-11 text-left text-sm text-violet-700"
                    >
                      Effacer les filtres
                    </button>
                  </div>
                </details>
                <div className="flex justify-between gap-2 text-xs text-gray-500">
                  <span>{filteredGuests.length} invité(s)</span>
                  {filteredGuests.length > 0 && (
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={toggleFilteredGuestSelection}
                      className="min-h-11 text-violet-700 dark:text-violet-300"
                    >
                      {filteredGuestsSelected ? 'Désélectionner' : 'Sélectionner les résultats'}
                    </button>
                  )}
                </div>{' '}
                {selectedGuests.length > 0 && (
                  <section
                    className="rounded-2xl border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-800"
                    aria-label="Actions sur la sélection"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                          Actions sur la sélection
                        </h2>
                        <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                          {visibleSelectedGuests.length} sélectionné(s) parmi {filteredGuests.length}{' '}
                          invité(s) affiché(s)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={toggleFilteredGuestSelection}
                        disabled={filteredGuests.length === 0 || bulkUpdating || bulkDeleting}
                        className="min-h-10 rounded-lg border border-gray-300 bg-gray-50 px-3 text-xs font-semibold text-gray-800 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-700"
                      >
                        {filteredGuestsSelected
                          ? 'Désélectionner les invités affichés'
                          : `Tout sélectionner (${filteredGuests.length})`}
                      </button>
                      <button
                        type="button"
                        className="min-h-11 px-3 text-sm"
                        onClick={() => setGuestSelection({ eventId: selectedEventId, ids: new Set() })}
                      >
                        Annuler la sélection
                      </button>
                      {selectedGuests.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteSelected()}
                          disabled={bulkDeleting || bulkUpdating}
                          className="min-h-10 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 dark:bg-red-700 dark:hover:bg-red-600"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Trash2 className="h-3.5 w-3.5" />
                            {bulkDeleting
                              ? 'Suppression…'
                              : `Supprimer les ${selectedGuests.length} sélectionné(s)`}
                          </span>
                        </button>
                      )}
                    </div>
                    {visibleSelectedGuests.length > 0 && (
                      <details className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-700">
                        <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-violet-700 dark:text-violet-300">
                          Classer les {visibleSelectedGuests.length} invité(s) sélectionné(s)
                        </summary>
                        <div className="grid gap-3 pt-2 sm:grid-cols-2">
                          <div className="space-y-2">
                            <label
                              htmlFor="bulk-family-side"
                              className="block text-xs font-semibold text-gray-700 dark:text-gray-200"
                            >
                              Côté familial
                            </label>
                            <div className="flex gap-2">
                              <select
                                id="bulk-family-side"
                                value={bulkFamilySide}
                                onChange={(event) =>
                                  setBulkFamilySide(event.target.value as GuestFamilySide | 'unassigned' | '')
                                }
                                disabled={bulkUpdating}
                                className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
                              >
                                <option value="">Choisir un côté…</option>
                                <option value="groom">Côté du marié</option>
                                <option value="bride">Côté de la mariée</option>
                                <option value="unassigned">Retirer le côté familial</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void applyBulkFamilySide()}
                                disabled={!bulkFamilySide || bulkUpdating}
                                className="min-h-10 shrink-0 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                Affecter
                              </button>
                            </div>
                          </div>
                          <div className="space-y-2">
                            <label
                              htmlFor="bulk-group"
                              className="block text-xs font-semibold text-gray-700 dark:text-gray-200"
                            >
                              Groupe
                            </label>
                            <div className="flex gap-2">
                              <select
                                id="bulk-group"
                                value={bulkGroupTarget}
                                onChange={(event) => setBulkGroupTarget(event.target.value)}
                                disabled={bulkUpdating}
                                className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
                              >
                                <option value="">Choisir un groupe…</option>
                                {groupOptions.map((group) => (
                                  <option key={normalizeGuestGroup(group)} value={group}>
                                    {group}
                                  </option>
                                ))}
                                <option value="__new_group__">Créer un nouveau groupe…</option>
                                <option value="__no_group__">Retirer le groupe</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void applyBulkGroup()}
                                disabled={
                                  !bulkGroupTarget ||
                                  (bulkGroupTarget === '__new_group__' && !bulkNewGroupName.trim()) ||
                                  bulkUpdating
                                }
                                className="min-h-10 shrink-0 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                Affecter
                              </button>
                            </div>
                            {bulkGroupTarget === '__new_group__' && (
                              <input
                                value={bulkNewGroupName}
                                onChange={(event) => setBulkNewGroupName(event.target.value)}
                                disabled={bulkUpdating}
                                aria-label="Nom du nouveau groupe"
                                placeholder="Nom du nouveau groupe"
                                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
                              />
                            )}
                          </div>
                        </div>
                      </details>
                    )}
                  </section>
                )}
                {activeTab === 'sending' && selectedGuests.length > 0 && (
                  <section
                    className="rounded-2xl border border-green-200 bg-green-50 p-4 dark:border-green-900 dark:bg-green-950/30"
                    aria-label="Partager les liens personnels sélectionnés"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-green-950 dark:text-green-100">
                          Partager des liens à un organisateur
                        </h2>
                        <p className="mt-1 text-xs text-green-900/80 dark:text-green-200/80">
                          Sélectionnez les invités à partager dans la liste ci-dessous. Les liens cochés
                          restent actifs même si vous changez de filtre.
                        </p>
                      </div>
                    </div>
                    {selectedGuests.length > 0 && (
                      <div className="mt-3 space-y-2">
                        <p className="text-[11px] text-green-900/80 dark:text-green-200/80">
                          Les liens personnels permettent de répondre au nom de l&apos;invité. Transmettez-les
                          uniquement à un organisateur de confiance.
                        </p>
                        {!selectedEvent?.is_published ? (
                          <p className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-medium text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
                            Publiez d&apos;abord l&apos;invitation pour partager ses liens personnels.
                          </p>
                        ) : shareBatchIndex < bulkShareMessages.length ? (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => openBulkWhatsAppBatch(shareBatchIndex)}
                              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-bold text-white shadow-sm hover:bg-[#1ebe5d]"
                            >
                              <MessageCircle className="h-4 w-4" />
                              {shareBatchIndex === 0
                                ? `Envoyer ${selectedGuests.length} lien(s) par WhatsApp`
                                : `Envoyer le lot suivant (${shareBatchIndex + 1}/${bulkShareMessages.length})`}
                            </button>
                            <button
                              type="button"
                              onClick={() => void shareBulkBatch(shareBatchIndex)}
                              aria-label="Autres options de partage pour ce lot"
                              title="Partager avec une autre application"
                              className="inline-flex min-h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-green-300 bg-white text-green-800 hover:bg-green-100 dark:border-green-800 dark:bg-gray-900 dark:text-green-200 dark:hover:bg-green-900/40"
                            >
                              <Share2 className="h-5 w-5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShareBatchIndex(0)}
                            className="min-h-10 rounded-lg border border-green-300 bg-white px-3 text-xs font-semibold text-green-900 hover:bg-green-100 dark:border-green-800 dark:bg-gray-900 dark:text-green-100"
                          >
                            Recommencer le partage
                          </button>
                        )}
                        {bulkShareMessages.length > 1 && shareBatchIndex === 0 && (
                          <p className="text-[11px] text-green-900/80 dark:text-green-200/80">
                            La sélection sera envoyée en {bulkShareMessages.length} messages WhatsApp. L’icône
                            de partage ouvre les autres applications disponibles.
                          </p>
                        )}
                        {shareBatchIndex > 0 && shareBatchIndex <= bulkShareMessages.length && (
                          <p className="text-[11px] text-green-900/80 dark:text-green-200/80">
                            Lot {shareBatchIndex} sur {bulkShareMessages.length} préparé. Revenez ici pour
                            préparer le suivant.
                          </p>
                        )}
                      </div>
                    )}
                  </section>
                )}
                {/* Tableau */}
                {filteredGuests.length === 0 ? (
                  <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-10 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-700 text-gray-400 flex items-center justify-center mx-auto mb-3">
                      <Users className="w-6 h-6" />
                    </div>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Aucun invité ne correspond à cette liste.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {displayedGuests.map((g) => (
                      <article
                        key={g.id}
                        className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-2">
                            <input
                              type="checkbox"
                              checked={selectedGuestIds.has(g.id)}
                              onChange={() => toggleGuestSelection(g)}
                              disabled={bulkDeleting}
                              aria-label={`Sélectionner ${g.name}`}
                              className="mt-1 h-5 w-5 shrink-0 accent-green-600"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-gray-900 dark:text-gray-100">{g.name}</p>
                              <p className="mt-1 text-xs text-gray-500">
                                {(g.adults || 1) + (g.children || 0)} personne(s) ·{' '}
                                {g.table_number ? `Table ${g.table_number}` : 'Sans table'}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`inline-block px-2 py-1 rounded-full text-[10px] font-medium ${statusColor(g.status)}`}
                          >
                            {statusLabel(g.status)}
                          </span>
                        </div>
                        {activeTab === 'sending' &&
                          (selectedEvent?.is_published ? (
                            <div className="mt-3 flex gap-2">
                              <a
                                href={whatsAppShareHref(
                                  waTemplate
                                    .replaceAll('{nom}', g.name)
                                    .replaceAll('{lien}', personalLink(g)),
                                  g.phone,
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#25D366] px-3 text-sm font-semibold text-white shadow-sm hover:bg-[#1ebe5d]"
                              >
                                <MessageCircle className="w-4 h-4 shrink-0" />
                                Envoyer par WhatsApp
                              </a>
                              <button
                                type="button"
                                onClick={() => void shareGuest(g)}
                                aria-label={`Autres options de partage pour ${g.name}`}
                                title="Partager avec une autre application"
                                className="inline-flex min-h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-700"
                              >
                                <Share2 className="h-5 w-5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void publishNow()}
                              disabled={publishing}
                              className="mt-3 w-full min-h-11 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-3 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 disabled:opacity-60"
                            >
                              {publishing ? 'Publication…' : 'Publier et partager'}
                            </button>
                          ))}
                        <details className="mt-2 border-t border-gray-100 dark:border-gray-700">
                          <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-violet-700 dark:text-violet-300">
                            Détails et actions
                          </summary>
                          <p className="text-[11px] text-gray-500">
                            {g.phone || 'Sans téléphone'}
                            {g.group ? ` · Groupe : ${g.group}` : ''}
                          </p>
                          <p
                            className={`text-[11px] font-medium ${g.family_side ? 'text-violet-700 dark:text-violet-300' : 'text-amber-700 dark:text-amber-300'}`}
                          >
                            {familyLabel(g.family_side)}
                          </p>
                          <p className="text-[11px] text-gray-400">
                            {g.adults || 1} adulte(s){g.children > 0 ? ` · ${g.children} enfant(s)` : ''}
                            {seatsAtTable(g) >= 2 ? ` · ${seatsAtTable(g)} places à la table` : ''}
                            {g.checked_in_at ? ' · En salle' : ''}
                          </p>
                          {drinkLabel(g, drinkNames) && (
                            <p className="text-[11px] text-violet-700 dark:text-violet-300">
                              Boisson : {drinkLabel(g, drinkNames)}
                            </p>
                          )}
                          <GuestMessage message={g.message} />
                          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                            <select
                              aria-label={`Côté familial de ${g.name}`}
                              value={g.family_side || ''}
                              onChange={(event) =>
                                void assignFamilySide(g, event.target.value as GuestFamilySide | '')
                              }
                              className="min-w-0 w-full sm:max-w-xs min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                            >
                              <option value="">Côté non précisé</option>
                              <option value="groom">Famille du marié</option>
                              <option value="bride">Famille de la mariée</option>
                            </select>
                            <select
                              aria-label={`Table de ${g.name}`}
                              value={tableChoiceValue(tables, g.table_number)}
                              onChange={(e) => void assignTable(g, e.target.value)}
                              className="min-w-0 w-full sm:max-w-xs min-h-11 px-3 py-2 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                            >
                              <option value="">Sans table</option>
                              {tableChoices(g.table_number).map((name) => (
                                <option key={name} value={name}>
                                  {tableChoiceLabel(name)}
                                </option>
                              ))}
                            </select>
                            {tables.length === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('tables');
                                  setOpenTool(null);
                                }}
                                className="text-xs font-semibold text-violet-700 dark:text-violet-300 text-left"
                              >
                                Créer une table
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-2">
                            {g.status !== 'confirmed' && (
                              <button
                                onClick={() => handleStatusChange(g.id, 'confirmed')}
                                title="Confirmer"
                                className="min-h-11 min-w-11 p-2 text-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg transition text-xs"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {g.status !== 'declined' && (
                              <button
                                onClick={() => handleStatusChange(g.id, 'declined')}
                                title="Refuser"
                                className="min-h-11 min-w-11 p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition text-xs"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              onClick={() => setEditingGuest(g)}
                              title="Modifier"
                              className="min-h-11 min-w-11 p-2 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition text-xs"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                void import('@/lib/guests/checkin-qr').then(async ({ checkinQrDataUrl }) => {
                                  const src = await checkinQrDataUrl(g.token, 280);
                                  const w = window.open('', '_blank');
                                  if (!w) return;
                                  const safe = (value: string) =>
                                    value.replace(
                                      /[&<>"']/g,
                                      (char) =>
                                        ({
                                          '&': '&amp;',
                                          '<': '&lt;',
                                          '>': '&gt;',
                                          '"': '&quot;',
                                          "'": '&#39;',
                                        })[char] || char,
                                    );
                                  const tableLine = g.table_number ? `Table ${g.table_number}` : 'Sans table';
                                  w.document.write(
                                    `<title>Entrée - ${safe(g.name)}</title><style>body{display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#fff;font-family:sans-serif}</style><div style="text-align:center"><img src="${src}" style="width:280px;height:280px"><p style="margin-top:16px;font-size:18px;color:#111"><strong>${safe(g.name)}</strong></p><p style="font-size:14px;color:#2563eb">${safe(tableLine)}</p><p style="font-size:12px;color:#666;margin-top:8px">Montrez cette carte à l'entrée</p></div>`,
                                  );
                                });
                              }}
                              title="QR d'entrée"
                              className="min-h-11 min-w-11 p-2 text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition text-xs"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(g.id)}
                              title="Supprimer"
                              className="min-h-11 min-w-11 p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition text-xs"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </details>
                      </article>
                    ))}
                    {filteredGuests.length > GUESTS_PER_PAGE && (
                      <div className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-xs dark:bg-gray-800">
                        <button
                          type="button"
                          onClick={() => setGuestPage((page) => Math.max(0, page - 1))}
                          disabled={currentGuestPage === 0}
                          className="min-h-10 rounded-lg border border-gray-200 px-3 font-semibold text-gray-700 disabled:opacity-40 dark:border-gray-600 dark:text-gray-200"
                        >
                          Précédent
                        </button>
                        <span className="text-center text-gray-600 dark:text-gray-300">
                          {currentGuestPage * GUESTS_PER_PAGE + 1}–
                          {Math.min((currentGuestPage + 1) * GUESTS_PER_PAGE, filteredGuests.length)} sur{' '}
                          {filteredGuests.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setGuestPage((page) => Math.min(pageCount - 1, page + 1))}
                          disabled={currentGuestPage >= pageCount - 1}
                          className="min-h-10 rounded-lg border border-gray-200 px-3 font-semibold text-gray-700 disabled:opacity-40 dark:border-gray-600 dark:text-gray-200"
                        >
                          Suivant
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}
        {activeTab === 'more' && (
          <section className="space-y-3" aria-label="Outils supplémentaires">
            {moreView === null ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['overview', 'Résumé des invités'],
                    ['rsvps', 'Réponses reçues'],
                    ['drinks', 'Préférences de boissons'],
                    ['exports', 'Téléchargements et exports'],
                    ['duplicates', 'Rechercher les doublons'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMoreView(id)}
                    className="min-h-16 rounded-xl border border-gray-200 bg-white px-4 text-left text-sm font-semibold dark:border-gray-700 dark:bg-gray-800"
                  >
                    {label} →
                  </button>
                ))}
              </div>
            ) : null}
            {activeTab === 'more' && moreView === 'duplicates' && (
              <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4">
                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-1">Noms en double</h2>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-3">
                  Une fiche est gardée, de préférence celle qui a déjà une table ou un téléphone. Les autres
                  sont retirées.
                </p>
                {duplicateGroups.length === 0 ? (
                  <p className="text-xs text-gray-600 dark:text-gray-300">Aucun doublon.</p>
                ) : (
                  <div className="space-y-2">
                    {duplicateGroups.map((group) => (
                      <p key={group[0].id} className="text-xs text-gray-800 dark:text-gray-100">
                        {group[0].name} · {group.length} fiches, {group.length - 1} à retirer
                      </p>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handleRemoveDuplicates()}
                      disabled={removingDuplicates}
                      className="min-h-11 px-4 rounded-xl bg-violet-600 text-white text-sm font-semibold disabled:opacity-50"
                    >
                      {removingDuplicates ? 'Suppression...' : 'Retirer les doublons'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ═══════ CONFIRMATIONS ═══════ */}
        {activeTab === 'more' && moreView === 'rsvps' && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-5">
              <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-2">Confirmations RSVP</h2>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mb-4">
                Liste des invités ayant confirmé ou refusé.
              </p>
              {guests.filter((g) => g.status !== 'pending').length === 0 ? (
                <div className="text-center py-8">
                  <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-700 text-gray-400 flex items-center justify-center mx-auto mb-3">
                    <Mail className="w-6 h-6" />
                  </div>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Aucune confirmation reçue pour l&apos;instant.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {guests
                    .filter((g) => g.status !== 'pending')
                    .map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700/50 rounded-xl"
                      >
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{g.name}</p>
                          <p className="text-[10px] text-gray-400">
                            {g.adults || 1} adulte(s) {g.children > 0 ? `· ${g.children} enfant(s)` : ''}
                          </p>
                          {drinkLabel(g, drinkNames) && (
                            <p className="text-[10px] text-violet-700 dark:text-violet-300">
                              Boisson : {drinkLabel(g, drinkNames)}
                            </p>
                          )}
                          <GuestMessage message={g.message} />
                        </div>
                        <span
                          className={`px-2 py-1 rounded-full text-[10px] font-medium ${statusColor(g.status)}`}
                        >
                          {statusLabel(g.status)}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ═══════ EXPORTS ═══════ */}
        {activeTab === 'more' && moreView === 'exports' && (
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-5">
            <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 mb-2 flex items-center gap-2">
              <Download className="w-4 h-4 text-blue-600 dark:text-blue-300" />
              <span>Exporter les données</span>
            </h2>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mb-4">
              Téléchargez vos listes pour archivage ou impression.
            </p>
            {pdfZipControls}
            <div className="flex flex-wrap gap-2 mt-4">
              <button
                onClick={handleExportCSV}
                className="px-4 py-2.5 bg-violet-600 text-white rounded-xl text-xs font-medium hover:bg-violet-700 transition"
              >
                Export CSV
              </button>
              <button
                onClick={handleExportJSON}
                className="px-4 py-2.5 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-xl text-xs font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition"
              >
                Export JSON
              </button>
            </div>
          </div>
        )}
      </div>

      {editingGuest && (
        <TaskDialog title="Modifier l’invité" onClose={() => setEditingGuest(null)}>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nom complet *
              </label>
              <input
                value={editingGuest.name}
                onChange={(e) => setEditingGuest({ ...editingGuest, name: e.target.value })}
                className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Téléphone
                </label>
                <input
                  value={editingGuest.phone || ''}
                  onChange={(e) => setEditingGuest({ ...editingGuest, phone: e.target.value || undefined })}
                  className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Email, facultatif
                </label>
                <input
                  value={editingGuest.email || ''}
                  onChange={(e) => setEditingGuest({ ...editingGuest, email: e.target.value || undefined })}
                  className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Groupe
              </label>
              <input
                value={editingGuest.group || ''}
                onChange={(e) => setEditingGuest({ ...editingGuest, group: e.target.value || undefined })}
                className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                Côté familial
              </label>
              <select
                value={editingGuest.family_side || ''}
                onChange={(event) =>
                  setEditingGuest({
                    ...editingGuest,
                    family_side: (event.target.value || undefined) as GuestFamilySide | undefined,
                  })
                }
                className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Côté non précisé</option>
                <option value="groom">Famille du marié</option>
                <option value="bride">Famille de la mariée</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Statut
                </label>
                <select
                  value={editingGuest.status}
                  onChange={(e) =>
                    setEditingGuest({ ...editingGuest, status: e.target.value as GuestStatus })
                  }
                  className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                >
                  <option value="pending">En attente</option>
                  <option value="confirmed">Confirmé</option>
                  <option value="declined">Refus</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Adultes
                </label>
                <input
                  type="number"
                  min={0}
                  value={editingGuest.adults || 1}
                  onChange={(e) => setEditingGuest({ ...editingGuest, adults: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Enfants
                </label>
                <input
                  type="number"
                  min={0}
                  value={editingGuest.children || 0}
                  onChange={(e) => setEditingGuest({ ...editingGuest, children: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">Table</label>
              <select
                value={tableChoiceValue(tables, editingGuest.table_number)}
                onChange={(e) =>
                  setEditingGuest({ ...editingGuest, table_number: e.target.value || undefined })
                }
                className="w-full px-3 py-2.5 border border-gray-200 dark:border-gray-600 rounded-lg text-sm bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Sans table</option>
                {tableChoices(editingGuest.table_number).map((name) => (
                  <option key={name} value={name}>
                    {tableChoiceLabel(name)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <button
              onClick={() => setEditingGuest(null)}
              className="px-4 py-2.5 border border-gray-200 dark:border-gray-600 text-gray-500 rounded-xl text-xs hover:bg-gray-50 dark:hover:bg-gray-700 transition"
            >
              Annuler
            </button>
            <button
              onClick={handleSaveEdit}
              className="px-4 py-2.5 bg-green-500 text-white rounded-xl text-xs font-medium hover:bg-green-600 transition"
            >
              ✓ Enregistrer
            </button>
          </div>
        </TaskDialog>
      )}
    </AdminLayout>
  );
}

export default function GuestManagementPage() {
  return (
    <ProtectedRoute>
      <GuestManagementContent />
    </ProtectedRoute>
  );
}
