"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, FolderKanban, Globe2, LayoutDashboard, LogOut, Menu, Settings2, Target } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { signOut } from "../app/actions";
import { canSell, roles, type Member } from "../lib/model";

const sections = [
  { name:"Overview", href:"/overview", Icon:LayoutDashboard, links:[] },
  { name:"Sales", href:"/leads", Icon:Target, links:[["Inbox","/inbox"],["Prospects","/leads"],["Ready to Call","/ready-to-call"],["Verification","/verification"],["Companies","/companies"],["Pipeline","/deals"],["Follow-ups","/tasks"],["Referral Partners","/referrals"]] },
  { name:"Clients & Projects", href:"/clients", Icon:FolderKanban, links:[["Clients","/clients"],["Projects","/projects"]] },
  { name:"Site Health", href:"/sites", Icon:Activity, links:[["Websites","/sites"],["Incidents","/incidents"]] },
] as const;

export function Shell({ children, member, mode }: { children: ReactNode; member: Member; mode: "samples" | "workspace" | "qa" | null }) {
  const pathname = usePathname();
  const area = "/" + pathname.split("/")[1];
  const active = sections.find(item=>item.href===area || item.links.some(([,href])=>href===area));
  const menu = useRef<HTMLDetailsElement>(null);
  const closeMenu = () => { if (menu.current) menu.current.open = false; };
  const nav = (mobile = false) => <>
    <div className="nav-group">{sections.map(({name,href,Icon}) =>
      <Link key={href} href={href} aria-current={href===area ? "page" : undefined} data-active={active?.href===href || undefined} onClick={closeMenu}>
        <Icon size={17} aria-hidden="true" />{name}
      </Link>)}</div>
    {mobile && <Link className="settings-link" href="/settings" aria-current={area === "/settings" ? "page" : undefined} onClick={closeMenu}><Settings2 size={17} aria-hidden="true" />Settings</Link>}
  </>;
  return <div className="studio">
    <aside className="sidebar">
      <Link href="/overview" className="brand"><span className="brand-icon" aria-hidden="true">A</span><span>APDG <strong>Studio</strong></span></Link>
      <nav aria-label="Studio">{nav()}</nav>
      <div className="sidebar-account">
        <div className="avatar" aria-hidden="true">{member.display_name.split(" ").slice(0,2).map(part => part[0]).join("")}</div>
        <div><Link href="/settings"><strong>{member.display_name}</strong></Link><small>{roles[member.role]}</small></div>
        <form action={signOut}><button type="submit" className="icon-button" aria-label="Sign out"><LogOut size={17} aria-hidden="true" /></button></form>
      </div>
    </aside>
    <div className="workspace">
      <header className="top">
        <Link href="/overview" className="mobile-brand brand"><span className="brand-icon" aria-hidden="true">A</span> APDG Studio</Link>
        <span className="workspace-name">APDG Consulting</span>
        <span className={mode ? "workspace-chip demo" : "workspace-chip"}>{mode === "samples" ? "Sample data" : mode === "qa" ? "QA workspace" : mode ? "Local workspace" : "Private workspace"}</span>
        <details className="mobile-menu" ref={menu}>
          <summary aria-label="Studio navigation" className="icon-button"><Menu size={22} aria-hidden="true" /></summary>
          <nav aria-label="Studio mobile">{nav(true)}<form action={signOut}><button className="button subtle">Sign out</button></form></nav>
        </details>
      </header>
      {active && active.links.length > 0 && <nav className="section-nav" aria-label={active.name + " pages"}>
        {active.links.filter(([,href])=>!["/inbox","/ready-to-call","/verification","/referrals"].includes(href) || canSell(member)).map(([name,href])=><Link key={href} href={href} aria-current={href===area ? "page" : undefined}>
          {href==="/sites" && <Globe2 size={15} aria-hidden="true"/>}{name}
        </Link>)}
      </nav>}
      <main className="main" id="content">{children}</main>
    </div>
  </div>;
}
