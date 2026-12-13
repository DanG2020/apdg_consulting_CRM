import Link from "next/link";
import { dateLabel, canSell, ownerName, today, type Member, type Snapshot } from "../lib/model";
import type { SalesInbox } from "../lib/referrals";
import { Badge, Disclosure, Empty, External, Field, Form, PageTitle, Panel, TextLink, owners } from "./ui";

const services: Record<string,string> = {
  "websites-ecommerce":"Websites & ecommerce",
  "integrations":"Integrations & automation",
  "custom-software":"Custom software",
  "analytics-ai":"Analytics & AI",
  "security":"Security",
  "support":"Ongoing support",
  "digital-assessment":"Digital assessment",
  "not-sure":"Not sure yet",
};

const sources: Record<string,string> = {
  "/contact":"Contact form",
  "/pricing":"Pricing page",
  "/demos/restaurant":"Restaurant demo",
  "/demos/retail":"Retail demo",
  "/demos/clinic":"Clinic demo",
};

export function Inbox({ inbox, data, member }: { inbox:SalesInbox | null; data:Snapshot; member:Member }) {
  const companyOptions: [string,string][] = data.companies.map(company => [
    company.id, [company.name, company.city].filter(Boolean).join(" · "),
  ]);
  const assignees = owners(data.members.filter(canSell)).slice(1);
  return <>
    <PageTitle title="Inbox" copy="Review website inquiries and give each one a clear next step.">
      <TextLink href="/referrals#referral-inbox">Partner applications and archive</TextLink>
    </PageTitle>
    {!inbox ? <Panel title="Setup pending"><Empty>Apply the sales workflow migration to open the inbox.</Empty></Panel> :
      <div className="workflow-stack">
        <Panel title="Needs follow-up" desc={inbox.pending_count > 50
          ? `Showing the oldest 50 of ${inbox.pending_count} inquiries`
          : `${inbox.pending_count} waiting for a follow-up assignment`}>
          {inbox.pending.length === 0 && <Empty>You’re caught up. New project inquiries will appear here.</Empty>}
          {inbox.pending.map(inquiry => {
            const matched = data.companies.find(company => company.id === inquiry.company_id);
            return <article className="inbox-inquiry" key={inquiry.id}>
              <div className="line-item">
                <div className="line-copy">
                  <h3>{inquiry.business || inquiry.person}</h3>
                  <small>{inquiry.business && inquiry.person + " · "}{sources[inquiry.source_route] ?? inquiry.source_route} · {dateLabel(inquiry.received_at)}</small>
                </div>
                {inquiry.partner_name && <Badge tone="blue">Referral · {inquiry.partner_name}</Badge>}
              </div>
              <Disclosure title="Read inquiry and assign follow-up">
                <dl className="facts">
                  <dt>Email</dt><dd><a href={`mailto:${inquiry.email}`}>{inquiry.email}</a></dd>
                  {inquiry.phone && <><dt>Phone</dt><dd>{inquiry.phone}</dd></>}
                  {inquiry.website && <><dt>Website</dt><dd><External url={inquiry.website}>{inquiry.website}</External></dd></>}
                  {inquiry.service && <><dt>Service</dt><dd>{services[inquiry.service] ?? inquiry.service}</dd></>}
                  {inquiry.budget && <><dt>Budget</dt><dd>{inquiry.budget}</dd></>}
                  {inquiry.start_date && <><dt>Preferred start</dt><dd>{dateLabel(inquiry.start_date)}</dd></>}
                </dl>
                <p className="note-block">{inquiry.description}</p>
                {matched && <TextLink href={`/companies/${matched.id}`}>{matched.name}</TextLink>}
                <Form command="inquiry-triage" path="/inbox" values={{ id:inquiry.id, ...(matched ? { company_id:matched.id } : {}) }} label="Save and assign follow-up">
                  {!matched && <>
                    <Field name="company_id" label="Company" options={[["","Create a new company"],...companyOptions]} />
                    <Field name="company_name" label="New company name" value={inquiry.business || inquiry.person} hint="Used when creating a company." />
                  </>}
                  <Field name="owner_id" label="Follow-up owner" options={assignees} value={member.user_id} required />
                  <Field name="due_on" label="Due date" value={today()} type="date" required />
                  <Field name="next_action" label="Next action" value="Reply to website inquiry" required />
                </Form>
                {!inquiry.company_id && !inquiry.referral_id && <div className="inbox-secondary">
                  <Form command="referral" path="/inbox" values={{ op:"inquiry-archive", id:inquiry.id }} label="Archive inquiry" accessibleLabel={`Archive inquiry from ${inquiry.business || inquiry.person}`} compact />
                </div>}
              </Disclosure>
            </article>;
          })}
        </Panel>
        {inbox.recent.length > 0 && <Panel title="Recently assigned">
          {inbox.recent.map(inquiry => {
            const task = data.tasks.find(item => item.id === inquiry.triage_task_id);
            return <div className="line-item" key={inquiry.id}>
              <div className="line-copy">
                <Link href={`/companies/${inquiry.company_id}`}><strong>{inquiry.business || inquiry.person}</strong></Link>
                {task && <small>{task.title} · {ownerName(data.members,task.owner_id)} · {dateLabel(task.due_on)}</small>}
              </div>
              <Badge tone={task?.completed ? "green" : "blue"}>{task?.completed ? "Completed" : "Assigned"}</Badge>
            </div>;
          })}
        </Panel>}
      </div>}
  </>;
}
