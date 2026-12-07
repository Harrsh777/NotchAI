"use client";

import { Eye, EyeOff, Loader2 } from "lucide-react";
import { forwardRef, useEffect, useId, useRef, useState } from "react";

const inputCls =
  "h-12 w-full rounded-2xl border border-black/10 bg-white/80 px-4 text-[16px] text-ink placeholder:text-mute-2 transition focus:border-volt focus:bg-white focus:outline-none focus:ring-4 focus:ring-volt/15 disabled:opacity-60 aria-[invalid=true]:border-red-400";

type FieldProps = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  hint?: string;
  disabled?: boolean;
  autoComplete?: string;
  autoFocus?: boolean;
  type?: string;
  inputMode?: "email" | "text";
  placeholder?: string;
  name?: string;
};

export const TextField = forwardRef<HTMLInputElement, FieldProps>(function TextField(
  { label, value, onChange, error, hint, disabled, autoComplete, autoFocus, type = "text", inputMode, placeholder, name },
  ref
) {
  const id = useId();
  const desc = [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13.5px] font-medium text-ink-2">{label}</label>
      <input
        ref={ref}
        id={id}
        name={name}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={desc}
        autoCapitalize="none"
        spellCheck={false}
        className={inputCls}
      />
      {hint && !error && <p id={`${id}-h`} className="mt-1.5 text-[12.5px] leading-snug text-mute">{hint}</p>}
      {error && <p id={`${id}-e`} className="mt-1.5 text-[12.5px] leading-snug text-red-600">{error}</p>}
    </div>
  );
});

export const EmailField = forwardRef<HTMLInputElement, Omit<FieldProps, "label" | "type" | "inputMode"> & { label?: string }>(
  function EmailField({ label = "Email", ...p }, ref) {
    return <TextField ref={ref} label={label} type="email" inputMode="email" name="email" autoComplete="email" placeholder="you@example.com" {...p} />;
  }
);

export const PasswordField = forwardRef<HTMLInputElement, Omit<FieldProps, "type" | "inputMode">>(function PasswordField(
  { label, value, onChange, error, hint, disabled, autoComplete, autoFocus, placeholder, name = "password" },
  ref
) {
  const id = useId();
  const [show, setShow] = useState(false);
  const desc = [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13.5px] font-medium text-ink-2">{label}</label>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          name={name}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={desc}
          autoCapitalize="none"
          spellCheck={false}
          className={`${inputCls} pr-12`}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-mute transition hover:bg-black/5 hover:text-ink"
        >
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {hint && !error && <p id={`${id}-h`} className="mt-1.5 text-[12.5px] leading-snug text-mute">{hint}</p>}
      {error && <p id={`${id}-e`} className="mt-1.5 text-[12.5px] leading-snug text-red-600">{error}</p>}
    </div>
  );
});

/** Form-level error. Receives focus when a new message appears so screen readers announce it. */
export function FormError({ message }: { message: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) ref.current?.focus({ preventScroll: false });
  }, [message]);
  if (!message) return null;
  return (
    <div ref={ref} role="alert" tabIndex={-1} className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[14px] leading-snug text-red-700 outline-none">
      {message}
    </div>
  );
}

export function SubmitButton({ loading, children, loadingText }: { loading: boolean; children: React.ReactNode; loadingText?: string }) {
  return (
    <button type="submit" disabled={loading} aria-busy={loading} className="btn btn-primary h-12 w-full text-[15px] disabled:cursor-not-allowed disabled:opacity-60">
      {loading ? (<><Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> {loadingText ?? "Working…"}</>) : children}
    </button>
  );
}

export function ActionButton({
  loading, onClick, children, variant = "ghost",
}: { loading: boolean; onClick: () => void; children: React.ReactNode; variant?: "ghost" | "primary" }) {
  return (
    <button type="button" onClick={onClick} disabled={loading} aria-busy={loading} className={`btn ${variant === "primary" ? "btn-primary" : "btn-ghost"} h-12 w-full text-[15px] disabled:cursor-not-allowed disabled:opacity-60`}>
      {loading ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> : children}
    </button>
  );
}

export const linkCls = "font-medium text-volt underline-offset-4 hover:underline";
