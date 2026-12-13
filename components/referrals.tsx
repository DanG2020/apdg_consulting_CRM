import Link from "next/link";
import type { ReactNode } from "react";
import { type ReferralSnapshot } from "../lib/referrals";
import { canSell, dateLabel, money, type Member, type Snapshot } from "../lib/model";
import { Badge, Disclosure, Empty, External, Field, Form, options, PageTitle, Panel } from "./ui";

const path = "/referrals";
const publicSite = "https://apdgconsulting.ca";
const partnerStatuses = { active:"Active", paused:"Paused", inactive:"Inactive" };
const labels: Record<string,string> = {
  pending:"Pending eligibility review", pending_review:"Pending eligibility review",
  pending_eligibility:"Pending eligibility review", estimated:"Estimated",
  eligible:"Eligible", approved:"Approved for payment", paid:"Paid",
  rejected:"Rejected", reversed:"Reversed", validated:"Referral code matched",
  claimed:"Referral claimed", none:"Direct inquiry", manual:"Manual introduction",
  duplicate:"Duplicate introduction", existing:"Existing company", self_referral:"Possible self-referral",
  website:"Website inquiry", direct:"Direct inquiry", restaurant:"Restaurant", retail:"Clothing and retail", clinic:"Naturopathic Clinic",
  receipt:"Receipt", refund:"Refund", approve:"Commission approved", register:"Introduction registered",
};

function label(value?: string | null) {
  if (!value) return "Not recorded";
  const words = value.replaceAll("_"," ").replaceAll("-"," ");
  return labels[value] ?? (words.charAt(0).toUpperCase() + words.slice(1));
}

type Choices = [string,string][];
type Inquiry = ReferralSnapshot["inquiries"][number];

function InquiryRecord({ inquiry, partnerName, children }: { inquiry:Inquiry; partnerName?:string; children:ReactNode }) {
  return <article className="contact-record" id={`inquiry-${inquiry.id}`}>
    <div className="line-item">
      <div><strong>{inquiry.business||inquiry.person}</strong><small>{[inquiry.business ? inquiry.person : "",inquiry.email,dateLabel(inquiry.received_at)].filter(Boolean).join(" · ")}</small></div>
      <Badge tone={inquiry.referral_id?"green":"neutral"}>{inquiry.archived_at ? "Archived" : inquiry.referral_id ? "Introduction linked" : label(inquiry.attribution)}</Badge>
    </div>
    <dl className="facts">
      {inquiry.intent==="partner"&&<><dt>Inquiry type</dt><dd>Partner interest</dd></>}
      {inquiry.phone&&<><dt>Phone</dt><dd>{inquiry.phone}</dd></>}
      {inquiry.industry&&<><dt>Demo</dt><dd>{label(inquiry.industry)}</dd></>}
      {inquiry.source_route&&<><dt>Source</dt><dd>{inquiry.source_route}</dd></>}
      {partnerName&&<><dt>Partner</dt><dd>{partnerName}</dd></>}
      {inquiry.website&&<><dt>Business site</dt><dd><External url={inquiry.website}>{inquiry.website}</External></dd></>}
      {inquiry.archived_at&&<><dt>Archived on</dt><dd>{dateLabel(inquiry.archived_at)}</dd></>}
    </dl>
    {inquiry.description&&<p className="note-block">{inquiry.description}</p>}
    {children}
  </article>;
}

function InquiryArchiveForm({ inquiry, restore = false }: { inquiry:Inquiry; restore?:boolean }) {
  const action = restore ? "Restore inquiry" : "Archive inquiry";
  return <Form command="referral" path={path} values={{op:restore ? "inquiry-restore" : "inquiry-archive",id:inquiry.id}}
    compact label={action} accessibleLabel={action+" from "+(inquiry.business||inquiry.person)} />;
}

