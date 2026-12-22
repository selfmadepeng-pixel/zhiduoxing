"use client";

/**
 * 公共反馈组件（§8）：StatusBadge / MetricCard / DeadlineStatus /
 * EmptyState / ErrorState / Skeleton / ConfirmDialog / Toast。
 * 状态同时使用文字和颜色，不只依赖颜色（§11.2、§15）。
 */

import { useEffect, useRef, type ReactNode } from "react";

/* ---------- StatusBadge ---------- */
export type BadgeTone = "green" | "red" | "brass" | "navy" | "gray";

export function StatusBadge({ tone = "gray", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`wb-badge wb-badge--${tone}`}>{children}</span>;
}

/* ---------- MetricCard（§5.2 三项进度 + 当前活动，单位与口径固定） ---------- */
export function MetricCard({
  label,
  value,
  suffix,
  hint,
  percent,
  fill = "navy",
}: {
  label: string;
  value: ReactNode;
  suffix?: string;
  hint?: string;
  percent?: number;
  fill?: "navy" | "green" | "brass";
}) {
  return (
    <div className="wb-metric">
      <span className="wb-metric__label">{label}</span>
      <strong className="wb-metric__value">
        {value}
        {suffix ? <small> {suffix}</small> : null}
      </strong>
      {typeof percent === "number" ? (
        <span className="wb-metric__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={Math.round(percent)} aria-label={label}>
          <i className={fill === "green" ? "wb-fill-green" : fill === "brass" ? "wb-fill-brass" : undefined}
            style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
        </span>
      ) : null}
      {hint ? <span className="wb-metric__hint">{hint}</span> : null}
    </div>
  );
}

/* ---------- DeadlineStatus（§5.6：已逾期优先于体验账号提示） ---------- */
export function DeadlineStatus({ status, deadlineAt }: { status?: string | null; deadlineAt?: string | null }) {
  if (!deadlineAt && !status) return <StatusBadge tone="gray">暂无截止日期</StatusBadge>;
  const normalized = (status ?? "").toLowerCase();
  const overdue = normalized.includes("overdue") || normalized.includes("逾期");
  const soon = normalized.includes("soon") || normalized.includes("临近") || normalized.includes("due");
  const tone: BadgeTone = overdue ? "red" : soon ? "brass" : "green";
  const dateText = deadlineAt ? new Date(deadlineAt).toLocaleDateString("zh-CN") : "";
  const label = overdue ? "已逾期" : soon ? "临近截止" : "进度正常";
  return (
    <StatusBadge tone={tone}>
      {label}{dateText ? ` · ${dateText}` : ""}
    </StatusBadge>
  );
}

/* ---------- EmptyState（§13：说明原因和下一步） ---------- */
export function EmptyState({
  icon = "▢",
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: string;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="wb-empty">
      <span className="wb-empty__icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {actionLabel && onAction ? (
        <button type="button" className="wb-btn wb-btn--ghost" onClick={onAction}>{actionLabel}</button>
      ) : null}
    </div>
  );
}

/* ---------- ErrorState（§13：错误必须可行动） ---------- */
export function ErrorState({
  title = "数据加载失败",
  description,
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="wb-error" role="alert">
      <span className="wb-error__icon" aria-hidden="true">!</span>
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {onRetry ? (
        <button type="button" className="wb-btn wb-btn--primary" onClick={onRetry}>重新加载</button>
      ) : null}
    </div>
  );
}

/* ---------- Skeleton（结构稳定的加载骨架） ---------- */
export function SkeletonBlock({ width = "100%", height = 14 }: { width?: string | number; height?: number }) {
  return <div className="wb-skeleton" style={{ width, height }} aria-hidden="true" />;
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="wb-skeleton-card" role="status" aria-label="内容加载中">
      <SkeletonBlock width="40%" height={18} />
      {Array.from({ length: lines }).map((_, i) => (
        <SkeletonBlock key={i} width={`${88 - i * 12}%`} />
      ))}
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        正在加载
      </span>
    </div>
  );
}

/* ---------- ConfirmDialog（§12.2 高影响操作二次确认；§15 焦点管理） ---------- */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "确认",
  cancelLabel = "取消",
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
      if (event.key === "Tab" && dialog) {
        // 简单焦点圈定：Tab 在弹窗内循环
        const focusables = dialog.querySelectorAll<HTMLElement>("button, [href], input, [tabindex]:not([tabindex='-1'])");
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
        else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      (triggerRef.current as HTMLElement | null)?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;
  return (
    <div className="wb-overlay" onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="wb-dialog" role="dialog" aria-modal="true" aria-label={title} ref={dialogRef}>
        <h2>{title}</h2>
        <div>{children}</div>
        <div className="wb-dialog__actions">
          <button type="button" className="wb-btn wb-btn--ghost" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`wb-btn ${danger ? "wb-btn--danger" : "wb-btn--primary"}`}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? "处理中…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Toast（保存、发布、审核反馈；live region 通知） ---------- */
export function Toast({ message, kind = "success" }: { message: string; kind?: "success" | "error" | "info" }) {
  return (
    <div className={`wb-toast ${kind === "error" ? "wb-toast--error" : "wb-toast--success"}`}
      role="status" aria-live="polite">
      {message}
    </div>
  );
}
