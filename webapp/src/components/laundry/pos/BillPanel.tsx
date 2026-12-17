import { useEffect, useState, type ReactNode } from 'react'
import { ImagePlus, Loader2, Minus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { garmentImage } from '@/lib/garmentVisual'
import type { LaundryCatalogue, LaundryQuote } from '@/lib/laundry'
import { cn, formatMoney } from '@/lib/utils'

type PaymentMode = 'Pay Later' | 'Cash' | 'UPI' | 'Card' | 'Bank'
const PAY: Array<[PaymentMode, string]> = [['Pay Later', 'Pay later'], ['Cash', 'Cash'], ['UPI', 'UPI'], ['Card', 'Card'], ['Bank', 'Bank']]

export type BillLine = { key: string; garment: string; service: string; qty: number; name: string; serviceName: string; unit: string; detail: string; image?: string; amount: number; editable: boolean }

export default function BillPanel(props: {
  open: boolean; onClose: () => void
  lines: BillLine[]; locked: boolean
  onStep: (line: BillLine, change: number) => void; onQuantity: (line: BillLine, value: string) => void; onRemove: (line: BillLine) => void; onEdit: (line: BillLine) => void; onClear: () => void
  quote?: LaundryQuote; quoteError: string; refreshing: boolean
  adjustments: ReactNode; adjustmentNote?: string
  isEditing: boolean
  paymentMode: PaymentMode; setPaymentMode: (mode: PaymentMode) => void
  cashShifts: Array<{ id: string; status: string; register: string }>; cashRegister: string; setCashRegister: (value: string) => void
  paymentReference: string; setPaymentReference: (value: string) => void
  paymentLink: { pending: boolean; intent: string; failed: boolean; prepare: () => void }
  walletPaise: number
  notes: string; setNotes: (value: string) => void
  hasBulkItems: boolean; containerCount: string; setContainerCount: (value: string) => void
  photoPath: string; photoError: string; setPhotoPath: (value: string) => void; setPhotoError: (value: string) => void
  error: string; actionText: string; canCommit: boolean; pending: boolean; onBook: () => void
}) {
  const { quote, lines, paymentMode } = props
  const openRegisters = props.cashShifts.filter((shift) => shift.status === 'Open')
  const due = Math.max(0, (quote?.grandTotal || 0) - props.walletPaise / 100)
  const noteCount = (props.notes.trim() ? 1 : 0) + (props.photoPath ? 1 : 0)
  const money = 'flex h-11 min-w-0 flex-1 flex-col justify-center rounded-[9px] border border-pos-line px-2 text-left leading-tight hover:bg-pos-wash'
  return <>
    {props.open ? <button type="button" aria-label="Close bill" onClick={props.onClose} className="fixed inset-y-0 left-0 z-30 hidden w-full bg-[#0e0d0c]/50 md:block lg:hidden" /> : null}
    <aside aria-label="Bill" className={cn('fixed inset-y-0 right-0 z-40 w-full flex-col overflow-y-auto border-l border-pos-line bg-pos-paper md:w-[420px] lg:static lg:z-auto lg:flex lg:w-[348px] lg:shrink-0 xl:w-[384px]', props.open ? 'flex' : 'hidden')}>
      <div className="flex h-[46px] shrink-0 items-center gap-1 pl-4 pr-2">
        <strong className="flex-1 font-bold">{lines.length ? `${lines.length} ${lines.length === 1 ? 'item' : 'items'}` : 'Bill'}</strong>
        {lines.length && !props.locked ? <button type="button" onClick={props.onClear} className="h-10 rounded-lg px-2.5 text-[13px] font-semibold text-pos-danger hover:bg-pos-wash">Clear</button> : null}
        <button type="button" onClick={props.onClose} aria-label="Back to garments" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-pos-wash lg:hidden"><X className="h-5 w-5" /></button>
      </div>

      <div className="pos-scroll min-h-[132px] flex-1 overflow-y-auto border-t border-pos-line">
        {lines.map((line) => <div key={line.key} className="flex min-h-14 items-center gap-2 border-b border-pos-line py-1 pl-2 pr-3">
          <button type="button" disabled={!line.editable || props.locked} onClick={() => props.onEdit(line)} aria-label={`Edit ${line.name}`} className="group flex min-h-[46px] min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left enabled:hover:bg-pos-wash">
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{line.name}</span><span className="block truncate text-xs text-pos-copy">{line.detail}</span></span>
            {line.editable && !props.locked ? <Pencil className="h-4 w-4 shrink-0 text-pos-link" aria-hidden="true" /> : null}
          </button>
          {props.locked ? <span className="text-sm font-bold tabular-nums">{line.qty}{line.unit === 'Kilogram' ? ' kg' : ''}</span> : <div className="flex shrink-0 items-center rounded-[9px] border border-pos-line">
            <button type="button" onClick={() => props.onStep(line, -1)} aria-label={line.qty <= 1 && line.unit !== 'Kilogram' ? `Remove ${line.name}` : `Less ${line.name}`} className="grid h-10 w-9 place-items-center rounded-l-[9px] hover:bg-pos-wash">{line.qty <= 1 && ['Piece', 'Pair'].includes(line.unit) ? <Trash2 className="h-3.5 w-3.5 text-pos-danger" /> : <Minus className="h-3.5 w-3.5" strokeWidth={2.8} />}</button>
            <Quantity line={line} onCommit={(value) => props.onQuantity(line, value)} />
            <button type="button" onClick={() => props.onStep(line, 1)} aria-label={`More ${line.name}`} className="grid h-10 w-9 place-items-center rounded-r-[9px] hover:bg-pos-wash"><Plus className="h-3.5 w-3.5" strokeWidth={2.8} /></button>
          </div>}
          <span className="w-[60px] shrink-0 text-right text-sm font-bold tabular-nums">{formatMoney(line.amount)}</span>
        </div>)}
        {!lines.length ? <div className="flex h-full min-h-[132px] flex-col items-center justify-center gap-2 p-4 text-sm text-pos-copy"><img src={garmentImage({ name: 'mixed' })} alt="" className="hidden h-24 w-24 object-contain opacity-70 sm:block" />Tap a garment to add it</div> : null}
      </div>

      <div className="flex shrink-0 flex-col gap-2.5 border-t border-pos-line px-4 pb-4 pt-2.5">
        <div className="flex gap-1.5">
          <Popover><PopoverTrigger asChild><button type="button" aria-label="Charge, discount and GST" className="flex min-w-0 flex-[3] gap-1.5 rounded-[9px] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-brand-300">
            {([['Charge', formatMoney(quote?.charges || 0)], ['Discount', quote?.discounts ? `−${formatMoney(quote.discounts)}` : formatMoney(0)], ['GST', quote?.taxAmount ? formatMoney(quote.taxAmount) : 'None']] as const).map(([label, value]) => <span key={label} className={money}><span className="text-xs text-pos-copy">{label}</span><span className="truncate text-[13px] font-bold tabular-nums">{value}</span></span>)}
          </button></PopoverTrigger>
            <PopoverContent side="top" align="end" className="pos-scroll max-h-[70dvh] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-xl border-pos-line bg-pos-paper p-4 font-pos text-pos-ink shadow-2xl">{props.adjustmentNote ? <p className="text-sm leading-5 text-pos-copy">{props.adjustmentNote}</p> : props.adjustments}</PopoverContent>
          </Popover>
          <Popover><PopoverTrigger asChild><button type="button" className="h-11 min-w-0 flex-1 rounded-[9px] border border-pos-line px-1 text-xs font-semibold leading-tight hover:bg-pos-wash">Note, photo{noteCount ? ` (${noteCount})` : ''}</button></PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-[min(340px,calc(100vw-24px))] rounded-xl border-pos-line bg-pos-paper p-4 font-pos text-pos-ink shadow-2xl"><div className="flex flex-col gap-3">
              <label className="pos-label">Order note<textarea aria-label="Order remarks" value={props.notes} maxLength={600} rows={2} onChange={(event) => props.setNotes(event.target.value)} placeholder="Call before delivery" className="pos-field h-auto py-2 font-normal" /></label>
              {!props.isEditing ? <label className="pos-btn cursor-pointer border-dashed border-pos-link text-pos-link"><ImagePlus className="h-4 w-4" />{props.photoPath ? 'Photo added. Change it' : 'Add a photo'}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 1_000_000) { props.setPhotoError('Choose an image under 1 MB.'); props.setPhotoPath(''); return } const reader = new FileReader(); reader.onload = () => { props.setPhotoPath(String(reader.result || '')); props.setPhotoError('') }; reader.readAsDataURL(file) }} /></label> : null}
              {props.photoError ? <p role="alert" className="text-[13px] text-pos-danger">{props.photoError}</p> : null}
            </div></PopoverContent>
          </Popover>
        </div>

        {props.hasBulkItems && !props.isEditing ? <label className="flex items-center justify-between gap-3 text-sm font-semibold">Number of bags<input aria-label="Bag or container count" inputMode="numeric" value={props.containerCount} onChange={(event) => props.setContainerCount(event.target.value.replace(/[^0-9]/g, '').slice(0, 3))} placeholder="1" className="pos-field h-10 !w-20 text-center font-bold" /></label> : null}

        {!props.isEditing ? <>
          <div role="group" aria-label="Payment" className="flex gap-0.5 rounded-[10px] bg-pos-soft p-[3px]">{PAY.map(([mode, label]) => <button key={mode} type="button" aria-pressed={paymentMode === mode} onClick={() => props.setPaymentMode(mode)} className={cn('h-10 flex-auto rounded-lg px-1.5 text-[13px] font-semibold', paymentMode === mode ? 'bg-pos-paper text-pos-link shadow-sm' : 'text-pos-copy')}>{label}</button>)}</div>
          {paymentMode === 'Cash' && openRegisters.length !== 1 ? <label className="sr-only" htmlFor="pos-register">Cash register</label> : null}
          {paymentMode === 'Cash' && openRegisters.length !== 1 ? openRegisters.length ? <select id="pos-register" value={props.cashRegister} onChange={(event) => props.setCashRegister(event.target.value)} className="pos-field"><option value="">Choose the cash register</option>{openRegisters.map((shift) => <option key={shift.id} value={shift.register}>{shift.register}</option>)}</select> : <p className="text-[13px] leading-5 text-pos-warn">No cash register is open. Ask the manager to open one in Cash closing.</p> : null}
          {paymentMode !== 'Pay Later' && paymentMode !== 'Cash' ? <div className="flex gap-2"><input aria-label="Payment reference" value={props.paymentReference} onChange={(event) => props.setPaymentReference(event.target.value)} placeholder={`${paymentMode} reference (optional)`} className="pos-field flex-1" />{paymentMode === 'UPI' && due > 0 ? <button type="button" disabled={props.paymentLink.pending || props.refreshing} onClick={props.paymentLink.prepare} className="pos-btn text-pos-link">{props.paymentLink.pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}UPI link</button> : null}</div> : null}
          {paymentMode === 'UPI' && props.paymentLink.intent ? <div className="flex items-center gap-2 rounded-lg bg-pos-wash px-3 py-1.5 text-[13px]"><span className="min-w-0 flex-1 truncate">{props.paymentLink.intent}</span><button type="button" onClick={() => void navigator.clipboard?.writeText(props.paymentLink.intent)} className="h-9 font-semibold text-pos-link">Copy</button></div> : null}
          {paymentMode === 'UPI' && props.paymentLink.failed ? <p role="alert" className="text-[13px] text-pos-danger">The payment link could not be prepared.</p> : null}
        </> : null}

        {props.error || props.quoteError ? <p role="alert" className="rounded-lg bg-pos-soft px-3 py-2 text-[13px] leading-5 text-pos-danger">{props.error || props.quoteError}</p> : null}
        <div className="flex items-center gap-3">
          <div className="min-w-[104px] shrink-0"><p className="text-xs text-pos-copy">{props.walletPaise ? `After wallet ${formatMoney(props.walletPaise / 100)}` : 'Total'}</p><p aria-live="polite" className={cn('font-figure text-[28px] font-extrabold leading-tight tracking-tight transition-opacity', props.refreshing && 'opacity-50')}>{formatMoney(due)}</p></div>
          <button type="button" title="Ctrl + Enter" disabled={!props.canCommit} onClick={props.onBook} className="pos-main min-w-0 flex-1">{props.pending ? <Loader2 className="h-5 w-5 animate-spin" /> : null}<span className="truncate">{props.actionText}</span></button>
        </div>
      </div>
    </aside>
  </>
}

