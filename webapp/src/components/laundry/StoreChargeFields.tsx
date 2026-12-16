import type { ChangeEvent } from 'react'

export type StoreChargeFormValue = {
  name: string
  type: '' | 'Flat' | 'Percentage'
  amount: string
  expressCharge: boolean
  description: string
  active: boolean
}

type Field = 'name' | 'type' | 'amount' | 'expressCharge' | 'description' | 'active'

export function StoreChargeFields({ form, onChange, autoFocusName = false }: { form: StoreChargeFormValue; onChange: (value: StoreChargeFormValue) => void; autoFocusName?: boolean }) {
  const isPercentage = form.type === 'Percentage'
  const update = (field: Field) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({
    ...form,
    [field]: field === 'expressCharge' || field === 'active' ? (event.target as HTMLInputElement).checked : event.target.value,
  } as StoreChargeFormValue)

  return <>
    <label className="block text-sm font-semibold text-pos-ink">Charge Name <span className="text-rose-600">*</span><input autoFocus={autoFocusName} required maxLength={50} aria-label="Charge Name" placeholder="Enter charge name" value={form.name} onChange={update('name')} className="mt-1.5 h-11 w-full rounded-xl border border-pos-line px-3 text-sm font-normal outline-none focus:ring-2 focus:ring-pos-brand" /><span className="mt-1 block text-right text-xs font-normal text-pos-copy">{form.name.length}/50</span></label>
    <label className="block text-sm font-semibold text-pos-ink">Charge In Type <span className="text-rose-600">*</span><select required aria-label="Charge In Type" value={form.type} onChange={update('type')} className="mt-1.5 h-11 w-full rounded-xl border border-pos-line bg-pos-paper px-3 text-sm font-normal outline-none focus:ring-2 focus:ring-pos-brand"><option value="">Select charge type</option><option value="Percentage">Percentage</option><option value="Flat">Amount</option></select></label>
    <label className="flex min-h-11 items-center gap-3 rounded-xl border border-pos-line bg-pos-wash px-3 text-sm font-semibold text-pos-ink"><input checked={form.expressCharge} onChange={update('expressCharge')} type="checkbox" className="h-4 w-4 accent-pos-brand" />Express charge <span className="ml-auto text-xs font-medium text-pos-copy">Added when Express Delivery is selected</span></label>
    <label className="block text-sm font-semibold text-pos-ink">Charge Amount <span className="text-rose-600">*</span><input required type="number" min="0" max={isPercentage ? 100 : undefined} step="any" aria-label="Charge Amount" placeholder={isPercentage ? 'Enter percentage' : 'Enter amount'} value={form.amount} onChange={update('amount')} className="mt-1.5 h-11 w-full rounded-xl border border-pos-line px-3 text-sm font-normal outline-none focus:ring-2 focus:ring-pos-brand" />{isPercentage ? <span className="mt-1 block text-xs font-normal text-pos-copy">Percentage must be from 0 to 100.</span> : null}</label>
    <label className="block text-sm font-semibold text-pos-ink">Description<textarea maxLength={500} aria-label="Description" placeholder="Optional description" value={form.description} onChange={update('description')} rows={2} className="mt-1.5 w-full resize-y rounded-xl border border-pos-line px-3 py-2.5 text-sm font-normal outline-none focus:ring-2 focus:ring-pos-brand" /><span className="mt-1 block text-right text-xs font-normal text-pos-copy">{form.description.length}/500</span></label>
    <div className="flex items-center justify-between gap-3 rounded-xl border border-pos-line bg-pos-wash px-3 py-2.5"><label className="flex items-center gap-3 text-sm font-semibold text-pos-ink"><input checked={form.active} onChange={update('active')} type="checkbox" className="h-4 w-4 accent-pos-brand" />Available to staff</label><span className="rounded-full bg-pos-wash px-2 py-1 text-xs font-bold text-pos-link">Epic-only option</span></div>
  </>
}
