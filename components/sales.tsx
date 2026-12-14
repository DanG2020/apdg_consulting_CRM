import { randomUUID } from "node:crypto";
import Link from "next/link";
import { CalendarDays, Download, ListChecks, Plus, Search as SearchIcon, ShieldCheck, Target } from "lucide-react";
import { canSell, canWrite, criteriaKeys, dateLabel, filterLeads, isActiveFollowUp, isPrimeResearch, money, outreachStatuses, ownerName, scoreLead, stages, today, type Company, type Criteria, type Deal, type DealHandoff, type Member, type Snapshot } from "../lib/model";
import { CsvUpload } from "./csv-upload";
import { ActivityForm, CompanyForm, ContactForm, DealForm, LeadForm, ProspectReviewForm, QualificationForm, TaskForm, verificationLabels } from "./forms";
import { HandoffChecklist, StartHandoff } from "./handoff";
import { Badge, Disclosure, Empty, External, Field, Form, options, owners, PageTitle, Panel, param, StageBadge, TextLink, type Search } from "./ui";

export function Activities({ data, companyId, contactId }: { data:Snapshot; companyId:string; contactId?:string }) {
  const history = data.activities.filter(row => row.company_id === companyId && (!contactId || contactId === row.contact_id));
  return history.length ? <div className="stack">{history.map(row => <article className="activity" key={row.id}>
    <div><Badge tone="blue">{row.kind}</Badge><small>{ownerName(data.members,row.created_by)} · {dateLabel(row.occurred_at)}</small></div><p>{row.body}</p>
  </article>)}</div> : <Empty>No activity recorded yet.</Empty>;
}

export function Companies({ data, member, search }: { data:Snapshot; member:Member; search:Search }) {
  const query = param(search,"q") ?? "";
  const rows = data.companies.filter(company => `${company.name} ${company.city} ${company.industry} ${company.tags.join(" ")}`.toLowerCase().includes(query.toLowerCase()));
  return <><PageTitle title="Companies" copy="Manage company records, source notes and contacts.">
    {canSell(member) && <Link href="/companies?new=1" className="button primary"><Plus size={16} aria-hidden="true" />New company</Link>}</PageTitle>
    {canSell(member) && <Disclosure title="Add company" add open={param(search,"new") === "1" || undefined}><CompanyForm path="/companies" data={data} /></Disclosure>}
    <Panel title="Company directory" desc={`${rows.length} ${rows.length === 1 ? "record" : "records"}`}>
      <form className="toolbar" action="/companies"><Field name="q" label="Search companies" value={query} /><button className="button subtle"><SearchIcon size={17} aria-hidden="true" />Search</button></form>
      {rows.length ? <div className="table-scroll"><table><thead><tr><th>Company</th><th>Industry</th><th>Location</th><th>Verification</th><th>Owner</th></tr></thead>
        <tbody>{rows.map(company => <tr key={company.id}><td><Link href={`/companies/${company.id}`}>{company.name}</Link></td><td>{company.industry || "—"}</td>
          <td>{[company.city,company.province].filter(Boolean).join(", ") || "—"}</td>
          <td><Badge tone={company.verification === "verified" ? "green" : "neutral"}>{company.verification}</Badge></td><td>{ownerName(data.members,company.owner_id)}</td></tr>)}</tbody></table></div> : <Empty>No matching companies.</Empty>}
    </Panel>
  </>;
}