/** Type the number directly instead of tapping + many times. Empty or zero text is put back on blur. */
function Quantity({ line, onCommit }: { line: BillLine; onCommit: (value: string) => void }) {
  const [text, setText] = useState(String(line.qty))
  useEffect(() => { setText(String(line.qty)) }, [line.qty])
  const kg = line.unit === 'Kilogram'
  return <span className="flex items-center"><input aria-label={`Quantity of ${line.name}`} inputMode={['Piece', 'Pair'].includes(line.unit) ? 'numeric' : 'decimal'} value={text} onFocus={(event) => event.target.select()} onChange={(event) => { const value = event.target.value.replace(/[^0-9.]/g, '').slice(0, 7); setText(value); if (Number(value) > 0) onCommit(value) }} onBlur={() => setText(String(line.qty))} style={{ width: `${Math.max(2, text.length + 0.6)}ch` }} className="h-10 bg-transparent text-center text-sm font-bold tabular-nums outline-none focus:text-pos-link" />{kg ? <span className="pr-0.5 text-xs font-semibold text-pos-copy">kg</span> : null}</span>
}

/** Charge, discount and GST: the shop's saved options first, then a typed amount. */
export function Adjustments(props: {
  catalogue?: LaundryCatalogue; gstEnabled: boolean
  chargeRuleIds: string[]; onChargeChange: (ids: string[]) => void; chargeValue: string; chargeCustom: boolean; setChargeCustom: (on: boolean) => void; setChargeValue: (value: string) => void; setCharges: (value: number) => void
  discountRuleIds: string[]; onDiscountChange: (ids: string[]) => void; discountType: '' | 'amount' | 'percentage'; discountValue: string; setDiscountType: (value: '' | 'amount' | 'percentage') => void; setDiscountValue: (value: string) => void; setDiscounts: (value: number) => void
  taxRuleId: string; taxRate: number; onTaxChange: (value: string) => void
}) {
  const { catalogue } = props
  const ruleText = (rule: { name: string; type: string; amount: number }) => `${rule.name} (${rule.type === 'Percentage' ? `${rule.amount}%` : formatMoney(rule.amount)})`
  const gstRule = catalogue?.taxRules.find((rule) => rule.rate === 18 && /laundry|9997/i.test(rule.name))
  const gstOn = props.taxRate === 18 || (Boolean(gstRule) && props.taxRuleId === gstRule?.id)
  // A saved draft or an older order can hold a rule / rate this shop no longer offers: show it, so it can be changed.
  const oddTax = (Boolean(props.taxRuleId) && props.taxRuleId !== gstRule?.id) || (!props.taxRuleId && props.taxRate > 0 && props.taxRate !== 18) || (!props.gstEnabled && (Boolean(props.taxRuleId) || props.taxRate > 0))
  const select = (label: string, rows: LaundryCatalogue['chargeRules'], selected: string[], custom: boolean, pick: (value: string) => void) => <select aria-label={label} value={custom ? '__custom__' : selected.length > 1 ? '__many__' : selected[0] || ''} onChange={(event) => pick(event.target.value)} className="pos-field">
    <option value="">None</option><option value="__custom__">Type an amount</option>
    {selected.length > 1 ? <option value="__many__" disabled>{selected.length} saved options</option> : null}
    {selected.length === 1 && !rows.some((rule) => rule.id === selected[0]) ? <option value={selected[0]} disabled>Saved option no longer available</option> : null}
    {rows.filter((rule) => rule.active !== false || selected.includes(rule.id)).map((rule) => <option key={rule.id} value={rule.id}>{ruleText(rule)}</option>)}</select>
  const tooMuch = props.discountType === 'percentage' && Number(props.discountValue) > 100
  return <div className="flex flex-col gap-3">
    <label className="pos-label">Charge{select('Charge', catalogue?.chargeRules || [], props.chargeRuleIds, props.chargeCustom, (value) => { props.onChargeChange(value && value !== '__custom__' ? [value] : []); props.setChargeCustom(value === '__custom__'); props.setChargeValue(''); props.setCharges(0) })}</label>
    {props.chargeCustom ? <input aria-label="Custom charge amount" type="number" min="0" step="0.01" inputMode="decimal" value={props.chargeValue} onChange={(event) => props.setChargeValue(event.target.value)} placeholder="Amount in ₹" className="pos-field font-semibold" /> : null}
    <label className="pos-label">Discount{select('Discount', catalogue?.discountRules || [], props.discountRuleIds, Boolean(props.discountType), (value) => { props.onDiscountChange(value && value !== '__custom__' ? [value] : []); props.setDiscountType(value === '__custom__' ? 'amount' : ''); props.setDiscountValue(''); props.setDiscounts(0) })}</label>
    {props.discountType ? <div className="flex gap-2"><input aria-label="Custom discount amount" type="number" min="0" step="0.01" inputMode="decimal" value={props.discountValue} onChange={(event) => props.setDiscountValue(event.target.value)} placeholder={props.discountType === 'percentage' ? 'Percent' : 'Amount in ₹'} className="pos-field flex-1 font-semibold" />
      {(['amount', 'percentage'] as const).map((type) => <button key={type} type="button" aria-pressed={props.discountType === type} aria-label={type === 'amount' ? 'Discount in rupees' : 'Discount in percent'} onClick={() => props.setDiscountType(type)} className={cn('pos-btn w-11 px-0 text-base', props.discountType === type && 'border-pos-brand bg-pos-wash text-pos-link')}>{type === 'amount' ? '₹' : '%'}</button>)}</div> : null}
    {tooMuch ? <p role="alert" className="text-[13px] text-pos-danger">Enter a percentage from 0 to 100.</p> : null}
    <div className="pos-label">GST{props.gstEnabled || oddTax ? <div className="flex gap-2"><button type="button" aria-pressed={!gstOn && !oddTax} onClick={() => props.onTaxChange('')} className={cn('pos-btn flex-1', !gstOn && !oddTax && 'border-pos-brand bg-pos-wash text-pos-link')}>None</button>{props.gstEnabled ? <button type="button" aria-pressed={gstOn} onClick={() => props.onTaxChange(gstRule?.id || '__gst18__')} className={cn('pos-btn flex-1', gstOn && 'border-pos-brand bg-pos-wash text-pos-link')}>18%</button> : null}</div> : <p className="text-[13px] font-normal leading-5 text-pos-copy">GST is not enabled for this store. The owner can turn it on in Settings, Store profile.</p>}
      {oddTax ? <p role="alert" className="text-[13px] font-normal leading-5 text-pos-warn">This order has an old GST setting. Choose one above before booking.</p> : null}</div>
  </div>
}
