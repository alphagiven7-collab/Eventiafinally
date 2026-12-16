import { NextResponse } from 'next/server';
import { z } from 'zod';
import { acquisitionMutationOriginResponse, requireAcquisitionAdmin } from '@/lib/acquisition/server';
import { normalizeAcquisitionPhone } from '@/lib/acquisition/phone';
import { ceremonyKinds } from '@/lib/guest-planning/model';
import { planningAdminErrors } from '@/lib/guest-planning/admin';
const uuid = z.string().uuid();
type Context = { params: Promise<{ owner: string }> };
const actionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('followup'),
      assignedTo: uuid.nullable(),
      followUpAt: z.string().datetime().nullable(),
      note: z.string().trim().max(2000),
    })
    .strict(),
  z
    .object({
      action: z.literal('order'),
      version: z.number().int().positive(),
      name: z.string().trim().min(1).max(100),
      phone: z.string().max(30),
      confirmed: z.literal(true),
    })
    .strict(),
  z
    .object({
      action: z.literal('preview'),
      version: z.number().int().positive(),
      ceremony: z.enum(ceremonyKinds),
      eventId: uuid,
    })
    .strict(),
  z
    .object({
      action: z.literal('import'),
      version: z.number().int().positive(),
      ceremony: z.enum(ceremonyKinds),
      eventId: uuid,
      confirmed: z.literal(true),
    })
    .strict(),
]);
export async function GET(_request: Request, { params }: Context) {
  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  const { owner } = await params;
  if (!uuid.safeParse(owner).success)
    return NextResponse.json({ error: 'Préparation introuvable.' }, { status: 404 });
  const plan = await supabase
    .from('guest_plans')
    .select('owner_id,document,version,request_id,updated_at,order_created_at')
    .eq('owner_id', owner)
    .maybeSingle();
  if (plan.error) return NextResponse.json({ error: 'Chargement impossible.' }, { status: 503 });
  if (!plan.data) return NextResponse.json({ error: 'Préparation introuvable.' }, { status: 404 });
  const [profile, followup, activities, events, imports, team, order] = await Promise.all([
    supabase.from('users').select('id,full_name,email').eq('id', owner).maybeSingle(),
    supabase
      .from('guest_plan_followups')
      .select('assigned_to,follow_up_at')
      .eq('owner_id', owner)
      .maybeSingle(),
    supabase
      .from('guest_plan_activities')
      .select('id,kind,note,details,created_at')
      .eq('owner_id', owner)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('events')
      .select('id,title,guest_limit,is_blocked')
      .eq('user_id', owner)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('guest_plan_imports').select('ceremony,event_id,created_at').eq('owner_id', owner),
    supabase.from('users').select('id,full_name').in('role', ['staff', 'super_admin']).limit(100),
    plan.data.request_id
      ? supabase
          .from('service_requests')
          .select(
            'id,brief,quantity_min,quantity_max,estimate_min_cents,estimate_max_cents,provisional,commercial_status,payment_status,lead:acquisition_leads!service_requests_lead_id_fkey(full_name,phone,phone_e164)',
          )
          .eq('id', plan.data.request_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if ([profile, followup, activities, events, imports, team, order].some((item) => item.error))
    return NextResponse.json(
      { error: 'Impossible de charger le suivi. Vérifiez les migrations et les permissions.' },
      { status: 503 },
    );
  return NextResponse.json(
    {
      plan: plan.data,
      profile: profile.data,
      followup: followup.data,
      activities: activities.data,
      events: events.data,
      imports: imports.data,
      team: team.data,
      order: order.data,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
export async function POST(request: Request, { params }: Context) {
  const origin = acquisitionMutationOriginResponse(request);
  if (origin) return origin;
  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  const { owner } = await params;
  if (!uuid.safeParse(owner).success)
    return NextResponse.json({ error: 'Préparation introuvable.' }, { status: 404 });
  const raw = await request.text();
  if (raw.length > 8192) return NextResponse.json({ error: 'Requête trop volumineuse.' }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Requête illisible.' }, { status: 400 });
  }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: 'Vérifiez les informations et la confirmation.' }, { status: 400 });
  const action = parsed.data;
  if (action.action === 'order' && !normalizeAcquisitionPhone(action.phone))
    return NextResponse.json({ error: 'Numéro international invalide.' }, { status: 400 });
  const result =
    action.action === 'followup'
      ? await supabase.rpc('admin_followup_guest_plan', {
          p_owner: owner,
          p_assigned: action.assignedTo,
          p_follow_up: action.followUpAt,
          p_note: action.note,
        })
      : action.action === 'order'
        ? await supabase.rpc('admin_order_guest_plan', {
            p_owner: owner,
            p_version: action.version,
            p_name: action.name,
            p_phone: normalizeAcquisitionPhone(action.phone),
          })
        : await supabase.rpc('admin_import_guest_plan', {
            p_owner: owner,
            p_version: action.version,
            p_ceremony: action.ceremony,
            p_event: action.eventId,
            p_confirm: action.action === 'import',
          });
  if (result.error)
    return NextResponse.json(
      {
        error:
          planningAdminErrors[result.error.message] ||
          'Action non enregistrée. Vérifiez les données et réessayez.',
      },
      { status: result.error.code === '40001' ? 409 : result.error.code === '42501' ? 403 : 400 },
    );
  return NextResponse.json({ result: result.data }, { headers: { 'Cache-Control': 'private, no-store' } });
}
