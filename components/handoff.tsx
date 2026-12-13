import { canSell, dateLabel, ownerName, type Client, type Deal, type DealHandoff, type Member, type Project, type Snapshot } from "../lib/model";
import { Badge, Disclosure, Empty, Field, Form, owners, Panel, TextLink } from "./ui";

export function StartHandoff({ deal, data, available }: { deal:Deal; data:Snapshot; available:DealHandoff[] | null }) {
  const path = `/deals/${deal.id}`;
  const staff = owners(data.members.filter(member => member.active && member.role !== "viewer"));
  const client = data.clients.find(item => item.company_id === deal.company_id);
  const existing = data.projects.filter(project => project.client_id === client?.id && project.scope.trim() &&
    staff.some(([id]) => id && id === project.owner_id) && !available?.some(handoff => handoff.project_id === project.id));
  return <Panel title="Delivery handoff" desc="Give the delivery owner the agreed scope and a checklist for approval, launch and renewal." id="delivery-handoff">
    {!available ? <Empty>Apply the delivery handoff migration to start a checklist.</Empty> : <>
      <Disclosure title="Assign a delivery project" add>
        <Form command="handoff-create" path={path} values={{ deal_id:deal.id }} label="Assign handoff">
          <Field name="scope" label="Agreed scope" hint="Include deliverables, exclusions and any commitments the delivery owner needs." long required />
          <Field name="owner_id" label="Delivery owner" options={[["","Choose a teammate"],...staff.slice(1)]} required />
          <Field name="target_on" label="Target launch" type="date" />
        </Form>
      </Disclosure>
      {existing.length > 0 && <Disclosure title="Use an existing project">
        <Form command="handoff-link" path={path} values={{ deal_id:deal.id }} label="Link delivery project">
          <Field name="project_id" label="Project" options={[["","Choose a project"],...existing.map(item => [item.id,item.name] as [string,string])]} required />
        </Form>
      </Disclosure>}
    </>}
  </Panel>;
}

export function HandoffChecklist({ handoff, project, client, deal, data, member, path }: {
  handoff:DealHandoff; project:Project; client:Client; deal:Deal; data:Snapshot; member:Member; path:string;
}) {
  const onProject = path.startsWith("/projects/");
  const deliveryOwner = data.members.find(item => item.user_id === project.owner_id && item.active);
  const renewal = handoff.renewal_not_required ? null : client.renewal_on;
  const items = [
    { label:"Scope", detail:project.scope.trim() ? "" : "Needs scope", complete:Boolean(project.scope.trim()) },
    { label:"Delivery owner", detail:deliveryOwner?.display_name ?? "Needs an owner", complete:Boolean(deliveryOwner) },
    { label:"Client approval", detail:handoff.approved_on ? dateLabel(handoff.approved_on) : "Awaiting approval", complete:Boolean(handoff.approved_on) },
    { label:"Launch", detail:handoff.launched_on ? `Launched ${dateLabel(handoff.launched_on)}` : project.due_on ? `Target ${dateLabel(project.due_on)}` : "Target to confirm", complete:Boolean(handoff.launched_on) },
    { label:"Renewal", detail:handoff.renewal_not_required ? "No renewal for this project" : renewal ? dateLabel(renewal) : "To confirm", complete:handoff.renewal_not_required || Boolean(renewal) },
  ];
  const completed = items.filter(item => item.complete).length;
  return <Panel title="Delivery handoff" desc={`${completed} of ${items.length} steps recorded · Started by ${ownerName(data.members,handoff.created_by)}`} id="delivery-handoff"
    action={<TextLink href={onProject ? `/deals/${deal.id}` : `/projects/${project.id}`}>{onProject ? "Won opportunity" : "Delivery project"}</TextLink>}>
    <ul className="handoff-steps">
      {items.map(item => <li className="line-item" key={item.label}>
        <div className="line-copy"><strong>{item.label}</strong>{item.detail && <small>{item.detail}</small>}</div>
        <Badge tone={item.complete ? "green" : "neutral"}>{item.complete ? "Recorded" : "Open"}</Badge>
      </li>)}
    </ul>
    {!onProject && project.scope.trim() && <Disclosure title="Read agreed scope"><p className="note-block">{project.scope}</p></Disclosure>}
    {handoff.approval_reference && <p className="handoff-reference"><strong>Approval reference</strong> {handoff.approval_reference}</p>}
    {canSell(member) && <Disclosure title="Update delivery checklist">
      <Form command="handoff-update" path={path} values={{ id:handoff.id, revision:String(handoff.revision) }} label="Save checklist">
        <Field name="approved_on" label="Client approved on" type="date" value={handoff.approved_on} />
        <Field name="approval_reference" label="Approval reference" value={handoff.approval_reference} hint="For example, the signed proposal or approval email." />
        <Field name="launched_on" label="Actual launch date" type="date" value={handoff.launched_on} />
        <Field name="renewal_mode" label="Renewal for this project" value={handoff.renewal_not_required ? "none" : "account"} options={[["account","Use account renewal"],["none","No renewal for this project"]]} />
        <Field name="renewal_on" label="Set account renewal date" type="date" hint="Updates the date in the client account. Leave blank to keep its current date." />
      </Form>
    </Disclosure>}
  </Panel>;
}
