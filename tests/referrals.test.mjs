import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";

const root = process.cwd();
const { PGlite } = createRequire(join(root, "package.json"))("@electric-sql/pglite");
const sales = "11111111-1111-4111-8111-111111111111";
const admin = "22222222-2222-4222-8222-222222222222";
const engineer = "33333333-3333-4333-8333-333333333333";
const stranger = "55555555-5555-4555-8555-555555555555";
const errorCode = code => error => error.code === code;
let db;

before(async () => {
  db = await PGlite.create();
  await db.exec(await readFile(join(root, "lib/demo-bootstrap.sql"), "utf8"));
  const directory = join(root, "supabase/migrations");
  for (const name of (await readdir(directory)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(join(directory, name), "utf8"));
  }
  await db.exec(await readFile(join(root, "lib/local-members.sql"), "utf8"));
  await db.query("insert into auth.users values($1)", [stranger]);
});
after(async () => { await db?.close(); });

function as(role, id, run) {
  return db.transaction(async tx => {
    const localRoles = { anon: "set local role anon", authenticated: "set local role authenticated", service: "set local role service_role" };
    await tx.exec(localRoles[role]);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id ?? ""]);
    return run(tx);
  });
}

function command(actor, operation, values) {
  return as("authenticated", actor, tx => tx.query("select studio_referral_command($1,$2::jsonb)", [operation, JSON.stringify(values)]));
}

async function partner(name, details = {}) {
  const email = name.toLowerCase().replaceAll(" ", "-") + "@example.test";
  await command(sales, "partner-create", { name, email, ...details });
  return (await db.query("select id,code from referral_partners where name=$1", [name])).rows[0];
}

function lookupCode(code) {
  return as("service", null, async tx => (await tx.query("select studio_referral_code_active($1) as active", [code])).rows[0].active);
}

function inquiry(fields = {}) {
  return {
    reference: randomUUID(),
    name: "Fictional Prospect",
    email: randomUUID() + "@example.test",
    description: "QA inquiry for an example project.",
    business: "Test Cottage",
    industry: "restaurant",
    referralSeenAt: new Date().toISOString(),
    ...fields,
  };
}

async function receive(input) {
  await as("service", null, tx => tx.query("select studio_receive_inquiry($1::jsonb)", [JSON.stringify(input)]));
  return (await db.query("select * from referral_inquiries where id=$1", [input.reference])).rows[0];
}

async function company(name) {
  return (await as("authenticated", sales, tx => tx.query("insert into companies(name) values($1) returning id", [name]))).rows[0].id;
}

