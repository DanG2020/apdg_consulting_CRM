import { randomUUID } from "node:crypto";
import { dateLabel, projectStages, stages, type Company, type Contact, type Client, type Deal, type Lead, type Project, type Site, type Snapshot } from "../lib/model";
import { Disclosure, Field, Form, options, owners } from "./ui";

export const verificationLabels = { unverified:"Unverified", partial:"Partially verified", verified:"Verified" };

export function ProspectReviewForm({ path, company }: { path: string; company: Company }) {
  return <Form command="prospect-review" path={path} values={{ id:company.id }} label="Save verification">
    <Field name="verification" label="Verification status" value={company.verification} options={options(verificationLabels)} />
    <Field name="source_urls" label="Source URLs" value={company.source_urls.join("\n")} hint="Add one URL per line. Mark a prospect Verified only after checking the evidence. Verified status requires a source URL." long />
  </Form>;
}

export function CompanyForm({ path, data, company }: { path: string; data: Snapshot; company?: Company }) {
  return <Form command="company" path={path} values={{ id:company?.id }} label="Save company">
    <Field name="name" label="Business name" value={company?.name} required />
    <Field name="website" label="Website" type="url" value={company?.website} />
    <Field name="industry" label="Industry" value={company?.industry} />
    <Field name="category" label="Business category" value={company?.category} />
    <Field name="city" label="City" value={company?.city} />
    <Field name="region" label="Region" value={company?.region} />
    <Field name="province" label="Province" value={company?.province ?? "ON"} />
    <Field name="owner_id" label="Assigned owner" value={company?.owner_id} options={owners(data.members)} />
    <Field name="company_size" label="Verified company size" value={company?.company_size} />
    <Field name="source" label="Lead source" value={company?.source} />
    <Field name="researched_on" label="Research date" type="date" value={company?.researched_on} />
    {company?.prospect_research?.file_name && <Field name="prospect_priority" label="Review priority" value={company.prospect_priority} options={options({"":"No priority assigned",high:"High",normal:"Normal",low:"Low"})} hint="Your priority is separate from the original fit category." />}
    <Field name="verification" label="Verification" value={company?.verification ?? "unverified"} options={options(verificationLabels)} />
    <Field name="ecommerce" label="Ecommerce observed" value={company?.ecommerce ?? "unknown"} options={options({unknown:"Unknown",observed:"Observed",not_observed:"Not observed"})} />
    <Field name="tags" label="Tags" value={company?.tags.join(", ")} hint="Separate tags with commas." />
    <Field name="latitude" label="Latitude" type="number" step="any" value={company?.latitude} />
    <Field name="longitude" label="Longitude" type="number" step="any" value={company?.longitude} />
    <Field name="coordinate_source" label="Coordinate source URL" type="url" value={company?.coordinate_source} hint="Required when entering coordinates." />
    <Field name="source_urls" label="Source URLs" value={company?.source_urls.join("\n")} hint="One URL per line. Record a source before marking facts verified." long />
    <Field name="notes" label="Company notes" value={company?.notes} long />
    <Field name="ai_findings" label="AI findings (unverified)" value={company?.ai_findings} hint="Keep AI inferences here until a person verifies the evidence." long />
  </Form>;
}
export function ContactForm({ path, company, contact }: { path: string; company: Company; contact?: Contact }) {
  return <Form command="contact" path={path} values={{ company_id:company.id,id:contact?.id }} label="Save contact">
    <Field name="name" label="Contact name" required value={contact?.name} /><Field name="role" label="Role" value={contact?.role} />
    <Field name="email" label="Business email" type="email" value={contact?.email} /><Field name="phone" label="Business phone" type="tel" value={contact?.phone} />
    <Field name="preferred_channel" label="Preferred channel" value={contact?.preferred_channel ?? "none"} options={options({none:"Unspecified",email:"Email",phone:"Phone",meeting:"Meeting"})} />
    <Field name="source" label="Contact source" value={contact?.source} />
    <Field name="eligibility_notes" label="Outreach eligibility and consent notes" hint="Record the basis, date, and any opt-out. A contact record by itself does not establish permission." value={contact?.eligibility_notes} long />
  </Form>;
}
export function LeadForm({ path, data, company }: { path: string; data: Snapshot; company?: Company }) {
  return <Form command="lead" path={path} label="Create opportunity" values={{ request_id:randomUUID(), ...(company ? {company_id:company.id} : {}) }}>
    {!company && <Field name="company_id" label="Company" required options={[["","Choose a company"],...data.companies.map(row => [row.id,row.name] as [string,string])]} />}
    <Field name="title" label="Opportunity name" required value={company ? company.name + " opportunity" : ""} />
    <Field name="value_cents" label="Estimated value (CAD)" type="number" step=".01" />
    <Field name="owner_id" label="Assigned owner" options={owners(data.members)} />
    <Field name="next_action" label="Next action" required value="Review sources and qualify" />
    <Field name="follow_up_on" label="Follow-up date" type="date" />
  </Form>;
}
export function DealForm({ path, data, deal }: { path: string; data: Snapshot; deal: Deal }) {
  return <Form command="deal" path={path} values={{ id:deal.id }} label="Save opportunity">
    <Field name="title" label="Opportunity name" value={deal.title} required />
    <Field name="stage" label="Pipeline stage" value={deal.stage} options={options(stages)} />
    <Field name="value_cents" label="Deal value (CAD)" type="number" step=".01" value={deal.value_cents / 100} />
    <Field name="owner_id" label="Assigned owner" value={deal.owner_id} options={owners(data.members)} />
    <Field name="primary_contact_id" label="Primary contact" value={deal.primary_contact_id} options={[["","Unspecified"],...data.contacts.filter(item => item.company_id === deal.company_id).map(item => [item.id,item.name] as [string,string])]} />
    <Field name="next_action" label="Next action" value={deal.next_action} required />
    <Field name="follow_up_on" label="Follow-up date" type="date" value={deal.follow_up_on} />
    <Field name="lost_reason" label="Lost reason" value={deal.lost_reason} long hint="Required when moving to Lost." />
  </Form>;
}
export function QualificationForm({ path, lead }: { path: string; lead: Lead }) {
  return <Form command="qualification" path={path} values={{ id:lead.id }} label="Save qualification">
    <Field name="problem" label="Potential business problem" value={lead.problem} long hint="Record a hypothesis until a source or conversation confirms it." />
    <Field name="evidence" label="Supporting evidence" value={lead.evidence} long />
    <Field name="possible_service" label="Possible APDG service" value={lead.possible_service} />
    <Field name="confidence" label="Confidence" value={lead.confidence} options={options({unknown:"Unknown",low:"Low",medium:"Medium",high:"High"})} />
    <Field name="priority" label="Priority" value={lead.priority} options={options({low:"Low",normal:"Normal",high:"High"})} />
    <Field name="contactability" label="Contactability" value={lead.contactability} options={options({unknown:"Unknown",channel_found:"Channel found",reviewed:"Reviewed",do_not_contact:"Do not contact"})} />
    <Field name="discovery_questions" label="Discovery questions" value={lead.discovery_questions} long />
  </Form>;
}
export function ProspectCallForm({ path, companyId, queued = false }: { path:string; companyId:string; queued?:boolean }) {
  return <Form command="prospect-call" path={path} values={{ company_id:companyId, request_id:queued ? companyId : randomUUID() }}
    label={queued ? "Save call and continue" : "Save call"}>
    <Field name="outcome" label="Call outcome" options={options({
      "":"Choose outcome", connected:"Spoke with someone", voicemail:"Left voicemail", "no-answer":"No answer",
      "not-interested":"Not interested", "wrong-number":"Wrong number",
    })} required />
    <Field name="due_on" label="Follow-up date" type="date" hint="Optional. Studio assigns the follow-up to you." />
    <Field name="next_action" label="Follow-up action" hint="Leave blank to use Call back." />
    <Field name="note" label="Call notes" long />
  </Form>;
}

