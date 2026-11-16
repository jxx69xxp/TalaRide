'use client'
import { Field } from '@/components/ui/Field'
import { Button } from '@/components/ui/Button'
import { Select } from '@/features/vehicles/shared'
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

export function ItemFields({ item, index, errors, scheduleTypes, otherTypes, unit, onChange, onRemove }: {
  item: ItemForm; index: number; errors: ItemErrors; scheduleTypes: { id: string; name: string }[]
  otherTypes: { id: string; name: string }[]; unit: string; onChange: (p: Partial<ItemForm>) => void; onRemove?: () => void
}) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-card border border-border bg-surface p-3">
      <legend className="px-1 text-sm font-medium">Item {index + 1}</legend>
      <Select label="Part or service" value={item.partTypeId} onChange={(e) => onChange({ partTypeId: e.target.value })} aria-invalid={!!errors.partType}>
        <option value="">Choose…</option>
        {scheduleTypes.length > 0 && <optgroup label="On this vehicle's schedule">{scheduleTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
        <optgroup label="Other types">{otherTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
        <option value={OTHER}>Other…</option>
      </Select>
      {errors.partType && <p role="alert" className="text-sm text-danger">{errors.partType}</p>}
      {item.partTypeId === OTHER && <Field label="New part or service name" value={item.newName} onChange={(e) => onChange({ newName: e.target.value })} />}
      <Field label="Description" value={item.description} onChange={(e) => onChange({ description: e.target.value })} />
      <label className="flex min-h-tap items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={item.replaced} onChange={(e) => onChange({ replaced: e.target.checked })} className="size-5" /> Part replaced
      </label>
      <Field label="Brand" value={item.brand} onChange={(e) => onChange({ brand: e.target.value })} />
      <Field label="Part number" value={item.partNumber} onChange={(e) => onChange({ partNumber: e.target.value })} />
      <Select label="Condition" value={item.condition} onChange={(e) => onChange({ condition: e.target.value })}>
        <option value="">Not specified</option>
        <option value="oem">OEM</option><option value="aftermarket">Aftermarket</option>
        <option value="used">Used</option><option value="refurbished">Refurbished</option>
      </Select>
      <Field label="Cost (PHP)" inputMode="decimal" value={item.cost} onChange={(e) => onChange({ cost: e.target.value })} error={errors.cost} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Warranty (months)" inputMode="numeric" value={item.warrantyMonths} onChange={(e) => onChange({ warrantyMonths: e.target.value })} error={errors.warrantyMonths} />
        <Field label={`Warranty (${unit})`} inputMode="numeric" value={item.warrantyDistance} onChange={(e) => onChange({ warrantyDistance: e.target.value })} error={errors.warrantyDistance} />
      </div>
      {onRemove && <Button variant="danger" onClick={onRemove}>Remove item {index + 1}</Button>}
    </fieldset>
  )
}
