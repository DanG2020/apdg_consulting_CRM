import type { ReactNode } from "react";
import { Shell } from "../../components/shell";
import { requireSession } from "../../lib/access";

export const dynamic = "force-dynamic";

export default async function StudioLayout({ children }: { children: ReactNode }) {
  const { member,mode } = await requireSession();
  return <Shell member={member} mode={mode}>{children}</Shell>;
}
