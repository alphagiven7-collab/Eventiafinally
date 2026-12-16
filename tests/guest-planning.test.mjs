import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) =>
  module._compile(
    ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    filename,
  );
const {
  guestPlanSchema,
  guestKind,
  weddingDisplayNames,
  summarizeGuestPlan,
  assignCeremonies,
  updateSchedule,
  guestPlanCsv,
  weddingScheduleSchema,
  planningEstimateContext,
  readPlanningEstimateContext,
} = require('../src/lib/guest-planning/model.ts');
const { guidanceCategory } = require('../src/lib/guest-planning/guidance.ts');
const { activeAcquisitionAnswers, answersForLocalDraft } = require('../src/lib/acquisition/schema.ts');
const { acquisitionDraft, restoreAcquisitionDraft } = require('../src/lib/acquisition/draft.ts');
const base = {
  schedule: [
    { ceremony: 'civil', date: '2027-03-12' },
    { ceremony: 'religious', date: null },
  ],
  guests: [
    {
      id: '10000000-0000-4000-8000-000000000001',
      name: 'Famille exemple',
      people: 4,
      group: 'Famille',
      phone: '',
      ceremonies: ['civil', 'religious'],
    },
    {
      id: '10000000-0000-4000-8000-000000000002',
      name: 'Couple exemple',
      people: 2,
      group: 'Amis',
      phone: '+243990000001',
      ceremonies: ['religious'],
    },
  ],
};

test('counts unique people and household invitations separately from ceremony attendance', () => {
  const summary = summarizeGuestPlan(guestPlanSchema.parse(base));
  assert.equal(summary.people, 6);
  assert.equal(summary.invitations, 2);
  assert.equal(summary.missingPhones, 1);
  assert.deepEqual(
    summary.ceremonies.map(({ people, invitations }) => [people, invitations]),
    [
      [4, 1],
      [6, 2],
    ],
  );
});
test('bulk assignment replaces participation without duplicating households', () => {
  const plan = assignCeremonies(
    base,
    base.guests.map((g) => g.id),
    ['civil'],
  );
  assert.equal(plan.guests.length, 2);
  assert.equal(summarizeGuestPlan(plan).people, 6);
  assert.deepEqual(
    plan.guests.map((g) => g.ceremonies),
    [['civil'], ['civil']],
  );
});
test('removing a ceremony preserves guests and removes only its assignments', () => {
  const plan = updateSchedule(base, [{ ceremony: 'civil', date: null }]);
  assert.deepEqual(
    plan.guests.map((g) => g.ceremonies),
    [['civil'], []],
  );
  assert.equal(summarizeGuestPlan(plan).unassigned, 1);
});
test('rejects impossible dates, repeated ceremonies, duplicate households and invalid assignments', () => {
  assert.equal(weddingScheduleSchema.safeParse([{ ceremony: 'civil', date: '2027-02-30' }]).success, false);
  assert.equal(weddingScheduleSchema.safeParse([base.schedule[0], base.schedule[0]]).success, false);
  assert.equal(
    guestPlanSchema.safeParse({ ...base, guests: [base.guests[0], base.guests[0]] }).success,
    false,
  );
  assert.equal(
    guestPlanSchema.safeParse({ ...base, guests: [{ ...base.guests[0], ceremonies: ['customary'] }] })
      .success,
    false,
  );
  assert.equal(guestPlanSchema.safeParse({ ...base, send: true }).success, false);
});
test('guidance follows sending intent, not a distant wedding date', () => {
  assert.equal(
    guidanceCategory({
      invitationSendTiming: 'this_week',
      guestListPreparation: 'not_started',
      weddingSchedule: [{ ceremony: 'civil', date: '2030-01-01' }],
    }),
    'accompany',
  );
  assert.equal(
    guidanceCategory({ invitationSendTiming: 'later', guestListPreparation: 'not_started' }),
    'start_list',
  );
  assert.equal(
    guidanceCategory({ invitationSendTiming: 'later', guestListPreparation: 'few_names' }),
    'organize_list',
  );
  assert.equal(
    guidanceCategory({ invitationSendTiming: 'this_week', guestListPreparation: 'complete_with_phones' }),
    'prepare',
  );
  assert.equal(guidanceCategory({}), 'clarify');
  assert.equal(guidanceCategory({ planningGoal: 'create', invitationSendTiming: 'later' }), 'prepare');
  assert.equal(
    guidanceCategory(
      { invitationSendTiming: 'this_week', guestListPreparation: 'complete_with_phones' },
      { invitations: 2, people: 6, unassigned: 1, missingPhones: 0, schedule: [] },
    ),
    'accompany',
  );
});
test('server brief keeps post-estimate ceremonies; browser recovery excludes free text and venue details', () => {
  const answers = {
    eventType: 'wedding',
    weddingSchedule: base.schedule,
    planningGoal: 'create',
    displayNames: 'Private names',
    invitationText: 'Private text',
    venues: [{ ceremony: 'civil', address: 'Private address' }],
  };
  assert.deepEqual(activeAcquisitionAnswers(answers, 'quick').weddingSchedule, base.schedule);
  assert.equal(activeAcquisitionAnswers(answers, 'quick').displayNames, undefined);
  assert.equal(activeAcquisitionAnswers(answers, 'full').venues[0].address, 'Private address');
  const draft = answersForLocalDraft(answers);
  assert.equal(draft.displayNames, undefined);
  assert.equal(draft.venues, undefined);
  assert.equal(draft.invitationText, undefined);
  for (const stage of ['ceremonies', 'recommendation', 'production']) {
    const recovered = restoreAcquisitionDraft(
      JSON.stringify(acquisitionDraft({ reference: 'EVT-1234ABCD', stage, questionIndex: 2, answers })),
      3,
    );
    assert.equal(recovered.stage, stage);
  }
});
test('CSV exports quote cells, neutralize spreadsheet formulas and keep ceremony allocation', () => {
  const csv = guestPlanCsv({ ...base, guests: [{ ...base.guests[0], name: '=HYPERLINK("example")' }] });
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=HYPERLINK(""example"")"'));
  assert.ok(csv.includes('"Oui"'));
});

