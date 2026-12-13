import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronDown, Plus } from "lucide-react";
import { useId, type ReactNode } from "react";
import { mutate } from "../app/actions";
import { stages, type Member } from "../lib/model";

export type Search = Record<string, string | string[] | undefined>;
export const param = (search: Search, key: string) => typeof search[key] === "string" ? search[key] : undefined;
export function PageTitle({ title, copy, children, back }: { title: string; copy?: string; children?: ReactNode; back?: [string,string] }) {
  return <div className="page-title"><div>{back && <Link className="back" href={back[0]}><ArrowLeft size={15} aria-hidden="true" />{back[1]}</Link>}
    <h1>{title}</h1>{copy && <p>{copy}</p>}</div>{children && <div className="title-actions">{children}</div>}</div>;
}
export function Flash({ search }: { search: Search }) {
  const error = param(search,"error"), saved = param(search,"saved");
  if (error) return <p className="flash error" role="alert">{error.slice(0,250)}</p>;
  if (saved) return <p className="flash" role="status">{saved.slice(0,250)}</p>;
}
export function Panel({ title, desc, action, children, id }: { title: string; desc?: string; action?: ReactNode; children: ReactNode; id?: string }) {
  return <section className="panel" id={id} tabIndex={id ? -1 : undefined}><div className="panel-heading"><div><h2>{title}</h2>{desc && <p>{desc}</p>}</div>{action}</div>{children}</section>;
}
export function Empty({ children }: { children: ReactNode }) { return <p className="empty">{children}</p>; }
export function Badge({ tone = "neutral", children }: { tone?: string; children: ReactNode }) {
  return <span className={`badge ${tone}`}><i aria-hidden="true" />{children}</span>;
}
export function StageBadge({ stage }: { stage: keyof typeof stages }) {
  return <Badge tone={stage === "won" ? "green" : stage === "lost" ? "rose" : stage === "proposal" ? "amber" : "blue"}>{stages[stage]}</Badge>;
}
export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="text-link" href={href}>{children}<ArrowRight size={14} aria-hidden="true" /></Link>;
}
export function Form({ command, path, values, children, label = "Save", accessibleLabel, compact = false }: { command: string; path: string; values?: Record<string,string | null | undefined>; children?: ReactNode; label?: string; accessibleLabel?: string; compact?: boolean }) {
  return <form action={mutate} className={compact ? "inline-form" : "form-grid"}><input type="hidden" name="command" value={command} /><input type="hidden" name="return_to" value={path} />
    {Object.entries(values ?? {}).map(([name,value]) => <input type="hidden" name={name} value={value ?? ""} key={name} />)}
    {children}<div className={compact ? undefined : "form-submit"}><button type="submit" className={compact ? "button subtle small" : "button primary"} aria-label={accessibleLabel}>{label}</button></div>
  </form>;
}
export function Disclosure({ title, children, add = false, open, id }: { title: string; children: ReactNode; add?: boolean; open?: boolean; id?: string }) {
  return <details className="disclosure" open={open} id={id}><summary>{add && <Plus size={17} aria-hidden="true" />}{title}<ChevronDown size={16} aria-hidden="true" className="chevron" /></summary><div className="disclosure-body">{children}</div></details>;
}
export function Field({ name, label, value, type = "text", required, options, long, hint, step }: {
  name: string; label: string; value?: string | number | null; type?: string; required?: boolean; options?: [string,string][]; long?: boolean; hint?: string; step?: string;
}) {
  const inputId = useId();
  const hintId = hint ? inputId + "-hint" : undefined;
  const attrs = { id:inputId,name,defaultValue:value ?? "",required,"aria-describedby":hintId };
  return <div className={long ? "field wide" : "field"}><label htmlFor={inputId}>{label}{required && <span className="required" aria-hidden="true"> *</span>}</label>
    {options ? <select {...attrs}>{options.map(([key,label]) => <option value={key} key={key}>{label}</option>)}</select>
      : long ? <textarea {...attrs} rows={3} maxLength={6000} />
      : <input {...attrs} type={type} step={step} maxLength={type === "text" ? 500 : undefined} />}
    {hint && <small id={hintId}>{hint}</small>}</div>;
}
export const options = (values: Record<string, string>): [string,string][] => Object.entries(values);
export const owners = (members: Member[]): [string,string][] => [["","Unassigned"],...members.map(member => [member.user_id,member.display_name] as [string,string])];
export function External({ url, children }: { url: string; children: ReactNode }) {
  return /^https?:\/\//i.test(url) ? <a href={url} rel="noopener noreferrer" target="_blank" className="external">{children}</a> : <span>{children}</span>;
}
