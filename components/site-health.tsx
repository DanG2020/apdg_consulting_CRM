import Link from "next/link";
import { configureMonitor, linkUptimeRobot, updateIncident } from "../app/monitoring-actions";
import { type HealthData, type MonitoringProvider, providerNames, siteHealth } from "../lib/monitoring";
import { canWrite, dateLabel, type Member, type Site, type Snapshot } from "../lib/model";
import { SiteForm } from "./forms";
import { Badge, Disclosure, Empty, External, Field, PageTitle, Panel, TextLink } from "./ui";

const canMonitor = (member:Member) => member.role === "admin" || member.role === "engineer";
const dateTime = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
const moment = (stamp:string|null) => stamp ? dateTime.format(new Date(stamp)) : "No confirmed check";
const enrollment = (health:HealthData, siteId:string, provider:MonitoringProvider) =>
  health.checks.find(check => check.site_id === siteId && check.provider === provider && check.enabled);
const coverage = (data:Snapshot,site:Site) => data.plans.find(plan => plan.id === data.clients.find(client => client.id === site.client_id)?.support_plan_id)?.name ?? "No support plan recorded";

export function SiteHealth({ data, member, health, now, configured, provider }: { data:Snapshot; member:Member; health:HealthData; now:number; configured:boolean; provider:MonitoringProvider }) {
  return <><PageTitle title="Site Health" copy="Website inventory, external check status, incidents and support coverage.">
    <TextLink href="/incidents">View incidents</TextLink></PageTitle>
    {canWrite(member) && data.clients.length > 0 && <Disclosure title="Register website" add><SiteForm path="/sites" data={data} /></Disclosure>}
    {!configured && <p className="monitor-notice">Monitoring setup required. Connect {providerNames[provider]} to start receiving external results.</p>}
    <Panel title="Websites">
      {data.sites.length ? <div className="table-scroll" role="region" tabIndex={0} aria-label="Website health inventory"><table>
        <thead><tr><th>Site</th><th>Availability</th><th>Last external check</th><th>Support coverage</th></tr></thead>
        <tbody>{data.sites.map(site => {
          const check = enrollment(health,site.id,provider);
          const status = siteHealth(check,site.monitor_error,now,configured);
          return <tr key={site.id}><td><Link href={`/sites/${site.id}`}>{site.name}</Link><small>{site.url}</small></td>
            <td><Badge tone={status.tone}>{status.label}</Badge></td>
            <td>{moment(check?.last_checked_at ?? null)}</td><td>{coverage(data,site)}</td></tr>;
        })}</tbody>
      </table></div> : <Empty>Register a website after creating or converting a client account.</Empty>}
    </Panel></>;
}