test("Sales Inbox qualifies project inquiries once, with their contact, original message and owned follow-up", async () => {
  const affiliate = await partner("Inbox QA Partner");
  const input = inquiry({
    business:"Inbox QA Electric", referralCode:affiliate.code,
    service:"websites-ecommerce", budget:"$2,000 to $5,000", website:"https://inbox-qa.example.test",
  });
  await receive(input);
  const application = await receive(inquiry({ intent:"partner" }));
  const archived = await receive(inquiry());
  await as("authenticated", sales, tx => tx.query("select studio_set_inquiry_archive($1,true)", [archived.id]));
  const inbox = actor => as("authenticated", actor, async tx =>
    (await tx.query("select studio_sales_inbox() as inbox")).rows[0].inbox);
  const before = await inbox(sales);
  const received = before.pending.find(row => row.id === input.reference);
  assert.equal(received.partner_name, "Inbox QA Partner");
  assert.equal(received.source_route, "/demos/restaurant");
  assert.equal(received.service, input.service);
  assert.equal(received.budget, input.budget);
  assert.ok(!before.pending.some(row => [application.id, archived.id].includes(row.id)));
  assert.equal((await inbox(engineer)).pending_count, 0);

  const triage = (actor, reference, owner = sales) => as("authenticated", actor, async tx =>
    (await tx.query("select studio_triage_inquiry($1,null,$2,$3,$4,$5) as company", [
      reference,input.business,owner,"2026-12-14","Reply and arrange discovery",
    ])).rows[0].company);
  await assert.rejects(triage(engineer, input.reference), errorCode("42501"));
  await assert.rejects(triage(sales, input.reference, engineer), errorCode("22023"));
  await assert.rejects(triage(sales, archived.id), errorCode("22023"));
  await assert.rejects(triage(sales, application.id), errorCode("22023"));
  const [first, replay] = await Promise.all([triage(sales,input.reference),triage(sales,input.reference)]);
  assert.equal(first, replay);
  const after = await inbox(sales);
  assert.equal(after.pending_count, before.pending_count - 1);
  const assigned = after.recent.find(row => row.id === input.reference);
  assert.equal(assigned.partner_id, affiliate.id);
  assert.equal(assigned.referral_id, null);
  const {rows:[record]} = await db.query(`
    select c.name,
      (select count(*)::int from contacts where company_id = c.id and email = $2) as contacts,
      (select array_agg(body) from activities where company_id = c.id) as notes,
      (select array_agg(owner_id) from tasks where company_id = c.id) as owners,
      (select count(*)::int from deals where company_id = c.id) as deals
    from companies c where c.id = $1
  `, [first,input.email]);
  assert.deepEqual(record, {
    name:input.business, contacts:1, notes:[`Website inquiry\n\n${input.description}`], owners:[sales], deals:0,
  });

  const returning = await receive(inquiry({ email:input.email, business:input.business, description:"Returning customer requesting a new project." }));
  await command(sales, "inquiry-link", { id:returning.id, company_id:first });
  const match = await triage(sales,returning.id);
  assert.equal(match, first);
  assert.equal((await db.query("select count(*)::int as count from contacts where company_id = $1", [first])).rows[0].count, 1);
});

test("Repeat opportunities preserve a win and complete-and-schedule keeps one replacement task", async () => {
  const existing = await company("Repeat Opportunity QA");
  const add = (actor, title, request) => as("authenticated", actor, async tx =>
    (await tx.query("select studio_add_opportunity($1,$2,$3,$4,$5,$6,$7) as id", [
      existing,title,sales,"Call to review quote","2026-12-14",420000,request,
    ])).rows[0].id);
  const original = await add(sales,"Original project",randomUUID());
  const client = await as("authenticated", sales, async tx => {
    await tx.query("update deals set stage = 'won' where id = $1", [original]);
    return (await tx.query("select studio_convert_deal($1) as id", [original])).rows[0].id;
  });
  const request = randomUUID();
  await assert.rejects(add(engineer,"New project",request), errorCode("42501"));
  const repeat = await add(sales,"New project",request);
  assert.equal(await add(sales,"New project",request), repeat);
  const {rows:deals} = await db.query("select id,lead_id,client_id,stage from deals where company_id = $1", [existing]);
  assert.equal(deals.length, 2);
  assert.equal(deals.find(row => row.id === original).client_id, client);
  assert.equal(deals.find(row => row.id === original).stage, "won");
  assert.ok(deals.find(row => row.id === original).lead_id);
  assert.equal(deals.find(row => row.id === repeat).lead_id, null);

  const task = await as("authenticated", sales, async tx => (await tx.query(`
    insert into tasks(company_id,deal_id,title,due_on,owner_id) values($1,$2,'Call to review quote','2026-12-14',$3) returning id
  `, [existing,repeat,sales])).rows[0].id);
  const finish = (actor, title, date, owner) => as("authenticated", actor, tx =>
    tx.query("select studio_finish_follow_up($1,$2,$3,$4)", [task,title,date,owner]));
  await assert.rejects(finish(stranger,"Send revised quote","2026-12-15",sales), errorCode("42501"));
  await assert.rejects(finish(sales,"Send revised quote",null,sales), errorCode("22023"));
  assert.equal((await db.query("select completed from tasks where id=$1", [task])).rows[0].completed, false);
  await finish(sales,"Send revised quote","2026-12-15",sales);
  await finish(sales,"Send revised quote","2026-12-15",sales);
  const {rows:tasks} = await db.query("select title,completed from tasks where deal_id=$1 order by created_at", [repeat]);
  assert.deepEqual(tasks, [{ title:"Call to review quote", completed:true }, { title:"Send revised quote", completed:false }]);
  assert.equal((await db.query("select next_action from deals where id=$1", [repeat])).rows[0].next_action, "Send revised quote");
});

