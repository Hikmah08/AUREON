import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, ShieldCheck } from "lucide-react";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-solid focus:px-4 focus:py-2 focus:text-sm focus:text-on-solid"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 bg-canvas/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2.5" aria-label="AUREON home">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-solid text-on-solid">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-ink">
              AUREON
            </span>
          </Link>

          <nav
            className="hidden items-center gap-7 text-[13px] text-ink-2 md:flex"
            aria-label="Landing navigation"
          >
            <a href="#workflow" className="transition hover:text-ink">
              Protocol
            </a>
            <a href="#assurance" className="transition hover:text-ink">
              Assurance
            </a>
            <a href="#security" className="transition hover:text-ink">
              Security model
            </a>
            <a href="#agents" className="transition hover:text-ink">
              Agents
            </a>
          </nav>

          <Link href="/dashboard" className="btn btn-primary btn-sm">
            Open App
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      <main id="landing-main" className="flex-1">
        {children}
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-solid text-on-solid">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <div>
              <p className="text-xs font-semibold text-ink">AUREON</p>
              <p className="text-xs text-ink-3">
                Transaction assurance infrastructure on Stellar Soroban
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-3">
            <span>Contract V1 preserved on Stellar Testnet</span>
            <Link href="/dashboard" className="link">
              Command Centre
            </Link>
            <Link href="/interoperability" className="link">
              MCP / A2A
            </Link>
            <Link href="/settings" className="link">
              Diagnostics
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
