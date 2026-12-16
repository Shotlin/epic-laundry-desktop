import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, FileText, Loader2, MessageCircle, Pencil, Phone, Plus, Printer, Shirt, Tag, User, X } from 'lucide-react'
import { apiGet, apiPost, operatorErrorMessage } from '@/lib/api'
import { garmentImage } from '@/lib/garmentVisual'
import { detailsFor, parseOrderNotes } from '@/lib/orderNotes'
import { STATUS, nextStep } from '@/components/laundry/pos/status'
import { printAndReport, type PrintKind, type Receipt, type TagData } from '@/lib/bookingPrint'
import { OrderStatusDialog, type StatusMove, type StatusOverride } from '@/components/laundry/OrderStatusDialog'
import { summaryRows } from '@/lib/priceBreakdown'
import { type LaundryCatalogue, type LaundryOrder, type LaundryPaymentSummary } from '@/lib/laundry'
import { cn, formatMoney } from '@/lib/utils'
import { canUseUi } from '@/lib/permissions'
import { isWebOnly, sessionFromStoredCloud } from '@/lib/cloudAuth'

type Detail = LaundryOrder & { timeline?: Array<{ id: string; ts: string; action: string }>; notes?: string; receipt?: Receipt; tags?: TagData[]; containerTags?: TagData[] }

const day = (value?: string) => { const date = new Date(`${String(value || '').slice(0, 10)}T00:00:00`); return Number.isNaN(date.getTime()) ? value || '' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }
/** wa.me needs the country code; a bare 10-digit number is an Indian mobile. */
const whatsapp = (phone: string) => { const digits = phone.replace(/\D/g, ''); return digits.length === 10 ? `91${digits}` : digits }

