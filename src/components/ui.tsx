"use client";

import { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import type { ActionResult } from "@/server/actions";
import { Icon, type IconName } from "./Icon";

type Toast = { id: number; text: string; bad: boolean };
const ToastContext = createContext<(text: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function Toaster({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 5000 : 3000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.bad ? "alert" : "status"}
            className={`animate-enter max-w-md rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lg ${t.bad ? "bg-rose-600" : "bg-stone-900 dark:bg-emerald-700"}`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/**
 * Runs a server action and shows the outcome. The action itself sends back the updated page;
 * only after a refusal is the page fetched again, in case what was on screen had gone stale.
 */
export function useAction() {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const run = useCallback(
    <T,>(
      action: () => Promise<ActionResult<T>>,
      options: {
        success?: string | ((data: T) => string);
        onDone?: (data: T) => void;
        /** Shows the expected result at once; it is undone by itself if the action fails. */
        optimistic?: () => void;
      } = {},
    ) => {
      start(async () => {
        options.optimistic?.();
        try {
          const result = await action();
          if (!result.ok) {
            toast(result.error, true);
            router.refresh();
            return;
          }
          const message = typeof options.success === "function" ? options.success(result.data) : options.success;
          if (message) toast(message);
          options.onDone?.(result.data);
        } catch {
          toast("No connection. Check your internet and try again.", true);
        }
      });
    },
    [router, toast],
  );
  return { run, pending };
}

/** Bottom sheet on phones, centred dialog on larger screens. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  // Kept in a ref so that typing in the dialog never re-runs the set-up below and steals focus.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      before?.focus();
    };
  }, []);
  // Modals only open after a click, so there is always a document to attach to.
  return createPortal(
    <div className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="animate-sheet max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl outline-none sm:rounded-3xl dark:bg-stone-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row mb-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" className="btn btn-soft btn-icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Spinner({ className = "size-4" }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} />;
}

/** The icon of a link, turning into a spinner while the next screen is on its way. */
export function LinkIcon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Spinner className={className} /> : <Icon name={name} className={className} />;
}

/** Text that fades while the link around it is loading. */
export function LinkText({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const { pending } = useLinkStatus();
  return <span className={`${className} ${pending ? "animate-pulse opacity-60" : ""}`}>{children}</span>;
}

/** Wraps a heading so that tapping it opens the calendar, to jump straight to any date. */
export function DateJump({
  value,
  min,
  max,
  href,
  label,
  children,
}: {
  value: string;
  min: string;
  max: string;
  /** The chosen date is added to the end of this address. */
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <span className="relative block cursor-pointer rounded-xl px-3 text-center hover:bg-stone-200/60 has-focus-visible:outline-2 has-focus-visible:outline-emerald-600 dark:hover:bg-stone-800">
      {children}
      <input
        type="date"
        aria-label={label}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        value={value}
        min={min}
        max={max}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // Older browsers open their own picker when the field is focused.
          }
        }}
        onChange={(e) => e.target.value && router.push(href + e.target.value)}
      />
    </span>
  );
}

/** A button that opens a modal containing `children(close)`. */
export function ModalButton({
  label,
  title,
  className = "btn btn-soft",
  children,
}: {
  label: React.ReactNode;
  title: string;
  className?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <Modal title={title} onClose={close}>
          {children(close)}
        </Modal>
      )}
    </>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="muted mt-1 block text-xs">{hint}</span>}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-emerald-600" : "bg-stone-300 dark:bg-stone-700"}`}
    >
      <span className={`absolute top-1 left-1 size-6 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-6" : ""}`} />
    </button>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
        active
          ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-600 dark:bg-emerald-600"
          : "border-stone-300 text-stone-600 dark:border-stone-700 dark:text-stone-300"
      }`}
    >
      {children}
    </button>
  );
}

/** A destructive action that needs a second tap. */
export function ConfirmButton({
  onConfirm,
  children,
  confirmLabel = "Tap again to confirm",
  className = "btn btn-danger btn-sm",
  disabled,
}: {
  onConfirm: () => void;
  children: React.ReactNode;
  confirmLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}