test("Pricing provenance is saved independently of the referral and cannot override demo or partner routes", async () => {
  const affiliate = await partner("Pricing Source QA Partner");
  const input = inquiry({ industry:undefined, sourceRoute:"/pricing", referralCode:affiliate.code });
  const priced = await receive(input);
  assert.equal(priced.source_route, "/pricing");
  assert.equal(priced.partner_id, affiliate.id);
  assert.equal((await receive({ ...input, sourceRoute:"/contact" })).source_route, "/pricing");
  assert.equal((await receive(inquiry({ sourceRoute:"/pricing" }))).source_route, "/demos/restaurant");
  assert.equal((await receive(inquiry({ industry:undefined, intent:"partner", sourceRoute:"/pricing" }))).source_route, "/partners");
  assert.equal((await receive(inquiry({ industry:undefined, sourceRoute:"/unexpected" }))).source_route, "/contact");
});

async function deal(companyId) {
  return (await as("authenticated", sales, tx => tx.query(
    "select studio_create_lead($1,'Fictional software project',null,'Discovery call',null,1250000) as id", [companyId],
  ))).rows[0].id;
}

async function referralSnapshot(actor = sales) {
  const { rows } = await as("authenticated", actor, tx => tx.query("select studio_referrals() as snapshot"));
  return rows[0].snapshot;
}

async function referral(companyId, actor = sales) {
  return (await referralSnapshot(actor)).referrals.find(row => row.company_id === companyId);
}

test("referral reads and financial writes are separated by role", async () => {
  const { id, code } = await partner("Permission Partner");
  assert.match(code, /^[a-z0-9-]{3,40}$/);
  assert.equal(await lookupCode(code), true);
  await assert.rejects(as("anon", null, tx => tx.query("select * from referral_partners")), errorCode("42501"));
  await assert.rejects(as("anon", null, tx => tx.query("select studio_referral_code_active($1)", [code])), errorCode("42501"));
  await assert.rejects(as("authenticated", sales, tx => tx.query("select studio_receive_inquiry('{}'::jsonb)")), errorCode("42501"));
  assert.equal((await as("authenticated", engineer, tx => tx.query("select * from referral_partners"))).rows.length, 0);
  for (const user of [engineer, stranger]) {
    await assert.rejects(as("authenticated", user, tx => tx.query("select studio_referrals()")), errorCode("42501"));
    await assert.rejects(command(user, "partner-status", { id, status: "paused" }), errorCode("42501"));
  }
  await assert.rejects(as("authenticated", sales, tx => tx.query("update referral_partners set status='inactive'")), errorCode("42501"));
  await command(sales, "partner-status", { id, status: "paused" });
  assert.equal(await lookupCode(code), false);
  assert.equal((await receive(inquiry({ referralCode: code }))).attribution, "unconfirmed");
  await command(sales, "partner-status", { id, status: "active" });
  assert.equal(await lookupCode(code), true);
  assert.equal(await lookupCode("invented-code"), false);
});

