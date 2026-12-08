import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = await readFile(new URL("../lib/better-stack.ts",import.meta.url),"utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const evaluated = {exports:{}};
new Function("require","module","exports",compiled)(require,evaluated,evaluated.exports);
const {approvedMonitorUrl,betterStack,canonicalObservation,verifyBetterStackWebhook} = evaluated.exports;

const url = "https://staging.acme-monitoring.net/health";
const stamp = "2026-12-08T19:00:00Z";
const fixture = (state="up") => ({id:"12",attributes:{url,status:state,last_checked_at:stamp,check_frequency:180,
  effective_check_frequency:180,verify_ssl:true,ssl_expiration:14,monitor_type:"status",pronounceable_name:"APDG Studio test"}});

test("Better Stack adapter uses the documented endpoints, publishes only authorized check configuration and reuses an existing monitor",async ()=>{
  const calls=[];
  const request=async (target,options)=>{
    calls.push({url:target.href,method:options.method,body:options.body,redirect:options.redirect,authorization:options.headers.Authorization});
    return Response.json({data:target.pathname.endsWith("/monitors") && !options.method ? calls.length === 1 ? [] : [fixture()] : fixture()});
  };
  const provider=betterStack("test-token","t5",request);
  const site = {id:"test",url,tls_check:true,expected_text:""};
  assert.equal((await provider.enroll(site)).id,"12");
  assert.equal((await provider.enroll(site)).id,"12");
  assert.equal(calls.filter(call=>call.method==="POST").length,1);
  assert.ok(calls.every(call=>call.url.startsWith("https://incidents.betterstack.com/") && call.redirect==="error" && call.authorization==="Bearer test-token"));
  const settings = JSON.parse(calls[1].body);
  assert.equal(settings.monitor_type,"status");
  assert.equal(settings.verify_ssl,true);
  assert.equal(settings.follow_redirects,false);
});

test("canonical projection keeps real timestamps, only links matching incidents and waits for confirmed recovery",()=>{
  const item={id:"81",attributes:{status:"Validating",started_at:stamp,resolved_at:null},relationships:{monitor:{data:{id:"12"}}}};
  const unknown={...item,relationships:{monitor:{data:{id:"99"}}}};
  const validating=canonicalObservation(fixture("validating"),[item,unknown],"12",url,stamp);
  assert.equal(validating.p_checked,stamp);
  assert.deepEqual(validating.p_incidents,[{id:"81",started:stamp,recovered:null}]);
  const recovered={...item,attributes:{...item.attributes,status:"Resolved",resolved_at:"2026-12-08T19:03:00Z"}};
  assert.equal(canonicalObservation(fixture(),[recovered],"12",url,stamp).p_incidents[0].recovered,recovered.attributes.resolved_at);
  assert.throws(()=>canonicalObservation(fixture(),[],"12","https://another-host.net/",stamp),/no longer matches/);
});
test("local and placeholder destinations are excluded before provider enrollment",()=>{
  for (const target of ["http://127.0.0.1","https://preview.example","http://dev.local","ftp://acme-monitoring.net","https://secret:password@acme-monitoring.net"]) assert.throws(()=>approvedMonitorUrl(target));
  assert.equal(approvedMonitorUrl(url),url);
});
test("incident webhook requires documented HTTP Basic credentials",()=>{
  const password = "development-fixture-" + "x".repeat(32);
  const basic = "Basic " + Buffer.from("apdg-studio:"+password).toString("base64");
  assert.equal(verifyBetterStackWebhook(basic,password),true);
  assert.equal(verifyBetterStackWebhook(null,password),false);
  assert.equal(verifyBetterStackWebhook(basic,password+"invalid"),false);
  assert.equal(verifyBetterStackWebhook(basic,"short"),false);
});
