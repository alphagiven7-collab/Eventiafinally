import { NextResponse } from 'next/server';
import { z } from 'zod';
import { acquisitionMutationOriginResponse, requireAcquisitionAdmin } from '@/lib/acquisition/server';
import { scheduleMetaDelivery } from '@/lib/meta/server';

const uuidSchema = z.string().uuid();
const updateSchema = z.object({
  commercialStatus: z.enum(['new', 'contacted', 'discussion', 'accepted', 'lost']).optional(),
  productionStatus: z.enum(['not_started', 'draft_presented', 'in_design', 'finalized']).optional(),
  paymentStatus: z.enum(['not_received', 'deposit_received', 'paid']).optional(),
  paymentReceivedCents: z.number().int().positive().max(2_147_483_647).nullable().optional(),
  paymentCurrency: z.enum(['USD', 'CDF']).nullable().optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  followUpAt: z.string().datetime().nullable().optional(),
  note: z.string().trim().max(2000).optional(),
}).strict().refine((value) => Object.values(value).some((item) => item !== undefined && item !== ''), {
  message: 'Aucune modification à enregistrer.',
}).refine(({ paymentReceivedCents, paymentCurrency, paymentStatus }) => {
  if (paymentReceivedCents === undefined) return paymentCurrency === undefined;
  if (paymentReceivedCents === null) return paymentCurrency === null;
  return typeof paymentCurrency === 'string' && (paymentStatus === undefined || paymentStatus === 'paid');
}, {
  message: 'Le montant et la devise sont nécessaires pour enregistrer un paiement soldé.',
});

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Demande introuvable.' }, { status: 404 });
  }

  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });

  const { data, error } = await supabase
    .from('service_requests')
    .select('id, lead_id, mode, brief, price_version, unit_price_cents, quantity_min, quantity_max, estimate_min_cents, estimate_max_cents, provisional, commercial_status, production_status, payment_status, payment_received_cents, payment_currency, assigned_to, follow_up_at, submitted_at, lead:acquisition_leads!service_requests_lead_id_fkey(full_name, phone, phone_e164)')
    .eq('id', id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Impossible de charger cette demande.' }, { status: 503 });
  if (!data) return NextResponse.json({ error: 'Demande introuvable.' }, { status: 404 });

  const { data: activities, error: activityError } = await supabase
    .from('request_activities')
    .select('id, actor_id, activity_type, message, details, created_at')
    .eq('request_id', id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (activityError) return NextResponse.json({ error: 'Impossible de charger le suivi de cette demande.' }, { status: 503 });

  const { data: planning, error: planningError } = await supabase.from('acquisition_planning_overview')
    .select('list_invitations, list_people, list_unassigned, list_missing_phones, list_ceremony_counts, list_schedule, effective_schedule, next_ceremony_date, guidance_category, list_updated_at')
    .eq('id', id).maybeSingle();
  if (planningError) return NextResponse.json({ error: 'Impossible de charger l’accompagnement. Vérifiez la migration de planification.' }, { status: 503 });
  return NextResponse.json({ request: { ...data, ...planning }, activities: activities || [] });
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const originResponse = acquisitionMutationOriginResponse(request);
  if (originResponse) return originResponse;
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Demande introuvable.' }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'La modification transmise est illisible.' }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez les informations à enregistrer.' }, { status: 400 });

  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });

  const { note, ...statusChanges } = parsed.data;
  const changes = {
    ...(statusChanges.commercialStatus !== undefined ? { commercial_status: statusChanges.commercialStatus } : {}),
    ...(statusChanges.productionStatus !== undefined ? { production_status: statusChanges.productionStatus } : {}),
    ...(statusChanges.paymentStatus !== undefined ? { payment_status: statusChanges.paymentStatus } : {}),
    ...(statusChanges.paymentReceivedCents !== undefined ? {
      payment_received_cents: statusChanges.paymentReceivedCents,
      payment_currency: statusChanges.paymentCurrency,
    } : {}),
    ...(statusChanges.assignedTo !== undefined ? { assigned_to: statusChanges.assignedTo } : {}),
    ...(statusChanges.followUpAt !== undefined ? { follow_up_at: statusChanges.followUpAt } : {}),
  };
  const { data, error } = await supabase.rpc('update_acquisition_request', {
    p_request_id: id,
    p_changes: changes,
    p_note: note?.trim() || null,
  });
  if (error?.code === '22023') return NextResponse.json({ error: 'Vérifiez les informations à enregistrer.' }, { status: 400 });
  if (error) return NextResponse.json({ error: 'Impossible d’enregistrer le suivi de cette demande.' }, { status: 503 });
  if (data !== true) return NextResponse.json({ error: 'Demande introuvable.' }, { status: 404 });

  try { scheduleMetaDelivery(); } catch { /* The follow-up was already saved. */ }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const originResponse = acquisitionMutationOriginResponse(request);
  if (originResponse) return originResponse;
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: 'Demande introuvable.' }, { status: 404 });
  }

  try {
    const { supabase, response } = await requireAcquisitionAdmin();
    if (response) return response;
    if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });

    const { data, error } = await supabase
      .from('service_requests')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) return NextResponse.json({ error: 'Impossible de supprimer cette demande. Réessayez.' }, { status: 503 });
    if (!data) return NextResponse.json({ error: 'Demande introuvable.' }, { status: 404 });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'La connexion a été interrompue. Réessayez.' }, { status: 503 });
  }
}
