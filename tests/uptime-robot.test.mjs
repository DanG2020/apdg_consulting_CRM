import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
async function load(name,imports={}) {
  const source = await readFile(new URL("../lib/"+name+".ts",import.meta.url),"utf8");
  const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const evaluated = {exports:{}};
  new Function("require","module","exports",compiled)(id=>imports[id] ?? require(id),evaluated,evaluated.exports);
  return evaluated.exports;
}
const {uptimeRobot,matchRobotMonitor,robotObservation} = await load("uptime-robot",{"./better-stack":await load("better-stack")});
const {siteHealth} = await load("monitoring");
const url = "https://pilot.apdg.example/health";
const observed = "2026-12-08T19:11:00Z";
const failure = "2026-12-08T19:02:00Z";
const recovery = "2026-12-08T19:05:00Z";
const monitor = {id:42,url,type:"HTTP",status:"UP",interval:300,checkSSLErrors:true};
const outage = {id:"42121",type:"Downtime",monitor:{id:42},startedAt:failure,resolvedAt:null};

test("UptimeRobot reads authenticated v3 status, provider samples and scoped incidents",async()=>{
  const calls = [];
  const api = uptimeRobot("test-token",async(target,init)=>{
    calls.push(target);
    assert.equal(target.origin,"https://api.uptimerobot.com");
    assert.equal(init.headers.Authorization,"Bearer test-token");
    assert.equal(init.redirect,"error");
    switch (target.pathname) {
      case "/v3/monitors/42": return Response.json(monitor);
      case "/v3/monitors": return Response.json({nextLink:null,data:[monitor]});
      case "/v3/incidents": return Response.json({nextLink:null,data:[
        {...outage,resolvedAt:recovery},
        {...outage,id:"4321",monitor:{id:99}},
        {...outage,id:"52324",type:"SlowResponse"},
      ]});
      default: return Response.json({time_series:[{timestamp:"2026-12-08T19:10:00Z",value:15}]});
    }
  });
  const linked = await api.monitor("42");
  assert.doesNotThrow(()=>matchRobotMonitor(linked,"42",{url,kind:"http",expected_text:""}));
  assert.throws(()=>matchRobotMonitor(linked,"42",{url:url+"/different",kind:"http",expected_text:""}),/does not match/);
  assert.throws(()=>matchRobotMonitor(linked,"42",{url,kind:"content",expected_text:"hello"}),/does not match/);
  const batch = await api.monitors();
  const {groups,truncated} = await api.incidents();
  const samples = await api.samples("42",observed);
  const output = robotObservation(batch.get("42"),samples,groups.get("42"),observed);
  assert.equal(truncated,false);
  assert.equal(output.p_state,"up");
  assert.equal(output.p_checked,"2026-12-08T19:10:00.000Z");
  assert.deepEqual(output.p_incidents,[{id:"42121",started:failure,recovered:recovery}]);
  assert.equal(calls.at(-1).searchParams.get("includeTimeSeries"),"true");
  assert.ok(calls.every(call=>!call.href.includes("test-token")));
});

test("UptimeRobot reports confirmed outage, pending evidence and stale sync separately",async()=>{
  const api = uptimeRobot("test-token",async(target)=>Response.json(target.pathname.endsWith("incidents")
    ? {nextLink:null,data:[outage]} : {...monitor,status:"DOWN"}));
  const linked = await api.monitor("42");
  const incidents = (await api.incidents()).groups.get("42");
  assert.equal(robotObservation(linked,[failure],[],observed).p_checked,"2026-12-08T19:02:00.000Z");
  assert.equal(robotObservation(linked,[],[],observed).p_checked,null);
  assert.equal(robotObservation(linked,[],incidents,observed).p_incidents[0].recovered,null);
  const check = {provider:"uptime_robot",provider_status:"down",observed_at:observed,last_checked_at:failure,interval_seconds:300};
  const now = Date.parse(observed);
  assert.equal(siteHealth(check,"",now,true).label,"Down");
  assert.equal(siteHealth(check,"",now+11*60*1000,true).label,"Stale");
  assert.equal(siteHealth({...check,provider_status:"up",last_checked_at:null},"",now,true).label,"Waiting for first check");
  const limited = uptimeRobot("test-token",async()=>new Response(null,{status:429}));
  await assert.rejects(limited.monitors(),{status:429});
});

test("incident backfill uses the opaque cursor and keeps the token on UptimeRobot",async()=>{
  const queries = [];
  const api = uptimeRobot("test-token",async(target)=>{
    assert.equal(target.origin,"https://api.uptimerobot.com");
    assert.equal(target.searchParams.get("type"),"Downtime");
    const cursor = target.searchParams.get("cursor");
    queries.push(cursor);
    return Response.json(cursor ? {nextLink:"?cursor=remaining",data:[outage]}
      : {nextLink:"https://untrusted.example/path?cursor=cursor_2",data:[]});
  });
  const {groups,truncated} = await api.incidents();
  assert.deepEqual(queries,[null,"cursor_2"]);
  assert.equal(groups.get("42")[0].id,outage.id);
  assert.equal(truncated,true);
});
