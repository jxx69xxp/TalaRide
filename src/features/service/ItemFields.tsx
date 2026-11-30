'use client'
import { useId, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/ui/Icon'
import { isIntIn, isMoney, MAX_INTERVAL_DISTANCE, MAX_MONTHS } from '@/lib/domain/limits'

export const OTHER = '__other'
export type ItemForm = {
  id?: string // set when editing an existing item
  partTypeId: string; newName: string; description: string; replaced: boolean; brand: string; partNumber: string
  condition: string; cost: string; warrantyMonths: string; warrantyDistance: string
}
export const blankItem = (over: Partial<ItemForm> = {}): ItemForm => ({
  partTypeId: '', newName: '', description: '', replaced: true, brand: '', partNumber: '', condition: '', cost: '', warrantyMonths: '', warrantyDistance: '', ...over,
})
export type ItemErrors = Partial<Record<'partType' | 'cost' | 'warrantyMonths' | 'warrantyDistance', string>>

export const validateItem = (i: ItemForm): ItemErrors => {
  const e: ItemErrors = {}
  if (!i.partTypeId || (i.partTypeId === OTHER && !i.newName.trim())) e.partType = 'Choose a part or service, or name it'
  if (i.cost.trim() && !isMoney(i.cost)) e.cost = MONEY_ERROR
  if (i.warrantyMonths.trim() && !isIntIn(i.warrantyMonths, 0, MAX_MONTHS)) e.warrantyMonths = `Whole months, 0 to ${MAX_MONTHS}`
  if (i.warrantyDistance.trim() && !isIntIn(i.warrantyDistance, 0, MAX_INTERVAL_DISTANCE)) e.warrantyDistance = 'Whole number, 0 to 1,000,000'
  return e
}
export const MONEY_ERROR = 'Enter an amount from 0 to 9,999,999,999.99, up to 2 decimals'
export const amount = (s: string): number => (s.trim() ? Number(s) : 0)
export const php = (n: number) => n.toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })

export const CONDITIONS = [['oem', 'OEM'], ['aftermarket', 'Aftermarket'], ['used', 'Used'], ['refurbished', 'Refurb']] as const

/** Numbered form section from the Log Service design: icon, title, optional right-hand tag. */
export function Section({ icon, title, tag, children }: { icon: IconName; title: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3.5 rounded-2xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <h2 className="flex items-center gap-2 font-display text-[17px] font-bold"><Icon name={icon} className="size-5 text-primary" />{title}</h2>
        {tag}
      </div>
      {children}
    </section>
  )
}
export const tag = 'rounded-md border border-border bg-surface-high px-2 py-0.5 font-mono text-[11px] font-semibold text-muted'

/** Small mono label + bordered input, used inside item cards. */
function Mini({ label, error, prefix, suffix, className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string; error?: string; prefix?: string; suffix?: string
}) {
  const id = useId()
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="font-mono text-[11px] font-semibold uppercase text-muted">{label}</label>
      <div className="flex min-h-11 items-center gap-1 rounded-lg border border-border-strong bg-surface px-3 shadow-sm focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        {prefix && <span className="font-mono text-sm font-bold text-primary">{prefix}</span>}
        <input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...props}
          className={`min-w-0 flex-1 bg-transparent text-sm font-medium outline-none ${prefix ? 'text-right font-mono font-bold' : ''}`} />
        {suffix && <span className="font-mono text-xs font-semibold text-muted">{suffix}</span>}
      </div>
      {error && <p id={`${id}-err`} role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  )
}

