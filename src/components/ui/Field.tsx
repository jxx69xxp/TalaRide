import { useId, type InputHTMLAttributes } from 'react'

export function Field({
  label, error, className = '', ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | null }) {
  const id = useId()
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        {...props}
        className="min-h-tap rounded-card border border-border bg-surface-low px-3 text-text"
      />
      {error && <p id={`${id}-err`} role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  )
}