export function ProspectOptOutForm({ path, companyId, phone }: { path:string; companyId:string; phone?:string }) {
  return <Disclosure title="Do not contact">
    <p className="muted">Record an opt-out and remove the company from active outreach, including pending sales follow-ups.</p>
    <Form command="prospect-outreach" path={path} values={{ company_id:companyId, outreach:"do-not-contact" }} label="Confirm do not contact">
      <Field name="phone" label="Phone number the opt-out applies to" value={phone} type="tel" />
      <Field name="note" label="Opt-out note" long />
    </Form>
  </Disclosure>;
}

export function ActivityForm({ path, data, companyId, dealId, projectId }: { path: string; data: Snapshot; companyId:string; dealId?:string; projectId?:string }) {
  return <Form command="activity" path={path} values={{ company_id:companyId,deal_id:dealId,project_id:projectId }} label="Record activity">
    <Field name="kind" label="Activity type" value="call" options={options({call:"Call",meeting:"Meeting",email:"Email",note:"Note"})} />
    <Field name="contact_id" label="Contact" options={[["","No specific contact"],...data.contacts.filter(item => item.company_id === companyId).map(item => [item.id,item.name] as [string,string])]} />
    <Field name="body" label="Conversation notes" long required />
  </Form>;
}
export function TaskForm({ path, data, companyId, dealId, projectId }: { path: string; data: Snapshot; companyId?:string; dealId?:string; projectId?:string }) {
  return <Form command="task" path={path} values={{ ...(companyId ? {company_id:companyId} : {}),deal_id:dealId,project_id:projectId }} label="Create task">
    {!companyId && <Field name="company_id" label="Company" required options={[["","Choose a company"],...data.companies.map(item => [item.id,item.name] as [string,string])]} />}
    <Field name="title" label="Task name" required /><Field name="due_on" label="Due date" type="date" required />
    <Field name="owner_id" label="Assignee" options={owners(data.members)} /><Field name="description" label="Task notes" long />
  </Form>;
}
export function ClientForm({ path, data, client }: { path: string; data: Snapshot; client:Client }) {
  return <Form command="client" path={path} values={{ id:client.id }} label="Save client details">
    <Field name="primary_contact_id" label="Primary contact" value={client.primary_contact_id} options={[["","Unspecified"],...data.contacts.filter(item => item.company_id === client.company_id).map(item => [item.id,item.name] as [string,string])]} />
    <Field name="owner_id" label="Account owner" options={owners(data.members)} value={client.owner_id} />
    <Field name="contract_url" label="Contract reference URL" type="url" value={client.contract_url} />
    <Field name="support_plan_id" label="Support plan" value={client.support_plan_id} options={[["","None"],...data.plans.map(plan => [plan.id,plan.name] as [string,string])]} />
    <Field name="support_start" label="Support start" type="date" value={client.support_start} />
    <Field name="renewal_on" label="Renewal date" type="date" value={client.renewal_on} />
    <Field name="support_terms" label="Agreed support terms" long value={client.support_terms} hint="Covered sites and checks, hours, reply targets, included time, exclusions, rates, fees, renewal and cancellation." />
  </Form>;
}
export function ProjectForm({ path, data, clientId, project }: { path: string; data: Snapshot; clientId?:string; project?:Project }) {
  return <Form command="project" path={path} values={{ id:project?.id, ...(clientId ? {client_id:clientId} : {}) }} label="Save project">
    {!clientId && <Field name="client_id" label="Client" value={project?.client_id} required options={[["","Choose a client"],...data.clients.map(item => [item.id,data.companies.find(company => company.id === item.company_id)?.name ?? "Client"] as [string,string])]} />}
    <Field name="name" label="Project name" required value={project?.name} /><Field name="stage" label="Delivery stage" value={project?.stage ?? "discovery"} options={options(projectStages)} />
    <Field name="owner_id" label="Project owner" options={owners(data.members)} value={project?.owner_id} />
    <Field name="due_on" label="Due date" type="date" value={project?.due_on} />
    <Field name="document_url" label="Document or project URL" type="url" value={project?.document_url} />
    <Field name="description" label="Description" long value={project?.description} /><Field name="scope" label="Scope summary" long value={project?.scope} />
    <Field name="communication_notes" label="Client communications notes" long value={project?.communication_notes} />
  </Form>;
}
export function SiteForm({ path, data, clientId, projectId, site }: { path: string; data: Snapshot; clientId?:string; projectId?:string; site?:Site }) {
  return <Form command="site" path={path} values={{ id:site?.id,...(clientId ? {client_id:clientId} : {}),...(projectId ? {project_id:projectId} : {}) }} label="Save website">
    {!clientId && <Field name="client_id" label="Client" required options={[["","Choose a client"],...data.clients.map(item => [item.id,data.companies.find(company => company.id === item.company_id)?.name ?? "Client"] as [string,string])]} />}
    {!projectId && clientId && <Field name="project_id" label="Associated project" value={site?.project_id} options={[["","Unassigned"],...data.projects.filter(item => item.client_id === clientId).map(item => [item.id,item.name] as [string,string])]} />}
    <Field name="name" label="Site name" required value={site?.name} /><Field name="url" label="Website URL" type="url" required value={site?.url} />
    <Field name="hosting" label="Hosting provider" value={site?.hosting} /><Field name="domain_owner" label="Domain owner" value={site?.domain_owner} />
    <Field name="tech_stack" label="Technology stack" value={site?.tech_stack} /><Field name="health_url" label="Health endpoint URL" type="url" value={site?.health_url} />
    <Field name="expected_text" label="Expected page text" value={site?.expected_text} />
    <label className="checkbox"><input type="checkbox" name="tls_check" defaultChecked={site?.tls_check ?? true} />Include TLS check in enrollment</label>
  </Form>;
}
export function MilestoneEditor({ path, project, data, writable }: { path:string; project:Project; data:Snapshot; writable:boolean }) {
  const rows = data.milestones.filter(item => item.project_id === project.id);
  return <div className="stack">{rows.map(item => <div className="line-item" key={item.id}><div><strong>{item.title}</strong><small>{dateLabel(item.due_on)} · {item.completed ? "Complete" : "Open"}</small></div>
    {writable && <Form command="milestone-toggle" path={path} values={{id:item.id,completed:String(!item.completed)}} label={item.completed ? "Reopen" : "Complete"} compact />}</div>)}
    {!rows.length && <p className="empty">No milestones recorded.</p>}
    {writable && <Disclosure title="Add milestone" add><Form command="milestone" path={path} values={{project_id:project.id}} label="Add milestone"><Field name="title" label="Milestone name" required /><Field name="due_on" label="Milestone due date" type="date" /></Form></Disclosure>}
  </div>;
}
