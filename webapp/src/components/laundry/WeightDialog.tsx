import { type FormEvent, useMemo, useState } from 'react'
import { Minus, Plus, Weight } from 'lucide-react'
import { StainPicker } from '@/components/laundry/PieceDetailsDialog'
import { garmentImage } from '@/lib/garmentVisual'
import { isWebOnly } from '@/lib/cloudAuth'
import { cn, formatMoney } from '@/lib/utils'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import AddGarmentDialog, { type NewGarment } from '@/components/laundry/AddGarmentDialog'

export type WeightDetails = { qty: number; pieceCount?: number; rateOverride?: number; alias?: string; breakdown?: Record<string, number>; stains?: string[]; remarks?: string }
type GarmentLite = { id: string; name: string; unit: string; photo?: string; visual_key?: string; categoryName?: string; active?: boolean }

/** Opens when staff add a kilogram-billed service: set the weight, and optionally list the pieces inside the bag. */
export default function WeightDialog({ title, subtitle, unitLabel, image, rate, initial, garments, categories, defaultCategory, onCreateGarment, onCancel, onSave }: {
  title: string; subtitle: string; unitLabel: string; image?: string; rate?: number; initial?: Partial<WeightDetails>; garments: GarmentLite[]
  categories: Array<{ id: string; name: string; parentId?: string | null; active?: boolean }>; defaultCategory?: string; onCreateGarment: (garment: NewGarment) => Promise<string | void>
  onCancel: () => void; onSave: (details: WeightDetails) => void
}) {
  const [adding, setAdding] = useState(false)
  const [addPending, setAddPending] = useState(false)
  const [addError, setAddError] = useState('')
  const [price, setPrice] = useState(initial?.rateOverride ? String(initial.rateOverride) : rate ? String(rate) : '')
  const [pieceText, setPieceText] = useState(initial?.pieceCount ? String(initial.pieceCount) : '')
  const [weight, setWeight] = useState(initial?.qty ? String(initial.qty) : '')
  const [alias, setAlias] = useState(initial?.alias || '')
  const [remarks, setRemarks] = useState(initial?.remarks || '')
  const [stains, setStains] = useState<string[]>(initial?.stains || [])
  const [breakdown, setBreakdown] = useState<Record<string, number>>(initial?.breakdown || {})
  const [search, setSearch] = useState('')
  const focus = useDialogFocus<HTMLElement, HTMLInputElement>(onCancel)
  const pieces = useMemo(() => garments.filter((item) => item.active !== false && ['Piece', 'Pair'].includes(item.unit) && item.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 60), [garments, search])
  const counted = Object.values(breakdown).reduce((sum, count) => sum + count, 0)
  const total = pieceText !== '' ? Number(pieceText) || 0 : counted
  const parsed = Number(weight)
  const valid = Number.isFinite(parsed) && parsed > 0 && parsed <= 10000
  const change = (id: string, delta: number) => setBreakdown((previous) => {
    const next = { ...previous }; const value = Math.max(0, (next[id] || 0) + delta)
    if (value === 0) delete next[id]; else next[id] = value
    return next
  })
  const override = !isWebOnly && price !== '' && Number(price) > 0 && Number(price) !== rate ? Number(price) : undefined
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid) return
    onSave({ qty: Math.round(parsed * 1000) / 1000, pieceCount: total > 0 ? Math.round(total) : undefined, rateOverride: override, alias: alias.trim() || undefined, breakdown: counted ? breakdown : undefined, stains: stains.length ? stains : undefined, remarks: remarks.trim() || undefined })
  }
  return <div className="fixed inset-0 z-[60] grid bg-[#17151f]/50 font-pos text-pos-ink sm:place-items-center sm:p-5">
    <section ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Weight and garment details" className="h-[100dvh] w-full overflow-hidden bg-pos-paper outline-none sm:h-full sm:max-h-[620px] sm:max-w-[980px] sm:rounded-2xl">
      <form onSubmit={submit} className="flex h-full flex-col">
        <div className="pos-scroll flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          <div className="pos-scroll flex shrink-0 flex-col gap-3 p-4 md:w-[336px] md:overflow-y-auto md:border-r md:border-pos-line md:p-5">
            <div className="flex items-center gap-3">{image ? <img src={image} alt="" className="h-14 w-14 object-contain" /> : <Weight className="h-8 w-8 text-pos-link" />}<div className="min-w-0"><h2 className="font-figure text-xl font-bold leading-tight">{title}</h2><p className="text-[13px] text-pos-copy">{subtitle}</p></div></div>
            <label className="flex h-[72px] items-center gap-2 rounded-xl border-2 border-pos-brand px-4"><input ref={focus.initialFocusRef} aria-label={`Weight (${unitLabel})`} inputMode="decimal" value={weight} onFocus={(event) => event.target.select()} onChange={(event) => setWeight(event.target.value.replace(/[^0-9.]/g, '').slice(0, 7))} placeholder="0.0" className="w-full min-w-0 flex-1 bg-transparent font-figure text-[40px] font-extrabold outline-none placeholder:text-pos-field" /><span className="text-xl font-semibold text-pos-copy">{unitLabel}</span></label>
            <div className="grid grid-cols-2 gap-2.5">
              {!isWebOnly ? <label className="pos-label">Price per {unitLabel}<input inputMode="decimal" type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} className="pos-field font-semibold" /></label> : <div className="pos-label">Price per {unitLabel}<span className="flex h-11 items-center text-base font-bold">{formatMoney(rate || 0)}</span></div>}
              <label className="pos-label">Bag name<input value={alias} maxLength={60} onChange={(event) => setAlias(event.target.value)} placeholder="Blue bag" className="pos-field font-normal" /></label>
            </div>
            <StainPicker value={stains} onChange={setStains} />
            <label className="pos-label">Remarks<input value={remarks} maxLength={300} onChange={(event) => setRemarks(event.target.value)} placeholder="Anything to remember" className="pos-field font-normal" /></label>
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2.5 px-4 pb-2.5 pt-2 md:px-5 md:pt-5">
              <label className="flex shrink-0 items-center gap-2 text-sm font-bold"><input aria-label="Total pieces" inputMode="numeric" value={pieceText !== '' ? pieceText : counted ? String(counted) : ''} onChange={(event) => setPieceText(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="0" className="pos-field !w-16 text-center font-bold" />pieces</label>
              <input aria-label="Search garments" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Count what is in the bag" className="pos-field min-w-0 flex-1" />
              <button type="button" aria-label="Add a garment to the list" title="Add a garment to the list" onClick={() => setAdding(true)} className="pos-btn w-11 px-0"><Plus className="h-4 w-4" strokeWidth={2.4} /></button>
            </div>
            <div className="pos-scroll px-4 pb-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:px-5">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-2">
                {pieces.map((item) => { const n = breakdown[item.id] || 0; const picture = garmentImage(item); return <div key={item.id} className="relative">
                  <button type="button" aria-label={`Add one ${item.name}`} onClick={() => change(item.id, 1)} className={cn('flex h-[104px] w-full flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] px-1.5 hover:border-pos-brand', n ? 'border-pos-brand bg-pos-wash' : 'border-pos-line')}>{picture ? <img src={picture} alt="" loading="lazy" className="h-14 w-14 object-contain" /> : <span className="grid h-14 w-14 place-items-center rounded-lg bg-pos-wash font-figure text-xl font-bold text-pos-link">{item.name.slice(0, 1)}</span>}<span className="line-clamp-2 text-center text-[13px] font-semibold leading-[1.15]">{item.name}</span></button>
                  {n ? <><button type="button" aria-label={`Remove one ${item.name}`} onClick={() => change(item.id, -1)} className="absolute left-1.5 top-1.5 grid h-9 w-9 place-items-center rounded-lg border border-pos-line bg-pos-paper text-pos-link"><Minus className="h-4 w-4" strokeWidth={2.6} /></button><span className="pointer-events-none absolute right-1.5 top-1.5 grid h-7 min-w-7 place-items-center rounded-lg bg-pos-brand px-1.5 text-sm font-bold text-white">{n}</span></> : null}
                </div> })}
              </div>
              {!pieces.length ? <p className="py-10 text-center text-sm text-pos-copy">No garment found. Press + to add it.</p> : null}
            </div>
          </div>
        </div>
        <footer className="flex shrink-0 gap-2.5 border-t border-pos-line p-3 sm:justify-end sm:px-5"><button type="button" onClick={onCancel} className="pos-btn h-12 flex-1 px-5 text-sm sm:flex-none">Cancel</button><button type="submit" disabled={!valid} className="pos-fill h-12 flex-[2] px-6 text-[15px] sm:flex-none">{valid ? `${initial?.qty ? 'Save' : 'Add'} ${parsed} ${unitLabel}, ${formatMoney(parsed * (override ?? rate ?? 0))}` : 'Enter the weight'}</button></footer>
      </form>
    </section>
    {adding ? <AddGarmentDialog categories={categories} defaultCategory={defaultCategory} pending={addPending} error={addError} onCancel={() => setAdding(false)} onSave={async (garment) => { setAddPending(true); setAddError(''); try { const id = await onCreateGarment(garment); if (id) setBreakdown((previous) => ({ ...previous, [id]: 1 })); setAdding(false) } catch (reason) { setAddError(reason instanceof Error ? reason.message : 'The garment could not be saved.') } finally { setAddPending(false) } }} /> : null}
  </div>
}
