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
  neutral: { wrap: "text-ink-2", dot: "bg-ink-3" },
  accent: { wrap: "text-info", dot: "bg-info-solid" },
  positive: { wrap: "text-ok", dot: "bg-ok-solid" },
  caution: { wrap: "text-warn", dot: "bg-warn-solid" },
  danger: { wrap: "text-bad", dot: "bg-bad-solid" },
};

function statusTone(value: string): Tone {
  const normalized = value
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toUpperCase();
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
      "AWAITING_CHILD_ORDER",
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
      "CHILD_ORDER_LINKED",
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
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs ${classes.wrap} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${classes.dot}`} />}
      <span className="inline-block lowercase first-letter:uppercase">{raw}</span>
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
      className={`text-ink-3 transition hover:text-info ${className}`}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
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
    return <span className="font-mono text-xs text-ink-3">—</span>;
  }

  const href =
    type === "contract"
      ? `${EXPLORER_BASE}/contract/${address}`
      : type === "tx"
        ? `${EXPLORER_BASE}/tx/${address}`
        : `${EXPLORER_BASE}/account/${address}`;

  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-2">
      {label && (
        <span className="font-sans text-xs font-medium tracking-wider text-ink-3">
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
        className="text-ink-3 transition hover:text-info"
      >
        <ExternalLink className="h-3 w-3" />
      </a>
    </span>
  );
}

export function HashChip({ hash, label }: { hash?: string | null; label?: string }) {
  if (!hash) return <span className="font-mono text-xs text-ink-3">—</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 font-mono text-xs text-ink-2">
      {label && (
        <span className="font-sans text-xs font-medium tracking-wider text-ink-3">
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
  return (
    <div className="stat-tile">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-ink">{label}</p>
        {icon && <span className="text-ink-3">{icon}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3">
        <p
          className={`text-2xl font-semibold leading-9 tracking-tight tabular-nums ${
            accent === "danger" ? "text-bad" : "text-ink"
          }`}
        >
          {value}
        </p>
        {trend && <span className="text-xs text-ink">{trend}</span>}
      </div>
      {sublabel && <p className="mt-0.5 text-xs text-ink-3">{sublabel}</p>}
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
      className="flex flex-wrap items-start justify-between gap-4 rounded-xl bg-bad-soft p-4 text-sm text-bad"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-bad" />
        <div>
          <p className="font-medium text-bad">{title ?? message}</p>
          {title && <p className="mt-1 text-xs text-bad">{message}</p>}
          {!title && (
            <p className="mt-1 text-xs text-bad">
              Verify that the AUREON API is reachable and Stellar RPC is responding.
            </p>
          )}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg bg-bad-soft px-3 py-1.5 text-xs font-medium text-bad transition hover:bg-bad-soft"
        >
          Retry
        </button>
      )}
    </div>
  );
}

const NOTICE_STYLES = {
  info: {
    wrap: "border-info-line bg-info-soft text-info",
    icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />,
  },
  success: {
    wrap: "border-ok-line bg-ok-soft text-ok",
    icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />,
  },
  warning: {
    wrap: "border-warn-line bg-warn-soft text-warn",
    icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />,
  },
  danger: {
    wrap: "border-bad-line bg-bad-soft text-bad",
    icon: <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-bad" />,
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
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-inset px-6 py-12 text-center">
      {icon && <div className="mb-3 text-ink-3">{icon}</div>}
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-3">{description}</p>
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
          className="shimmer rounded-xl border border-line"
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
    accent: "bg-info-solid",
    positive: "bg-ok-solid",
    caution: "bg-warn-solid",
    danger: "bg-bad-solid",
  };
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-track">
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
        <h1 className="page-title">{title}</h1>
        {eyebrow && !subtitle && <p className="eyebrow">{eyebrow}</p>}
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`rise-in max-h-[90vh] w-full overflow-y-auto rounded-3xl bg-canvas shadow-[var(--shadow-pop)] ${
          size === "lg" ? "max-w-2xl" : "max-w-lg"
        }`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-canvas px-6 py-4 backdrop-blur">
          <h3 className="text-sm font-semibold tracking-tight text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-ink-2 transition hover:bg-track hover:text-ink"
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
      <span className="text-ink-3">{label}</span>
      <span className={mono ? "text-ink tabular-nums" : "text-ink"}>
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
      className={`max-h-80 overflow-auto rounded-xl border border-line bg-inset p-4 font-mono text-xs leading-relaxed ${
        tone === "positive" ? "text-ok" : "text-ink-2"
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
