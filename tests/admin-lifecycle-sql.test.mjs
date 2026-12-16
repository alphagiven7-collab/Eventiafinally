import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let PGlite;
if (process.env.PGLITE_MODULE) ({ PGlite } = require(process.env.PGLITE_MODULE));
test(
  'retention and deletion keep anonymous counts, skip future/shared data and isolate privileges',
  { skip: !PGlite },
  async () => {
    const db = new PGlite();
    const admin = '10000000-0000-4000-8000-000000000001',
      client = '10000000-0000-4000-8000-000000000002';
    const id = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    try {
      await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO authenticated;CREATE TABLE users(id uuid PRIMARY KEY,role text,full_name text);CREATE FUNCTION is_super_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM users WHERE id=auth.uid() AND role='super_admin') $$;
 CREATE TABLE events(id uuid PRIMARY KEY,user_id uuid,event_date timestamptz,is_published boolean,is_blocked boolean DEFAULT false,cover_image text,updated_at timestamptz);
 CREATE TABLE event_settings(event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,payload jsonb,branding jsonb,ambiance jsonb,updated_at timestamptz);
 CREATE TABLE acquisition_leads(id uuid PRIMARY KEY);CREATE TABLE service_requests(id uuid PRIMARY KEY,lead_id uuid REFERENCES acquisition_leads(id));
 CREATE TABLE guest_plans(owner_id uuid PRIMARY KEY,request_id uuid REFERENCES service_requests(id) ON DELETE SET NULL,document jsonb);
 CREATE TABLE guest_plan_imports(owner_id uuid REFERENCES guest_plans(owner_id) ON DELETE CASCADE,event_id uuid REFERENCES events(id) ON DELETE CASCADE,ceremony text);
 INSERT INTO auth.users VALUES('${admin}'),('${client}');INSERT INTO users VALUES('${admin}','super_admin','Admin'),('${client}','organizer','Client');`);
      const sql = readFileSync(
        new URL('../supabase/migrations/031_admin_lifecycle.sql', import.meta.url),
        'utf8',
      );
      await db.exec(sql);
      await db.exec(sql);
      await db.query(
        `INSERT INTO events(id,user_id,event_date,is_published,cover_image,updated_at) VALUES($1,$2,now()-interval '10 days',true,'data:image/jpeg;base64,large',now()),($3,$2,now()+interval '1 day',true,'https://project.test/storage/v1/object/public/photos/shared.jpg',now()),($4,$2,now()-interval '1 day',true,'data:image/jpeg;base64,recent',now()),($5,$2,null,true,'unknown',now()),($6,$2,now()-interval '10 days',true,'multi',now())`,
        [id(1), client, id(2), id(3), id(4), id(5)],
      );
      await db.query(
        `INSERT INTO event_settings VALUES($1,$2,'{"heroImage":"data:image/jpeg;base64,large"}','{"musicUrl":"data:audio/mpeg;base64,large","volume":0.5}',now()),($3,'{}','{}','{}',now()),($4,$5,'{}','{}',now())`,
        [
          id(1),
          {
            bestPhotos: ['data:image/jpeg;base64,x'],
            cardPhotos: { one: 'data:image/jpeg;base64,y' },
            mainText: 'Keep text',
            heroImage: 'https://project.test/storage/v1/object/public/photos/shared.jpg',
          },
          id(2),
          id(5),
          {
            weddingSchedule: [
              { ceremony: 'civil', date: '2020-01-01' },
              { ceremony: 'religious', date: '2030-01-01' },
            ],
          },
        ],
      );
      await db.exec('SET ROLE authenticated');
      await assert.rejects(() => db.query('SELECT run_event_retention()'), /permission denied/);
      await db.exec('RESET ROLE');
      const r = (await db.query('SELECT run_event_retention() AS result')).rows[0].result;
      assert.equal(r.purged, 1);
      await db.exec(
        `CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text,name text,owner_id text);CREATE TABLE public.templates(config jsonb);`,
      );
      await db.query("INSERT INTO storage.objects VALUES('photos','shared.jpg',$1)", [client]);
      const queuedUrl = 'https://project.test/storage/v1/object/public/photos/shared.jpg';
      assert.equal(
        (
          await db.query('SELECT retention_owned_storage_object($1,$2,$3) ok', [
            queuedUrl,
            'photos',
            'shared.jpg',
          ])
        ).rows[0].ok,
        true,
      );
      await db.query('UPDATE storage.objects SET owner_id=$1', [admin]);
      assert.equal(
        (
          await db.query('SELECT retention_owned_storage_object($1,$2,$3) ok', [
            queuedUrl,
            'photos',
            'shared.jpg',
          ])
        ).rows[0].ok,
        false,
      );
      assert.equal(
        (
          await db.query(
            "SELECT retention_file_key('https://project.test/storage/v1/object/sign/photos/A%20B.jpg?token=x') k",
          )
        ).rows[0].k,
        '/photos/A B.jpg',
      );
      await db.query('INSERT INTO templates VALUES($1)', [
        { photo: 'https://project.test/storage/v1/object/public/photos/Template%20image.jpg' },
      ]);
      assert.equal(
        (await db.query('SELECT retention_media_referenced($1) shared', ['/photos/Template image.jpg']))
          .rows[0].shared,
        true,
      );
      assert.equal(r.ambiguous, 1);
      const s = (await db.query('SELECT * FROM event_settings WHERE event_id=$1', [id(1)])).rows[0];
      assert.equal(s.payload.mainText, 'Keep text');
      assert.equal(s.payload.bestPhotos[0], '');
      assert.equal(s.payload.cardPhotos.one, '');
      assert.equal(s.ambiance.musicUrl, '');
      assert.equal(
        (await db.query('SELECT retention_media_referenced($1) AS shared', ['/photos/shared.jpg'])).rows[0]
          .shared,
        true,
      );
      assert.equal(
        (await db.query('SELECT cover_image FROM events WHERE id=$1', [id(3)])).rows[0].cover_image,
        'data:image/jpeg;base64,recent',
      );
      assert.equal((await db.query('SELECT run_event_retention() AS result')).rows[0].result.purged, 0);
      await db.query(`INSERT INTO guest_plans VALUES($1,NULL,'{}')`, [client]);
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [client]);
      await assert.rejects(
        () => db.query("SELECT admin_delete_records('preparations',$1,true,true)", [[client]]),
        /forbidden/,
      );
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [admin]);
      const preview = (
        await db.query("SELECT admin_delete_records('preparations',$1,true,false) AS result", [[client]])
      ).rows[0].result;
      assert.equal(preview.events, 5);
      assert.equal((await db.query('SELECT count(*)::int n FROM events')).rows[0].n, 5);
      await db.query("SELECT admin_delete_records('preparations',$1,true,true)", [[client]]);
      assert.equal((await db.query('SELECT count(*)::int n FROM events')).rows[0].n, 0);
      assert.equal((await db.query('SELECT count(*)::int n FROM celebrated_events')).rows[0].n, 2);
      assert.equal((await db.query('SELECT count(*)::int n FROM auth.users')).rows[0].n, 1);
    } finally {
      await db.close();
    }
  },
);

test(
  'migration 031 applies twice to the current application schema without deleting data',
  { skip: !PGlite },
  async () => {
    const db = new PGlite();
    try {
      await db.exec(
        `CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;CREATE ROLE service_role NOLOGIN BYPASSRLS;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;`,
      );
      const read = (n) => readFileSync(new URL('../supabase/' + n, import.meta.url), 'utf8');
      await db.exec(read('schema.sql'));
      for (const n of [
        '006_hosted_invitation.sql',
        '007_hosted_guests.sql',
        '008_guestbook_and_table.sql',
        '009_checkin_and_rsvp.sql',
        '010_guest_packs.sql',
        '011_rsvp_returns_row.sql',
        '012_admin_read.sql',
        '013_admin_unlock.sql',
        '015_admin_event_powers.sql',
        '017_guest_drinks.sql',
        '018_admin_superuser.sql',
        '019_checkin_event_scope.sql',
        '020_guest_family_side.sql',
        '021_invitation_view_counts.sql',
        '022_eventia_acquisition.sql',
        '023_eventia_acquisition_updates.sql',
        '023_super_admin_event_access.sql',
        '024_admin_field_protection.sql',
        '025_request_deletion.sql',
        '026_invitation_rsvp_safety.sql',
        '028_tiered_invitation_pricing.sql',
        '029_guest_planning.sql',
        '030_guest_planning_tables_import.sql',
      ])
        await db.exec(read('migrations/' + n));
      const sql = read('migrations/031_admin_lifecycle.sql');
      await db.exec(sql);
      await db.exec(sql);
      await db.exec(read('migrations/032_owner_guest_sync.sql'));
      await db.exec(read('migrations/032_owner_guest_sync.sql'));
      await db.exec(
        "INSERT INTO auth.users(id) VALUES('10000000-0000-4000-8000-000000000001');INSERT INTO public.events(id,user_id,slug,title,event_date,is_published)VALUES('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','cleanup-test','Test',now()-interval '20 days',true);INSERT INTO event_settings(event_id,payload)VALUES('20000000-0000-4000-8000-000000000001','{\"heroImage\":\"data:image/jpeg;base64,example\"}');",
      );
      assert.equal((await db.query('SELECT count(*)::int n FROM events')).rows[0].n, 1);
      assert.equal((await db.query('SELECT run_event_retention() AS result')).rows[0].result.purged, 1);
      assert.equal((await db.query('SELECT count(*)::int n FROM events')).rows[0].n, 1);
    } finally {
      await db.close();
    }
  },
);
