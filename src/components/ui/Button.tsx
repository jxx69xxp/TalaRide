import type { ButtonHTMLAttributes } from 'react'

const styles = {
  primary: 'bg-primary text-primary-text shadow-sm',
  secondary: 'bg-surface-high text-text border border-border',
  danger: 'bg-surface text-danger border border-danger-border',
}

export function Button({
  variant = 'primary', type = 'button', className = '', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof styles }) {
  return (
    <button
      type={type}
      {...props}
      className={`min-h-tap min-w-tap rounded-xl px-4 font-semibold transition active:scale-[0.98] disabled:opacity-50 ${styles[variant]} ${className}`}
    />
  )
}
