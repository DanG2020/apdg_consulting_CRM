import Link from "next/link";
import { Plus } from "lucide-react";
import { changePassword } from "../app/actions";
import { canSell, canWrite, dateLabel, isActiveFollowUp, money, outreachStatuses, ownerName, projectStages, roles, today, type Client, type DealHandoff, type Member, type Project, type Snapshot } from "../lib/model";
import { ActivityForm, ClientForm, MilestoneEditor, ProjectForm, SiteForm, TaskForm } from "./forms";
import { Activities } from "./sales";
import { HandoffChecklist } from "./handoff";
import { Badge, Disclosure, Empty, External, Form, PageTitle, Panel, param, TextLink, type Search } from "./ui";

export function Tasks({ data, member, search }: { data:Snapshot; member:Member; search:Search }) {
  const view = param(search,"view") === "complete" ? "complete" : "open";
  const statuses = outreachStatuses(data);
  const tasks = data.tasks.filter(item => view === "complete" ? item.completed : isActiveFollowUp(item, statuses.get(item.company_id)));
  return <><PageTitle title="Tasks" copy="Keep commitments, follow-ups and project work visible.">
    {canWrite(member) && <Link href="/tasks?new=1" className="button primary"><Plus size={16} aria-hidden="true" />New task</Link>}</PageTitle>
    {canWrite(member) && <Disclosure title="Create task" add open={param(search,"new") === "1" || undefined}><TaskForm path="/tasks" data={data} /></Disclosure>}
    <div className="view-toggle" aria-label="Task status"><Link href="/tasks" aria-current={view === "open" ? "page" : undefined}>Open</Link><Link href="/tasks?view=complete" aria-current={view === "complete" ? "page" : undefined}>Completed</Link></div>
    <Panel title={view === "complete" ? "Completed tasks" : "Open tasks"}>
      {tasks.map(task => <div className="line-item" key={task.id}><div className="line-copy"><strong>{task.title}</strong>
        <small><Link href={task.project_id ? `/projects/${task.project_id}` : task.deal_id ? `/deals/${task.deal_id}` : `/companies/${task.company_id}`}>{data.companies.find(company => company.id === task.company_id)?.name ?? "Company"}</Link> · {ownerName(data.members,task.owner_id)}</small>
        {task.description && <p className="muted">{task.description}</p>}</div>
        <Badge tone={task.completed ? "green" : task.due_on <= today() ? "amber" : "neutral"}>{task.completed ? "Complete" : dateLabel(task.due_on)}</Badge>
        {canWrite(member) && <Form command="task-toggle" path="/tasks" values={{id:task.id,completed:String(!task.completed)}} label={task.completed ? "Reopen" : "Mark complete"} compact />}</div>)}
      {!tasks.length && <Empty>{view === "open" ? "No open tasks." : "No completed tasks yet."}</Empty>}
    </Panel>
  </>;
}

