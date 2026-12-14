import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../lib/model.ts",import.meta.url),"utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const model = {exports:{}};
new Function("exports",compiled)(model.exports);
const {nextReadyProspect,readyToCallQueue} = model.exports;
const company = (id, fields = {}) => ({
  id, name:"APDG QA - " + id, verification:"verified", prospect_research:{public_phone:"416-555-0100"}, ...fields,
});
const snapshot = (companies, fields = {}) => ({
  companies, clients:[], leads:[], contacts:[], activities:[], deals:[], tasks:[], ...fields,
});

test("Ready to Call requires verification and a business phone and excludes both opt-out paths and archives", () => {
  const data = snapshot([
    company("Public"),
    company("Contact",{prospect_research:undefined}),
    company("Missing",{prospect_research:undefined}),
    company("Invalid",{prospect_research:{public_phone:"416-555-0101 or 416-555-0102"}}),
    company("Unverified",{verification:"unverified"}),
    company("Partial",{verification:"partial"}),
    company("Archived",{prospect_archived_at:"2026-12-14"}),
    company("Opt-out",{do_not_contact_at:"2026-12-14"}),
    company("Legacy opt-out"),
    company("Excluded",{prospect_research:{public_phone:"416-555-0101",original_fit:"Exclude"}}),
  ], {
    contacts:[{company_id:"Contact",name:"QA reception",phone:"+1 (416) 555-0102 ext. 6"}],
    leads:[{company_id:"Legacy opt-out",contactability:"do_not_contact"}],
  });
  const result = readyToCallQueue(data);
  assert.deepEqual(result.map(row => [row.company.id,row.phone.href]),[
    ["Contact","tel:+14165550102;ext=6"],["Public","tel:+14165550100"],
  ]);
});

test("Ready to Call leaves callbacks and existing clients in their own workflows", () => {
  const ids = ["Already called","Project call","Open callback","Completed task","Open deal callback","Client","Won"];
  const result = readyToCallQueue(snapshot(ids.map(id => company(id)),{
    activities:[{company_id:"Already called",kind:"call"},{company_id:"Project call",kind:"call",project_id:"project"}],
    tasks:[{company_id:"Open callback",completed:false},{company_id:"Completed task",completed:true}],
    deals:[{company_id:"Open deal callback",stage:"discovery",follow_up_on:"2026-12-14"},{company_id:"Won",stage:"won"}],
    clients:[{company_id:"Client"}],
  }));
  assert.deepEqual(result.map(row => row.company.id),["Completed task","Project call"]);
});

test("Ready to Call puts high and Prime prospects first and advances without losing skipped prospects", () => {
  const queue = readyToCallQueue(snapshot([
    company("A ordinary"),
    company("Z priority",{prospect_priority:"high"}),
    company("B Prime",{prospect_research:{public_phone:"416 555 0109",original_fit:"Prime"}}),
  ]));
  assert.deepEqual(queue.map(row => row.company.id),["Z priority","B Prime","A ordinary"]);
  assert.equal(nextReadyProspect(queue,0),"B Prime");
  assert.equal(nextReadyProspect(queue,2),"Z priority");
  assert.equal(nextReadyProspect(queue.slice(0,1),0),undefined);
});
