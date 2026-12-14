import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

let db;
const sales = "11111111-1111-4111-8111-111111111111";
const deliveryOwner = "22222222-2222-4222-8222-222222222222";
const engineer = "33333333-3333-4333-8333-333333333333";
const viewer = "44444444-4444-4444-8444-444444444444";
const stranger = "55555555-5555-4555-8555-555555555555";
const url = path => new URL("../" + path, import.meta.url);
const code = expected => error => error.code === expected;
function as(role, id, run) {
  return db.transaction(async tx => {
    await tx.exec(role === "anon" ? "set local role anon" : "set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);
    return run(tx);
  });
}
before(async () => {
  db = await PGlite.create();
  await db.exec(await readFile(url("lib/demo-bootstrap.sql"),"utf8"));
  const path = url("supabase/migrations/");
  for (const name of (await readdir(path)).sort()) await db.exec(await readFile(new URL(name,path),"utf8"));
  await db.exec(await readFile(url("lib/local-members.sql"),"utf8"));
  assert.equal((await db.query("select count(*)::int as count from companies")).rows[0].count,0);
  await db.transaction(tx => readFile(url("lib/demo-seed.sql"),"utf8").then(sql => tx.exec(sql)));
  for (const id of [viewer,stranger]) await db.query("insert into auth.users values($1)",[id]);
  await db.query("insert into studio_members(user_id,display_name,role) values($1,'QA Viewer','viewer')",[viewer]);
});
after(async () => { await db?.close(); });

test("anonymous and authenticated nonmembers cannot read CRM or write",async () => {
  await assert.rejects(as("anon","",tx => tx.query("select * from companies")),code("42501"));
  const result = await as("authenticated",stranger,tx => tx.query("select studio_snapshot() as data"));
  assert.equal(result.rows[0].data.companies.length,0);
  await assert.rejects(as("authenticated",stranger,tx => tx.query("insert into companies(name) values ('Unauthorised insert')")),code("42501"));
});
test("viewer cannot write, engineer can register work, and sales cannot edit access or audit",async () => {
  await assert.rejects(as("authenticated",viewer,tx => tx.query("insert into companies(name) values ('No')")),code("42501"));
  await assert.rejects(as("authenticated",sales,tx => tx.query("update studio_members set role='admin'")),code("42501"));
  await assert.rejects(as("authenticated",sales,tx => tx.query("delete from audit_events")),code("42501"));
  await as("authenticated",engineer,tx => tx.query("insert into projects(client_id,name) select id,'Engineering QA' from clients limit 1"));
  await assert.rejects(as("authenticated",engineer,tx => tx.query("insert into companies(name) values ('No')")),code("42501"));
});
test("CSV batch links a lead, rejects duplicate domains and merges only reviewed fields",async () => {
  const source = { name:"Migration QA",city:"Toronto",website:"https://migration-qa.example",source_url:"https://migration-qa.example/sources",verified_at:"2026-12-01",verification:"verified",notes:"Original note" };
  const other = {...source,name:"Other name",website:"http://www.migration-qa.example.:82/path"};
  const apply = rows => as("authenticated",sales,async tx => (await tx.query("select studio_import_batch($1::jsonb) as batch",[JSON.stringify(rows)])).rows[0].batch);
  const batch = await apply([{data:source},{data:other},{data:{name:""}}]);
  assert.equal(batch.imported,1);
  assert.deepEqual(batch.errors.map(item=>item.row),[2,3]);
  const company = (await db.query("select * from companies where name='Migration QA'")).rows[0];
  const lead = (await db.query("select * from deals where company_id=$1",[company.id])).rows[0];
  assert.ok(lead.lead_id);
  const merge = await apply([{data:{...other,source_url:"https://migration-qa.example/research",notes:"Do not overwrite",ai_findings:"Unverified finding"},merge:company.id}]);
  assert.equal(merge.merged,1);
  const saved = (await db.query("select * from companies where id=$1",[company.id])).rows[0];
  assert.equal(saved.notes,"Original note");
  assert.equal(saved.ai_findings,"Unverified finding");
  assert.equal(saved.verification,"verified");
  assert.equal(saved.source_urls.length,2);
  await assert.rejects(as("authenticated",sales,tx => tx.query("select studio_import_lead($1::jsonb)",[JSON.stringify(source)])),code("42501"));
});
test("won conversion rejects open deals, keeps history, and can retry safely",async () => {
  const deal = (await db.query("select id from deals where stage='qualified' limit 1")).rows[0].id;
  await assert.rejects(as("authenticated",sales,tx => tx.query("select studio_convert_deal($1)",[deal])),code("22023"));
  await assert.rejects(as("authenticated",sales,tx => tx.query("update deals set stage='lost' where id=$1",[deal])),code("23514"));
  await as("authenticated",sales,tx => tx.query("update deals set stage='won' where id=$1",[deal]));
  const convert = () => as("authenticated",sales,tx => tx.query("select studio_convert_deal($1) as id",[deal]));
  assert.equal((await convert()).rows[0].id,(await convert()).rows[0].id);
  const count = await db.query("select count(*)::int as count from audit_events where entity_id=$1 and new_stage='won'",[deal]);
  assert.equal(count.rows[0].count,1);
});
test("won handoff assigns delivery without replacing the sales owner and tracks approval, launch and renewal", async () => {
  const {rows:[company]} = await db.query("insert into companies(name) values('APDG QA - Delivery handoff') returning id");
  const {rows:[deal]} = await db.query(
    "insert into deals(company_id,title,owner_id,stage,next_action) values($1,'APDG QA - Website', $2,'discovered','Fictional test') returning id",
    [company.id,sales],
  );
  const start = (actor, dealId, projectId = null, owner = deliveryOwner) => as("authenticated",actor,async tx =>
    (await tx.query("select studio_start_handoff($1,$2,$3,$4,$5) as id", [
      dealId,projectId,"Build the fictional site; exclude online payments.",owner,"2020-06-12",
    ])).rows[0].id);

  await assert.rejects(start(sales,deal.id),code("22023"));
  await as("authenticated",sales,tx => tx.query("update deals set stage='won' where id=$1",[deal.id]));
  await assert.rejects(start(engineer,deal.id),code("42501"));
  await assert.rejects(start(sales,deal.id,null,viewer),code("22023"));
  assert.equal((await db.query("select count(*)::int as count from clients where company_id=$1",[company.id])).rows[0].count,0);

  const project = await start(sales,deal.id);
  assert.equal(await start(sales,deal.id),project);
  const read = (actor,id) => as("authenticated",actor,async tx =>
    (await tx.query("select * from deal_handoffs where deal_id=$1",[id])).rows[0]);
  const handoff = await read(deliveryOwner,deal.id);
  assert.equal(handoff.project_id,project);
  assert.equal(handoff.created_by,sales);
  assert.equal(await read(stranger,deal.id),undefined);
  const {rows:[assigned]} = await db.query(`
    select p.scope,p.owner_id,c.owner_id as account_owner,c.renewal_on,p.due_on::text
    from projects p join clients c on c.id=p.client_id where p.id=$1
  `,[project]);
  assert.deepEqual(assigned,{
    scope:"Build the fictional site; exclude online payments.", owner_id:deliveryOwner,
    account_owner:sales, renewal_on:null, due_on:"2020-06-12",
  });

  const update = (actor,id,revision,approval,reference,launch,optOut,renewal) => as("authenticated",actor,tx =>
    tx.query("select studio_update_handoff($1,$2,$3,$4,$5,$6,$7)",[id,revision,approval,reference,launch,optOut,renewal]));
  await assert.rejects(update(engineer,handoff.id,1,"2020-06-10","QA email",null,false,null),code("42501"));
  await assert.rejects(update(deliveryOwner,handoff.id,1,null,"","2020-06-12",false,null),code("23514"));
  await assert.rejects(update(deliveryOwner,handoff.id,1,"2020-06-10","",null,false,null),code("23514"));
  await update(deliveryOwner,handoff.id,1,"2020-06-10","QA signed proposal","2020-06-12",false,"2021-06-12");
  await assert.rejects(update(sales,handoff.id,1,null,"",null,true,null),code("40001"));
  const {rows:[record]} = await db.query(`
    select h.approved_on::text,h.approval_reference,h.launched_on::text,p.stage,c.renewal_on::text
    from deal_handoffs h join projects p on p.id=h.project_id join clients c on c.id=h.client_id where h.id=$1
  `,[handoff.id]);
  assert.deepEqual(record,{
    approved_on:"2020-06-10", approval_reference:"QA signed proposal",
    launched_on:"2020-06-12", stage:"launched", renewal_on:"2021-06-12",
  });

  const {rows:[repeat]} = await db.query(
    "insert into deals(company_id,title,owner_id,stage,next_action) values($1,'APDG QA - Repeat project', $2,'won','Fictional test') returning id",
    [company.id,sales],
  );
  await assert.rejects(start(sales,repeat.id,project),code("23505"));
  const {rows:[existing]} = await db.query(
    "insert into projects(client_id,name,owner_id,scope) values($1,'APDG QA - Existing delivery',$2,'Keep original scope') returning id",
    [handoff.client_id,deliveryOwner],
  );
  assert.equal(await start(sales,repeat.id,existing.id),existing.id);
  const repeatHandoff = await read(sales,repeat.id);
  await update(sales,repeatHandoff.id,1,null,"",null,true,null);
  const {rows:[counts]} = await db.query(`
    select count(*)::int as projects,c.renewal_on::text from projects p
    join clients c on c.id=p.client_id where c.id=$1 group by c.id
  `,[handoff.client_id]);
  assert.deepEqual(counts,{ projects:2, renewal_on:"2021-06-12" });
  assert.equal((await read(sales,repeat.id)).renewal_not_required,true);
});
test("prospect profiles are private and import batches are rate limited in SQL",async () => {
  await as("authenticated",sales,tx => tx.query("insert into saved_profiles(name,criteria) values ('Private test','{}')"));
  const result = await as("authenticated",engineer,tx => tx.query("select * from saved_profiles"));
  assert.equal(result.rows.length,0);
  await db.query("update studio_private.import_windows set window_started=now()-interval '2 minutes' where user_id=$1",[sales]);
  const claim = () => as("authenticated",sales,tx => tx.query("select studio_import_batch('[{\"skip\":true}]') as batch"));
  for (let index = 0; index < 3; index++) assert.equal((await claim()).rows[0].batch.limited,false);
  assert.equal((await claim()).rows[0].batch.limited,true);
});

test("monitor writes require the right role and deduplicate failures, recovery and replay",async () => {
  const site = (await db.query("select * from sites limit 1")).rows[0];
  const bind = tx => tx.query("select studio_bind_monitor($1,'12345','http',$2)",[site.id,site.url]);
  await assert.rejects(as("authenticated",sales,tx => tx.query("select studio_begin_monitor($1,true)",[site.id])),code("42501"));
  await assert.rejects(as("authenticated",engineer,bind),code("42501"));
  await assert.rejects(as("authenticated",engineer,tx=>tx.query("update sites set provider_monitor_id='12345' where id=$1",[site.id])),code("42501"));
  await as("authenticated",engineer,tx => tx.query("select studio_begin_monitor($1,true)",[site.id]));
  const service = run => db.transaction(async tx => { await tx.exec("set local role service_role"); return run(tx); });
  await service(bind);
  const observed = (stamp,status,incidents) => service(tx => tx.query("select studio_observe_monitor('12345',$1,$2,$1,180,true,14,$3::jsonb)",[stamp,status,JSON.stringify(incidents)]));
  const before = "2026-12-07T16:00:00Z", failure = "2026-12-07T16:03:00Z", recovery = "2026-12-07T16:06:00Z";
  await observed(before,"up",[]);
  const outage = {id:"8675",started:failure,recovered:null};
  await observed(failure,"down",[outage]);
  await observed(failure,"down",[outage]);
  const incident = (await db.query("select * from monitoring_incidents where provider_incident_id='8675'")).rows[0];
  assert.ok(incident);
  await assert.rejects(as("authenticated",sales,tx=>tx.query("select studio_update_incident($1,'acknowledge','','')",[incident.id])),code("42501"));
  const update = (op,resolution="") => as("authenticated",engineer,tx=>tx.query("select studio_update_incident($1,$2,'Investigating staging outage',$3)",[incident.id,op,resolution]));
  await update("acknowledge");
  await assert.rejects(update("resolve","Restored staging"), code("22023"));
  await observed(recovery,"up",[{...outage,recovered:recovery}]);
  await observed(failure,"down",[outage]);
  await update("resolve","Restored staging");
  const seen = (await db.query("select * from monitoring_incidents where provider_incident_id='8675'")).rows;
  assert.equal(seen.length,1);
  assert.equal(seen[0].status,"resolved");
  assert.ok(seen[0].recovered_at);
  assert.equal(seen[0].acknowledged_by,engineer);
});
test("UptimeRobot safely replaces a linked provider, rotates the sync batch and records genuine-source fields",async () => {
  const site = (await db.query("select * from sites order by id limit 1")).rows[0];
  const other = (await db.query("insert into sites(client_id,name,url) values($1,'Pilot fixture','https://pilot-test.example/check') returning *",[site.client_id])).rows[0];
  const bind = (tx,id,monitor) => tx.query("select studio_bind_robot($1,$2,'http',$3)",[id.id,monitor,id.url]);
  const service = run => db.transaction(async tx => { await tx.exec("set local role service_role"); return run(tx); });
  await assert.rejects(as("authenticated",sales,tx=>tx.query("select studio_begin_robot_link($1)",[site.id])),code("42501"));
  await assert.rejects(as("authenticated",engineer,tx=>bind(tx,site,"12345")),code("42501"));
  await assert.rejects(as("authenticated",engineer,tx=>tx.query("select * from studio_claim_robot_sync(6)")),code("42501"));
  await service(tx=>bind(tx,site,"12345"));
  await assert.rejects(service(tx=>bind(tx,other,"12345")),code("23505"));
  await service(tx=>bind(tx,other,"42"));
  const claim = () => service(async tx=>(await tx.query("select * from studio_claim_robot_sync(1)")).rows);
  const first = (await claim())[0];
  assert.ok(first);
  assert.deepEqual(await claim(),[]);
  await db.query("update studio_private.provider_sync_leases set attempted_at=now()-interval '60 seconds'");
  const second = (await claim())[0];
  assert.notEqual(first.site_id,second.site_id);
  const failure = "2026-12-08T16:00:00Z", recovery = "2026-12-08T16:05:00Z";
  const observe = (stamp,checked,state,recovered) => service(tx=>tx.query(
    "select studio_observe_provider_monitor('uptime_robot','12345',$1,$2,$3,300,false,null,$4::jsonb)",
    [stamp,state,checked,JSON.stringify([{id:"222",started:failure,recovered}])]));
  await observe(failure,failure,"down",null);
  await observe(recovery,recovery,"up",recovery);
  await observe("2026-12-08T16:06:00Z",null,"up",null);
  const state = (await db.query("select * from monitoring_checks where provider='uptime_robot' and external_id='12345'")).rows[0];
  assert.equal(state.last_checked_at.toISOString(),new Date(recovery).toISOString());
  const incident = (await db.query("select * from monitoring_incidents where check_id=$1",[state.id])).rows[0];
  assert.equal(incident.recovered_at.toISOString(),new Date(recovery).toISOString());
  assert.equal((await db.query("select enabled from monitoring_checks where provider='better_stack' and external_id='12345'")).rows[0].enabled,false);
  assert.ok((await db.query("select 1 from monitoring_incidents where provider_incident_id='8675'")).rows.length);
});


test("uploaded research stays separate from opportunities and protects existing companies",async () => {
  await db.query("update studio_private.import_windows set window_started=now()-interval '2 minutes' where user_id=$1",[sales]);
  const fileRow = {name:"Workbook QA",city:"Toronto",website:"",file_name:"sample.xlsx",sheet_name:"Prospects",source_row:2,
    researched_on:"2026-12-09",verification:"unverified",source:"Test sheet",research_findings:"A reported observation",
    original_fit:"Prime",ability_to_pay:3,website_pain_score:0,google_reviews:0,reported_stage:"Discovered"};
  const query = (tx,rows) => tx.query("select studio_import_prospects($1::jsonb) as batch",[JSON.stringify(rows)]);
  const apply = rows => as("authenticated",sales,async tx=>(await query(tx,rows)).rows[0].batch);
  await assert.rejects(as("anon","",tx=>query(tx,[{data:fileRow}])),code("42501"));
  await assert.rejects(as("authenticated",engineer,tx=>query(tx,[{data:fileRow}])),code("42501"));
  await assert.rejects(apply([{data:{name:"Legacy payload without source file"}}]),code("22023"));
  const entries = Array.from({length:111},(_,index)=>({data:{...fileRow,name:`Workbook QA ${index}`,source_row:index+2}}));
  const batch = await apply(entries);
  assert.equal(batch.imported,111);
  assert.deepEqual(batch.errors,[]);
  const saved = (await db.query("select * from companies where name='Workbook QA 0'")).rows[0];
  assert.equal(saved.website,"");
  assert.equal(saved.verification,"unverified");
  assert.equal(saved.verified_at,null);
  assert.equal(saved.prospect_research.original_fit,"Prime");
  assert.equal(saved.prospect_research.reported_date,"2026-12-09");
  assert.equal(saved.prospect_research.google_reviews,0);
  assert.equal(saved.prospect_research.website_pain_score,0);
  assert.equal(saved.prospect_research.ability_to_pay,3);
  assert.equal((await db.query("select id from deals where company_id=$1",[saved.id])).rows.length,0);
  await assert.rejects(apply([{data:{...fileRow,name:saved.name,research_findings:"Overwrite attempt"},merge:saved.id}]),code("22023"));
  const retry = await apply([{data:{...fileRow,name:saved.name}},{data:{...fileRow,name:"Invalid spreadsheet row",google_rating:55}}]);
  assert.equal(retry.imported,0);
  assert.equal(retry.merged,0);
  assert.deepEqual(retry.errors.map(item=>item.row),[1,2]);
  assert.equal((await db.query("select prospect_research->>'findings' as findings from companies where id=$1",[saved.id])).rows[0].findings,fileRow.research_findings);
  await assert.rejects(as("authenticated",sales,tx=>tx.query("update companies set prospect_research='{}' where id=$1",[saved.id])),code("42501"));
  await as("authenticated",sales,tx=>tx.query("update companies set prospect_priority='high' where id=$1",[saved.id]));
  const deal = await as("authenticated",sales,tx=>tx.query("select studio_create_lead($1,'Workbook QA opportunity',$2,'Call the business',null,0) as id",[saved.id,sales]));
  assert.ok(deal.rows[0].id);
  await db.query("update studio_private.import_windows set window_started=now()-interval '2 minutes' where user_id=$1",[sales]);
});

test("removing membership immediately blocks a signed-in caller",async () => {
  await db.query("update studio_members set active=false where user_id=$1",[viewer]);
  const result = await as("authenticated",viewer,tx => tx.query("select * from companies"));
  assert.equal(result.rows.length,0);
});

test("prospect calls and callbacks save together, retry safely, and replace only the previous call callback", async () => {
  const {rows:[company]} = await db.query("insert into companies(name) values('APDG QA - Call and callback') returning id");
  const {rows:[{due}]} = await db.query("select ((now() at time zone 'America/Toronto')::date + 1)::text as due");
  const request = "a1111111-1111-4111-8111-111111111111";
  const nextRequest = "a2222222-2222-4222-8222-222222222222";
  const logCall = (actor, token, date, next) => as("authenticated",actor,async tx =>
    (await tx.query("select studio_log_prospect_call($1,$2,'voicemail','QA only',$3,$4) as id",[company.id,token,date,next])).rows[0].id);
  await assert.rejects(logCall(engineer,request,due,"Return the call"),code("42501"));
  await assert.rejects(logCall(sales,request,null,"Date required"),code("22023"));
  assert.equal((await db.query("select count(*)::int as n from activities where company_id=$1",[company.id])).rows[0].n,0);

  const call = await logCall(sales,request,due,"Return the call");
  assert.equal(await logCall(sales,request,due,"Return the call"),call);
  await db.query("insert into tasks(company_id,title,due_on) values($1,'QA separate work',$2)",[company.id,due]);
  const {rows:[callback]} = await db.query(
    "select title, owner_id, due_on::text, completed from tasks where call_activity_id=$1",[call],
  );
  assert.deepEqual(callback,{title:"Return the call",owner_id:sales,due_on:due,completed:false});
  const secondCall = await logCall(sales,nextRequest,due,"");
  assert.notEqual(secondCall,call);
  assert.equal(await logCall(sales,request,due,"Return the call"),call);
  const {rows:tasks} = await db.query("select title,completed from tasks where company_id=$1 order by title",[company.id]);
  assert.deepEqual(tasks,[
    {title:"Call back",completed:false},{title:"QA separate work",completed:false},{title:"Return the call",completed:true},
  ]);
  const {rows:calls} = await db.query("select kind,body,created_by from activities where company_id=$1",[company.id]);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],{kind:"call",body:"Left voicemail\nQA only",created_by:sales});
});