function ResearchDetails({ company, path, canReview }: { company:Company; path:string; canReview:boolean }) {
  const research = company.prospect_research;
  if (!research?.file_name) return null;
  return <Panel id="prospect-review" title="Imported prospect research" desc="Confirm the source findings before using them in outreach.">
    <section className="research-detail">
      <h3>Reported observations</h3>
      <dl className="facts">
        <dt>Source file</dt><dd>{[research.file_name,research.sheet_name,research.source_row ? `row ${research.source_row}` : ""].filter(Boolean).join(" · ")}</dd>
        {research.reported_date && <><dt>Research date</dt><dd>{research.reported_date} · reported by source, review required</dd></>}
        <dt>Original fit category</dt><dd>{research.original_fit || "Not recorded"}</dd>
        {research.reported_stage && <><dt>Source stage</dt><dd>{research.reported_stage} · source label</dd></>}
        <dt>Google rating</dt><dd>{research.google_rating ?? "Not recorded"}{research.google_rating != null ? " / 5 · unverified" : ""}</dd>
        <dt>Google reviews</dt><dd>{research.google_reviews == null ? "Not recorded" : `${research.google_reviews} · unverified`}</dd>
        <dt>Public business phone</dt><dd>{research.public_phone || "Not recorded"}</dd>
        <dt>Business address</dt><dd>{research.street_address || "Not recorded"}</dd>
      </dl>
      {research.findings && <p className="note-block">{research.findings}</p>}
      {research.source_url && <External url={research.source_url}>Open source evidence</External>}
    </section>
    <section className="research-detail">
      <h3>Inferred scores and fit</h3>
      <dl className="facts">
        <dt>Website pain score</dt><dd>{research.website_pain_score ?? "Not recorded"}</dd>
        <dt>Ability to pay</dt><dd>{research.ability_to_pay == null ? "Not recorded" : `${research.ability_to_pay} / 5 · inference`}</dd>
        <dt>Studio review priority</dt><dd>{company.prospect_priority || "Not assigned"}</dd>
      </dl>
      {research.fit_notes && <p className="note-block">{research.fit_notes}</p>}
    </section>
    {canReview && <section className="research-detail">
      <h3>Update verification</h3>
      <ProspectReviewForm path={path} company={company} />
    </section>}
  </Panel>;
}

