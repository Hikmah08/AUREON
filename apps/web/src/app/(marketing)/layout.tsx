import type { ReactNode } from "react";
import { Host_Grotesk } from "next/font/google";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

const grotesk = Host_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
});

const NAV = [
  { href: "#home", label: "Home" },
  { href: "#workflow", label: "Protocol" },
  { href: "#assurance", label: "Assurance" },
  { href: "#security", label: "Security" },
  { href: "#agents", label: "Agents" },
];

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="AUREON home">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-solid text-on-solid">
        <ShieldCheck className="h-3.5 w-3.5" />
      </span>
      <span className="font-display text-xl tracking-[-0.03em] text-ink">AUREON</span>
    </Link>
  );
}

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`landing ${grotesk.variable} flex min-h-screen flex-col`}>
      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-solid focus:px-4 focus:py-2 focus:text-sm focus:text-on-solid"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-line bg-canvas">
        <div className="landing-frame landing-marks">
          <div className="landing-gutter flex h-[60px] items-center justify-between gap-6">
            <Brand />
            <nav
              className="hidden items-center gap-10 text-[13px] md:flex"
              aria-label="Landing navigation"
            >
              {NAV.map((item, index) => (
                <a
                  key={item.href}
                  href={item.href}
                  className={`transition-colors hover:text-ink ${
                    index === 0 ? "text-ink" : "text-ink-2"
                  }`}
                >
                  <span className="mr-2 align-[2px] text-[9px] text-ink-3" aria-hidden="true">
                    {index + 1}
                  </span>
                  {item.label}
                </a>
              ))}
            </nav>
            <Link href="/dashboard" className="landing-btn landing-btn-quiet landing-btn-sm">
              Open app
            </Link>
          </div>
        </div>
      </header>

      <main id="landing-main" className="landing-frame flex-1">
        {children}
      </main>

      <footer className="border-t border-line">
        <div className="landing-frame">
          <div className="landing-gutter flex flex-col gap-6 py-10 text-sm text-ink-3 md:flex-row md:items-center md:justify-between">
            <Brand />
            <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
              <span>Contract V1 on Stellar Testnet</span>
              <Link href="/dashboard" className="text-ink">
                Dashboard
              </Link>
              <Link href="/interoperability" className="text-ink">
                MCP / A2A
              </Link>
              <Link href="/settings" className="text-ink">
                Diagnostics
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
