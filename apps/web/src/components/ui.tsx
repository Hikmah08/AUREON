"use client";

import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { EXPLORER_BASE, shortAddress } from "@/lib/api";

/* -------------------------------------------------------------------------- */
/* Status badge                                                               */
/* -------------------------------------------------------------------------- */

type Tone = "neutral" | "accent" | "positive" | "caution" | "danger";

const TONE_CLASSES: Record<Tone, { wrap: string; dot: string }> = {
  neutral: {
    wrap: "border-slate-500/25 bg-slate-500/10 text-slate-300",
    dot: "bg-slate-400",
  },
  accent: {
    wrap: "border-indigo-400/30 bg-indigo-500/10 text-indigo-200",
    dot: "bg-indigo-300",
  },
  positive: {
    wrap: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
    dot: "bg-emerald-400",
  },
  caution: {
    wrap: "border-amber-400/30 bg-amber-500/10 text-amber-200",
    dot: "bg-amber-400",
  },
  danger: {
    wrap: "border-rose-400/30 bg-rose-500/10 text-rose-200",
    dot: "bg-rose-400",
  },
};

function statusTone(value: string): Tone {
  const normalized = value.replace(/[\s-]+/g, "_");
  if (
    [
      "SETTLED",
      "CLOSED",
      "ACCEPTED",
      "SUCCESS",
      "VERIFIED",
      "COMPLETED",
      "APPROVED",
      "ACTIVE",
      "CONFIRMED",
      "MET",
      "RESOLVED",
      "RECONCILED",
      "RELEASE_PAYMENT",
      "READ_ONLY",
    ].includes(normalized)
  ) {
    return "positive";
  }
  if (
    [
      "REJECTED",
      "CANCELLED",
      "CANCELED",
      "FAILED",
      "ERROR",
      "DISPUTE_ESCALATION",
      "UPHOLD_REJECTION",
      "CONFIRMED_FAILED",
      "MISMATCH",
      "CONFLICT",
    ].includes(normalized)
  ) {
    return "danger";
  }
  if (
    [
      "DISPUTED",
      "WARNING",
      "INCONCLUSIVE",
      "MISSED",
      "REMINDED",
      "MODIFICATION_REQUESTED",
      "AMENDMENT_PROPOSED",
      "HUMAN_REVIEW_REQUIRED",
      "WALLET_SIGN",
      "INPUT_REQUIRED",
      "AWAITING_EVIDENCE",
      "PAUSED",
      "AWAITING_VERIFICATION",
    ].includes(normalized)
  ) {
    return "caution";
  }
  if (
    [
      "ACTIVE",
      "SUBMITTED",
      "CREATED",
      "PENDING",
      "PROPOSED",
      "SCHEDULED",
      "OPEN",
      "ELIGIBLE",
      "ELIGIBLE_FOR_SETTLEMENT",
      "WORKING",
      "QUEUED",
      "RUNNING",
    ].includes(normalized)
  ) {
    return "accent";
  }
  return "neutral";
}

export function StatusBadge({
  status,
  dot = true,
  className = "",
}: {
  status?: string | null;
  dot?: boolean;
  className?: string;
}) {
  const raw = status && status.trim().length > 0 ? status : "Unknown";
  const tone = statusTone(raw);
  const classes = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold tracking-[0.06em] uppercase ${classes.wrap} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${classes.dot}`} />}
      {raw}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* -------------------------------------------------------------------------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "success" | "danger" | "warning";

const BUTTON_CLASS: Record<ButtonVariant, string> = {
  primary: "btn btn-primary",
  secondary: "btn btn-secondary",
  ghost: "btn btn-ghost",
  success: "btn btn-success",
  danger: "btn btn-danger",
  warning: "btn btn-warning",
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  children,
  className = "",
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`${BUTTON_CLASS[variant]} ${size === "sm" ? "btn-sm" : ""} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Address / hash chips                                                       */
/* -------------------------------------------------------------------------- */

export function CopyButton({
  value,
  label = "Copy",
  className = "",
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {
          // Clipboard unavailable in this context
        }
      }}
      className={`text-slate-500 transition hover:text-indigo-300 ${className}`}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

export function AddressChip({
  address,
  type = "account",
  label,
}: {
  address?: string | null;
  type?: "account" | "contract" | "tx";
  label?: string;
}) {
  if (!address) {
    return <span className="font-mono text-xs text-slate-600">—</span>;
  }

  const href =
    type === "contract"
      ? `${EXPLORER_BASE}/contract/${address}`
      : type === "tx"
        ? `${EXPLORER_BASE}/tx/${address}`
        : `${EXPLORER_BASE}/account/${address}`;

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/60 bg-slate-900/60 px-2 py-1 font-mono text-[11px] text-slate-300">
      {label && (
        <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-slate-500">
          {label}
        </span>
      )}
      <span title={address}>{shortAddress(address)}</span>
      <CopyButton value={address} label="Copy address" />
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="View on Stellar Explorer"
        className="text-slate-500 transition hover:text-indigo-300"
      >
        <ExternalLink className="h-3 w-3" />
      </a>
    </span>
  );
}