export function SiteHealthRecord({ data, member, site, health, now, configured, provider }: { data:Snapshot; member:Member; site:Site; health:HealthData; now:number; configured:boolean; provider:MonitoringProvider }) {
  const check = enrollment(health,site.id,provider);
  const status = siteHealth(check,site.monitor_error,now,configured);
  const path = "/sites/"+site.id;
  const anyLinked = health.checks.some(item=>item.site_id===site.id && item.enabled);
  const siteIncidents = health.incidents.filter(item=>health.checks.some(check=>check.id===item.check_id && check.site_id===site.id));
  const robot = provider === "uptime_robot";
  return <><PageTitle title={site.name} copy="Website record" back={["/sites","Site Health"]}><Badge tone={status.tone}>{status.label}</Badge></PageTitle>
    <div className="split">
      <Panel title="External checks">
        <dl className="facts"><dt>Status</dt><dd>{status.label}</dd><dt>Last checked</dt><dd>{moment(check?.last_checked_at ?? null)}</dd>
          {robot && check && <><dt>Last provider sync</dt><dd>{check.observed_at ? moment(check.observed_at) : "Waiting for sync"}</dd></>}
          <dt>Provider</dt><dd>{check ? `${providerNames[provider]} · ${check.external_id}` : "Not enrolled"}</dd>
          <dt>Coverage</dt><dd>{check?.kind === "content" ? "Expected page text" : "HTTP availability"}</dd>
          <dt>TLS</dt><dd>{check?.tls_verified ? "Certificate validation enabled" : "No provider TLS result"}{check?.tls_expiry_notice_days ? ` · expiry alert at ${check.tls_expiry_notice_days} days` : ""}</dd>
        </dl>
        {site.monitor_error && <p className="flash error">{site.monitor_error}</p>}
        {!configured && <p className="empty">Connect the managed database and {providerNames[provider]} before starting the pilot.</p>}
        {configured && robot && canMonitor(member) && <Disclosure title={check ? "Link a different monitor" : "Link UptimeRobot monitor"}>
          <form className="stack" action={linkUptimeRobot}>
            <input type="hidden" name="site" value={site.id}/>
            <p>Create the monitor and enable outage and recovery alerts in UptimeRobot, then link its ID here.</p>
            <Field name="monitor" label="UptimeRobot monitor ID" required />
            <label className="checkbox"><input type="checkbox" name="authorized" required />I have approval to monitor this public endpoint.</label>
            <button className="button primary">Link UptimeRobot monitor</button>
          </form>
        </Disclosure>}
        {configured && robot && check && <p className="empty">Studio syncs automatically on the configured schedule. Manage alerts and check settings in UptimeRobot.</p>}
        {configured && !robot && canMonitor(member) && <form className="stack" action={configureMonitor}>
          <input type="hidden" name="site" value={site.id}/><input type="hidden" name="operation" value={check?"refresh":"enroll"}/>
          {!check && <label className="checkbox"><input type="checkbox" name="authorized" required />I have approval to monitor this public endpoint.</label>}
          <button className="button primary">{check?"Refresh from Better Stack":"Create Better Stack monitor"}</button>
        </form>}
      </Panel>
      <Panel title="Website and support" action={<TextLink href={`/clients/${site.client_id}`}>Client account</TextLink>}>
        <dl className="facts"><dt>URL</dt><dd><External url={site.url}>{site.url}</External></dd><dt>Hosting</dt><dd>{site.hosting || "Not recorded"}</dd>
          <dt>Domain owner</dt><dd>{site.domain_owner || "Not recorded"}</dd><dt>Technology</dt><dd>{site.tech_stack || "Not recorded"}</dd>
          <dt>Support coverage</dt><dd>{coverage(data,site)}</dd></dl>
        {canWrite(member) && !anyLinked && <Disclosure title="Edit website"><SiteForm path={path} data={data} clientId={site.client_id} site={site} /></Disclosure>}
        {anyLinked && <p className="empty">Review provider enrollment with an administrator before changing the monitored URL or check settings.</p>}
      </Panel>
      <Panel title="Recent incidents" action={<TextLink href={`/incidents?site=${site.id}`}>Incident history</TextLink>}>
        {siteIncidents.slice(0,5).map(incident=><div className="line-item" key={incident.id}><strong>{incident.status}</strong><small>{moment(incident.opened_at)}</small></div>)}
        {!siteIncidents.length && <Empty>No confirmed incidents for this site.</Empty>}
      </Panel>
    </div>
  </>;
}

export function Incidents({data,member,health,siteId}:{data:Snapshot;member:Member;health:HealthData;siteId?:string}) {
  const site = siteId ? data.sites.find(item=>item.id===siteId) : undefined;
  const incidents = health.incidents.filter(item=>!site || health.checks.find(check=>check.id===item.check_id)?.site_id===site.id);
  return <><PageTitle title="Incidents" copy={site ? site.name : "Investigate provider-confirmed failures and record recovery."} back={["/sites","Site Health"]} />
    <div className="stack">{incidents.map(incident=>{
      const check = health.checks.find(item=>item.id===incident.check_id);
      const site = data.sites.find(item=>item.id===check?.site_id);
      const status = incident.status === "resolved" ? "Resolved" : incident.recovered_at ? "Provider recovered" : incident.status === "investigating" ? "Investigating" : "Open";
      return <Panel title={site?.name ?? "Website incident"} key={incident.id} action={<Badge tone={incident.recovered_at?"green":"rose"}>{status}</Badge>}>
        <dl className="facts"><dt>Opened</dt><dd>{moment(incident.opened_at)}</dd><dt>Recovered</dt><dd>{incident.recovered_at ? moment(incident.recovered_at):"Awaiting provider recovery"}</dd>
          <dt>Acknowledged</dt><dd>{incident.acknowledged_at ? moment(incident.acknowledged_at):"Not yet"}</dd>
          <dt>Closed</dt><dd>{dateLabel(incident.closed_at)}</dd><dt>Provider reference</dt><dd>{incident.provider_incident_id}</dd></dl>
        {canMonitor(member) ? <form className="form-grid" action={updateIncident}>
          <input type="hidden" name="incident" value={incident.id}/>
          <Field name="notes" label="Investigation notes" value={incident.investigation_notes} long/>
          <Field name="resolution" label="Resolution notes" value={incident.resolution_notes} long/>
          <div className="form-submit title-actions">
            <button className="button subtle" name="operation" value="save">Save notes</button>
            {incident.status === "open" && <button className="button primary" name="operation" value="acknowledge">Acknowledge</button>}
            {incident.recovered_at && incident.status !== "resolved" && <button className="button primary" name="operation" value="resolve">Close incident</button>}
          </div>
        </form> : <><p className="note-block">{incident.investigation_notes}</p><p className="note-block">{incident.resolution_notes}</p></>}
      </Panel>;
    })}</div>
    {!incidents.length && <Panel title="Incident history"><Empty>No provider-confirmed incidents to review.</Empty></Panel>}
  </>;
}