let PGlite;
try {
  ({ PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite'));
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}
test(
  'private planning SQL enforces ownership, claim, concurrency, summaries and no sending permissions',
  { skip: PGlite ? false : 'PGlite required' },
  async () => {
    const db = new PGlite();
    const owner = '20000000-0000-4000-8000-000000000001',
      other = '20000000-0000-4000-8000-000000000002',
      admin = '20000000-0000-4000-8000-000000000003';
    const key = '30000000-0000-4000-8000-000000000001';
    const runAs = async (id, operation, role = 'authenticated') => {
      await db.exec(`SET ROLE ${role}`);
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [id || '']);
      try {
        return await operation();
      } finally {
        await db.exec('RESET ROLE');
      }
    };
    const save = (document, version, requestKey = null) =>
      db.query('SELECT * FROM public.save_guest_plan($1::jsonb,$2,$3::uuid)', [
        JSON.stringify(document),
        version,
        requestKey,
      ]);
    try {
      await db.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon,authenticated;
      CREATE TABLE public.users(id uuid PRIMARY KEY, role text);
      CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='super_admin') $$;`);
      await db.query('INSERT INTO auth.users VALUES ($1),($2),($3)', [owner, other, admin]);
      await db.query("INSERT INTO public.users VALUES ($1,'organizer'),($2,'organizer'),($3,'super_admin')", [
        owner,
        other,
        admin,
      ]);
      for (const name of [
        '022_eventia_acquisition.sql',
        '023_eventia_acquisition_updates.sql',
        '028_tiered_invitation_pricing.sql',
        '029_guest_planning.sql',
      ])
        await db.exec(readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'));
      // Migration is safe to re-run.
      await db.exec(
        readFileSync(new URL('../supabase/migrations/029_guest_planning.sql', import.meta.url), 'utf8'),
      );
      const submission = await runAs(
        null,
        () =>
          db.query(
            "SELECT * FROM public.submit_acquisition_request($1,'Prospect test','+243990000009','+243990000009',true,'quick',$2::jsonb,NULL,NULL,true,'{}','')",
            [key, JSON.stringify({ invitationSendTiming: 'this_week' })],
          ),
        'anon',
      );
      const requestId = submission.rows[0].request_id;
      await assert.rejects(runAs(null, () => save(base, 0), 'anon'));
      await assert.rejects(
        runAs(owner, () =>
          db.query('INSERT INTO public.guest_plans(owner_id, document) VALUES ($1,$2::jsonb)', [
            other,
            JSON.stringify(base),
          ]),
        ),
      );
      const saved = await runAs(owner, () => save(base, 0, key));
      assert.equal(saved.rows[0].request_id, requestId);
      assert.equal(saved.rows[0].owner_id, owner);
      const kinds = await db.query('SELECT public.valid_guest_plan($1::jsonb) AS valid', [
        JSON.stringify({ ...base, guests: [{ ...base.guests[0], kind: 'family' }] }),
      ]);
      assert.equal(kinds.rows[0].valid, true);
      assert.equal(
        (
          await db.query('SELECT public.valid_guest_plan($1::jsonb) AS valid', [
            JSON.stringify({ ...base, guests: [{ ...base.guests[0], kind: 'invalid' }] }),
          ])
        ).rows[0].valid,
        false,
      );
      assert.equal((await runAs(other, () => db.query('SELECT * FROM public.guest_plans'))).rows.length, 0);
      assert.equal(
        (await runAs(other, () => db.query('SELECT * FROM public.acquisition_planning_overview'))).rows
          .length,
        0,
      );
      await assert.rejects(
        runAs(other, () => save(base, 0, key)),
        /request_not_claimable/,
      );
      await assert.rejects(
        runAs(owner, () => save(base, 0)),
        /plan_conflict/,
      );
      await assert.rejects(
        runAs(owner, () => db.query('UPDATE public.guest_plans SET owner_id=$1', [other])),
      );
      assert.equal(
        (await runAs(owner, () => save(assignCeremonies(base, [base.guests[0].id], []), 1))).rows[0].version,
        2,
      );
      const rows = (await runAs(admin, () => db.query('SELECT * FROM public.acquisition_planning_overview')))
        .rows;
      assert.equal(rows[0].list_people, 6);
      assert.equal(rows[0].list_invitations, 2);
      assert.equal(rows[0].list_unassigned, 1);
      assert.equal(rows[0].guidance_category, 'accompany');
      assert.equal(rows[0].list_ceremony_counts.find((x) => x.ceremony === 'religious').people, 2);
      const malformed = [
        { ...base, guests: [{ ...base.guests[0], ceremonies: ['customary'] }] },
        { ...base, schedule: [{ ceremony: 'civil', date: '2027-02-30' }] },
        { ...base, guests: [base.guests[0], base.guests[0]] },
        { ...base, send: true },
      ];
      for (const document of malformed)
        await assert.rejects(
          runAs(owner, () => save(document, 2)),
          /invalid_plan/,
        );
      assert.equal(
        (await db.query("SELECT has_table_privilege('authenticated','guest_plans','UPDATE') AS allowed"))
          .rows[0].allowed,
        false,
      );
      // Classification is consistent between the client and server-side filtering for every combination.
      for (const timing of [
        null,
        'this_week',
        'two_to_four_weeks',
        'one_to_three_months',
        'later',
        'undecided',
      ])
        for (const readiness of [null, 'not_started', 'few_names', 'complete_with_phones'])
          for (const list of [
            null,
            { invitations: 0, people: 0, unassigned: 0, missingPhones: 0, schedule: [] },
            { invitations: 2, people: 6, unassigned: 0, missingPhones: 0, schedule: [] },
            { invitations: 2, people: 6, unassigned: 1, missingPhones: 0, schedule: [] },
          ]) {
            const brief = { invitationSendTiming: timing, guestListPreparation: readiness };
            const result = await db.query(
              'SELECT public.guest_planning_category($1::jsonb,$2,$3,$4) AS category',
              [
                JSON.stringify(brief),
                list?.invitations ?? null,
                list?.unassigned ?? null,
                list?.missingPhones ?? null,
              ],
            );
            assert.equal(result.rows[0].category, guidanceCategory(brief, list));
          }
    } finally {
      await db.close();
    }
  },
);

test('list-to-estimate context reuses only counts and ceremony dates and expires', () => {
  const context = planningEstimateContext(base, 1000);
  assert.equal(context.invitations, 2);
  assert.equal(JSON.stringify(context).includes('Famille exemple'), false);
  assert.equal(readPlanningEstimateContext(JSON.stringify(context), 2000).invitations, 2);
  assert.equal(readPlanningEstimateContext(JSON.stringify(context), 3601000), null);
});

test('guest kinds preserve family grouping without changing unique counts or legacy records', () => {
  assert.equal(guestKind(base.guests[0]), 'family');
  assert.equal(guestKind(base.guests[1]), 'couple');
  const plan = guestPlanSchema.parse({ ...base, guests: base.guests.map((g) => ({ ...g, kind: 'family' })) });
  assert.equal(guestKind(plan.guests[1]), 'family');
  assert.equal(summarizeGuestPlan(plan).people, 6);
  assert.equal(
    guestPlanSchema.safeParse({ ...base, guests: [{ ...base.guests[0], kind: 'invalid' }] }).success,
    false,
  );
});
test('separate first names derive the display order server-side and stay out of browser recovery', () => {
  assert.equal(weddingDisplayNames(' Aline ', ' Patrick '), 'Aline & Patrick');
  assert.equal(weddingDisplayNames('Aline', 'Patrick', 'groom_first'), 'Patrick & Aline');
  const answers = {
    eventType: 'wedding',
    brideFirstName: 'Aline',
    groomFirstName: 'Patrick',
    namesOrder: 'groom_first',
    displayNames: 'stale',
  };
  assert.equal(activeAcquisitionAnswers(answers, 'full').displayNames, 'Patrick & Aline');
  assert.equal(activeAcquisitionAnswers(answers, 'quick').brideFirstName, undefined);
  assert.equal(answersForLocalDraft(answers).brideFirstName, undefined);
  assert.equal(answersForLocalDraft(answers).groomFirstName, undefined);
});
