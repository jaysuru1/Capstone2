import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs all migrations + demo seed in an embedded Postgres (PGlite) with a
// minimal Supabase auth stub, then checks RLS, role rules, integrity triggers,
// audit immutability, duplicate-event protection and analytics functions.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const db = new PGlite();
const run = (sql) => db.exec(sql);
let pass = 0, fail = 0;
async function expectOk(name, sql) {
  try { const r = await db.query(sql); pass++; console.log('PASS', name); return r.rows; }
  catch (e) { fail++; console.log('FAIL', name, '->', e.message); }
}
async function expectErr(name, sql, re) {
  try { await db.query(sql); fail++; console.log('FAIL (no error)', name); }
  catch (e) { if (!re || re.test(e.message)) { pass++; console.log('PASS', name, '(', e.message.slice(0, 80), ')'); } else { fail++; console.log('FAIL wrong error', name, e.message); } }
}

await run(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`);

for (const f of fs.readdirSync(path.join(root, 'supabase/migrations')).sort()) {
  try { await run(fs.readFileSync(path.join(root, 'supabase/migrations', f), 'utf8')); console.log('migrated', f); }
  catch (e) { console.log('MIGRATION FAILED', f, e.message); process.exit(1); }
}
const t0 = Date.now();
try { await run(fs.readFileSync(path.join(root, 'supabase/seed_demo.sql'), 'utf8')); console.log('seeded in', Date.now() - t0, 'ms'); }
catch (e) { console.log('SEED FAILED', e.message); process.exit(1); }

console.log(await db.query(`select (select count(*) from tourist_arrivals) a, (select count(*) from economic_records) e,
  (select count(*) from social_records) s, (select count(*) from environmental_records) v, (select count(*) from governance_indicators) g,
  (select count(*) from audit_logs) audit, (select count(*) from tourist_arrivals where verification_status='verified') av`).then(r => r.rows));

const SA = '11111111-1111-1111-1111-111111111111', EN = '22222222-2222-2222-2222-222222222222', VW = '33333333-3333-3333-3333-333333333333', AD = '44444444-4444-4444-4444-444444444444';
await run(`insert into auth.users (id, email, raw_user_meta_data) values
 ('${SA}','sa@x.ph','{"full_name":"Super"}'),('${EN}','en@x.ph','{}'),('${VW}','vw@x.ph','{}'),('${AD}','ad@x.ph','{}');
 update admin_profiles set role_code='admin', status='active' where id='${SA}';`);
const as = (uid) => `set role authenticated; select set_config('request.jwt.claim.sub','${uid}',false);`;
const reset = `reset role; select set_config('request.jwt.claim.sub','',false);`;

await run(as(SA));
await expectOk('administrator activates encoder', `update admin_profiles set role_code='encoder', status='active' where id='${EN}'`);
await expectOk('administrator activates viewer', `update admin_profiles set status='active' where id='${VW}'`);
await expectOk('administrator activates second administrator', `update admin_profiles set role_code='admin', status='active' where id='${AD}'`);
await expectErr('administrator cannot demote self', `update admin_profiles set role_code='viewer' where id='${SA}'`, /own role/);
await expectOk('log_event login', `select log_event('login','auth',null,'{}')`);
await expectErr('log_event rejects unknown action', `select log_event('drop_everything')`, /Unsupported/);
await run(reset);

await run(as(EN));
await expectErr('encoder cannot change roles', `update admin_profiles set role_code='admin' where id='${EN}'`, /Tourism Administrator/);
const dest = (await db.query(`select id from destinations where slug='bagasbas-beach'`)).rows[0].id;
await expectOk('encoder reads destinations', `select count(*) from destinations`);
const ins = await expectOk('encoder inserts arrival (forced pending)', `insert into tourist_arrivals (report_date, destination_id, local_count, foreign_count, verification_status) values ('2020-01-01','${dest}',10,2,'verified') returning id, verification_status, created_by`);
console.log('   ->', ins);
const rid = ins?.[0]?.id;
await expectErr('future date rejected', `insert into tourist_arrivals (report_date, destination_id, local_count) values (current_date + 5,'${dest}',1)`, /future/);
await expectErr('negative count rejected', `insert into tourist_arrivals (report_date, destination_id, local_count) values ('2020-01-02','${dest}',-1)`, /check/);
await expectErr('duplicate active record rejected', `insert into tourist_arrivals (report_date, destination_id, local_count) values ('2020-01-01','${dest}',5)`, /unique|duplicate/);
await expectErr('encoder cannot verify', `update tourist_arrivals set verification_status='verified' where id='${rid}'`, /Only administrators/);
await expectErr('encoder cannot delete', `delete from tourist_arrivals where id='${rid}'`, /permission/);
await expectErr('encoder cannot read audit (no rows)', `select 1/(count(*)::int) from audit_logs`, /division by zero/);
await expectErr('recycled > waste rejected', `insert into environmental_records (report_date, waste_kg, waste_recycled_kg) values ('2020-01-01', 10, 20)`, /check/);
await expectErr('rating without respondents rejected', `insert into social_records (report_date, satisfaction_rating) values ('2020-01-01', 4)`, /check/);
await run(reset);

await run(as(AD));
await expectErr('administrator cannot add records', `insert into tourist_arrivals (report_date, destination_id, local_count) values ('2020-04-01','${dest}',1)`, /row-level security/);
await expectErr('administrator cannot edit record content', `update tourist_arrivals set local_count = 99 where id='${rid}'`, /Only Data Encoders/);
await expectErr('administrator cannot archive records', `update tourist_arrivals set archived_at = now(), archive_reason='x' where id='${rid}'`, /Only Data Encoders/);
await expectErr('administrator cannot sneak an edit into a verification', `update tourist_arrivals set verification_status='verified', foreign_count = 50 where id='${rid}'`, /Only Data Encoders/);
await expectOk('administrator verifies', `update tourist_arrivals set verification_status='verified' where id='${rid}'`);
console.log('   ->', (await db.query(`select verification_status, verified_by from tourist_arrivals where id='${rid}'`)).rows);
await run(reset);
await run(as(EN));
await expectOk('encoder edits verified record', `update tourist_arrivals set local_count = 11 where id='${rid}'`);
console.log('   -> status after edit', (await db.query(`select verification_status from tourist_arrivals where id='${rid}'`)).rows);
await expectOk('encoder archives', `update tourist_arrivals set archived_at = now(), archive_reason='test' where id='${rid}'`);
await expectErr('archived record is read-only', `update tourist_arrivals set local_count = 12 where id='${rid}'`, /Archived/);
await expectOk('encoder restores', `update tourist_arrivals set archived_at = null where id='${rid}'`);
await run(reset);

await run(as(VW));
await expectOk('viewer reads arrivals', `select count(*) from tourist_arrivals`);
await expectErr('viewer cannot insert', `insert into tourist_arrivals (report_date, destination_id, local_count) values ('2020-02-01','${dest}',1)`, /row-level security/);
const series = await expectOk('viewer runs arrival series', `select * from fn_arrival_series((current_date - 365), current_date, 'month')`);
console.log('   -> buckets', series?.length, series?.[0]);
await expectOk('economic series', `select * from fn_economic_series((current_date - 365), current_date, 'quarter')`).then(r => console.log('   ->', r?.[0]));
await expectOk('social series', `select * from fn_social_series((current_date - 365), current_date, 'year')`).then(r => console.log('   ->', r?.[0]));
await expectOk('env series', `select * from fn_environment_series((current_date - 365), current_date, 'month')`).then(r => console.log('   ->', r?.[0]));
await expectOk('destination summary', `select destination_name, total_count, avg_daily, pressure_ratio from fn_destination_summary((current_date - 90), current_date)`).then(r => console.log('   ->', r));
await expectOk('governance summary', `select * from fn_governance_summary((current_date - 90), current_date)`).then(r => console.log('   ->', r?.length));
await expectOk('coverage', `select * from fn_arrival_coverage((current_date - 90), current_date)`).then(r => console.log('   ->', r));
await expectErr('bad grain', `select * from fn_arrival_series(current_date - 5, current_date, 'hour')`, /Invalid granularity/);
await run(reset);

await run(as(AD));
const audits = await expectOk('admin reads audit', `select action, entity, actor_label from audit_logs where actor_id is not null order by id`);
console.log('   ->', audits);
await expectErr('audit update blocked (rls/privilege)', `update audit_logs set action='x'`, /permission|immutable/);
await run(reset);
await expectErr('audit update blocked even for owner', `update audit_logs set action='x' where id = 1`, /immutable/);
await expectErr('audit delete blocked even for owner', `delete from audit_logs where id = 1`, /immutable/);
await run(`set role anon`);
await expectErr('anon cannot read', `select * from tourist_arrivals`, /permission/);
await run(reset);

// service role ingest simulation
await run(`set role service_role`);
const src = (await db.query(`select id from data_sources where code='booking'`)).rows[0].id;
await expectOk('service role logs processing', `insert into import_logs (data_source_id, event_id, event_type, status) values ('${src}','e1','tourist_arrivals','processing')`);
await expectErr('duplicate event blocked', `insert into import_logs (data_source_id, event_id, event_type, status) values ('${src}','e1','tourist_arrivals','processing')`, /unique|duplicate/);
await expectOk('service role inserts record pending', `insert into tourist_arrivals (report_date, destination_id, data_source_id, local_count, verification_status) values ('2020-03-01','${dest}','${src}', 50, 'verified') returning verification_status`).then(r => console.log('   ->', r));
await run(reset);

// account deletion (Tourism Administrator only, inactive accounts only)
await run(as(SA));
await expectErr('cannot delete an active account', `select delete_admin_account('${VW}')`, /Inactive first/);
await expectErr('cannot delete own account', `select delete_admin_account('${SA}')`, /own account/);
await expectOk('deactivate encoder', `update admin_profiles set status='inactive' where id='${EN}'`);
await expectOk('delete inactive encoder; records kept', `select delete_admin_account('${EN}')`);
await run(reset);
await expectOk('encoder records still exist', `select 1/(count(*)::int) from tourist_arrivals where id='${rid}' and created_by is null`);
await expectOk('deletion is in the audit log', `select 1/(count(*)::int) from audit_logs where action='admin_account_deleted'`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
