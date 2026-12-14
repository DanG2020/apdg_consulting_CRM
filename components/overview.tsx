import Link from "next/link";
import { Bell, CalendarDays, CircleDollarSign, ClipboardCheck, FolderKanban, Globe2, Plus } from "lucide-react";
import { canSell, dateLabel, isActiveFollowUp, money, outreachStatuses, ownerName, projectStages, stages, today, type DealHandoff, type Member, type Snapshot } from "../lib/model";
import type { HealthData } from "../lib/monitoring";
import type { SalesInbox } from "../lib/referrals";
import { Badge, Disclosure, Empty, Field, Form, PageTitle, Panel, TextLink, owners } from "./ui";

export function Overview({ data, member, writable, health, inbox, handoffs }: { data: Snapshot; member: Member; writable: boolean; health: HealthData; inbox: SalesInbox | null; handoffs:DealHandoff[] | null }) {
  const day = today();
  const renewalWindow = new Date(day + "T00:00:00Z");
  renewalWindow.setUTCDate(renewalWindow.getUTCDate() + 30);
  const renewalCutoff = renewalWindow.toISOString().slice(0,10);
  const statuses = outreachStatuses(data);
  const upcoming = data.tasks.filter(task => isActiveFollowUp(task, statuses.get(task.company_id)));
  const due = upcoming.filter(task => task.due_on <= day);
  const open = data.deals.filter(item => !["won","lost"].includes(item.stage));
  const dealFollowUps = open.flatMap(deal => !statuses.has(deal.company_id) && deal.follow_up_on && deal.follow_up_on <= day &&
    !due.some(task => task.deal_id === deal.id && task.due_on === deal.follow_up_on && task.title === deal.next_action)
    ? [{ id:deal.id, date:deal.follow_up_on, task:null, deal }] : []);
  const queue = [
    ...due.map(task => ({ id:task.id, date:task.due_on, task, deal:null })),
    ...dealFollowUps,
  ].sort((a,b) => a.date.localeCompare(b.date));
  const renewals = data.clients.flatMap(client => client.renewal_on && client.renewal_on <= renewalCutoff
    ? [{ client, date:client.renewal_on }] : []).sort((a,b) => a.date.localeCompare(b.date));
  const staff = data.members.filter(item => item.role !== "viewer");
  const assignees = owners(staff).slice(1);
  const unassignedInquiries = inbox?.pending_count ?? 0;
  const assignedHandoffs = (handoffs ?? []).flatMap(handoff => {
    const project = data.projects.find(item => item.id === handoff.project_id);
    if (!project || project.owner_id !== member.user_id) return [];
    if (!project.scope.trim()) return [{ project, next:"Scope to record" }];
    if (!handoff.approved_on) return [{ project, next:"Awaiting client approval" }];
    if (!handoff.launched_on) return [{ project, next:project.due_on ? `Target launch · ${dateLabel(project.due_on)}` : "Target launch to confirm" }];
    const client = data.clients.find(item => item.id === handoff.client_id);
    return !handoff.renewal_not_required && !client?.renewal_on ? [{ project, next:"Renewal to confirm" }] : [];
  });
  const live = data.projects.filter(project => !["launched","support"].includes(project.stage));
  const cards = [
    { label:"Open pipeline (CAD)", value:money(open.reduce((total,row) => total + row.value_cents,0)), note:`${open.length} active opportunities`, Icon:CircleDollarSign, href:"/deals" },
    { label:"Follow-ups due", value:String(queue.length), note:`${upcoming.length} open tasks`, Icon:CalendarDays, href:"/tasks" },
    { label:"Active projects", value:String(live.length), note:`${data.clients.length} client ${data.clients.length === 1 ? "account" : "accounts"}`, Icon:FolderKanban, href:"/projects" },
    { label:"Registered sites", value:String(data.sites.length), note:"Website inventory", Icon:Globe2, href:"/sites" },
  ];
  return <>
    <PageTitle title={`Welcome, ${member.display_name.split(" ")[0]}`} copy="Here’s what needs attention across sales and delivery.">
      {writable && <Link href="/tasks?new=1" className="button subtle"><Plus size={16} aria-hidden="true" />New task</Link>}
      {canSell(member) && <Link href="/inbox" className="button primary">Open Inbox</Link>}
    </PageTitle>
    <div className="today-queue">
      <Panel title="Today" desc={dateLabel(day)} action={<TextLink href="/tasks">All follow-ups</TextLink>}>
        {unassignedInquiries > 0 && <div className="line-item">
          <div className="row-icon"><Bell size={16} aria-hidden="true" /></div>
          <div className="line-copy"><strong>{unassignedInquiries} website {unassignedInquiries === 1 ? "inquiry" : "inquiries"}</strong><small>Waiting for a follow-up assignment</small></div>
          <TextLink href="/inbox">Review Inbox</TextLink>
        </div>}
        {assignedHandoffs.slice(0,3).map(({project,next}) => <div className="line-item" key={project.id}>
          <div className="row-icon"><FolderKanban size={16} aria-hidden="true" /></div>
          <div className="line-copy"><strong>{project.name}</strong><small>{next}</small></div>
          <TextLink href={`/projects/${project.id}#delivery-handoff`}>Review handoff</TextLink>
        </div>)}
        {assignedHandoffs.length > 3 && <TextLink href="/projects">All delivery projects</TextLink>}
        {queue.slice(0,6).map(({id,date,task,deal}) => {
          const companyId = task?.company_id ?? deal?.company_id;
          const company = data.companies.find(item => item.id === companyId);
          const owner = task?.owner_id ?? deal?.owner_id;
          return <div className="today-task" key={id}>
            <div className="line-item">
              <div className="row-icon"><ClipboardCheck size={16} aria-hidden="true" /></div>
              <div className="line-copy">
                <strong>{task?.title ?? deal?.next_action}</strong>
                <small>{[company?.name,ownerName(data.members,owner)].filter(Boolean).join(" · ")}</small>
              </div>
              <Badge tone={date < day ? "rose" : "amber"}>{date < day ? "Overdue · " + dateLabel(date) : "Due today"}</Badge>
              {deal && <TextLink href={`/deals/${deal.id}`}>Open opportunity</TextLink>}
              {task && company && <TextLink href={`/companies/${company.id}`}>Company record</TextLink>}
              {task && writable && <Form command="task-finish" path="/overview" values={{ id }} label="Complete" accessibleLabel={`Complete ${task.title}`} compact />}
            </div>
            {task && writable && <Disclosure title="Complete and schedule next">
              <Form command="task-finish" path="/overview" values={{ id }} label="Complete and schedule">
                <Field name="title" label="Next action" required />
                <Field name="due_on" label="Due date" type="date" value={day} required />
                <Field name="owner_id" label="Assigned owner" value={staff.some(item => item.user_id === owner) ? owner : member.user_id} options={assignees} required />
              </Form>
            </Disclosure>}
          </div>;
        })}
        {queue.length > 6 && <div className="queue-footer">
          <span>{queue.length - 6} more due</span><Link href="/tasks">Follow-ups</Link><Link href="/deals?attention=1">Opportunities</Link>
        </div>}
        {renewals.slice(0,3).map(({client,date}) => <div className="line-item" key={client.id}>
          <div className="row-icon"><CalendarDays size={16} aria-hidden="true" /></div>
          <div className="line-copy"><strong>{data.companies.find(item => item.id === client.company_id)?.name ?? "Client"}</strong><small>Support renewal · {dateLabel(date)}</small></div>
          <TextLink href={`/clients/${client.id}`}>Open client</TextLink>
        </div>)}
        {renewals.length > 3 && <TextLink href="/clients">View all clients</TextLink>}
        {!unassignedInquiries && !assignedHandoffs.length && !queue.length && !renewals.length && <Empty>No follow-ups or upcoming renewals need your attention.</Empty>}
      </Panel>
    </div>
    {!data.companies.length && <div className="workspace-onboarding"><div><h2>Start with your first prospect</h2>
      <p>Import research from a spreadsheet or add a company by hand. Set a next action so the opportunity appears in your sales queue.</p></div>
      <TextLink href="/leads">Open Sales</TextLink></div>}
    <div className="metric-grid">{cards.map(({label,value,note,Icon,href}) => <Link className="metric" key={label} href={href}>
      <div><span>{label}</span><Icon size={19} aria-hidden="true" /></div><strong>{value}</strong><small>{note}</small>
    </Link>)}</div>
    <div className="dashboard-grid">
      <Panel title="Sales pipeline" action={<TextLink href="/deals">Open deals</TextLink>}>
        <div className="pipeline-summary">{Object.entries(stages).filter(([key]) => !["won","lost"].includes(key)).map(([key,label]) => {
          const count = open.filter(item => item.stage === key).length;
          return <Link href={`/deals?stage=${key}`} key={key}><span>{label}</span><span className="bar"><i style={{ width: count ? `${Math.max(10,count / Math.max(1,open.length) * 100)}%` : "0%" }} /></span><strong>{count}</strong></Link>;
        })}</div>
        {open.length > 0 && <TextLink href="/deals?attention=1">Review deals needing attention</TextLink>}
      </Panel>
      <Panel title="Recent activity" action={<TextLink href="/companies">Companies</TextLink>}>
        {data.activities.length ? data.activities.slice(0,5).map(activity => <div className="line-item" key={activity.id}>
          <div className="recent-dot" aria-hidden="true" /><div className="line-copy">
            <Link href={`/companies/${activity.company_id}`}><strong>{data.companies.find(company => company.id === activity.company_id)?.name}</strong></Link>
            <small>{activity.kind} · {activity.body}</small></div><span className="muted">{dateLabel(activity.occurred_at)}</span>
        </div>) : <Empty>Calls, meetings and notes will appear here.</Empty>}
      </Panel>
      <Panel title="Delivery work" action={<TextLink href="/projects">Open projects</TextLink>}>
        {live.slice(0,5).map(project=><div className="line-item" key={project.id}><div className="line-copy"><Link href={`/projects/${project.id}`}><strong>{project.name}</strong></Link><small>{dateLabel(project.due_on)} · {ownerName(data.members,project.owner_id)}</small></div><Badge tone="blue">{projectStages[project.stage]}</Badge></div>)}
        {!live.length && <Empty>Projects appear here after client onboarding.</Empty>}
      </Panel>
      <Panel title="Site incidents" action={<TextLink href="/incidents">Open incident history</TextLink>}>
        {health.incidents.filter(item=>item.status !== "resolved").slice(0,5).map(item=>{
          const check = health.checks.find(check=>check.id===item.check_id);
          const site = data.sites.find(site=>site.id===check?.site_id);
          return <div className="line-item" key={item.id}><div className="line-copy"><strong>{site?.name ?? "Website incident"}</strong><small>{dateLabel(item.opened_at)}</small></div><Badge tone={item.recovered_at?"green":"rose"}>{item.recovered_at?"Recovered":"Needs attention"}</Badge></div>;
        })}
        {!health.incidents.some(item=>item.status!=="resolved") && <Empty>{health.checks.some(check=>check.enabled) ? "No open incidents in Studio." : "No provider checks connected yet."}</Empty>}
      </Panel>
    </div>
  </>;
}