test("prospect archiving is reversible and cannot clear a recorded opt-out or legacy block", async () => {
  const {rows:[company]} = await db.query("insert into companies(name) values('APDG QA - Outreach exclusions') returning id");
  const status = (actor, action) => as("authenticated",actor,tx =>
    tx.query("select studio_set_prospect_outreach($1,$2,'416-555-0101','QA opt-out')",[company.id,action]));
  const logCall = token => as("authenticated",sales,tx =>
    tx.query("select studio_log_prospect_call($1,$2,'no-answer','',null,null)",[company.id,token]));
  const first = "b1111111-1111-4111-8111-111111111111";
  const second = "b2222222-2222-4222-8222-222222222222";
  await assert.rejects(status(viewer,"archive"),code("42501"));
  await assert.rejects(status(sales,"clear-opt-out"),code("22023"));
  await status(sales,"archive");
  await assert.rejects(logCall(first),code("PT409"));
  await status(sales,"restore");
  await logCall(first);
  await db.query("insert into leads(company_id,contactability) values ($1,'do_not_contact')",[company.id]);
  await assert.rejects(logCall(second),code("PT409"));
  await status(sales,"archive");
  await status(sales,"do-not-contact");
  await status(sales,"do-not-contact");
  await status(sales,"restore");
  await db.query("update leads set contactability='reviewed' where company_id=$1",[company.id]);
  await assert.rejects(logCall(second),code("PT409"));
  const {rows:[companyStatus]} = await db.query("select prospect_archived_at,do_not_contact_at from companies where id=$1",[company.id]);
  assert.equal(companyStatus.prospect_archived_at,null);
  assert.ok(companyStatus.do_not_contact_at);
  const {rows:notes} = await db.query("select body from activities where company_id=$1 and kind='note'",[company.id]);
  assert.deepEqual(notes,[{body:"Do not contact recorded\nPhone: 416-555-0101\nQA opt-out"}]);
});
