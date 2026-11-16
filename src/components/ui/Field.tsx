import { useId, type InputHTMLAttributes } from 'react'

export function Field({
  label, error, className = '', ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null }) {
  const id = useId()
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-[13px] font-semibold">{label}</label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        {...props}
        className="min-h-12 rounded-xl border border-border-strong bg-surface px-3.5 text-text shadow-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/25"
      />
      {error && <p id={`${id}-err`} role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  )
}
