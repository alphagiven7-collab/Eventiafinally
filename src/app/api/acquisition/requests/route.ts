import { NextResponse } from 'next/server';
import { z } from 'zod';
import { guidanceLabels } from '@/lib/guest-planning/guidance';
import { ceremonyKinds } from '@/lib/guest-planning/model';
import { createClient } from '@/lib/supabase/server';
import { isSupabaseReady } from '@/config/supabase';
import { activeAcquisitionAnswers, acquisitionSubmissionSchema, quantityInputFromAnswers } from '@/lib/acquisition/schema';
import { calculateAcquisitionEstimate, ACQUISITION_PRICE_VERSION } from '@/lib/acquisition/pricing';
import { normalizeAcquisitionPhone } from '@/lib/acquisition/phone';
import { requireAcquisitionAdmin } from '@/lib/acquisition/server';
import {
  getMetaConsentId,
  getMetaServiceClient,
  metaSourceUrl,
  metaUserFromRequest,
  scheduleMetaDelivery,
} from '@/lib/meta/server';

const requestBodyLimit = 24 * 1024;
const searchSchema = z.object({
  status: z.enum(['new', 'contacted', 'discussion', 'accepted', 'lost']).optional(),
  assignees: z.enum(['1']).optional(),
  guidance: z.enum(Object.keys(guidanceLabels) as [keyof typeof guidanceLabels, ...(keyof typeof guidanceLabels)[]]).optional(),
  ceremony: z.enum(ceremonyKinds).optional(),
  overdue: z.enum(['1']).optional(),
  dates: z.enum(['unknown']).optional(),
  sending: z.enum(['soon']).optional(),
  sort: z.enum(['recent', 'ceremony']).default('recent'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsedQuery = searchSchema.safeParse({
    status: url.searchParams.get('status') || undefined,
    guidance: url.searchParams.get('guidance') || undefined,
    ceremony: url.searchParams.get('ceremony') || undefined,
    overdue: url.searchParams.get('overdue') || undefined,
    dates: url.searchParams.get('dates') || undefined,
    sending: url.searchParams.get('sending') || undefined,
    sort: url.searchParams.get('sort') || undefined,
    assignees: url.searchParams.get('assignees') || undefined,
    page: url.searchParams.get('page') || undefined,
    pageSize: url.searchParams.get('pageSize') || undefined,
  });
  if (!parsedQuery.success) {
    return NextResponse.json({ error: 'Filtres invalides.' }, { status: 400 });
  }

  const { supabase, response } = await requireAcquisitionAdmin();
  if (response) return response;
  if (!supabase) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });

  if (parsedQuery.data.assignees) {
    const { data, error } = await supabase
      .from('users')
      .select('id, full_name, email, role')
      .in('role', ['super_admin', 'staff'])
      .order('full_name', { ascending: true })
      .limit(100);
    if (error) return NextResponse.json({ error: 'Impossible de charger l’équipe.' }, { status: 503 });
    return NextResponse.json({ assignees: data || [] });
  }

  const { page, pageSize } = parsedQuery.data;
  const first = (page - 1) * pageSize;
  let query = supabase
    .from('acquisition_planning_overview')
    .select('id, mode, brief, price_version, unit_price_cents, quantity_min, quantity_max, estimate_min_cents, estimate_max_cents, provisional, commercial_status, production_status, payment_status, assigned_to, follow_up_at, submitted_at, full_name, phone, phone_e164, list_invitations, list_people, list_unassigned, list_missing_phones, list_ceremony_counts, list_schedule, effective_schedule, next_ceremony_date, guidance_category', { count: 'exact' });
  query = query.eq('preparation_only', false);
  if (parsedQuery.data.sort === 'ceremony') query = query.order('next_ceremony_date', { ascending: true, nullsFirst: false });
  query = query.order('submitted_at', { ascending: false }).order('id', { ascending: false }).range(first, first + pageSize - 1);
  if (parsedQuery.data.dates) query = query.eq('has_unknown_dates', true);
  if (parsedQuery.data.sending) query = query.in('brief->>invitationSendTiming', ['this_week', 'two_to_four_weeks']);
  if (parsedQuery.data.guidance) query = query.eq('guidance_category', parsedQuery.data.guidance);
  if (parsedQuery.data.ceremony) query = query.contains('effective_schedule', [{ ceremony: parsedQuery.data.ceremony }]);
  if (parsedQuery.data.overdue) query = query.lte('follow_up_at', new Date().toISOString()).not('commercial_status', 'in', '(accepted,lost)');
  if (parsedQuery.data.status) query = query.eq('commercial_status', parsedQuery.data.status);

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: 'Impossible de charger les demandes.' }, { status: 503 });
  return NextResponse.json({ requests: (data || []).map((row) => ({ ...row, lead: { full_name: row.full_name, phone: row.phone, phone_e164: row.phone_e164 } })), total: count || 0, page, pageSize });
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > requestBodyLimit) {
    return NextResponse.json({ error: 'La demande dépasse la taille autorisée.' }, { status: 413 });
  }
  if (!isSupabaseReady()) {
    return NextResponse.json({ error: 'La réception des demandes est momentanément indisponible.' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Le formulaire transmis est illisible.' }, { status: 400 });
  }

  const parsed = acquisitionSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({
      error: 'Vérifiez les coordonnées et les informations du projet.',
      fields: parsed.error.issues.map((issue) => issue.path.join('.')),
    }, { status: 400 });
  }

  if (parsed.data.website) {
    return NextResponse.json({ error: 'La demande n’a pas pu être vérifiée.' }, { status: 400 });
  }

  const phoneE164 = normalizeAcquisitionPhone(parsed.data.contact.phone);
  if (!phoneE164) {
    return NextResponse.json({ error: 'Saisissez un numéro international valide, par exemple +243 845 370 370.' }, { status: 400 });
  }

  const answers = activeAcquisitionAnswers(parsed.data.answers, parsed.data.mode);
  if (!answers.skippedSteps?.includes('quantity')) {
    if (answers.quantityMode === 'exact' && answers.quantity === undefined) {
      return NextResponse.json({ error: 'Le nombre d’invitations est incomplet.' }, { status: 400 });
    }
    if (answers.quantityMode === 'range' && (answers.quantityMin === undefined || answers.quantityMax === undefined)) {
      return NextResponse.json({ error: 'La fourchette d’invitations est incomplète.' }, { status: 400 });
    }
    if (
      answers.quantityMode === 'people'
      && (answers.people === undefined || (!answers.couplesUnknown && answers.couples === undefined))
    ) {
      return NextResponse.json({ error: 'Le nombre de personnes ou de couples est incomplet.' }, { status: 400 });
    }
  }
  const quantity = quantityInputFromAnswers(answers);
  const estimate = calculateAcquisitionEstimate(quantity);
  if (!estimate) {
    return NextResponse.json({ error: 'Vérifiez le nombre d’invitations, de personnes ou de couples.' }, { status: 400 });
  }

  const brief = answers;
  const byteLength = new TextEncoder().encode(JSON.stringify(brief)).byteLength;
  if (byteLength > 16 * 1024) {
    return NextResponse.json({ error: 'Le texte du projet dépasse la taille autorisée.' }, { status: 413 });
  }

  try {
    const { supabase } = await createClient();
    const submission = {
      p_idempotency_key: parsed.data.idempotencyKey,
      p_full_name: parsed.data.contact.name,
      p_phone: parsed.data.contact.phone,
      p_phone_e164: phoneE164,
      p_consent: parsed.data.contact.consent,
      p_mode: parsed.data.mode,
      p_brief: brief,
      p_quantity_min: estimate.quantityMin,
      p_quantity_max: estimate.quantityMax,
      p_provisional: estimate.provisional,
      p_utm: parsed.data.utm,
      p_website: parsed.data.website || '',
    };
    const metaClient = getMetaServiceClient();
    let submitResult;
    if (metaClient) {
      try {
        const consentId = getMetaConsentId(request);
        const withMeta = await metaClient.rpc('submit_acquisition_request_with_meta', {
          ...submission,
          p_consent_id: consentId ?? null,
          p_meta: consentId ? {
            sourceUrl: metaSourceUrl(request, '/demande'),
            user: metaUserFromRequest(request, parsed.data.contact.phone),
          } : {},
        });
        if (withMeta.error) {
          console.error('Meta acquisition submission failed; saving the request without Meta attribution.', withMeta.error);
          submitResult = await supabase.rpc('submit_acquisition_request', submission);
        } else {
          submitResult = withMeta;
        }
      } catch (error) {
        console.error('Meta acquisition submission failed; saving the request without Meta attribution.', error);
        submitResult = await supabase.rpc('submit_acquisition_request', submission);
      }
    } else {
      submitResult = await supabase.rpc('submit_acquisition_request', submission);
    }
    const { data, error } = submitResult;

    if (error) {
      if (error.message.includes('rate_limited')) {
        return NextResponse.json({ error: 'Plusieurs demandes ont été reçues depuis ce numéro récemment. Réessayez un peu plus tard.' }, { status: 429 });
      }
      return NextResponse.json({ error: 'Votre demande n’a pas pu être enregistrée. Vos réponses sont conservées ; réessayez.' }, { status: 503 });
    }

    const submitted = Array.isArray(data) ? data[0] : data;
    if (!submitted?.request_id || !submitted?.request_reference) {
      return NextResponse.json({ error: 'La confirmation de réception est indisponible. Réessayez sans fermer cette page.' }, { status: 503 });
    }
    if (typeof submitted.meta_event_id === 'string') scheduleMetaDelivery([submitted.meta_event_id]);

    return NextResponse.json({
      requestId: submitted.request_id,
      reference: submitted.request_reference,
      priceVersion: ACQUISITION_PRICE_VERSION,
      metaEventId: submitted.meta_event_id ?? null,
    }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'La connexion à la base a échoué. Vos réponses sont conservées ; réessayez.' }, { status: 503 });
  }
}
