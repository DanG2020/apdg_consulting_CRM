import { notFound } from "next/navigation";
import { requireSession } from "../../../lib/access";
import { canSell, canWrite } from "../../../lib/model";
import { Referrals } from "../../../components/referrals";
import { Inbox } from "../../../components/inbox";
import { VerificationQueue } from "../../../components/verification";
import { ReadyToCall } from "../../../components/ready-to-call";
import { Overview } from "../../../components/overview";
import { Companies, CompanyRecord, Deals, DealRecord, Leads } from "../../../components/sales";
import { ClientRecord, Clients, ProjectRecord, Projects, Settings, Tasks } from "../../../components/delivery";
import { Incidents, SiteHealth, SiteHealthRecord } from "../../../components/site-health";
import { Empty, Flash, PageTitle, Panel, param, type Search } from "../../../components/ui";
import { activeMonitorProvider, pilotConfigured } from "../../../lib/provider-server";

export default async function StudioRoute({ params,searchParams }: { params:Promise<{segments:string[]}>; searchParams:Promise<Search> }) {
  const { store,member,demo } = await requireSession();
  const [{ segments },search] = await Promise.all([params,searchParams]);
  if (segments.length > 2) notFound();
  const [area,id] = segments;
  const [data,handoffs] = await Promise.all([
    store.snapshot(),
    area === "overview" || (id && ["deals","clients","projects"].includes(area)) ? store.handoffs() : null,
  ]);
  const now = new Date().getTime();
  const provider = activeMonitorProvider();
  const configured = !demo && pilotConfigured(provider);
  let content;
  if (id) {
    if (area === "companies") {
      const company = data.companies.find(row => row.id === id);
      if (company) content = <CompanyRecord data={data} member={member} company={company} />;
    } else if (area === "deals") {
      const deal = data.deals.find(row => row.id === id);
      if (deal) content = <DealRecord data={data} member={member} deal={deal} handoffs={handoffs} />;
    } else if (area === "clients") {
      const client = data.clients.find(row => row.id === id);
      if (client) content = <ClientRecord data={data} member={member} client={client} handoffs={handoffs} />;
    } else if (area === "projects") {
      const project = data.projects.find(row => row.id === id);
      if (project) content = <ProjectRecord data={data} member={member} project={project} handoffs={handoffs} />;
    } else if (area === "sites") {
      const site = data.sites.find(row => row.id === id);
      if (site) content = <SiteHealthRecord data={data} member={member} site={site} health={await store.health()} now={now} configured={configured} provider={provider} />;
    }
  } else {
    switch (area) {
      case "inbox":
        if (canSell(member)) content = <Inbox data={data} member={member} inbox={await store.salesInbox()} />;
        break;
      case "ready-to-call":
        if (canSell(member)) content = <ReadyToCall data={data} selected={param(search,"prospect")} />;
        break;
      case "verification":
        if (canSell(member)) content = <VerificationQueue data={data} selected={param(search,"prospect")} />;
        break;
      case "referrals": {
        if (!canSell(member)) break;
        const referrals = await store.referrals();
        content = referrals
          ? <Referrals data={data} member={member} referrals={referrals} />
          : <><PageTitle title="Referral Partners" /><Panel title="Setup pending">
              <Empty>Apply the referral database migration to enable the inquiry inbox and partner records.</Empty>
            </Panel></>;
        break;
      }
      case "overview": {
        const [health,inbox] = await Promise.all([store.health(), canSell(member) ? store.salesInbox() : null]);
        content = <Overview data={data} member={member} writable={canWrite(member)} health={health} inbox={inbox} handoffs={handoffs} />;
        break;
      }
      case "companies": content = <Companies data={data} member={member} search={search} />; break;
      case "leads": content = <Leads data={data} member={member} search={search} />; break;
      case "deals": content = <Deals data={data} search={search} />; break;
      case "tasks": content = <Tasks data={data} member={member} search={search} />; break;
      case "clients": content = <Clients data={data} />; break;
      case "projects": content = <Projects data={data} member={member} />; break;
      case "sites": content = <SiteHealth data={data} member={member} health={await store.health()} now={now} configured={configured} provider={provider} />; break;
      case "incidents": content = <Incidents data={data} member={member} health={await store.health()} siteId={param(search,"site")} />; break;
      case "settings": content = <Settings data={data} member={member} demo={demo} />; break;
    }
  }
  if (!content) notFound();
  return <><Flash search={search} />{content}</>;
}
