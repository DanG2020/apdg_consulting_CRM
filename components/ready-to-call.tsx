import Link from "next/link";
import { ArrowRight, Phone } from "lucide-react";
import { nextReadyProspect, readyToCallQueue, type Snapshot } from "../lib/model";
import { ProspectCallForm, ProspectOptOutForm } from "./forms";
import { Badge, Empty, External, Form, PageTitle, Panel, TextLink } from "./ui";

const path = "/ready-to-call";

export function ReadyToCall({ data, selected }: { data:Snapshot; selected?:string }) {
  const queue = readyToCallQueue(data);
  const position = Math.max(0,queue.findIndex(({company}) => company.id === selected));
  const current = queue[position];
  const next = nextReadyProspect(queue,position);
  const title = (
    <PageTitle title="Ready to Call" copy="Make first calls to verified prospects with a business phone. Use Follow-ups for callbacks." back={["/leads","Prospects"]}>
      <TextLink href="/tasks">Open follow-ups</TextLink>
    </PageTitle>
  );
  if (!current) return <>{title}<Panel title="No first calls waiting">
    <Empty>Verified prospects with a business phone appear here when they have no call on record or pending follow-up.</Empty>
    <TextLink href="/verification">Open verification queue</TextLink>
  </Panel></>;

  const { company, phone, phoneSource } = current;
  const location = [company.industry,company.city,company.province].filter(Boolean).join(" · ");
  const source = company.source_urls[0] || company.prospect_research?.source_url;
  const findings = company.prospect_research?.findings || company.ai_findings;
  return <>
    {title}
    <section className="panel verification-current" aria-labelledby="ready-company">
      <div>
        <p className="muted">{position + 1} of {queue.length} ready</p>
        <h2 id="ready-company">{company.name}</h2>
        {location && <p className="muted">{location}</p>}
      </div>
      <div className="title-actions">
        <Link className="button subtle" href={`/companies/${company.id}`}>Company record</Link>
        {next && <Link className="button subtle" href={`${path}?prospect=${next}`}>Skip for now<ArrowRight size={16} aria-hidden="true" /></Link>}
      </div>
    </section>
    <div className="split" key={company.id}>
      <Panel title="Business phone" action={<Badge tone="green">Verified prospect</Badge>}>
        <div className="stack">
          <div><a className="button primary" href={phone.href}><Phone size={16} aria-hidden="true" />{phone.display}</a>
            <p className="muted">{phoneSource}. Confirm the number and outreach eligibility before dialing.</p>
          </div>
          <div className="title-actions">
            {company.website && <External url={company.website}>Company website</External>}
            {source && <External url={source}>Source evidence</External>}
          </div>
          {findings && <div><strong>Research notes</strong><p className="note-block">{findings}</p></div>}
          <ProspectOptOutForm path={path} companyId={company.id} phone={phone.display} />
          <Form command="prospect-outreach" path={path} values={{ company_id:company.id, outreach:"archive" }} label="Archive prospect" compact />
        </div>
      </Panel>
      <Panel title="Log call">
        <ProspectCallForm path={path} companyId={company.id} queued />
      </Panel>
    </div>
  </>;
}