export function Clients({ data }: { data:Snapshot }) {
  return <><PageTitle title="Clients" copy="Manage account details, delivery work and ongoing care."/>
    <Panel title="Client accounts" desc="Convert a won deal to start an account. The original company and conversations stay linked.">
      {data.clients.length ? <div className="table-scroll"><table><thead><tr><th>Client</th><th>Account owner</th><th>Support plan</th><th>Projects</th><th>Renewal</th></tr></thead>
        <tbody>{data.clients.map(client => <tr key={client.id}><td><Link href={`/clients/${client.id}`}>{data.companies.find(item => item.id === client.company_id)?.name}</Link></td>
          <td>{ownerName(data.members,client.owner_id)}</td><td>{data.plans.find(plan => plan.id === client.support_plan_id)?.name ?? "None"}</td>
          <td>{data.projects.filter(project => project.client_id === client.id).length}</td><td>{dateLabel(client.renewal_on)}</td></tr>)}</tbody></table></div>
        : <Empty>No clients yet. Open a won deal to convert it.</Empty>}
    </Panel>
  </>;
}
export function ClientRecord({ data, member, client, handoffs }: { data:Snapshot; member:Member; client:Client; handoffs:DealHandoff[] | null }) {
  const company = data.companies.find(item => item.id === client.company_id)!;
  const path = `/clients/${client.id}`;
  const projects = data.projects.filter(item => item.client_id === client.id);
  const sites = data.sites.filter(item => item.client_id === client.id);
  return <><PageTitle title={company.name} copy="Client account" back={["/clients","Clients"]}>
    <TextLink href={`/companies/${company.id}`}>Company and contacts</TextLink></PageTitle>
    <div className="split">
      <Panel title="Account and support"><dl className="facts"><dt>Owner</dt><dd>{ownerName(data.members,client.owner_id)}</dd><dt>Primary contact</dt><dd>{data.contacts.find(item => item.id === client.primary_contact_id)?.name ?? "Unspecified"}</dd>
        <dt>Support</dt><dd>{data.plans.find(plan => plan.id === client.support_plan_id)?.name ?? "No plan recorded"}</dd><dt>Renewal date</dt><dd>{dateLabel(client.renewal_on)}</dd>
        {client.contract_url && <><dt>Contract</dt><dd><External url={client.contract_url}>Open contract reference</External></dd></>}</dl>
        {client.support_terms && <p className="note-block">{client.support_terms}</p>}
        {canSell(member) && <Disclosure title="Edit client details"><ClientForm path={path} data={data} client={client} /></Disclosure>}
      </Panel>
      <Panel title="Projects">
        {projects.map(project => <div className="line-item" key={project.id}>
          <div className="line-copy"><Link href={`/projects/${project.id}`}><strong>{project.name}</strong></Link><small>{ownerName(data.members,project.owner_id)}</small></div>
          {handoffs?.some(handoff => handoff.project_id === project.id) && <TextLink href={`/projects/${project.id}#delivery-handoff`}>Handoff</TextLink>}
          <Badge tone="blue">{projectStages[project.stage]}</Badge>
        </div>)}
        {!projects.length && <Empty>No projects linked.</Empty>}
        {canWrite(member) && <Disclosure title="Create project" add><ProjectForm path={path} data={data} clientId={client.id}/></Disclosure>}
      </Panel>
      <Panel title="Websites and applications">{sites.map(site => <div className="line-item" key={site.id}><Link href={`/sites/${site.id}`}>{site.name}</Link></div>)}
        {!sites.length && <Empty>No sites registered.</Empty>}
        {canWrite(member) && <Disclosure title="Register website" add><SiteForm path={path} data={data} clientId={client.id} /></Disclosure>}
      </Panel>
      <Panel title="Company communications"><Activities data={data} companyId={company.id} /></Panel>
    </div>
  </>;
}
export function Projects({ data, member }: { data:Snapshot; member:Member }) {
  return <><PageTitle title="Projects" copy="Coordinate scope, milestones and launches." />
    {canWrite(member) && data.clients.length > 0 && <Disclosure title="Create project" add><ProjectForm path="/projects" data={data} /></Disclosure>}
    <Panel title="Project inventory">
      {data.projects.length ? <div className="table-scroll"><table><thead><tr><th>Project</th><th>Client</th><th>Stage</th><th>Owner</th><th>Due date</th></tr></thead>
        <tbody>{data.projects.map(project => <tr key={project.id}><td><Link href={`/projects/${project.id}`}>{project.name}</Link></td><td>{data.companies.find(company => company.id === data.clients.find(client => client.id === project.client_id)?.company_id)?.name}</td>
          <td><Badge tone="blue">{projectStages[project.stage]}</Badge></td><td>{ownerName(data.members,project.owner_id)}</td><td>{dateLabel(project.due_on)}</td></tr>)}</tbody></table></div> : <Empty>No projects yet.</Empty>}
    </Panel></>;
}
export function ProjectRecord({ data, member, project, handoffs }: { data:Snapshot; member:Member; project:Project; handoffs:DealHandoff[] | null }) {
  const client = data.clients.find(item => item.id === project.client_id)!;
  const path = `/projects/${project.id}`;
  const handoff = handoffs?.find(item => item.project_id === project.id);
  const deal = data.deals.find(item => item.id === handoff?.deal_id);
  return <><PageTitle title={project.name} copy={data.companies.find(item => item.id === client.company_id)?.name} back={["/projects","Projects"]}><Badge tone="blue">{projectStages[project.stage]}</Badge></PageTitle>
    <div className="split"><Panel title="Project scope" action={<TextLink href={`/clients/${client.id}`}>Client account</TextLink>}>
      <dl className="facts"><dt>Owner</dt><dd>{ownerName(data.members,project.owner_id)}</dd><dt>{handoff ? "Target launch" : "Due date"}</dt><dd>{dateLabel(project.due_on)}</dd>
        {project.document_url && <><dt>Documents</dt><dd><External url={project.document_url}>Project link</External></dd></>}</dl>
      <p className="note-block">{project.description || project.scope || "No scope recorded."}</p>
      {project.scope && project.description && <p className="note-block">{project.scope}</p>}
      {project.communication_notes && <p className="note-block">{project.communication_notes}</p>}
      {canWrite(member) && <Disclosure title="Edit project"><ProjectForm path={path} data={data} clientId={client.id} project={project} /></Disclosure>}
    </Panel>
    {handoff && deal && <HandoffChecklist handoff={handoff} project={project} client={client} deal={deal} data={data} member={member} path={path} />}
    <Panel title="Milestones"><MilestoneEditor data={data} project={project} path={path} writable={canWrite(member)} /></Panel>
    <Panel title="Project tasks and activity">
      {data.tasks.filter(task => task.project_id === project.id).map(task => <div className="line-item" key={task.id}><Link href="/tasks">{task.title}</Link><Badge>{task.completed ? "Complete" : dateLabel(task.due_on)}</Badge></div>)}
      {data.activities.filter(row => row.project_id === project.id).map(row => <div className="line-item" key={row.id}><p>{row.body}</p><small>{dateLabel(row.occurred_at)}</small></div>)}
      {canWrite(member) && <><Disclosure title="Add project task" add><TaskForm path={path} data={data} companyId={client.company_id} projectId={project.id} /></Disclosure>
        <Disclosure title="Record project activity" add><ActivityForm path={path} data={data} companyId={client.company_id} projectId={project.id} /></Disclosure></>}
    </Panel>
    <Panel title="Related websites">
      {data.sites.filter(site => site.project_id === project.id).map(site => <div className="line-item" key={site.id}><Link href={`/sites/${site.id}`}>{site.name}</Link></div>)}
      {canWrite(member) && <Disclosure title="Register website" add><SiteForm path={path} data={data} clientId={client.id} projectId={project.id} /></Disclosure>}
    </Panel></div>
  </>;
}
export function Settings({ data, member, demo }: { data:Snapshot; member:Member; demo:boolean }) {
  return <><PageTitle title="Settings" copy="Review workspace membership and the support plan catalog."/>
    <div className="split">
      <Panel title="Team access" desc={demo ? "Local preview roles." : "Manage invitations and membership through the private Supabase project."}>
        {data.members.map(item => <div className="line-item" key={item.user_id}><span>{item.display_name}{item.user_id === member.user_id ? " (you)" : ""}</span><Badge>{roles[item.role]}</Badge></div>)}
        {!demo && <Disclosure title="Change password"><form className="form-grid" action={changePassword}>
          <label className="field">Current password<input type="password" name="current" autoComplete="current-password" maxLength={256} required /></label>
          <label className="field">New password<input type="password" name="password" autoComplete="new-password" minLength={12} maxLength={256} required /></label>
          <label className="field">Confirm new password<input type="password" name="confirm" autoComplete="new-password" maxLength={256} required /></label>
          <div className="form-submit"><button className="button primary">Update password</button></div>
        </form></Disclosure>}
      </Panel>
      <Panel title="Support plan catalog" desc="Proposed coverage. Record the client’s approved agreement in their account.">
        {data.plans.map(plan => <div className="line-item" key={plan.id}><div><strong>{plan.name}</strong><small>{String(plan.proposed_terms.coverage ?? "")}</small></div><span>{plan.proposed_terms.starts_at ? "From " : ""}{money(plan.starting_cents)} CAD/mo</span></div>)}
      </Panel>
    </div>
  </>;
}
