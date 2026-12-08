import Link from "next/link";
import { Bell, CalendarDays, CircleDollarSign, ClipboardCheck, FolderKanban, Globe2, Plus, Target } from "lucide-react";
import { dateLabel, money, ownerName, projectStages, stages, today, type Snapshot } from "../lib/model";
import type { HealthData } from "../lib/monitoring";
import { Badge, Empty, PageTitle, Panel, TextLink } from "./ui";

export function Overview({ data, firstName, writable, health }: { data: Snapshot; firstName: string; writable: boolean; health: HealthData }) {
  const day = today();
  const now = new Date();
  const quietCutoff = new Date(now.setDate(now.getDate() - 14)).toISOString();
  const upcoming = data.tasks.filter(task => !task.completed);
  const due = upcoming.filter(task => task.due_on <= day);
  const open = data.deals.filter(item => !["won","lost"].includes(item.stage));
  const attention = open.filter(item => (item.follow_up_on && item.follow_up_on <= day)
    || (data.activities.find(activity => activity.deal_id === item.id)?.occurred_at ?? item.created_at) < quietCutoff);
  const live = data.projects.filter(project => !["launched","support"].includes(project.stage));
  const cards = [
    { label:"Open pipeline (CAD)", value:money(open.reduce((total,row) => total + row.value_cents,0)), note:`${open.length} active opportunities`, Icon:CircleDollarSign, href:"/deals" },
    { label:"Follow-ups due", value:String(due.length), note:`${upcoming.length} open tasks`, Icon:CalendarDays, href:"/tasks" },
    { label:"Active projects", value:String(live.length), note:`${data.clients.length} client ${data.clients.length === 1 ? "account" : "accounts"}`, Icon:FolderKanban, href:"/projects" },
    { label:"Registered sites", value:String(data.sites.length), note:"Website inventory", Icon:Globe2, href:"/sites" },
  ];
  return <>
    <PageTitle title={`Welcome, ${firstName}`} copy="Here’s what needs attention across sales and delivery.">
      {writable && <Link href="/tasks?new=1" className="button subtle"><Plus size={16} aria-hidden="true" />New task</Link>}
      <Link href="/leads" className="button primary"><Target size={16} aria-hidden="true" />Review leads</Link>
    </PageTitle>
    {!data.companies.length && <div className="workspace-onboarding"><div><h2>Start with your first prospect</h2>
      <p>Import research from a spreadsheet or add a company by hand. Set a next action so the opportunity appears in your sales queue.</p></div>
      <TextLink href="/leads">Open Sales</TextLink></div>}
    <div className="metric-grid">{cards.map(({label,value,note,Icon,href}) => <Link className="metric" key={label} href={href}>
      <div><span>{label}</span><Icon size={19} aria-hidden="true" /></div><strong>{value}</strong><small>{note}</small>
    </Link>)}</div>
    <div className="dashboard-grid">
      <Panel title="Priority queue" action={<TextLink href="/tasks">View tasks</TextLink>}>
        {upcoming.length ? upcoming.slice(0,5).map(task => <div className="line-item" key={task.id}>
          <div className="row-icon"><ClipboardCheck size={16} aria-hidden="true" /></div>
          <div className="line-copy"><Link href="/tasks"><strong>{task.title}</strong></Link><small>{data.companies.find(company => company.id === task.company_id)?.name} · {ownerName(data.members,task.owner_id)}</small></div>
          <Badge tone={task.due_on < day ? "rose" : task.due_on === day ? "amber" : "blue"}>{task.due_on < day ? "Overdue" : task.due_on === day ? "Today" : dateLabel(task.due_on)}</Badge>
        </div>) : <Empty>No open tasks. Add a follow-up when a prospect needs a reply.</Empty>}
        {attention.length > 0 && <div className="queue-footer"><Bell size={16} aria-hidden="true" /><span>{attention.length} {attention.length === 1 ? "opportunity needs" : "opportunities need"} attention.</span><Link href="/deals?attention=1">Review</Link></div>}
      </Panel>
      <Panel title="Sales pipeline" action={<TextLink href="/deals">Open deals</TextLink>}>
        <div className="pipeline-summary">{Object.entries(stages).filter(([key]) => !["won","lost"].includes(key)).map(([key,label]) => {
          const count = open.filter(item => item.stage === key).length;
          return <Link href={`/deals?stage=${key}`} key={key}><span>{label}</span><span className="bar"><i style={{ width: count ? `${Math.max(10,count / Math.max(1,open.length) * 100)}%` : "0%" }} /></span><strong>{count}</strong></Link>;
        })}</div>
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
