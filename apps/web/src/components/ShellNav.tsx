"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight, Moon, PanelRight, Search, Star, Sun } from "lucide-react";
import { usePreference, useTheme } from "@/lib/preferences";
import { ActivityRail } from "./ActivityRail";
import { useWallet } from "./WalletProvider";
import { describePath, NAV_GROUPS, NAV_ITEMS } from "./navigation";
import { Modal } from "./ui";

const FAVOURITES_KEY = "aureon.favourites";
const RECENT_KEY = "aureon.recent";
const DEFAULT_FAVOURITES = "/dashboard,/orders";

const toList = (value: string) => value.split(",").filter((path) => describePath(path));

/* -------------------------------------------------------------------------- */
/* Sidebar                                                                     */
/* -------------------------------------------------------------------------- */

export function SidebarNav({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  const [tab, setTab] = useState<"favourites" | "recent">("favourites");
  const [favourites] = usePreference(FAVOURITES_KEY, DEFAULT_FAVOURITES);
  const [recent, setRecent] = usePreference(RECENT_KEY, "");

  useEffect(() => {
    if (!describePath(pathname)) return;
    const next = [pathname, ...toList(recent).filter((path) => path !== pathname)]
      .slice(0, 4)
      .join(",");
    if (next !== recent) setRecent(next);
  }, [pathname, recent, setRecent]);

  const shortcuts = toList(tab === "favourites" ? favourites : recent);

  return (
    <div className="flex-1 overflow-y-auto px-3 pb-6 text-[13px]">
      <section aria-label="Shortcuts" className="mb-5">
        <div className="mb-1 flex gap-3 px-2">
          {(["favourites", "recent"] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
              className={`cursor-pointer py-1 transition ${
                tab === name ? "text-ink-2" : "text-ink-3 opacity-70 hover:opacity-100"
              }`}
            >
              {name === "favourites" ? "Favourites" : "Recent"}
            </button>
          ))}
        </div>
        {shortcuts.length === 0 ? (
          <p className="px-2 py-1 text-xs text-ink-3">Star a page to keep it here.</p>
        ) : (
          shortcuts.map((path) => (
            <Link
              key={path}
              href={path}
              onClick={onNavigate}
              className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-ink transition hover:bg-panel"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-line-strong" />
              {describePath(path)?.label}
            </Link>
          ))
        )}
      </section>

      <nav aria-label="Main navigation" className="space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1 px-2 py-1 text-ink-3">{group.label}</p>
            {group.items.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-ink transition ${
                    isActive ? "bg-track" : "hover:bg-panel"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Top bar                                                                     */
/* -------------------------------------------------------------------------- */

export function Breadcrumbs() {
  const pathname = usePathname();
  const [favourites, setFavourites] = usePreference(FAVOURITES_KEY, DEFAULT_FAVOURITES);
  const page = describePath(pathname);
  if (!page) return null;

  const list = toList(favourites);
  const starred = list.includes(pathname);
  const toggle = () =>
    setFavourites(
      (starred ? list.filter((path) => path !== pathname) : [...list, pathname]).join(","),
    );

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={starred}
        aria-label={starred ? "Remove from favourites" : "Add to favourites"}
        className="icon-btn hidden sm:inline-flex"
      >
        <Star className={`h-4 w-4 ${starred ? "fill-current" : ""}`} strokeWidth={1.75} />
      </button>
      <p className="hidden min-w-0 items-center gap-2 truncate text-[13px] md:flex">
        <span className="text-ink-3">{page.group}</span>
        <span className="text-ink-3">/</span>
        <span className="truncate text-ink">{page.label}</span>
      </p>
    </>
  );
}

function PageSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && (event.key === "/" || event.key === "k")) {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const text = query.trim().toLowerCase();
  const order = text.match(/^#?(\d+)$/);
  const results = [
    ...(order
      ? [{ href: `/orders/${order[1]}`, label: `Order #${order[1]}`, group: "Parent Orders" }]
      : []),
    ...NAV_ITEMS.filter((item) => `${item.label} ${item.group}`.toLowerCase().includes(text)),
  ];

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (results[0]) {
      router.push(results[0].href);
      close();
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search pages"
        className="icon-btn xl:h-8 xl:w-40 xl:justify-start xl:gap-2 xl:bg-panel xl:px-2.5 xl:text-[13px] xl:text-ink-3"
      >
        <Search className="h-4 w-4 shrink-0" strokeWidth={1.75} />
        <span className="hidden xl:inline">Search</span>
        <kbd className="ml-auto hidden font-sans text-xs xl:inline">⌘/</kbd>
      </button>
      <Modal open={open} onClose={close} title="Go to">
        <form onSubmit={submit}>
          <input
            autoFocus
            className="input mt-0"
            aria-label="Search pages or enter an order number"
            placeholder="Page name or order number"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
        <ul className="mt-3 max-h-72 overflow-y-auto">
          {results.map((item, index) => (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={close}
                className={`flex justify-between rounded-lg px-3 py-2 text-[13px] text-ink transition hover:bg-track ${
                  index === 0 && text ? "bg-panel" : ""
                }`}
              >
                {item.label}
                <span className="text-ink-3">{item.group}</span>
              </Link>
            </li>
          ))}
          {results.length === 0 && (
            <li className="px-3 py-2 text-[13px] text-ink-3">No page matches “{query}”.</li>
          )}
        </ul>
      </Modal>
    </>
  );
}

const isWide = () => window.matchMedia("(min-width: 1360px)").matches;

/** Search, theme, history and activity controls. `rail` is null until the user chooses. */
export function TopBarTools({
  rail,
  onRailChange,
}: {
  rail: boolean | null;
  onRailChange: (open: boolean) => void;
}) {
  const pathname = usePathname();
  const { theme, toggle } = useTheme();
  const byDefault = pathname === "/dashboard";

  return (
    <>
      <PageSearch />
      <button
        type="button"
        onClick={toggle}
        aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
        className="icon-btn"
      >
        {theme === "dark" ? (
          <Moon className="h-4 w-4" strokeWidth={1.75} />
        ) : (
          <Sun className="h-4 w-4" strokeWidth={1.75} />
        )}
      </button>
      <Link
        href="/transactions"
        aria-label="Transaction history"
        className="icon-btn hidden sm:inline-flex"
      >
        <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} />
      </Link>
      <button
        type="button"
        onClick={() => onRailChange(!(rail ?? (byDefault && isWide())))}
        aria-label="Toggle activity panel"
        className="icon-btn"
      >
        <PanelRight className="h-4 w-4" strokeWidth={1.75} />
      </button>
    </>
  );
}

/** The rail is docked on the dashboard by default and opt-in everywhere else. */
export function RailSlot({ rail, onClose }: { rail: boolean | null; onClose: () => void }) {
  const pathname = usePathname();
  const { accountEpoch } = useWallet();
  const open = rail ?? pathname === "/dashboard";
  return open ? (
    <ActivityRail
      key={accountEpoch}
      docked={rail === null}
      onClose={onClose}
    />
  ) : null;
}