export function CompanyRecord({ data, company, member }: { data:Snapshot; company:Company; member:Member }) {
  const path = `/companies/${company.id}`;
  const contacts = data.contacts.filter(contact => contact.company_id === company.id);
  const deals = data.deals.filter(deal => deal.company_id === company.id);
  const status = outreachStatuses(data).get(company.id);
  const isProspect = Boolean(company.prospect_research?.file_name || status);
  const pendingCallback = data.tasks.find(task => task.company_id === company.id && task.call_activity_id && !task.completed);
  const phone = company.prospect_research?.public_phone || contacts.find(contact => contact.phone)?.phone;
  const canReview = canSell(member);
  return <><PageTitle title={company.name} copy={[company.industry,company.city,company.province].filter(Boolean).join(" · ")} back={isProspect ? ["/leads","Prospects"] : ["/companies","Companies"]}>
    <Badge tone={company.verification === "verified" ? "green" : "neutral"}>{verificationLabels[company.verification]}</Badge>
    {status && <Badge tone={status === "archived" ? "neutral" : "rose"}>{status === "archived" ? "Archived" : "Do not contact"}</Badge>}
    {company.prospect_research?.file_name && canReview && <a className="button primary" href="#prospect-review"><ShieldCheck size={17} aria-hidden="true" />Review Prospect</a>}
  </PageTitle>
    {canReview && <Panel title="Outreach" desc={status ? "This company is off the active prospect and sales follow-up lists." : undefined}>
      {!status && <Disclosure title="Log call" id="log-call">
        {pendingCallback && <p className="muted">Saving this call closes the previous callback due {dateLabel(pendingCallback.due_on)}.</p>}
        <Form command="prospect-call" path={path} values={{ company_id:company.id, request_id:randomUUID() }} label="Save call">
          <Field name="outcome" label="Call outcome" options={options({
            "":"Choose outcome", connected:"Spoke with someone", voicemail:"Left voicemail", "no-answer":"No answer",
            "not-interested":"Not interested", "wrong-number":"Wrong number",
          })} required />
          <Field name="due_on" label="Follow-up date" type="date" hint="Optional. Studio assigns the follow-up to you." />
          <Field name="next_action" label="Follow-up action" hint="Leave blank to use Call back." />
          <Field name="note" label="Call notes" long />
        </Form>
      </Disclosure>}
      {status !== "do-not-contact" && <Disclosure title="Do not contact">
        <p className="muted">Record an opt-out and remove the company from active outreach, including any pending sales follow-ups.</p>
        <Form command="prospect-outreach" path={path} values={{ company_id:company.id, outreach:"do-not-contact" }} label="Confirm do not contact">
          <Field name="phone" label="Phone number the opt-out applies to" value={phone} type="tel" />
          <Field name="note" label="Opt-out note" long />
        </Form>
      </Disclosure>}
      {(company.prospect_archived_at || !status) && <Form command="prospect-outreach" path={path}
        values={{ company_id:company.id, outreach:company.prospect_archived_at ? "restore" : "archive" }}
        label={company.prospect_archived_at ? "Restore prospect" : "Archive prospect"} compact />}
    </Panel>}
    <div className="split">
      <Panel title="Company profile"><dl className="facts"><dt>Website</dt><dd>{company.website ? <External url={company.website}>{company.website}</External> : "Not recorded"}</dd>
        <dt>Owner</dt><dd>{ownerName(data.members,company.owner_id)}</dd><dt>Lead source</dt><dd>{company.source || "Not recorded"}</dd>
        <dt>Research date</dt><dd>{company.researched_on || "Not recorded"}</dd><dt>Verification date</dt><dd>{company.verified_at ? dateLabel(company.verified_at) : "Not verified"}</dd>
        <dt>Company size</dt><dd>{company.verification === "verified" ? company.company_size || "Not recorded" : "Unverified"}</dd></dl>
        {company.source_urls.length > 0 && <ul className="source-list">{company.source_urls.map((url,index) => <li key={index}><External url={url}>{url}</External></li>)}</ul>}
        {company.tags.length > 0 && <p className="muted">{company.tags.join(" · ")}</p>}
        {company.notes && <p className="note-block">{company.notes}</p>}
        {company.ai_findings && <div className="queue-footer"><div><strong>AI findings · unverified</strong><p className="note-block">{company.ai_findings}</p></div></div>}
        {canSell(member) && <Disclosure title="Edit company"><CompanyForm path={path} data={data} company={company} /></Disclosure>}
      </Panel>
      <ResearchDetails company={company} path={path} canReview={canReview} />
      <Panel title="Opportunities">
        {deals.map(deal => <div className="line-item" key={deal.id}><Link href={`/deals/${deal.id}`}>{deal.title}</Link><StageBadge stage={deal.stage} /></div>)}
        {!deals.length && <Empty>No opportunities yet.</Empty>}
        {canSell(member) && <Disclosure title="Add an opportunity" add><LeadForm path={path} data={data} company={company} /></Disclosure>}
      </Panel>
      <Panel title="Contacts" desc="Record source and eligibility before reaching out.">
        {contacts.map(contact => <div className="contact-record" key={contact.id}><strong>{contact.name}</strong><small>{[contact.role,contact.email,contact.phone].filter(Boolean).join(" · ")}</small>
          {contact.eligibility_notes && <p className="muted">{contact.eligibility_notes}</p>}
          <Disclosure title={`Conversation history for ${contact.name}`}><Activities data={data} companyId={company.id} contactId={contact.id} /></Disclosure>
          {canSell(member) && <Disclosure title={`Edit ${contact.name}`}><ContactForm path={path} company={company} contact={contact} /></Disclosure>}
        </div>)}
        {!contacts.length && <Empty>No contacts recorded.</Empty>}
        {canSell(member) && <Disclosure title="Add contact" add><ContactForm path={path} company={company} /></Disclosure>}
      </Panel>
      <Panel title="Follow-ups">
        {data.tasks.filter(task=>task.company_id===company.id && isActiveFollowUp(task, status)).map(task=><div className="line-item" key={task.id}><Link href="/tasks">{task.title}</Link><small>{dateLabel(task.due_on)}</small></div>)}
        {canWrite(member) && !status && <Disclosure title="Schedule a follow-up" add><TaskForm path={path} data={data} companyId={company.id} /></Disclosure>}
      </Panel>
      <Panel title="Activity history">
        {canWrite(member) && <Disclosure title="Record activity" add><ActivityForm path={path} data={data} companyId={company.id} /></Disclosure>}
        <Activities data={data} companyId={company.id} />
      </Panel>
    </div>
  </>;
}