export function ItemFields({ item, index, errors, scheduleTypes, otherTypes, unit, onSchedule, onChange, onRemove }: {
  item: ItemForm; index: number; errors: ItemErrors; scheduleTypes: { id: string; name: string }[]
  otherTypes: { id: string; name: string }[]; unit: string; onSchedule?: boolean
  onChange: (p: Partial<ItemForm>) => void; onRemove?: () => void
}) {
  const selId = useId()
  const n = String(index + 1).padStart(2, '0')
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border bg-surface-low p-3.5 shadow-sm">
      <legend className="sr-only">Item {index + 1}</legend>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-surface-high px-1.5 py-0.5 font-mono text-[11px] font-bold">ITEM #{n}</span>
            {onSchedule && (
              <span className="flex items-center gap-1 rounded border border-info-border bg-info-bg px-2 py-0.5 font-mono text-[11px] font-semibold text-info">
                <Icon name="link" className="size-3.5" /> On schedule
              </span>
            )}
          </div>
          <label htmlFor={selId} className="sr-only">Part or service</label>
          <select id={selId} value={item.partTypeId} onChange={(e) => onChange({ partTypeId: e.target.value })} aria-invalid={!!errors.partType}
            className="min-h-11 w-full rounded-lg border border-border-strong bg-surface px-2 font-display text-base font-bold shadow-sm">
            <option value="">Choose part or service…</option>
            {scheduleTypes.length > 0 && <optgroup label="On this vehicle's schedule">{scheduleTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
            <optgroup label="Other types">{otherTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            <option value={OTHER}>Other…</option>
          </select>
          {errors.partType && <p role="alert" className="text-xs text-danger">{errors.partType}</p>}
        </div>
        {onRemove && (
          <button type="button" onClick={onRemove} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-danger-bg hover:text-danger">
            <Icon name="delete" label={`Remove item ${index + 1}`} className="size-5" />
          </button>
        )}
      </div>
      {item.partTypeId === OTHER && <Mini label="New part or service name" value={item.newName} onChange={(e) => onChange({ newName: e.target.value })} />}
      <Mini label="Description" value={item.description} onChange={(e) => onChange({ description: e.target.value })} />

      <label className="flex min-h-11 items-center justify-between rounded-lg border border-border bg-surface px-3">
        <span className="flex items-center gap-2 text-[13px] font-semibold"><Icon name="swap" className="size-[18px] text-primary" /> Part replaced</span>
        <input type="checkbox" role="switch" checked={item.replaced} onChange={(e) => onChange({ replaced: e.target.checked })} className="peer sr-only" />
        <span aria-hidden className="relative h-6 w-11 rounded-full bg-border-strong transition peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-accent after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-surface after:transition peer-checked:after:translate-x-5" />
      </label>

      <Mini label="Part brand & spec" value={item.brand} onChange={(e) => onChange({ brand: e.target.value })} />
      <Mini label="Part number / SKU" value={item.partNumber} onChange={(e) => onChange({ partNumber: e.target.value })} className="[&_input]:font-mono [&_input]:tracking-wider" />
      <div className="flex flex-col gap-1">
        <span className="font-mono text-[11px] font-semibold uppercase text-muted" id={`${selId}-cond`}>Condition</span>
        <div role="radiogroup" aria-labelledby={`${selId}-cond`} className="grid grid-cols-4 gap-1 rounded-lg border border-border bg-surface p-1 shadow-sm">
          {CONDITIONS.map(([v, l]) => {
            const on = item.condition === v
            return (
              <button key={v} type="button" role="radio" aria-checked={on} onClick={() => onChange({ condition: on ? '' : v })}
                className={`min-h-tap rounded font-mono text-[11px] ${on ? 'bg-primary font-bold text-primary-text shadow-sm' : 'font-medium text-muted'}`}>{l}</button>
            )
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Mini label="Part cost" prefix="₱" inputMode="decimal" value={item.cost} onChange={(e) => onChange({ cost: e.target.value })} error={errors.cost} className="col-span-2" />
        <Mini label="Warranty (months)" inputMode="numeric" value={item.warrantyMonths} onChange={(e) => onChange({ warrantyMonths: e.target.value })} error={errors.warrantyMonths} suffix="mos" />
        <Mini label={`Warranty (${unit})`} inputMode="numeric" value={item.warrantyDistance} onChange={(e) => onChange({ warrantyDistance: e.target.value })} error={errors.warrantyDistance} suffix={unit} />
      </div>
    </fieldset>
  )
}