export function HashChip({ hash, label }: { hash?: string | null; label?: string }) {
  if (!hash) return <span className="font-mono text-xs text-slate-600">—</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-700/60 bg-slate-900/60 px-2 py-1 font-mono text-[11px] text-slate-300">
      {label && (
        <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-slate-500">
          {label}
        </span>
      )}
      <span title={hash} className="truncate">
        {shortAddress(hash, 10, 8)}
      </span>
      <CopyButton value={hash} label="Copy hash" />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Metric card                                                                */
/* -------------------------------------------------------------------------- */

export function MetricCard({
  label,
  value,
  sublabel,
  accent = "default",
  icon,
  trend,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  accent?: "default" | "accent" | "positive" | "caution" | "danger";
  icon?: ReactNode;
  trend?: string;
}) {
  const accents: Record<string, string> = {
    default: "border-slate-800/80 bg-[var(--surface-1)]",
    accent: "border-indigo-500/25 bg-gradient-to-br from-indigo-500/[0.08] to-[var(--surface-1)]",
    positive: "border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.07] to-[var(--surface-1)]",
    caution: "border-amber-500/25 bg-gradient-to-br from-amber-500/[0.07] to-[var(--surface-1)]",
    danger: "border-rose-500/25 bg-gradient-to-br from-rose-500/[0.07] to-[var(--surface-1)]",
  };
  const iconColor: Record<string, string> = {
    default: "text-slate-500",
    accent: "text-indigo-300",
    positive: "text-emerald-300",
    caution: "text-amber-300",
    danger: "text-rose-300",
  };

  return (
    <div
      className={`rounded-2xl border p-5 transition-colors duration-200 hover:border-slate-600/60 ${accents[accent]}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          {label}
        </p>
        {icon && <span className={iconColor[accent]}>{icon}</span>}
      </div>
      <p className="mt-3 font-mono text-[26px] font-semibold leading-none tracking-tight text-slate-50 tabular-nums">
        {value}
      </p>
      <div className="mt-2 flex items-center justify-between gap-2">
        {sublabel && <p className="text-[11.5px] leading-snug text-slate-500">{sublabel}</p>}
        {trend && (
          <span className={`text-[10.5px] font-medium ${iconColor[accent]}`}>{trend}</span>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Banners, notices, empty & loading states                                   */
/* -------------------------------------------------------------------------- */

export function ErrorBanner({
  message,
  onRetry,
  title,
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-rose-500/30 bg-rose-500/[0.08] p-4 text-sm text-rose-200"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
        <div>
          <p className="font-medium text-rose-100">{title ?? message}</p>
          {title && <p className="mt-1 text-xs text-rose-200/80">{message}</p>}
          {!title && (
            <p className="mt-1 text-xs text-rose-200/70">
              Verify that the AUREON API is reachable and Stellar RPC is responding.
            </p>
          )}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-rose-500/20"
        >
          Retry
        </button>
      )}
    </div>
  );
}

const NOTICE_STYLES = {
  info: {
    wrap: "border-indigo-500/25 bg-indigo-500/[0.07] text-indigo-100",
    icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />,
  },
  success: {
    wrap: "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-100",
    icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />,
  },
  warning: {
    wrap: "border-amber-500/30 bg-amber-500/[0.07] text-amber-100",
    icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />,
  },
  danger: {
    wrap: "border-rose-500/30 bg-rose-500/[0.08] text-rose-100",
    icon: <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />,
  },
} as const;

export function Notice({
  tone = "info",
  title,
  children,
  onDismiss,
  mono = false,
}: {
  tone?: keyof typeof NOTICE_STYLES;
  title?: string;
  children: ReactNode;
  onDismiss?: () => void;
  mono?: boolean;
}) {
  const style = NOTICE_STYLES[tone];
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-4 text-xs ${style.wrap}`}>
      {style.icon}
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div className={`${title ? "mt-1" : ""} leading-relaxed ${mono ? "break-all font-mono" : ""}`}>
          {children}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-current opacity-60 transition hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-6 py-12 text-center">
      {icon && <div className="mb-3 text-slate-600">{icon}</div>}
      <p className="text-sm font-medium text-slate-200">{title}</p>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3, height = 64 }: { rows?: number; height?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="shimmer rounded-xl border border-slate-800/70"
          style={{ height }}
        />
      ))}
    </div>
  );
}

export function ProgressBar({
  value,
  tone = "accent",
}: {
  value: number;
  tone?: "accent" | "positive" | "caution" | "danger";
}) {
  const colors: Record<string, string> = {
    accent: "bg-indigo-400",
    positive: "bg-emerald-400",
    caution: "bg-amber-400",
    danger: "bg-rose-400",
  };
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
      <div
        className={`h-full rounded-full transition-all duration-500 ${colors[tone]}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Page header                                                                */
/* -------------------------------------------------------------------------- */

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  children,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: "md" | "lg";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`rise-in max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-slate-700/70 bg-[#0b111d] shadow-[var(--shadow-pop)] ${
          size === "lg" ? "max-w-2xl" : "max-w-lg"
        }`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-[#0b111d]/95 px-6 py-4 backdrop-blur">
          <h3 className="text-[15px] font-semibold tracking-tight text-slate-100">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

export function KeyValue({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className={mono ? "font-mono text-slate-200 tabular-nums" : "text-slate-200"}>
        {children}
      </span>
    </div>
  );
}

export function CodeBlock({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "positive";
}) {
  return (
    <pre
      className={`max-h-80 overflow-auto rounded-xl border border-slate-800 bg-[#04070d] p-4 font-mono text-[11px] leading-relaxed ${
        tone === "positive" ? "text-emerald-200" : "text-slate-300"
      }`}
    >
      {children}
    </pre>
  );
}

export function SkeletonLine({ width = "100%" }: { width?: string }) {
  return <div className="shimmer h-3 rounded" style={{ width }} />;
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Loader2 className={`${className} animate-spin`} />;
}
