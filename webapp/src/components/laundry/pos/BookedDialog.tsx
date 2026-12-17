import { useState } from 'react'
import { Check, Loader2, Printer, X } from 'lucide-react'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import { formatMoney } from '@/lib/utils'

export type BookedTag = { tagNumber: string; garment: string; service: string; sequence: number; total: number; orderDate: string; expectedDeliveryDate: string; customer: string; orderNumber: string }
export type PrintKind = 'tags' | 'bag-tags' | 'receipt'
export type BookedOrder = {
  orderId?: string; orderNumber: string; customer: { name: string; phone: string }; expectedDeliveryDate: string
  grandTotal: number; paymentStatus: string; paymentMode: string; tags: BookedTag[]; bagTags: BookedTag[]
}

/** Shown right after booking. "Open order" is focused, so pressing Enter again opens the order page. */
export default function BookedDialog({ order, onPrint, onOpenOrder, onClose }: {
  order: BookedOrder; onPrint: (kind: PrintKind, pdf: boolean) => Promise<string>; onOpenOrder: () => void; onClose: () => void
}) {
  const [busy, setBusy] = useState<PrintKind | 'pdf' | ''>('')
  const [notice, setNotice] = useState('')
  const focus = useDialogFocus<HTMLDivElement, HTMLButtonElement>(onClose)
  const tags = [...order.tags, ...order.bagTags]
  async function print(kind: PrintKind, pdf = false) {
    setBusy(pdf ? 'pdf' : kind); setNotice('')
    try { setNotice(await onPrint(kind, pdf)) } finally { setBusy('') }
  }
  return <div className="fixed inset-0 z-[60] grid place-items-center bg-[#0e0d0c]/50 font-pos text-pos-ink sm:p-5">
    <div ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Order booked" className="flex h-full w-full flex-col overflow-hidden bg-pos-paper outline-none sm:h-auto sm:max-h-[min(540px,100%)] sm:max-w-[860px] sm:rounded-2xl md:flex-row">
      <div className="flex shrink-0 flex-col gap-2.5 p-5 md:w-[360px] md:p-6">
        <div className="flex items-center justify-between"><p className="flex items-center gap-2 font-semibold text-pos-good"><Check className="h-5 w-5" strokeWidth={2.6} />Order booked</p>
          <button type="button" onClick={onClose} aria-label="Close receipt" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-pos-wash"><X className="h-4 w-4" /></button></div>
        <h2 className="break-all font-figure text-4xl font-extrabold leading-none tracking-tight">{order.orderNumber}</h2>
        <p className="text-sm leading-5 text-pos-copy">{order.customer.name} <span className="whitespace-nowrap tabular-nums">{order.customer.phone}</span><br />Due {order.expectedDeliveryDate}. {order.paymentStatus === 'Paid' ? `Paid by ${order.paymentMode}` : order.paymentStatus === 'Part Paid' ? 'Part paid' : 'Not paid yet'}</p>
        <p className="font-figure text-[28px] font-bold leading-none">{formatMoney(order.grandTotal)}</p>
        <div className="mt-auto flex flex-col gap-2.5 pt-4">
          {order.orderId ? <button ref={focus.initialFocusRef} type="button" onClick={onOpenOrder} className="pos-main w-full">Open order</button> : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={Boolean(busy) || !order.tags.length} onClick={() => void print('tags')} className="pos-btn">{busy === 'tags' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}Print tags</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => void print('receipt')} className="pos-btn">{busy === 'receipt' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}Receipt</button>
            {order.bagTags.length ? <button type="button" disabled={Boolean(busy)} onClick={() => void print('bag-tags')} className="pos-btn">{busy === 'bag-tags' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}Bag tags</button> : null}
            <button type="button" disabled={Boolean(busy)} onClick={() => void print('receipt', true)} className="pos-btn">{busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Receipt PDF</button>
          </div>
          <button type="button" onClick={onClose} className="h-12 rounded-[10px] bg-pos-wash font-bold text-pos-link">Next customer</button>
        </div>
        {notice ? <p role="status" className="text-[13px] leading-5 text-pos-copy">{notice}</p> : null}
      </div>
      <div className="pos-scroll min-h-0 flex-1 overflow-y-auto bg-pos-soft p-4 md:p-6">
        <div className="grid grid-cols-2 gap-2.5">{tags.map((tag) => <div key={tag.tagNumber} className="min-w-0 rounded bg-white px-2 py-3 text-center text-[13px] font-bold leading-[1.3] text-black">
          <p className="truncate text-base font-extrabold uppercase">{tag.customer}</p><p className="truncate text-sm uppercase">{tag.garment}</p>
          <p className="truncate">{tag.service} ({tag.sequence}/{tag.total})</p><p className="text-xs">Due {tag.expectedDeliveryDate}</p><p className="truncate text-xs font-semibold">{tag.tagNumber}</p>
        </div>)}</div>
      </div>
    </div>
  </div>
}
