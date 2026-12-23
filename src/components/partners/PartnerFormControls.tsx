"use client";

import { useId, type InputHTMLAttributes, type ReactNode } from "react";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

type FieldBase = {
  label: string;
  name: string;
  hint?: string;
  error?: string;
  required?: boolean;
};

function FieldFrame({
  id,
  label,
  hint,
  error,
  required,
  children,
}: FieldBase & { id: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block font-sans text-sm font-medium text-black">
        {label}
        {required ? (
          <span className="text-gray-mid">
            {" "}
            <span aria-hidden>*</span>
            <span className="sr-only">(required)</span>
          </span>
        ) : (
          <span className="font-normal text-gray-mid"> (optional)</span>
        )}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="font-sans text-xs leading-relaxed text-gray-mid">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="font-sans text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function describedBy(id: string, hint?: string, error?: string): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

type PartnerInputProps = FieldBase &
  Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "required" | "id">;

export function PartnerInput({ label, name, hint, error, required, ...rest }: PartnerInputProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} name={name} hint={hint} error={error} required={required}>
      <input
        id={id}
        name={name}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={`luxury-input ${FOCUS_RING}`}
        {...rest}
      />
    </FieldFrame>
  );
}

type PartnerTextareaProps = FieldBase & {
  rows?: number;
  maxLength?: number;
  defaultValue?: string;
  placeholder?: string;
};

export function PartnerTextarea({
  label,
  name,
  hint,
  error,
  required,
  rows = 4,
  ...rest
}: PartnerTextareaProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} name={name} hint={hint} error={error} required={required}>
      <textarea
        id={id}
        name={name}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={`luxury-textarea ${FOCUS_RING}`}
        {...rest}
      />
    </FieldFrame>
  );
}

type PartnerSelectProps = FieldBase & {
  options: { value: string; label: string }[];
  defaultValue?: string;
  placeholder?: string;
};

export function PartnerSelect({
  label,
  name,
  hint,
  error,
  required,
  options,
  defaultValue,
  placeholder = "Select an option",
}: PartnerSelectProps) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} name={name} hint={hint} error={error} required={required}>
      <select
        id={id}
        name={name}
        required={required}
        defaultValue={defaultValue ?? ""}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={`luxury-select ${FOCUS_RING}`}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

type PartnerCheckboxProps = {
  name?: string;
  value?: string;
  label: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  required?: boolean;
  onChange?: (checked: boolean) => void;
};

export function PartnerCheckbox({
  name,
  value,
  label,
  checked,
  defaultChecked,
  required,
  onChange,
}: PartnerCheckboxProps) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        name={name}
        value={value}
        required={required}
        checked={checked}
        defaultChecked={defaultChecked}
        onChange={onChange ? (event) => onChange(event.target.checked) : undefined}
        className={`mt-1 h-5 w-5 shrink-0 cursor-pointer rounded-none border border-black/40 accent-black ${FOCUS_RING}`}
      />
      <label htmlFor={id} className="cursor-pointer font-sans text-sm leading-relaxed text-black">
        {label}
      </label>
    </div>
  );
}

/** Polite status or assertive error message, announced by assistive technology. */
export function PartnerFormMessage({
  type,
  children,
}: {
  type: "error" | "success" | "info";
  children: ReactNode;
}) {
  if (type === "error") {
    return (
      <p role="alert" className="border border-red-700/40 bg-white px-4 py-3 font-sans text-sm text-red-700">
        {children}
      </p>
    );
  }
  return (
    <p role="status" className="border border-black/15 bg-white px-4 py-3 font-sans text-sm text-black">
      {children}
    </p>
  );
}

export function PartnerSubmitButton({
  pending,
  children,
  pendingLabel = "Please wait…",
  variant = "primary",
  className = "",
}: {
  pending: boolean;
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "border-black bg-black text-white hover:opacity-85"
      : "border-black bg-white text-black hover:bg-black hover:text-white";
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className={`inline-flex items-center justify-center border px-8 py-3.5 font-sans text-xs font-medium uppercase tracking-luxury transition-all duration-luxury ease-luxury disabled:cursor-not-allowed disabled:opacity-60 ${styles} ${FOCUS_RING} ${className}`}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}

export function PartnerButton({
  children,
  onClick,
  type = "button",
  variant = "secondary",
  disabled,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  variant?: "primary" | "secondary";
  disabled?: boolean;
  className?: string;
}) {
  const styles =
    variant === "primary"
      ? "border-black bg-black text-white hover:opacity-85"
      : "border-black bg-white text-black hover:bg-black hover:text-white";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center border px-8 py-3.5 font-sans text-xs font-medium uppercase tracking-luxury transition-all duration-luxury ease-luxury disabled:cursor-not-allowed disabled:opacity-60 ${styles} ${FOCUS_RING} ${className}`}
    >
      {children}
    </button>
  );
}