function LeadFields({ data, filter }: { data:Snapshot; filter:Criteria }) {
  return <>
    <Field name="industry" label="Industry" value={filter.industry} /><Field name="category" label="Business category" value={filter.category} />
    <Field name="size" label="Verified size" value={filter.size} />
    <Field name="website" label="Website presence" value={filter.website} options={options({"":"Any",present:"Has a website",missing:"No website recorded"})} />
    <Field name="ecommerce" label="Ecommerce" value={filter.ecommerce} options={options({"":"Any",observed:"Observed",not_observed:"Not observed",unknown:"Unknown"})} />
    <Field name="need" label="Possible operational need" value={filter.need} /><Field name="source" label="Lead source" value={filter.source} />
    <Field name="stage" label="Stage" value={filter.stage} options={options({"":"All stages",...stages})} /><Field name="owner" label="Assigned owner" value={filter.owner} options={[["","Any owner"],...owners(data.members).slice(1)]} />
    <Field name="lat" label="Search latitude" value={filter.lat} type="number" step="any" /><Field name="lon" label="Search longitude" value={filter.lon} type="number" step="any" />
    <Field name="radius" label="Radius (km)" value={filter.radius} type="number" step="any" hint="Uses companies with recorded source coordinates." />
  </>;
}
export function Leads({ data, member, search }: { data:Snapshot; member:Member; search:Search }) {
  if (canSell(member) && param(search,"import") === "1") return <>
    <PageTitle title="Import Leads" copy="Review the companies and evidence before adding them to Studio." back={["/leads","Sales"]} />
    <Panel title="Import and review"><CsvUpload existing={data.companies.map(({id,name,city,website}) => ({id,name,city,website}))} /></Panel>
  </>;
  const profile = data.profiles.find(item => item.id === param(search,"profile"));
  const filter = profile?.criteria ?? Object.fromEntries(criteriaKeys.map(key => [key,param(search,key)]));
  const all = filterLeads(data,{});
  const inactive = param(search,"status") === "inactive";
  const rows = filterLeads(data,filter,inactive);
  const metrics = [
    {label:"Total prospects",value:all.length,Icon:Target,href:"/leads"},
    {label:"Needs verification",value:all.filter(({company})=>company.verification!=="verified").length,Icon:ShieldCheck,href:canSell(member) ? "/verification" : "/leads?review=1"},
    {label:"Prime research candidates",value:all.filter(({company})=>isPrimeResearch(company)).length,Icon:ListChecks,href:"/leads?fit=prime"},
    {label:"Follow-ups due",value:all.filter(row=>row.followUpDue).length,Icon:CalendarDays,href:"/leads?due=1"},
  ];
  return <><PageTitle title="Prospects" copy="Review companies, verify findings, and decide which ones to contact.">
    {canSell(member) && <><Link href="/companies?new=1" className="button subtle">Add company</Link><Link href="/leads?import=1" className="button primary"><Download size={16} aria-hidden="true" />Import Leads</Link></>}</PageTitle>
    <div className="metric-grid prospect-metrics">{metrics.map(({label,value,Icon,href})=><Link className="metric" href={href} key={label}>
      <div><span>{label}</span><Icon size={18} aria-hidden="true" /></div><strong>{value}</strong>
    </Link>)}</div>
    <nav className="view-toggle" aria-label="Prospect status">
      <Link href="/leads" aria-current={!inactive ? "page" : undefined}>Active prospects</Link>
      <Link href="/leads?status=inactive" aria-current={inactive ? "page" : undefined}>Archived &amp; do not contact</Link>
    </nav>
    <Panel title="Prospect search" desc={inactive ? `${rows.length} inactive prospects` : `${rows.length} of ${all.length} prospects`}>
      <form action="/leads" className="toolbar">
        {inactive && <input type="hidden" name="status" value="inactive" />}
        {(["review","fit","due"] as const).map(key=>filter[key] ? <input key={key} type="hidden" name={key} value={filter[key]}/> : null)}
        <Field name="q" label="Company or tag" value={filter.q} />
        <Field name="location" label="City or region" value={filter.location} />
        <button className="button subtle">Search</button><Link className="button subtle" href={inactive ? "/leads?status=inactive" : "/leads"}>Clear</Link>
        <details className="filter-detail"><summary>More filters</summary><div className="form-grid"><LeadFields data={data} filter={filter} /></div><button className="button primary small">Apply filters</button></details>
      </form>
      {(filter.review || filter.fit || filter.due) && <p className="muted">Showing {filter.review ? "prospects needing verification" : filter.fit ? "Prime research candidates" : "prospects with follow-ups due"}.</p>}
      <Disclosure title="Saved prospect profiles">
        <div className="stack">{data.profiles.map(item => <div className="line-item" key={item.id}><Link href={`/leads?profile=${item.id}`}>{item.name}</Link>
          {canWrite(member) && <Form command="profile-remove" path="/leads" values={{id:item.id}} label="Remove profile" compact />}</div>)}
        {canWrite(member) && <Form command="profile" path="/leads" values={filter} label="Save current filters"><Field name="name" label="Profile name" required /></Form>}</div>
      </Disclosure>
      {rows.length ? <div className="table-scroll prospect-results" role="region" aria-label="Prospect results" tabIndex={0}><table><thead><tr><th>Company</th><th>Next action</th><th>Verification</th><th>Research priority</th><th>Opportunity</th></tr></thead>
        <tbody>{rows.map(({lead,company,deal,nextAction,followUp,status}) => <tr key={company.id}>
          <td><Link href={`/companies/${company.id}`}>{company.name}</Link><small>{company.city || company.industry}</small></td>
          <td>{status ? <Badge tone={status === "archived" ? "neutral" : "rose"}>{status === "archived" ? "Archived" : "Do not contact"}</Badge> : <>{nextAction}{followUp && <small>{dateLabel(followUp)}</small>}</>}</td>
          <td><Badge tone={company.verification==="verified" ? "green" : "neutral"}>{company.verification==="verified" ? "Verified" : company.verification==="partial" ? "Partially verified" : "Needs verification"}</Badge></td>
          <td>{company.prospect_priority || company.prospect_research?.original_fit || lead?.priority || "—"}</td>
          <td>{deal ? <Link href={`/deals/${deal.id}`}><StageBadge stage={deal.stage} /></Link> : "—"}</td>
        </tr>)}</tbody></table></div>
          : <Empty>{inactive ? "No inactive prospects match these filters." : all.length ? "No prospects match these filters." : "Import a research file or create an opportunity from a company record."}</Empty>}
    </Panel>
  </>;
}

