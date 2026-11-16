import type { ButtonHTMLAttributes } from 'react'

const styles = {
  primary: 'bg-primary text-primary-text',
  secondary: 'bg-surface text-text border border-border',
  danger: 'bg-surface text-danger border border-danger',
}

export function Button({
  variant = 'primary', className = '', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof styles }) {
  return (
    <button
      {...props}
      className={`min-h-tap min-w-tap rounded-card px-4 font-medium disabled:opacity-50 ${styles[variant]} ${className}`}
    />
  )
}
