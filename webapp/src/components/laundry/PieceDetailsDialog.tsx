import { type FormEvent, useState } from 'react'
import { Minus, Plus, Shirt } from 'lucide-react'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import { isWebOnly } from '@/lib/cloudAuth'
import { cn, formatMoney } from '@/lib/utils'

export type PieceDetails = { qty: number; rateOverride?: number; alias?: string; color?: string; brand?: string; packaging?: string; defects?: string; stains?: string[]; remarks?: string }
export const STAINS = ['A', 'B', 'C', 'D', 'E']

export function StainPicker({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  return <fieldset className="min-w-0"><legend className="mb-1 text-[13px] font-semibold">Stains</legend><div className="flex gap-1.5">{STAINS.map((stain) => <button key={stain} type="button" aria-pressed={value.includes(stain)} onClick={() => onChange(value.includes(stain) ? value.filter((item) => item !== stain) : [...value, stain])} className={cn('h-11 min-w-0 flex-1 rounded-lg border text-sm font-semibold', value.includes(stain) ? 'border-pos-brand bg-pos-wash text-pos-link' : 'border-pos-field')}>{stain}</button>)}</div></fieldset>
}

/** Edit one piece-billed garment: how many, colour, brand, packing, damage, stains and remarks. */
export default function PieceDetailsDialog({ title, subtitle, unitLabel, image, rate, initial, isNew, onCancel, onSave }: {
  title: string; subtitle: string; unitLabel: string; image?: string; rate?: number; initial: Partial<PieceDetails>; isNew?: boolean
  onCancel: () => void; onSave: (details: PieceDetails) => void
}) {
  const [qty, setQty] = useState(String(initial.qty ?? 1))
  const [price, setPrice] = useState(String(initial.rateOverride ?? rate ?? ''))
  const [details, setDetails] = useState({ color: initial.color || '', brand: initial.brand || '', packaging: initial.packaging || '', defects: initial.defects || '', alias: initial.alias || '', remarks: initial.remarks || '' })
  const [stains, setStains] = useState<string[]>(initial.stains || [])
  const focus = useDialogFocus<HTMLElement, HTMLInputElement>(onCancel)
  const count = Math.round(Number(qty))
  const valid = Number.isFinite(count) && count >= 1 && count <= 10000
  const text = (key: keyof typeof details, label: string, placeholder: string, max = 60) => <label className="pos-label">{label}<input value={details[key]} maxLength={max} placeholder={placeholder} onChange={(event) => setDetails((previous) => ({ ...previous, [key]: event.target.value }))} className="pos-field font-normal" /></label>
  // The website always bills the catalogue price, so the price is only editable in the desktop app.
  const override = !isWebOnly && price !== '' && Number(price) > 0 && Number(price) !== rate ? Number(price) : undefined
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid) return
    const clean = Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.trim() || undefined]))
    onSave({ qty: count, rateOverride: override, ...clean, stains: stains.length ? stains : undefined })
  }
  return <div className="fixed inset-0 z-[60] grid items-end bg-[#17151f]/50 font-pos text-pos-ink sm:place-items-center sm:p-5">
    <section ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Garment details" className="max-h-[100dvh] w-full overflow-hidden rounded-t-2xl bg-pos-paper outline-none sm:max-w-[640px] sm:rounded-2xl">
      <form onSubmit={submit} className="flex max-h-[100dvh] flex-col sm:max-h-[calc(100dvh-40px)]">
        <div className="pos-scroll flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 sm:p-5">
          <div className="flex items-center gap-3">
            {image ? <img src={image} alt="" className="h-14 w-14 shrink-0 object-contain sm:h-16 sm:w-16" /> : <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-pos-wash text-pos-link"><Shirt className="h-6 w-6" /></span>}
            <div className="min-w-0 flex-1"><h2 className="font-figure text-xl font-bold leading-tight">{title}</h2><p className="text-sm text-pos-copy">{subtitle}</p><p className="text-sm font-bold">{formatMoney(override ?? rate ?? 0)} per {unitLabel}</p></div>
            <div className="flex shrink-0 items-center rounded-[10px] border border-pos-field">
              <button type="button" aria-label="One less" disabled={count <= 1} onClick={() => setQty(String(Math.max(1, count - 1)))} className="grid h-12 w-11 place-items-center disabled:opacity-35"><Minus className="h-4 w-4" strokeWidth={2.6} /></button>
              <input ref={focus.initialFocusRef} aria-label="Quantity" inputMode="numeric" value={qty} onFocus={(event) => event.target.select()} onChange={(event) => setQty(event.target.value.replace(/\D/g, '').slice(0, 5))} className="h-12 w-11 bg-transparent text-center text-xl font-bold tabular-nums outline-none" />
              <button type="button" aria-label="One more" onClick={() => setQty(String((count || 0) + 1))} className="grid h-12 w-11 place-items-center"><Plus className="h-4 w-4" strokeWidth={2.6} /></button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {text('color', 'Colour', 'Blue', 40)}{text('brand', 'Brand', 'Brand name', 40)}{text('packaging', 'Packing', 'Hanger or fold', 40)}
            {text('defects', 'Damage', 'Button missing', 200)}{text('alias', 'Name for this item', 'Office shirt')}
            {!isWebOnly ? <label className="pos-label">Price each<input inputMode="decimal" type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} className="pos-field font-semibold" /></label> : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2"><StainPicker value={stains} onChange={setStains} />{text('remarks', 'Remarks', 'Anything to remember', 300)}</div>
        </div>
        <footer className="flex shrink-0 gap-2.5 border-t border-pos-line p-3 sm:justify-end sm:px-5"><button type="button" onClick={onCancel} className="pos-btn h-12 flex-1 px-5 text-sm sm:flex-none">Cancel</button><button type="submit" disabled={!valid} className="pos-fill h-12 flex-[2] px-6 text-[15px] sm:flex-none">{isNew ? 'Add to bill' : 'Save'}{valid && rate ? ` ${formatMoney(count * (override ?? rate))}` : ''}</button></footer>
      </form>
    </section>
  </div>
}