function RegisterForm({ partners, companies, deals, inquiry }: {
  partners: Choices; companies: Choices; deals?: Choices; inquiry?: Inquiry;
}) {
  const partner = partners.find(([id])=>id===inquiry?.partner_id);
  return <Form command="referral" path={path} values={{op:"register",inquiry_id:inquiry?.id,...(partner ? {partner_id:partner[0]} : {})}} label="Register introduction">
    {partner ? <p className="field wide muted">Referral partner from the inquiry · {partner[1]}</p>
      : <Field name="partner_id" label="Referral partner" required options={[["","Choose a partner"],...partners]} />}
    <Field name="company_id" label="CRM company" value={inquiry?.company_id} required options={[["","Choose an existing company"],...companies]} />
    {deals?.length ? <Field name="deal_id" label="Linked opportunity" options={[["","Link an opportunity later"],...deals]} hint="Select an opportunity for the company above." /> : null}
    {!inquiry && <Field name="referred_on" label="Introduction date" type="date" hint="For an earlier introduction, add a note documenting the date." />}
    <Field name="notes" label="Introduction evidence" long hint="Record who made the introduction and what the business agreed to share." />
  </Form>;
}

function ReceiptForm({ id, op }: { id:string; op:"receipt"|"refund" }) {
  return <Form command="referral" path={path} values={{op,id}} label={op==="refund" ? "Record refund" : "Record collected revenue"}>
    <Field name="amount" label={op==="refund" ? "Eligible amount refunded (CAD)" : "Eligible amount collected (CAD)"} type="number" step="0.01" required hint="Use a positive amount. Exclude taxes, pass-through costs, and ongoing care fees." />
    <Field name="reference" label={op==="refund" ? "Refund reference" : "Receipt reference"} required hint="Use a unique accounting reference for this transaction." />
    <Field name="note" label={op==="refund" ? "Refund note" : "Revenue note"} required long />
  </Form>;
}