test("sales can archive and restore unmatched inquiries without changing referrals or commissions", async () => {
  const { id: partnerId, code } = await partner("Archive QA Partner");
  const direct = await receive(inquiry({ industry: undefined }));
  const tracked = await receive(inquiry({ industry: "retail", referralCode: code }));
  const companyId = await company("Archive QA Company");
  const setArchived = (actor, id, archived) => as("authenticated", actor, tx =>
    tx.query("select studio_set_inquiry_archive($1,$2)", [id, archived]));
  const before = await referralSnapshot();
  assert.ok(before.inquiries.some(row => row.id === direct.id));
  assert.ok(before.inquiries.some(row => row.id === tracked.id));
  await assert.rejects(setArchived(engineer, direct.id, true), errorCode("42501"));
  await assert.rejects(setArchived(stranger, direct.id, true), errorCode("42501"));
  await assert.rejects(as("anon", null, tx => tx.query("select studio_set_inquiry_archive($1,true)", [direct.id])), errorCode("42501"));

  await setArchived(sales, direct.id, true);
  await setArchived(admin, tracked.id, true);
  const archived = await referralSnapshot();
  assert.equal(archived.inquiries.length, before.inquiries.length - 2);
  assert.ok(!archived.inquiries.some(row => [direct.id, tracked.id].includes(row.id)));
  assert.ok(archived.archived_inquiries.find(row => row.id === direct.id)?.archived_at);
  const saved = archived.archived_inquiries.find(row => row.id === tracked.id);
  assert.ok(saved.archived_at);
  assert.equal(saved.industry, "retail");
  assert.equal(saved.partner_id, partnerId);
  assert.equal(saved.attribution, "validated");
  assert.equal(saved.company_id, null);
  assert.equal(saved.referral_id, null);
  await setArchived(sales, tracked.id, true);
  assert.equal((await referralSnapshot()).archived_inquiries.find(row => row.id === tracked.id).archived_at, saved.archived_at);

  await assert.rejects(command(sales, "inquiry-link", { id: direct.id, company_id: companyId }), errorCode("23514"));
  await assert.rejects(command(sales, "register", { inquiry_id: tracked.id, company_id: companyId, partner_id: partnerId }), errorCode("23514"));
  const stillArchived = await referralSnapshot();
  assert.deepEqual(stillArchived.referrals, before.referrals);
  assert.deepEqual(stillArchived.events, before.events);

  await setArchived(sales, direct.id, false);
  await setArchived(sales, tracked.id, false);
  const restored = await referralSnapshot();
  assert.deepEqual(restored.inquiries, before.inquiries);
  assert.deepEqual(restored.archived_inquiries, before.archived_inquiries);
  await command(sales, "inquiry-link", { id: direct.id, company_id: companyId });
  await assert.rejects(setArchived(admin, direct.id, true), errorCode("22023"));
});

test("email alerts use the saved inquiry, release a failed attempt, and acknowledge only one send", async () => {
  const { rows: [security] } = await db.query("select relrowsecurity from pg_class where oid=to_regclass('studio_private.inquiry_email_alerts')");
  assert.equal(security.relrowsecurity, true);
  await assert.rejects(as("anon", null, tx => tx.query("select * from studio_private.inquiry_email_alerts")), errorCode("42501"));
  await assert.rejects(as("authenticated", sales, tx => tx.query("select * from studio_private.inquiry_email_alerts")), errorCode("42501"));
  await assert.rejects(as("service", null, tx => tx.query("select * from studio_private.inquiry_email_alerts")), errorCode("42501"));
  const { id: partnerId, code } = await partner("Email QA Partner");
  const entry = inquiry({ industry: "clinic", referralCode: code, budget: "$5,000–$10,000" });
  const reference = entry.reference;
  const enqueue = fields => as("service", null, tx =>
    tx.query("select studio_receive_inquiry_with_alert($1::jsonb)", [JSON.stringify(fields)]));
  const operate = async (action, fields = {}, actor = "service") => {
    const { rows } = await as(actor, actor === "service" ? null : sales, tx => tx.query(
      "select studio_inquiry_alert($1::jsonb) as result", [JSON.stringify({ action, reference, ...fields })],
    ));
    return rows[0].result;
  };
  await assert.rejects(operate("claim", {}, "authenticated"), errorCode("42501"));
  assert.equal((await operate("claim")).state, "unavailable");
  await enqueue(entry);
  await enqueue({ ...entry, description: "Do not overwrite the previously saved message." });
  const pending = await operate("claim");
  assert.equal(pending.state, "claimed");
  assert.equal(pending.inquiry.description, entry.description);
  assert.equal(pending.inquiry.industry, "clinic");
  assert.equal(pending.inquiry.partner, "Email QA Partner");
  assert.equal(pending.inquiry.attribution, "validated");
  assert.ok(pending.inquiry.receivedAt);
  assert.equal((await operate("claim")).state, "busy");
  assert.equal((await operate("release", { lease: randomUUID() })).state, "stale");
  assert.equal((await operate("release", { lease: pending.lease })).state, "released");
  const retry = await operate("claim");
  assert.equal(retry.state, "claimed");
  assert.deepEqual(retry.inquiry, pending.inquiry);
  assert.notEqual(retry.lease, pending.lease);
  assert.equal((await operate("sent", { lease: retry.lease, providerId: "message-1" })).state, "sent");
  assert.equal((await operate("claim")).state, "sent");
  assert.equal((await db.query("select partner_id from referral_inquiries where id=$1", [reference])).rows[0].partner_id, partnerId);

  const expired = inquiry();
  await enqueue(expired);
  await db.query("update studio_private.inquiry_email_alerts set first_attempt_at=now()-interval '24 hours' where inquiry_id=$1", [expired.reference]);
  assert.equal((await operate("claim", { reference: expired.reference })).state, "expired");
  const partnerInterest = inquiry({ industry: undefined, intent: "partner" });
  await enqueue(partnerInterest);
  assert.equal((await operate("claim", { reference: partnerInterest.reference })).state, "unavailable");
  assert.ok((await db.query("select id from referral_inquiries where id=$1", [partnerInterest.reference])).rows.length);
});