export function Deals({ data, search }: { data:Snapshot; search:Search }) {
  const view = param(search,"view") === "table" ? "table" : "board";
  const q = (param(search,"q") ?? "").toLowerCase();
  const stage = param(search,"stage") ?? "";
  const owner = param(search,"owner") ?? "";
  const sort = param(search,"sort") ?? "recent";
  const attention = param(search,"attention") === "1";
  const statuses = outreachStatuses(data);
  const cutoff = new Date(new Date().getTime() - 14 * 86400000).toISOString();
  const day = today();
  const rows = data.deals.filter(row => (!stage || row.stage === stage) && (!owner || row.owner_id === owner)
      && `${row.title} ${data.companies.find(company => company.id === row.company_id)?.name ?? ""}`.toLowerCase().includes(q)
      && (!attention || (!statuses.has(row.company_id) && !["won","lost"].includes(row.stage) && ((row.follow_up_on && row.follow_up_on <= day)
        || (data.activities.find(activity => activity.deal_id === row.id)?.occurred_at ?? row.created_at) < cutoff))))
    .sort((a,b) => sort === "value" ? b.value_cents-a.value_cents : sort === "due" ? (a.follow_up_on ?? "9999").localeCompare(b.follow_up_on ?? "9999") : b.created_at.localeCompare(a.created_at));
  const href = (mode:string) => "/deals?" + new URLSearchParams({view:mode,q,stage,owner,sort,...(attention ? {attention:"1"} : {})});
  return <><PageTitle title="Deals" copy="Track opportunities, next actions and handoffs."/>
    <div className="view-toggle" aria-label="Pipeline view"><Link href={href("board")} aria-current={view === "board" ? "page" : undefined}>Board</Link><Link href={href("table")} aria-current={view === "table" ? "page" : undefined}>Table</Link></div>
    <form className="toolbar standalone" action="/deals"><input type="hidden" name="view" value={view} />
      {attention && <input type="hidden" name="attention" value="1" />}
      <Field name="q" label="Search opportunities" value={param(search,"q")} /><Field name="stage" label="Stage" value={stage} options={options({"":"All stages",...stages})} />
      <Field name="owner" label="Owner" value={owner} options={[["","All owners"],...owners(data.members).slice(1)]} />
      <Field name="sort" label="Sort by" value={sort} options={options({recent:"Most recent",value:"Highest value",due:"Follow-up date"})} />
      <button className="button subtle">Apply</button>{attention && <Link className="button subtle" href="/deals">Clear attention filter</Link>}
    </form>
    {view === "board" ? <><p className="board-hint">Scroll across the board to see all stages, or use Table to compare deals in one list.</p><div className="kanban" tabIndex={0} aria-label="Pipeline board, scroll horizontally for more stages">
      {options(stages).filter(([key]) => !stage || stage === key).map(([key,label]) => {
        const group = rows.filter(row => row.stage === key);
        return <section key={key} className="kanban-column" aria-label={label}><h2>{label}<span>{group.length}</span></h2>
          {group.map(row => <Link href={`/deals/${row.id}`} className="opportunity" key={row.id}><strong>{row.title}</strong><small>{money(row.value_cents)}</small>
            <p>{row.next_action}</p><span>{ownerName(data.members,row.owner_id)} · {dateLabel(row.follow_up_on)}</span></Link>)}
          {!group.length && <p className="muted">No deals</p>}</section>;
      })}</div></> : <Panel title="Opportunity table" desc={`${rows.length} matching deals`}>
        {rows.length ? <div className="table-scroll"><table><thead><tr><th>Opportunity</th><th>Stage</th><th>Value</th><th>Owner</th><th>Next action</th><th>Follow-up</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.id}><td><Link href={`/deals/${row.id}`}>{row.title}</Link></td><td><StageBadge stage={row.stage} /></td><td>{money(row.value_cents)}</td>
            <td>{ownerName(data.members,row.owner_id)}</td><td>{row.next_action}</td><td>{dateLabel(row.follow_up_on)}</td></tr>)}</tbody></table></div> : <Empty>No matching deals.</Empty>}
      </Panel>}
  </>;
}

