import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { isPrimeResearch, verificationQueue, type Snapshot } from "../lib/model";
import { Badge, Disclosure, Empty, External, PageTitle, Panel, TextLink } from "./ui";
import { VerificationForm } from "./verification-form";

export function VerificationQueue({ data, selected }: { data:Snapshot; selected?:string }) {
  const queue = verificationQueue(data);
  const position = Math.max(0,queue.findIndex(item => item.company.id === selected));
  const current = queue[position];
  const next = queue[position + 1] ?? (position > 0 ? queue[0] : undefined);
  const title = (
    <PageTitle title="Verification queue" copy="Check source evidence one prospect at a time." back={["/leads","Prospects"]}>
      <TextLink href="/leads?review=1">View filtered list</TextLink>
    </PageTitle>
  );
  if (!current) return <>{title}<Panel title="You’re caught up"><Empty>No prospects are waiting for verification.</Empty></Panel></>;

  const { company, lead } = current;
  const research = company.prospect_research;
  const sources = [...new Set([research?.source_url,...company.source_urls].filter((url): url is string => Boolean(url)))];
  const location = [company.industry,company.city,company.province].filter(Boolean).join(" · ");
  const status = company.verification === "partial" ? "Partially verified" : "Needs verification";
  return <>
    {title}
    <section className="panel verification-current" aria-labelledby="verification-company">
      <div>
        <p className="muted">{position + 1} of {queue.length} pending</p>
        <h2 id="verification-company">{company.name}</h2>
        {location && <p className="muted">{location}</p>}
        <div className="title-actions">
          <Badge tone={company.verification === "partial" ? "amber" : "neutral"}>{status}</Badge>
          {company.prospect_priority === "high" && <Badge tone="blue">High priority</Badge>}
          {isPrimeResearch(company) && <Badge tone="blue">Prime research</Badge>}
          {lead?.contactability === "do_not_contact" && <Badge tone="rose">Do not contact</Badge>}
        </div>
      </div>
      <div className="title-actions">
        <Link className="button subtle" href={`/companies/${company.id}`}>Company record</Link>
        {next && <Link className="button subtle" href={`/verification?prospect=${next.company.id}`}>Skip for now<ArrowRight size={16} aria-hidden="true" /></Link>}
      </div>
    </section>
    <div className="split">
      <Panel title="Source evidence">
        {company.website && <p><External url={company.website}>Open company website</External></p>}
        {sources.length > 0 && <ul className="source-list verification-evidence">
          {sources.map(url => <li key={url}><External url={url}>{url}</External></li>)}
        </ul>}
        {!company.website && !sources.length && <Empty>No website or source links have been recorded.</Empty>}
        {(research?.findings || company.ai_findings) && <div className="verification-evidence">
          <h3>Reported findings</h3><p className="note-block">{research?.findings || company.ai_findings}</p>
        </div>}
        {research?.file_name && <Disclosure title="Research details">
          <dl className="facts verification-evidence">
            <dt>Source file</dt><dd>{[research.file_name,research.sheet_name,research.source_row ? `row ${research.source_row}` : ""].filter(Boolean).join(" · ")}</dd>
            {research.reported_date && <><dt>Reported date</dt><dd>{research.reported_date}</dd></>}
            {research.original_fit && <><dt>Original fit</dt><dd>{research.original_fit}</dd></>}
            {research.public_phone && <><dt>Reported phone</dt><dd>{research.public_phone}</dd></>}
          </dl>
          {research.fit_notes && <p className="note-block">{research.fit_notes}</p>}
        </Disclosure>}
      </Panel>
      <Panel title="Record verification">
        <VerificationForm company={{ id:company.id, verification:company.verification, source_urls:company.source_urls }} key={company.id} />
        <p className="muted">Record outreach eligibility separately on the company record.</p>
      </Panel>
    </div>
  </>;
}