/** One order, opened inside the Orders section. Right after booking it also says so and offers the prints. */
export default function OrderSummaryPage({ id, backTo = '/laundry/orders' }: { id: string; backTo?: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const justBooked = Boolean((location.state as { justBooked?: boolean } | null)?.justBooked)
  const [printing, setPrinting] = useState<PrintKind | ''>('')
  const client = useQueryClient()
  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => isWebOnly ? Promise.resolve(sessionFromStoredCloud()) : apiGet<{ user: { roles: string[] } | null }>('/auth/session') })
  const roles = session.data?.user?.roles
  const canMove = canUseUi(roles, 'orders.transition')
  const canPay = canUseUi(roles, 'payments.collect')
  const canEdit = canUseUi(roles, 'orders.edit')
  const detail = useQuery({ queryKey: ['laundry-order', id], queryFn: () => apiGet<Detail>(`/laundry/orders/${id}`), retry: false })
  const payments = useQuery({ queryKey: ['laundry-order-payments', id], queryFn: () => apiGet<LaundryPaymentSummary>(`/laundry/orders/${id}/payments`), enabled: Boolean(detail.data) })
  const catalogue = useQuery({ queryKey: ['laundry-catalogue'], queryFn: () => apiGet<LaundryCatalogue>('/laundry/catalogue'), staleTime: 60_000 })
  const [move, setMove] = useState<StatusMove | null>(null)
  const [notice, setNotice] = useState('')
  const [paying, setPaying] = useState(false)
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState('Cash')
  const [reference, setReference] = useState('')
  const [payError, setPayError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const order = detail.data
  const notes = useMemo(() => parseOrderNotes(order?.notes), [order?.notes])
  const garmentById = useMemo(() => new Map((catalogue.data?.garments || []).map((item) => [item.id, item])), [catalogue.data])

  const refresh = () => { for (const key of ['laundry-orders', 'laundry-order', 'laundry-dashboard', 'laundry-dispatch', 'laundry-order-payments']) client.invalidateQueries({ queryKey: [key] }) }
  const transition = useMutation({
    mutationFn: ({ move: m, override }: { move: StatusMove; override?: StatusOverride }) => apiPost<LaundryOrder>(`/laundry/orders/${m.order.id}/transition`, { state: m.next, expectedVersion: m.order.version, ...override }),
    onSuccess: (updated) => { setMove(null); setNotice(`Done. This order is now: ${STATUS[updated.state]?.words || updated.state}.`); refresh() },
  })
  const collect = useMutation({
    mutationFn: () => apiPost(`/laundry/orders/${id}/payments`, { amount: Number(amount), mode, reference }),
    onSuccess: () => { setAmount(''); setReference(''); setPaying(false); setPayError(''); setNotice('Payment saved.'); refresh() },
    onError: (cause) => setPayError(operatorErrorMessage(cause, 'The payment could not be saved.')),
  })
  const cancel = useMutation({
    mutationFn: () => apiPost(`/laundry/orders/${id}/cancel`, { reason: reason.trim(), expectedVersion: order?.version }),
    onSuccess: () => { setCancelling(false); setReason(''); setNotice('This order is cancelled.'); refresh() },
    onError: (cause) => setNotice(operatorErrorMessage(cause, 'The order could not be cancelled.')),
  })

  const shell = 'flex h-full flex-col overflow-y-auto bg-pos-paper font-pos text-sm leading-[1.4] text-pos-ink lg:overflow-hidden'
  if (detail.isLoading) return <div className={cn(shell, 'items-center justify-center')}><Loader2 className="h-7 w-7 animate-spin text-pos-brand" /></div>
  if (detail.isError || !order) return <section role="alert" className={cn(shell, 'items-center justify-center gap-3 p-6 text-center')}><h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">We could not open this order</h1><p className="text-pos-copy">Check the internet and try again, or search for the order number.</p><div className="flex gap-2"><button type="button" onClick={() => void detail.refetch()} className="pos-btn">Try again</button><button type="button" onClick={() => navigate(backTo)} className="pos-fill">All orders</button></div></section>

  const plain = STATUS[order.state]
  const step = nextStep(order)
  const closed = order.state === 'Delivered' || order.state === 'Cancelled'
  // The backend changes garments only before washing starts.
  const garmentsOpen = canEdit && (order.state === 'Booked' || order.state === 'Picked Up')
  const outstanding = Math.max(0, payments.data?.outstanding ?? order.grandTotal)
  const paid = payments.data?.paid ?? 0
  const rows = summaryRows({ subtotal: order.subtotal, charges: order.charges, discounts: order.discounts, taxAmount: order.taxAmount, taxRate: order.taxRate, breakdown: order.breakdown }).filter((row) => row.kind !== 'subtotal')
  const pieces = order.items.reduce((sum, item) => sum + (['Piece', 'Pair'].includes(item.unit) ? item.qty : detailsFor(notes.lines, item.garmentName, item.qty)?.pieceCount || 0), 0)
  const quantity = (item: LaundryOrder['items'][number]) => item.unit === 'Kilogram' ? `${item.qty} kg` : item.unit === 'Piece' ? String(item.qty) : `${item.qty} ${item.unit.toLowerCase()}`
  const editLink = `/laundry/new-order?edit=${encodeURIComponent(order.id)}&returnTo=${encodeURIComponent(`/laundry/orders/${order.id}`)}`
  const printLink = `/laundry/print-centre?order=${encodeURIComponent(order.id)}`
  const message = encodeURIComponent(`Hi ${order.customer.name}, your laundry order ${order.orderNumber} is ${plain.words.toLowerCase()}.${closed ? '' : ` Due ${day(order.expectedDeliveryDate)}.`}${order.state !== 'Cancelled' && outstanding > 0 ? ` Balance ${formatMoney(outstanding)}.` : ''}`)
  const facts = [
    ['Booked', day(order.orderDate)], ['Due', day(order.expectedDeliveryDate) || 'Not set'],
    ['Delivery', (order.fulfillmentMode || 'Store').replace(' Order', '')], ['Address', [order.deliveryAddress, order.serviceZone].filter(Boolean).join(', ') || 'At the store'],
    ['Payment', order.paymentMode || 'Pay later'], ['Order from', order.source === 'MARKETPLACE' ? 'LNDRY app' : 'Store'],
    ...(order.pickupRider ? [['Pickup captain', order.pickupRider.name]] : []), ...(order.deliveryRider ? [['Delivery captain', order.deliveryRider.name]] : []),
  ]
  // Beside the buttons on a computer; inside the page, above the fixed buttons, on a phone.
  const totals = <><Row label="Garments" value={formatMoney(order.subtotal)} />{rows.map((row) => <Row key={row.label} label={row.label} value={`${row.kind === 'discount' ? '−' : ''}${formatMoney(row.amount)}`} />)}<Row label="Bill total" value={formatMoney(order.grandTotal)} strong />{(payments.data?.payments || []).map((payment) => <Row key={payment.id} label={`Paid by ${payment.mode}, ${day(payment.postingDate)}${payment.reference ? ` (${payment.reference})` : ''}`} value={formatMoney(payment.amount)} />)}</>
  async function print(kind: PrintKind) {
    if (!order?.receipt) { navigate(printLink); return }
    setPrinting(kind); setNotice('')
    try { setNotice(await printAndReport({ order: { id: order.id, orderNumber: order.orderNumber }, receipt: order.receipt, tags: order.tags || [], containerTags: order.containerTags }, kind)) } finally { setPrinting('') }
  }
  const tagCount = (order.tags?.length || 0) + (order.containerTags?.length || 0)
  const printTags = () => void print(order.tags?.length ? 'tags' : 'bag-tags')
  const startPaying = () => { setPaying(true); setPayError(''); setAmount(String(outstanding)) }

  return <div className={shell}>
    <header className="sticky top-0 z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-pos-line bg-pos-paper px-3 py-2.5 xl:px-4">
      <button type="button" onClick={() => navigate(backTo)} aria-label="Back to all orders" title="All orders" className="pos-btn w-11 px-0"><ArrowLeft className="h-4 w-4" /></button>
      <h1 className="font-figure text-[28px] font-extrabold leading-tight tracking-tight">{order.orderNumber}</h1>
      <span title={plain.hint} className={cn('shrink-0 rounded-lg px-3 py-1.5 font-bold', plain.tone)}>{plain.words}</span>
      <div className="pos-bare flex w-full gap-2 overflow-x-auto md:ml-auto md:w-auto">
        {garmentsOpen ? <Link to={editLink} className="pos-btn border-pos-brand text-pos-link"><Pencil className="h-4 w-4" />Edit order</Link> : canEdit && !closed ? <Link to={editLink} className="pos-btn"><Pencil className="h-4 w-4" />Edit date, address</Link> : null}
        <button type="button" disabled={Boolean(printing)} onClick={() => void print('receipt')} className="pos-btn">{printing === 'receipt' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}Print bill</button>
        <button type="button" disabled={Boolean(printing) || (Boolean(order.receipt) && !tagCount)} onClick={printTags} className="pos-btn">{printing && printing !== 'receipt' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}Print tags</button>
        {canEdit && !closed ? <button type="button" onClick={() => setCancelling(true)} className="pos-btn text-pos-danger">Cancel order</button> : null}
      </div>
    </header>
    {justBooked ? <section aria-label="Order booked" className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-pos-line bg-pos-goodwash px-4 py-3">
      <p role="status" className="mr-auto flex items-center gap-2.5 text-base font-bold text-pos-good"><span className="grid h-7 w-7 place-items-center rounded-full bg-pos-good text-pos-paper"><Check className="h-4 w-4" strokeWidth={3.4} /></span>Order booked</p>
      {tagCount ? <button type="button" autoFocus disabled={Boolean(printing)} onClick={printTags} className="pos-fill h-12 px-5 text-[15px]">{printing && printing !== 'receipt' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}Print {tagCount} {tagCount === 1 ? 'tag' : 'tags'}</button> : null}
      {order.tags?.length && order.containerTags?.length ? <button type="button" disabled={Boolean(printing)} onClick={() => void print('bag-tags')} className="pos-btn h-12">Bag tags</button> : null}
      <Link to="/laundry/new-order" className="pos-btn h-12 px-4 text-[15px]">Next customer<ArrowRight className="h-4 w-4" /></Link>
    </section> : null}
    {notice ? <div role="status" className="flex min-h-10 shrink-0 items-center gap-3 border-b border-pos-line bg-pos-wash px-4 text-[13px] font-semibold"><span className="flex-1">{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice('')} className="grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button></div> : null}
    {cancelling ? <form onSubmit={(event) => { event.preventDefault(); if (reason.trim().length >= 3) cancel.mutate() }} className="flex shrink-0 flex-wrap items-center gap-2 border-b border-pos-line bg-pos-warnwash px-4 py-2.5"><label className="flex min-w-[220px] flex-1 items-center gap-3 font-semibold text-pos-warn"><span className="hidden sm:inline">Why cancel?</span><input autoFocus aria-label="Reason for cancelling" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Write the reason" className="pos-field flex-1 font-normal" /></label><button type="submit" disabled={reason.trim().length < 3 || cancel.isPending} className="pos-fill bg-[#b3261e] hover:bg-[#8f1e17]">{cancel.isPending ? 'Cancelling…' : 'Cancel this order'}</button><button type="button" onClick={() => setCancelling(false)} className="pos-btn">Keep it</button></form> : null}

    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <main className="flex min-w-0 flex-1 flex-col lg:min-h-0">
        <dl className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-2.5 border-b border-pos-line px-4 py-3 sm:grid-cols-3 xl:flex xl:flex-wrap xl:gap-x-8">{facts.map(([label, value]) => <div key={label} className="min-w-0 xl:max-w-[280px]"><dt className="text-xs text-pos-copy">{label}</dt><dd title={value} className="truncate font-semibold">{value}</dd></div>)}</dl>
        <div className="flex h-11 shrink-0 items-center gap-3 border-b border-pos-line px-4 text-[13px] font-semibold text-pos-copy"><span className="flex-1">{order.items.length} {order.items.length === 1 ? 'item' : 'items'}{pieces ? `, ${pieces} ${pieces === 1 ? 'piece' : 'pieces'}` : ''}</span><span className="hidden w-20 text-right sm:block">Quantity</span><span className="hidden w-20 text-right sm:block">Price</span><span className="w-20 text-right">Total</span>{garmentsOpen ? <span className="w-11" /> : null}</div>
        <div className="pos-scroll lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {order.items.map((item, index) => {
            const garment = item.garment ? garmentById.get(item.garment) : undefined
            const picture = garmentImage(garment || { name: item.garmentName }); const line = detailsFor(notes.lines, item.garmentName, item.qty)
            const extra = [line?.alias, line?.color, line?.brand, line?.packaging ? `Packing: ${line.packaging}` : '', line?.defects ? `Damage: ${line.defects}` : '', line?.remarks].filter(Boolean).join(', ')
            return <div key={`${item.garment}:${item.service}:${index}`} className="flex items-center gap-3 border-b border-pos-line px-4 py-2.5 tabular-nums">
              {picture ? <img src={picture} alt="" className="h-14 w-14 shrink-0 object-contain" /> : <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-pos-wash text-pos-link"><Shirt className="h-6 w-6" /></span>}
              <div className="min-w-0 flex-1"><p className="text-base font-semibold leading-tight">{item.garmentName}</p><p className="text-[13px] text-pos-copy">{item.serviceName}{line?.pieceCount ? `, ${line.pieceCount} pieces` : ''}<span className="sm:hidden">, {quantity(item)} × {formatMoney(item.rate)}</span></p>
                {extra ? <p className="text-[13px]">{extra}</p> : null}
                {line?.inside.length || line?.stains?.length ? <p className="mt-1 flex flex-wrap gap-1">{line.inside.map((piece) => <span key={piece.name} className="rounded-md bg-pos-soft px-2 py-0.5 text-xs font-semibold">{piece.name} × {piece.count}</span>)}{line.stains?.length ? <span className="rounded-md bg-pos-warnwash px-2 py-0.5 text-xs font-semibold text-pos-warn">Stain {line.stains.join(', ')}</span> : null}</p> : null}</div>
              <span className="hidden w-20 text-right text-base font-semibold sm:block">{quantity(item)}</span><span className="hidden w-20 text-right sm:block">{formatMoney(item.rate)}</span><span className="w-20 text-right text-base font-bold">{formatMoney(item.amount)}</span>
              {garmentsOpen ? <Link to={`${editLink}&line=${encodeURIComponent(`${item.garment}:${item.service}`)}`} aria-label={`Edit ${item.garmentName}`} title="Edit this garment" className="-mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-pos-link hover:bg-pos-wash"><Pencil className="h-4 w-4" /></Link> : null}
            </div>
          })}
          {garmentsOpen ? <div className="p-4"><Link to={editLink} className="pos-btn w-full border-dashed border-pos-link text-pos-link sm:w-auto"><Plus className="h-4 w-4" />Add more garments</Link></div> : null}
          {notes.remarks ? <div className="px-4 pb-4 pt-2"><p className="text-xs text-pos-copy">Order note</p><p className="whitespace-pre-line font-semibold">{notes.remarks}</p></div> : null}
          {order.photoPaths ? <div className="px-4 pb-4"><img src={order.photoPaths} alt="Photo taken at booking" className="max-h-56 rounded-xl object-contain" /></div> : null}
        </div>
      </main>

      <aside aria-label="Customer, progress and payment" className="flex shrink-0 flex-col border-pos-line pb-[176px] short:pb-[84px] lg:min-h-0 lg:pb-0 lg:w-[330px] lg:border-l 2xl:w-[384px]">
        <div className="flex shrink-0 items-center gap-1.5 border-b border-t border-pos-line px-4 py-2.5 lg:border-t-0"><div className="min-w-0 flex-1"><p className="truncate text-[17px] font-bold leading-tight">{order.customer.name || 'Customer'}</p><p className="tabular-nums text-pos-copy">{order.customer.phone}</p></div>
          {order.customer.phone ? <><a href={`tel:${order.customer.phone}`} aria-label="Call the customer" title="Call" className="pos-btn w-11 px-0"><Phone className="h-4 w-4" /></a><a href={`https://wa.me/${whatsapp(order.customer.phone)}?text=${message}`} target="_blank" rel="noreferrer" aria-label="Write to the customer on WhatsApp" title="WhatsApp" className="pos-btn w-11 px-0"><MessageCircle className="h-4 w-4" /></a></> : null}
          {order.customer.id ? <Link to={`/laundry/customers/${order.customer.id}`} aria-label="Customer profile" title="Profile" className="pos-btn w-11 px-0"><User className="h-4 w-4" /></Link> : null}</div>
        <dl className="flex flex-col gap-1 border-b border-pos-line px-4 py-3 tabular-nums lg:hidden">{totals}</dl>
        <div className="pos-scroll px-4 py-3.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <ol>{(order.timeline || []).slice().reverse().map((event, index, all) => <li key={event.id} className="flex gap-3"><span className="flex flex-col items-center"><span className={cn('mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full', index ? 'border-2 border-pos-field text-transparent' : 'bg-pos-brand text-white')}><Check className="h-3 w-3" strokeWidth={4} /></span>{index < all.length - 1 ? <span className="w-0.5 flex-1 bg-pos-line" /> : null}</span><div className="min-w-0 pb-3.5"><p className={cn('leading-snug', index ? 'text-pos-copy' : 'font-semibold')}>{event.action}</p><p className="text-xs text-pos-copy">{new Date(event.ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p></div></li>)}</ol>
        </div>
        <div className="fixed inset-x-0 bottom-[62px] z-20 flex md:bottom-0 md:left-[84px] shrink-0 flex-col gap-2 border-t border-pos-line bg-pos-paper px-4 pb-4 pt-3 tabular-nums short:flex-row short:items-center short:gap-4 short:pb-3 short:[&>*]:flex-1 lg:static">
          <dl className="hidden flex-col gap-1 lg:flex">{totals}</dl>
          <div className="flex items-end justify-between"><span className="font-semibold">{order.state === 'Cancelled' ? 'Cancelled' : outstanding <= 0 ? 'Paid in full' : paid > 0 ? 'Balance left' : 'To collect'}</span><span className={cn('font-figure text-[28px] font-extrabold leading-none tracking-tight', outstanding <= 0 && 'text-pos-good')}>{formatMoney(outstanding <= 0 ? paid : outstanding)}</span></div>
          {paying ? <form onSubmit={(event) => { event.preventDefault(); if (Number(amount) > 0 && Number(amount) <= outstanding && !collect.isPending) collect.mutate() }} className="flex flex-col gap-2">
            <div role="group" aria-label="Paid by" className="flex gap-0.5 rounded-[10px] bg-pos-soft p-[3px]">{['Cash', 'UPI', 'Card', 'Bank'].map((item) => <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className={cn('h-10 flex-1 rounded-lg text-[13px] font-semibold', mode === item ? 'bg-pos-paper text-pos-link shadow-sm' : 'text-pos-copy')}>{item}</button>)}</div>
            <div className="flex gap-2"><label className="flex h-12 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-pos-field px-3 text-lg font-bold focus-within:border-pos-brand">₹<input autoFocus aria-label="Amount received" inputMode="decimal" value={amount} onFocus={(event) => event.target.select()} onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ''))} className="w-full min-w-0 bg-transparent outline-none" /></label>{mode !== 'Cash' ? <input aria-label="Payment reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Reference" className="pos-field h-12 flex-1" /> : null}</div>
            {Number(amount) > outstanding ? <p role="alert" className="text-[13px] text-pos-danger">The balance is only {formatMoney(outstanding)}.</p> : null}{payError ? <p role="alert" className="text-[13px] text-pos-danger">{payError}</p> : null}
            <div className="flex gap-2"><button type="button" onClick={() => setPaying(false)} className="pos-btn h-12 flex-1">Close</button><button type="submit" disabled={!(Number(amount) > 0) || Number(amount) > outstanding || collect.isPending} className="pos-fill h-12 flex-[2] text-[15px]">{collect.isPending ? 'Saving…' : 'Save payment'}</button></div>
          </form> : !closed ? <div className="flex flex-col gap-2.5 short:!flex-[2] short:flex-row short:[&>*]:flex-1">
            <div className="flex gap-2">{canPay && outstanding > 0 && payments.data ? <button type="button" onClick={startPaying} className="pos-btn h-12 flex-1 border-pos-brand text-[15px] text-pos-link">Collect payment</button> : null}{canMove && order.state === 'Ready' ? <button type="button" onClick={() => setMove({ order, next: 'Out for Delivery' })} className="pos-btn h-12 flex-1 text-[15px]">Send for delivery</button> : null}</div>
            {canMove && step ? <button type="button" onClick={() => setMove({ order, next: step.state })} className="pos-main w-full">{step.words}</button> : null}
          </div> : null}
        </div>
      </aside>
    </div>

    <OrderStatusDialog move={move} pending={transition.isPending} error={transition.error} onConfirm={(override) => move && transition.mutate({ move, override })} onClose={() => { transition.reset(); setMove(null) }} onReload={() => { transition.reset(); setMove(null); refresh() }} />
  </div>
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={cn('flex justify-between gap-3', strong ? 'font-bold' : 'text-pos-copy')}><dt className="truncate">{label}</dt><dd className="shrink-0">{value}</dd></div>
}