export function Referrals({ data, referrals: snapshot, member }: { data:Snapshot; referrals:ReferralSnapshot; member:Member }) {
  if (!canSell(member)) return <><PageTitle title="Referral Partners" /><Panel title="Private sales workspace"><Empty>Referral records are available to sales and administrators.</Empty></Panel></>;
  const { partners, referrals, inquiries, archived_inquiries: archivedInquiries, events } = snapshot;
  const isAdmin = member.role === "admin";
  const companyNames = new Map(data.companies.map(company=>[company.id,company.name]));
  const dealsById = new Map(data.deals.map(deal=>[deal.id,deal]));
  const partnerNames = new Map(partners.map(partner=>[partner.id,partner.name]));
  const companyOptions = data.companies.map((company):[string,string]=>[company.id,company.name]);
  const dealOptions = data.deals.map((deal):[string,string]=>[deal.id,companyNames.get(deal.company_id) + " · " + deal.title]);
  const activePartners = partners.filter(partner=>partner.status==="active").map((partner):[string,string]=>[partner.id,partner.name]);
  const unlinkedInquiries = inquiries.filter(inquiry=>!inquiry.company_id);
  const total = referrals.reduce((sum,referral)=>({
    eligible:sum.eligible+(referral.eligible_cents??0),
    approved:sum.approved+(referral.status==="approved" ? referral.approved_cents??0 : 0),
    paid:sum.paid+(referral.paid_cents??0),
  }), {eligible:0,approved:0,paid:0});

  return <>
    <PageTitle title="Referral Partners" copy="Track introductions, match inquiries to companies, and review one-time commissions." />
    <div className="metric-grid">
      <a className="metric" href="#referral-inbox"><span>Inquiries to review</span><strong>{unlinkedInquiries.length}</strong><small>Match to an existing company</small></a>
      <a className="metric" href="#referral-register"><span>Eligible project receipts</span><strong>{money(total.eligible)}</strong><small>Collected revenue after refunds</small></a>
      <a className="metric" href="#referral-register"><span>Approved, unpaid</span><strong>{money(total.approved)}</strong><small>Check approval before sending funds</small></a>
      <a className="metric" href="#referral-register"><span>Recorded payouts</span><strong>{money(total.paid)}</strong><small>Paid commission history</small></a>
    </div>

    <div className="split">
      <Panel title="Partners" desc="Create and pause partners, and share an industry demo with a referral code.">
        <Disclosure title="Add a partner" add>
          <Form command="referral" path={path} values={{op:"partner-create"}} label="Create partner and generate code">
            <Field name="name" label="Partner name" required />
            <Field name="company" label="Partner company" />
            <Field name="email" label="Partner email" type="email" />
            <Field name="phone" label="Partner phone" type="tel" />
            <Field name="notes" label="Partner notes" long />
          </Form>
        </Disclosure>
        {partners.length ? partners.map(partner=>{
          const partnerReferrals=referrals.filter(referral=>referral.partner_id===partner.id);
          const linkedLeads=partnerReferrals.filter(referral=>referral.lead_id).length;
          const wins=partnerReferrals.filter(referral=>data.deals.some(deal=>deal.id===referral.deal_id&&deal.stage==="won")).length;
          const totals=partnerReferrals.reduce((sum,referral)=>({
            eligible:sum.eligible+(referral.eligible_cents??0),
            proposed:sum.proposed+(referral.proposed_cents??0),
            approved:sum.approved+(referral.approved_cents??0),
            paid:sum.paid+(referral.paid_cents??0),
          }),{eligible:0,proposed:0,approved:0,paid:0});
          const code=encodeURIComponent(partner.code);
          return <article className="contact-record" key={partner.id}>
            <div className="line-item"><div><strong>{partner.name}</strong><small>{[partner.company,partner.email,partner.phone].filter(Boolean).join(" · ") || "Contact details pending"}</small></div>
              <Badge tone={partner.status==="active"?"green":"neutral"}>{label(partner.status)}</Badge>
            </div>
            <dl className="facts">
              <dt>Referral code</dt><dd>{partner.code}</dd><dt>Joined</dt><dd>{dateLabel(partner.joined_on)}</dd>
              <dt>Activity</dt><dd>{partnerReferrals.length} introductions · {linkedLeads} linked leads · {wins} won</dd>
              <dt>Eligible receipts</dt><dd>{money(totals.eligible)}</dd><dt>Proposed commission</dt><dd>{money(totals.proposed)}</dd>
              <dt>Approved commission</dt><dd>{money(totals.approved)}</dd><dt>Paid commission</dt><dd>{money(totals.paid)}</dd>
            </dl>
            {partner.status==="active" && <div className="title-actions">
              <External url={publicSite+"/demos/restaurant?ref="+code}>Restaurant referral link</External>
              <External url={publicSite+"/demos/retail?ref="+code}>Retail referral link</External>
              <External url={publicSite+"/demos/clinic?ref="+code}>Clinic referral link</External>
            </div>}
            {partner.notes && <p className="note-block">{partner.notes}</p>}
            <Disclosure title={"Change status for "+partner.name}>
              <Form command="referral" path={path} values={{op:"partner-status",id:partner.id}} label="Save partner status">
                <Field name="status" label="Partner status" value={partner.status} required options={options(partnerStatuses)} />
              </Form>
            </Disclosure>
          </article>;
        }) : <Empty>No referral partners yet.</Empty>}
      </Panel>

      <Panel id="referral-inbox" title="Website inquiries" desc="Review partner applications, register introductions, and restore archived inquiries."
        action={<Link className="text-link" href="/inbox">Open Sales Inbox</Link>}>
        {inquiries.length ? inquiries.map(inquiry=>{
          const partner=partners.find(item=>item.id===inquiry.partner_id);
          const canRegister=inquiry.attribution==="validated" && partner?.status==="active" && companyOptions.length>0;
          return <InquiryRecord key={inquiry.id} inquiry={inquiry} partnerName={partner?.name}>
            {inquiry.referral_id
              ? <a href={"#referral-"+inquiry.referral_id} className="text-link">Open linked introduction</a>
              : canRegister
                ? <Disclosure title="Match inquiry and register introduction" add><RegisterForm partners={activePartners} companies={companyOptions} inquiry={inquiry} /></Disclosure>
                : null}
            {inquiry.company_id ? <Link className="text-link" href={"/companies/"+inquiry.company_id}>Open matched company</Link> : <>
              {companyOptions.length>0 && <Disclosure title="Match to an existing company">
                <Form command="referral" path={path} values={{op:"inquiry-link",id:inquiry.id}} label="Match company">
                  <Field name="company_id" label="Existing company" options={[["","Choose a company"],...companyOptions]} required />
                </Form>
              </Disclosure>}
              <div className="title-actions">
                <Link className="text-link" href="/companies?new=1">Add a missing company</Link>
                {archivedInquiries && !inquiry.referral_id && <InquiryArchiveForm inquiry={inquiry} />}
              </div>
            </>}
          </InquiryRecord>;
        }) : <Empty>No website inquiries have been received here yet.</Empty>}
        {archivedInquiries && archivedInquiries.length > 0 && <Disclosure title={`Archived inquiries (${archivedInquiries.length})`}>
          {archivedInquiries.map(inquiry=><InquiryRecord key={inquiry.id} inquiry={inquiry}
            partnerName={inquiry.partner_id ? partnerNames.get(inquiry.partner_id) : undefined}>
            <InquiryArchiveForm inquiry={inquiry} restore />
          </InquiryRecord>)}
        </Disclosure>}
      </Panel>
    </div>

    <Panel id="referral-register" title="Introductions and commissions" desc="Link a won opportunity and record cleared client payments for the first eligible project. Studio proposes 10% of the eligible amount for admin approval. Send an approved payout separately and record the bank confirmation here.">
      {activePartners.length&&companyOptions.length ? <Disclosure title="Register a manual introduction" add>
        <RegisterForm partners={activePartners} companies={companyOptions} deals={dealOptions} />
      </Disclosure> : <p className="muted">Add an active partner and a CRM company to register an introduction.</p>}
      {referrals.length ? referrals.map(referral=>{
        const company=companyNames.get(referral.company_id??"");
        const linkedDeal=referral.deal_id?dealsById.get(referral.deal_id):undefined;
        const won=linkedDeal?.stage==="won";
        const relatedDeals=data.deals.filter(deal=>deal.company_id===referral.company_id).map((deal):[string,string]=>[deal.id,deal.title]);
        const history=events.filter(event=>event.referral_id===referral.id);
        const paid=referral.paid_cents??0;
        const proposed=referral.proposed_cents??0;
        const overpayment=paid>proposed?paid-proposed:0;
        const outstanding=Math.max(0,proposed-paid);
        const canRecordRevenue=["eligible","approved","paid","reversed"].includes(referral.status);
        const pending=["estimated","pending"].includes(referral.status);
        const closed=["rejected","reversed"].includes(referral.status);
        return <article className="contact-record" key={referral.id} id={"referral-"+referral.id}>
          <div className="line-item">
            <div><strong>{referral.company_id ? <Link href={"/companies/"+referral.company_id}>{company||"Open company"}</Link> : company||"Company not linked"}</strong>
              <small>{partnerNames.get(referral.partner_id??"")||"Partner not linked"} · {dateLabel(referral.referred_at)}</small></div>
            <Badge tone={referral.status==="paid"||referral.status==="approved"?"green":"neutral"}>{label(referral.status)}</Badge>
          </div>
          <dl className="facts">
            <dt>Attribution</dt><dd>{label(referral.attribution)} · {label(referral.source)}</dd>
            <dt>Opportunity</dt><dd>{referral.deal_id ? <Link href={"/deals/"+referral.deal_id}>{linkedDeal?.title||"Open opportunity"}</Link> : "Not linked"}</dd>
            <dt>Eligible receipts</dt><dd>{money(referral.eligible_cents??0)}</dd><dt>Proposed</dt><dd>{money(proposed)}</dd>
            <dt>Approved, unpaid</dt><dd>{money(referral.approved_cents??0)}</dd><dt>Paid</dt><dd>{money(paid)}{referral.paid_on ? " · "+dateLabel(referral.paid_on) : ""}</dd>
          </dl>
          {overpayment>0&&<p className="monitor-notice">Review a {money(overpayment)} difference after refunds or adjustments. The recorded payment remains in history.</p>}
          {referral.notes&&<p className="note-block">{referral.notes}</p>}
          {!closed&&!referral.deal_id&&relatedDeals.length>0&&<Disclosure title="Link an opportunity">
            <Form command="referral" path={path} values={{op:"link",id:referral.id}} label="Link opportunity">
              <Field name="deal_id" label="Opportunity for this company" options={[["","Choose an opportunity"],...relatedDeals]} required />
            </Form>
          </Disclosure>}
          {pending&&<Disclosure title="Review eligibility">
            <div className="split">
              <Form command="referral" path={path} values={{op:"eligible",id:referral.id}} label="Mark eligible"><Field name="note" label="Eligibility reason" required long /></Form>
              <Form command="referral" path={path} values={{op:"reject",id:referral.id}} label="Reject introduction"><Field name="note" label="Reason for rejection" required long /></Form>
            </div>
          </Disclosure>}
          {canRecordRevenue&&linkedDeal&&!won&&<p className="monitor-notice">The linked opportunity must be marked Won before recording a new client payment or paying a commission.</p>}
          {canRecordRevenue&&won&&<Disclosure title="Record a cleared client payment"><ReceiptForm id={referral.id} op="receipt" /></Disclosure>}
          {referral.deal_id&&(referral.eligible_cents??0)>0&&<Disclosure title="Record a project refund"><ReceiptForm id={referral.id} op="refund" /></Disclosure>}
          {isAdmin&&won&&referral.status==="eligible"&&outstanding>0&&<Disclosure title="Approve commission">
            <Form command="referral" path={path} values={{op:"approve",id:referral.id}} label={"Approve "+money(outstanding)}>
              <Field name="note" label="Approval note" required long hint="Approval is recorded here. Payment is made separately." />
            </Form>
          </Disclosure>}
          {isAdmin&&won&&referral.status==="approved"&&<Disclosure title="Record a manual payout">
            <Form command="referral" path={path} values={{op:"paid",id:referral.id}} label={"Record "+money(referral.approved_cents??0)+" as paid"}>
              <Field name="paid_on" label="Actual payment date" type="date" required />
              <Field name="reference" label="Bank or transfer reference" required hint="Enter the confirmation reference from the completed payment." />
              <Field name="note" label="Reconciliation note" required long hint="Record this payout after sending it through your bank." />
            </Form>
          </Disclosure>}
          <Disclosure title="Referral history">
            {history.length ? <div className="stack">{history.map(event=><div className="line-item" key={event.id}>
              <div><strong>{label(event.kind)}</strong><small>{dateLabel(event.created_at)} · {data.members.find(member=>member.user_id===event.actor_id)?.display_name ?? "Studio team"}{event.reference && " · "+event.reference}</small>{event.note&&<p className="note-block">{event.note}</p>}</div>
              {event.amount_cents!=null&&<small>{money(event.amount_cents)}</small>}
            </div>)}</div> : <Empty>No referral events recorded yet.</Empty>}
          </Disclosure>
        </article>;
      }) : <Empty>No introductions have been registered yet.</Empty>}
    </Panel>
  </>;
}
