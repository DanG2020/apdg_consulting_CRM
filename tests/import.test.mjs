import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../lib/import.ts",import.meta.url),"utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const evaluated = {exports:{}};
new Function("require","module","exports",compiled)(require,evaluated,evaluated.exports);
const {importPreview,matchImportColumns} = evaluated.exports;

test("the workbook and CSV headings map to the same research fields",()=>{
  const csv = matchImportColumns(["company_name","city_or_area","industry_group","industry_niche","research_findings",
    "website_pain_score","ability_to_pay_inferred_1_to_5","google_review_count_unverified","research_priority","fit_notes"]);
  const xlsx = matchImportColumns(["Business","Area","Niche group","Niche","Problems found","Web Pain Score",
    "Ability to pay (1-5, inference)","Google reviews","Fit","Fit note"]);
  for (const [index,key] of ["name","city","industry","category","research_findings","website_pain_score","ability_to_pay","google_reviews","original_fit","fit_notes"].entries()) {
    assert.equal(csv[key],String(index));
    assert.equal(xlsx[key],String(index));
  }
});

test("preview keeps missing and zero values, blocks malformed URLs and catches both duplicate identities",()=>{
  const rows = importPreview([
    {name:"Fixture one",city:"Toronto",website:"(none)",website_pain_score:"0",google_reviews:"0",google_rating:"",
      verification:"Needs independent verification",original_fit:"Prime"},
    {name:"Fixture two",city:"Toronto",website:"javascript:alert(1)"},
    {name:"  Fixture   One ",city:"Toronto",website:""},
    {name:"Fixture three",website:"https://www.EXAMPLE.net.:443/"},
  ],[{id:"db-fixture",name:"Different display name",city:"Mississauga",website:"https://example.net/"}]);
  assert.equal(rows[0].issue,"");
  assert.equal(rows[0].data.website,"");
  assert.equal(rows[0].data.website_pain_score,0);
  assert.equal(rows[0].data.google_reviews,0);
  assert.equal(rows[0].data.google_rating,null);
  assert.equal(rows[0].data.original_fit,"Prime");
  assert.equal(rows[0].data.verification,"unverified");
  assert.match(rows[1].issue,/complete http/);
  assert.match(rows[2].issue,/Duplicate row/);
  assert.equal(rows[3].matches[0].id,"db-fixture");
});