test("trusted intake retains the demo and rejects duplicate, expired, and self-attribution", async () => {
  const { id, code } = await partner("Intake Partner", { phone: "416-555-0148" });
  const actual = inquiry({ referralCode: code, sourceRoute: "/not-trusted" });
  const valid = await receive(actual);
  assert.equal(valid.attribution, "validated");
  assert.equal(valid.partner_id, id);
  assert.equal(valid.source_route, "/demos/restaurant");
  const clinic = await receive(inquiry({ referralCode: code, industry: "clinic" }));
  assert.equal(clinic.industry, "clinic");
  assert.equal(clinic.source_route, "/demos/clinic");
  assert.equal(clinic.attribution, "validated");
  assert.equal(clinic.partner_id, id);
  await assert.rejects(receive(inquiry({ industry: "unsupported" })), errorCode("22023"));
  assert.deepEqual(await receive({ ...actual, description: "Replay cannot replace the original." }), valid);
  const repeated = await receive({ ...actual, reference: randomUUID() });
  assert.equal(repeated.attribution, "duplicate");
  assert.equal(repeated.partner_id, null);
  const invalid = await receive(inquiry({ referralCode: "wrong", industry: "retail" }));
  assert.equal(invalid.source_route, "/demos/retail");
  assert.equal(invalid.attribution, "unconfirmed");
  assert.equal(invalid.partner_id, null);
  const expired = await receive(inquiry({ referralCode: code, referralSeenAt: new Date(Date.now() - 31 * 86_400_000).toISOString() }));
  assert.equal(expired.attribution, "expired");
  assert.equal(expired.partner_id, null);
  const future = await receive(inquiry({ referralCode: code, referralSeenAt: new Date(Date.now() + 180_000).toISOString() }));
  assert.equal(future.attribution, "expired");
  assert.equal((await receive(inquiry({ referralCode: code, email: "INTAKE-PARTNER@EXAMPLE.TEST" }))).attribution, "conflict");
  assert.equal((await receive(inquiry({ referralCode: code, phone: "(416) 555 0148" }))).attribution, "conflict");
  const ordinary = await receive(inquiry({ industry: undefined, intent: "partner" }));
  assert.equal(ordinary.attribution, "direct");
  assert.equal(ordinary.source_route, "/partners");
  const intendedCompany = await company("QA Direct Company");
  const differentCompany = await company("QA Direct Wrong Company");
  await assert.rejects(command(engineer, "inquiry-link", { id: ordinary.id, company_id: intendedCompany }), errorCode("42501"));
  await command(sales, "inquiry-link", { id: ordinary.id, company_id: intendedCompany });
  await assert.rejects(command(sales, "inquiry-link", { id: ordinary.id, company_id: differentCompany }), errorCode("22023"));
  const matched = (await db.query("select company_id,referral_id from referral_inquiries where id=$1", [ordinary.id])).rows[0];
  assert.deepEqual(matched, { company_id: intendedCompany, referral_id: null });
  assert.equal((await db.query("select count(*)::int as count from referral_inquiries where id=$1", [actual.reference])).rows[0].count, 1);
});

