import {
  ArrowLeftRight,
  Bot,
  Briefcase,
  Compass,
  Cpu,
  FileCheck2,
  FileSignature,
  GitBranch,
  Layers,
  PieChart,
  Scale,
  Settings,
  ShieldCheck,
  UserCheck,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    label: "Dashboards",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: PieChart },
      { href: "/founder", label: "Founder Desk", icon: Briefcase },
      { href: "/provider", label: "Provider Desk", icon: UserCheck },
    ],
  },
  {
    label: "Work",
    items: [
      { href: "/tasks", label: "Explore Tasks", icon: Compass },
      { href: "/orders", label: "Parent Orders", icon: Layers },
      { href: "/children", label: "Child Orders", icon: GitBranch },
      { href: "/agreements", label: "Agreements", icon: FileSignature },
      { href: "/evidence", label: "Evidence", icon: FileCheck2 },
      { href: "/verification", label: "Verification", icon: ShieldCheck },
      { href: "/disputes", label: "Dispute Centre", icon: Scale },
    ],
  },
  {
    label: "Network",
    items: [
      { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
      { href: "/agents", label: "Agent Network", icon: Bot },
      { href: "/interoperability", label: "MCP / A2A", icon: Cpu },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => ({ ...item, group: group.label })),
);

/** Resolves a path to its section and page name, including single orders. */
export function describePath(path: string): { group: string; label: string } | null {
  const order = path.match(/^\/orders\/(\d+)$/);
  if (order) return { group: "Parent Orders", label: `Order #${order[1]}` };
  const item = NAV_ITEMS.find((entry) => entry.href === path);
  return item ? { group: item.group, label: item.label } : null;
}
