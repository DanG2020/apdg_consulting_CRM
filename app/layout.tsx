import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./studio.css";

export const metadata: Metadata = {
  title: { default: "APDG Studio", template: "%s | APDG Studio" },
  description: "Private client operations for APDG Consulting.",
  robots: { index: false, follow: false },
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en-CA"><body><a className="skip" href="#content">Skip to content</a>{children}</body></html>;
}