test("staff link introductions to the matching prospect and cannot grant eligibility to existing or duplicate clients", async () => {
  const { id, code } = await partner("Workflow Partner", { company: "QA Related Company" });
  const otherPartner = await partner("Other Workflow Partner");
  const input = inquiry({ referralCode: code });
  await receive(input);
  const introduced = await company("QA Introduced Company");
  const different = await company("QA Unrelated Company");
  const wrongDeal = await deal(different);
  await assert.rejects(command(sales, "register", { partner_id: otherPartner.id, company_id: introduced, inquiry_id: input.reference }), errorCode("22023"));
  await assert.rejects(command(sales, "register", { partner_id: id, company_id: introduced, deal_id: wrongDeal, inquiry_id: input.reference }), errorCode("22023"));
  await command(sales, "register", { partner_id: id, company_id: introduced, inquiry_id: input.reference });
  const registered = await referral(introduced);
  assert.equal(registered.source, "website");
  assert.equal(registered.attribution, "validated");
  assert.equal((await db.query("select referral_id from referral_inquiries where id=$1", [input.reference])).rows[0].referral_id, registered.id);
  await assert.rejects(command(sales, "register", { partner_id: otherPartner.id, company_id: introduced }), errorCode("23505"));
  await assert.rejects(command(sales, "link", { id: registered.id, deal_id: wrongDeal }), errorCode("22023"));
  const rightDeal = await deal(introduced);
  await command(sales, "link", { id: registered.id, deal_id: rightDeal });
  const linked = await referral(introduced);
  assert.equal(linked.deal_id, rightDeal);
  assert.ok(linked.lead_id);

  await command(sales, "register", { partner_id: id, company_id: different });
  const existingPipeline = await referral(different);
  assert.equal(existingPipeline.attribution, "existing");
  await assert.rejects(command(sales, "eligible", { id: existingPipeline.id, note: "QA attempt" }), errorCode("22023"));
  const priorClient = await company("QA Prior Client");
  await db.query("insert into clients(company_id,created_at) values($1, now()-interval '1 day')", [priorClient]);
  await command(sales, "register", { partner_id: id, company_id: priorClient });
  const existingClient = await referral(priorClient);
  assert.equal(existingClient.attribution, "existing");
  await assert.rejects(command(sales, "eligible", { id: existingClient.id, note: "QA attempt" }), errorCode("22023"));
  await command(sales, "reject", { id: existingClient.id, note: "Existing client predates introduction" });
  assert.equal((await referral(priorClient)).status, "rejected");
  assert.ok((await db.query("select 1 from referral_events where referral_id=$1 and kind='rejected'", [existingClient.id])).rows.length);
  const related = await company("QA Related Company");
  await command(sales, "register", { partner_id: id, company_id: related });
  const conflict = await referral(related);
  assert.equal(conflict.attribution, "conflict");
  await assert.rejects(command(sales, "eligible", { id: conflict.id, note: "QA attempt" }), errorCode("22023"));
});