export function DealRecord({ data, member, deal, handoffs }: { data:Snapshot; member:Member; deal:Deal; handoffs:DealHandoff[] | null }) {
  const path = `/deals/${deal.id}`;
  const company = data.companies.find(row => row.id === deal.company_id)!;
  const lead = data.leads.find(row => row.id === deal.lead_id);
  const status = outreachStatuses(data).get(company.id);
  const history = data.audit.filter(row => row.entity === "deals" && row.entity_id === deal.id);
  const score = lead ? scoreLead(lead,company) : null;
  const handoff = handoffs?.find(item => item.deal_id === deal.id);
  const project = data.projects.find(item => item.id === handoff?.project_id);
  const client = data.clients.find(item => item.id === handoff?.client_id);
  return <><PageTitle title={deal.title} copy={company.name} back={["/deals","Deals"]}><StageBadge stage={deal.stage} />{status && <Badge tone={status === "archived" ? "neutral" : "rose"}>{status === "archived" ? "Archived prospect" : "Do not contact"}</Badge>}</PageTitle>
    <div className="split">
      <Panel title="Opportunity" action={<TextLink href={`/companies/${company.id}`}>Company profile</TextLink>}>
        <dl className="facts"><dt>Next action</dt><dd>{deal.next_action}</dd><dt>Follow-up</dt><dd>{dateLabel(deal.follow_up_on)}</dd>
          <dt>Estimated value</dt><dd>{money(deal.value_cents)}</dd><dt>Owner</dt><dd>{ownerName(data.members,deal.owner_id)}</dd>
          {deal.lost_reason && <><dt>Lost reason</dt><dd>{deal.lost_reason}</dd></>}</dl>
        {canSell(member) && <Disclosure title="Edit opportunity and stage"><DealForm path={path} data={data} deal={deal} /></Disclosure>}
        {deal.client_id ? <TextLink href={`/clients/${deal.client_id}`}>Open client account</TextLink>
          : deal.stage === "won" && canSell(member) && <Form command="convert" path={path} values={{id:deal.id}} label="Convert to client" compact />}
      </Panel>
      {handoff && project && client
        ? <HandoffChecklist handoff={handoff} project={project} client={client} deal={deal} data={data} member={member} path={path} />
        : deal.stage === "won" && canSell(member) && <StartHandoff deal={deal} data={data} available={handoffs} />}
      {lead && <Panel title="Lead qualification" desc="Scores reflect what you’ve documented. Check the evidence before treating an assumption as fact.">
        <p className="score">{score?.total ?? 0}<span>/100</span></p>
        <ul className="score-factors">{score?.factors.map(item => <li key={item.label}><span>{item.label}</span><strong>+{item.value}</strong></li>)}</ul>
        {lead.problem && <p className="note-block">{lead.problem}</p>}
        {canSell(member) && <Disclosure title="Edit qualification"><QualificationForm path={path} lead={lead} /></Disclosure>}
      </Panel>}
      <Panel title="Activity and follow-up">
        {canWrite(member) && <><Disclosure title="Record activity" add><ActivityForm path={path} data={data} companyId={company.id} dealId={deal.id} /></Disclosure>
          {!status && <Disclosure title="Schedule follow-up" add><TaskForm path={path} data={data} companyId={company.id} dealId={deal.id} /></Disclosure>}</>}
        {data.tasks.filter(item => item.deal_id === deal.id).map(task => <div className="line-item" key={task.id}><Link href="/tasks">{task.title}</Link><Badge>{task.completed ? "Complete" : dateLabel(task.due_on)}</Badge></div>)}
        <Activities data={data} companyId={company.id} />
      </Panel>
      <Panel title="Deal history">{history.length ? history.map(row => <div className="line-item" key={row.id}><div>
        <strong>{row.new_stage ? `${row.old_stage ? stages[row.old_stage] + " → " : ""}${stages[row.new_stage]}` : row.operation === "insert" ? "Deal created" : "Deal updated"}</strong>
        <small>{ownerName(data.members,row.actor_id)}{row.lost_reason ? ` · ${row.lost_reason}` : ""}</small></div><span className="muted">{dateLabel(row.created_at)}</span></div>) : <Empty>No recorded changes.</Empty>}</Panel>
    </div>
  </>;
}