test("collected cents, approval resets, payout credits and audit events follow the referral lifecycle", async () => {
  const { id: partnerId } = await partner("Settlement Partner");
  const companyId = await company("QA Paid Company");
  await command(sales, "register", { partner_id: partnerId, company_id: companyId });
  const { id } = await referral(companyId);
  const dealId = await deal(companyId);
  await command(sales, "link", { id, deal_id: dealId });
  assert.equal((await referral(companyId)).proposed_cents, 0);
  await command(sales, "eligible", { id, note: "Qualified new prospect" });
  const receipt = (amount, reference) => command(sales, "receipt", { id, amount_cents: amount, reference, note: "Cleared initial project revenue" });
  const refund = (amount, reference) => command(sales, "refund", { id, amount_cents: amount, reference, note: "Initial project adjustment" });
  const approve = actor => command(actor, "approve", { id, note: "Records checked" });
  const paymentDate = new Date().toISOString().slice(0, 10);
  const paid = (actor, reference = "payout-1") => command(actor, "paid", { id, paid_on: paymentDate, reference, note: "Manual payment reference QA" });
  await assert.rejects(receipt(25000, "payment-1"), errorCode("22023"));
  await as("authenticated", sales, tx => tx.query("update deals set stage='won' where id=$1", [dealId]));
  await assert.rejects(approve(admin), errorCode("22023"));
  await assert.rejects(paid(admin), errorCode("22023"));
  await receipt(25000, "Payment-1");
  assert.equal((await referral(companyId)).proposed_cents, 2500);
  await assert.rejects(receipt(25000, "payment-1"), errorCode("23505"));
  await receipt(30000, "payment-2");
  assert.deepEqual(
    [(await referral(companyId)).eligible_cents, (await referral(companyId)).proposed_cents],
    [55000, 5500],
  );
  await assert.rejects(approve(sales), errorCode("42501"));
  await assert.rejects(paid(admin), errorCode("22023"));
  await approve(admin);
  assert.equal((await referral(companyId)).approved_cents, 5500);
  await assert.rejects(refund(55001, "too-much"), errorCode("22023"));
  await refund(5000, "refund-1");
  const stale = await referral(companyId);
  assert.equal(stale.status, "eligible");
  assert.equal(stale.approved_cents, 0);
  assert.equal(stale.proposed_cents, 5000);
  await assert.rejects(paid(admin), errorCode("22023"));
  await approve(admin);
  await assert.rejects(paid(sales), errorCode("42501"));
  await assert.rejects(paid(admin, " "), errorCode("23514"));
  assert.equal((await referral(companyId)).status, "approved");
  await paid(admin);
  const completed = await referral(companyId);
  assert.equal(completed.status, "paid");
  assert.equal(completed.paid_cents, 5000);
  await assert.rejects(paid(admin), errorCode("22023"));
  await refund(10000, "refund-2");
  const reversed = await referral(companyId);
  assert.equal(reversed.status, "reversed");
  assert.equal(reversed.paid_cents, 5000);
  assert.equal(reversed.proposed_cents, 4000);
  assert.equal(String(reversed.paid_on).slice(0, 10), paymentDate);
  await receipt(15000, "payment-3");
  const supplemental = await referral(companyId);
  assert.equal(supplemental.status, "eligible");
  assert.equal(supplemental.paid_cents, 5000);
  assert.equal(supplemental.proposed_cents, 5500);
  await approve(admin);
  assert.equal((await referral(companyId)).approved_cents, 500);
  await assert.rejects(paid(admin, "PAYOUT-1"), errorCode("23505"));
  assert.equal((await referral(companyId)).status, "approved");
  await paid(admin, "payout-2");
  assert.equal((await referral(companyId)).paid_cents, 5500);
  const { rows } = await db.query("select kind,amount_cents,actor_id,reference from referral_events where referral_id=$1", [id]);
  assert.deepEqual(rows.filter(event => event.kind === "paid").map(event => event.reference).sort(), ["payout-1", "payout-2"]);
  assert.equal(rows.filter(event => event.kind === "paid").length, 2);
  assert.ok(rows.some(event => event.kind === "approved" && event.actor_id === admin && event.amount_cents === 500));
  assert.ok(rows.some(event => event.kind === "paid" && event.actor_id === admin && event.amount_cents === 5000));
  assert.ok(rows.some(event => event.kind === "paid" && event.actor_id === admin && event.amount_cents === 500));
  assert.ok(rows.some(event => event.kind === "refund" && event.actor_id === sales && event.amount_cents === -10000));
});
