import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, BadgeCheck, Ban, CalendarClock, CalendarDays, Check, CheckCircle2, Copy, CreditCard, FileText, Link2, Loader2, MapPin, MessageCircle, Pencil, Phone, PackageCheck, Plus, Printer, Send, Shirt, Tag, Truck, User, WashingMachine, X, type LucideIcon } from 'lucide-react'
import { apiGet, apiPost, operatorErrorMessage } from '@/lib/api'
import { garmentImage } from '@/lib/garmentVisual'
import { detailsFor, parseOrderNotes } from '@/lib/orderNotes'
import { STATUS, nextStep } from '@/components/laundry/pos/status'
import { printAndReport, type PrintKind, type Receipt, type TagData } from '@/lib/bookingPrint'
import { OrderStatusDialog, type StatusMove, type StatusOverride } from '@/components/laundry/OrderStatusDialog'
import { summaryRows } from '@/lib/priceBreakdown'
import { type LaundryCatalogue, type LaundryOrder, type LaundryPaymentSummary } from '@/lib/laundry'
import { cn, formatMoney } from '@/lib/utils'
import { trackUrl, useMessageKit, whatsappLink } from '@/lib/trackLink'
import { canUseUi } from '@/lib/permissions'
import { isWebOnly, sessionFromStoredCloud } from '@/lib/cloudAuth'

type Detail = LaundryOrder & { timeline?: Array<{ id: string; ts: string; action: string }>; notes?: string; receipt?: Receipt; tags?: TagData[]; containerTags?: TagData[] }

// One colour per kind of action or fact, so a glance is enough. Tints are mixed from the colour, so they work in the dark theme too.
const C = { violet: '#6246ea', blue: '#0a7fd1', green: '#12906a', orange: '#e0790b', red: '#d6362b', pink: '#d1388f', teal: '#0e8f9c' }
const tint = (color: string, amount = 16) => `color-mix(in srgb, ${color} ${amount}%, transparent)`
const STEPS: Array<{ state: string[]; label: string; icon: LucideIcon; color: string }> = [
  { state: ['Booked', 'Picked Up'], label: 'Booked', icon: Shirt, color: C.violet },
  { state: ['In Process'], label: 'Washing', icon: WashingMachine, color: C.blue },
  { state: ['Ready'], label: 'Ready', icon: PackageCheck, color: C.green },
  { state: ['Out for Delivery'], label: 'On the way', icon: Truck, color: C.orange },
  { state: ['Delivered'], label: 'Given', icon: BadgeCheck, color: '#1a8f3c' },
]
const FACT_LOOK: Record<string, [LucideIcon, string]> = { Booked: [CalendarDays, C.violet], Due: [CalendarClock, C.orange], Delivery: [Truck, C.blue], Address: [MapPin, C.pink], Payment: [CreditCard, C.green], 'Order from': [Shirt, C.teal], 'Pickup captain': [Truck, C.blue], 'Delivery captain': [Truck, C.orange] }
const Tile = ({ icon: Icon, color, size = 'md' }: { icon: LucideIcon; color: string; size?: 'md' | 'lg' }) => <span aria-hidden="true" className={cn('grid shrink-0 place-items-center rounded-2xl', size === 'lg' ? 'h-14 w-14' : 'h-11 w-11')} style={{ background: tint(color), color }}><Icon className={size === 'lg' ? 'h-7 w-7' : 'h-6 w-6'} strokeWidth={2.2} /></span>
const day = (value?: string) => { const date = new Date(`${String(value || '').slice(0, 10)}T00:00:00`); return Number.isNaN(date.getTime()) ? value || '' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }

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
  const [offerSend, setOfferSend] = useState(false)
  const [copied, setCopied] = useState(false)
  const kit = useMessageKit()
  const [reason, setReason] = useState('')
  const order = detail.data
  const notes = useMemo(() => parseOrderNotes(order?.notes), [order?.notes])
  const garmentById = useMemo(() => new Map((catalogue.data?.garments || []).map((item) => [item.id, item])), [catalogue.data])

  const refresh = () => { for (const key of ['laundry-orders', 'laundry-order', 'laundry-dashboard', 'laundry-dispatch', 'laundry-order-payments']) client.invalidateQueries({ queryKey: [key] }) }
  const transition = useMutation({
    mutationFn: ({ move: m, override }: { move: StatusMove; override?: StatusOverride }) => apiPost<LaundryOrder>(`/laundry/orders/${m.order.id}/transition`, { state: m.next, expectedVersion: m.order.version, ...override }),
    onSuccess: (updated) => { setMove(null); setNotice(`Done. This order is now: ${STATUS[updated.state]?.words || updated.state}.`); setOfferSend(updated.state !== 'Cancelled'); refresh() },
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
  const waHref = whatsappLink(order, kit)
  const link = trackUrl(order.trackToken)
  async function copyLink() { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { setNotice(`Copy this link: ${link}`) } }
  const stepAt = Math.max(0, STEPS.findIndex((step) => step.state.includes(order.state)))
  const stateColor = order.state === 'Cancelled' ? C.red : STEPS[stepAt].color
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
    <header className="sticky top-0 z-20 shrink-0 border-b border-pos-line bg-pos-paper px-3 py-3 xl:px-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => navigate(backTo)} aria-label="Back to all orders" title="All orders" className="grid h-12 w-12 place-items-center rounded-2xl border border-pos-line hover:bg-pos-wash"><ArrowLeft className="h-6 w-6" /></button>
        <h1 className="font-figure text-[32px] font-extrabold leading-tight tracking-tight">{order.orderNumber}</h1>
        <span title={plain.hint} className="shrink-0 rounded-xl px-4 py-2 text-[15px] font-extrabold" style={{ background: tint(stateColor, 18), color: stateColor }}>{plain.words}</span>
      </div>
      <div className="pos-bare mt-3 flex gap-2.5 overflow-x-auto pb-0.5">
        {garmentsOpen ? <ActionLink to={editLink} icon={Pencil} color={C.violet}>Edit order</ActionLink> : canEdit && !closed ? <ActionLink to={editLink} icon={Pencil} color={C.violet}>Edit date, address</ActionLink> : null}
        <ActionButton onClick={() => void print('receipt')} disabled={Boolean(printing)} icon={FileText} color={C.blue} busy={printing === 'receipt'}>Print bill</ActionButton>
        <ActionButton onClick={printTags} disabled={Boolean(printing) || (Boolean(order.receipt) && !tagCount)} icon={Tag} color={C.teal} busy={Boolean(printing) && printing !== 'receipt'}>Print tags</ActionButton>
        {link ? <ActionButton onClick={() => void copyLink()} icon={copied ? Check : Link2} color={C.pink}>{copied ? 'Link copied' : 'Copy status link'}</ActionButton> : null}
        {canEdit && !closed ? <ActionButton onClick={() => setCancelling(true)} icon={Ban} color={C.red}>Cancel order</ActionButton> : null}
      </div>
    </header>
    <section aria-label="Order progress" className="shrink-0 border-b border-pos-line px-4 py-4" style={{ background: tint(stateColor, 7) }}>
      {order.state === 'Cancelled' ? <p className="flex items-center gap-3 text-lg font-extrabold" style={{ color: C.red }}><Tile icon={Ban} color={C.red} size="lg" />This order was cancelled</p>
        : <ol className="mx-auto flex max-w-3xl items-start">{STEPS.map((step, index) => {
          const done = index <= stepAt; const now = index === stepAt
          return <li key={step.label} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center" aria-current={now ? 'step' : undefined}>
            <span className="relative flex w-full items-center justify-center">
              {index > 0 ? <span className="absolute right-1/2 top-1/2 h-1.5 w-1/2 -translate-y-1/2 rounded-full" style={{ background: index <= stepAt ? STEPS[index - 1].color : 'var(--pos-line)' }} /> : null}
              {index < STEPS.length - 1 ? <span className="absolute left-1/2 top-1/2 h-1.5 w-1/2 -translate-y-1/2 rounded-full" style={{ background: index < stepAt ? step.color : 'var(--pos-line)' }} /> : null}
              <span className="relative grid h-14 w-14 place-items-center rounded-2xl text-white" style={{ background: done ? step.color : 'var(--pos-soft)', color: done ? '#fff' : 'var(--pos-copy)', boxShadow: now ? `0 0 0 5px ${tint(step.color, 30)}` : undefined }}>{done && !now ? <Check className="h-7 w-7" strokeWidth={3.2} /> : <step.icon className="h-7 w-7" strokeWidth={2.2} />}</span>
            </span>
            <span className={cn('text-[13px] leading-tight sm:text-[15px]', now ? 'font-extrabold' : 'font-semibold text-pos-copy')} style={now ? { color: step.color } : undefined}>{step.label}</span>
          </li>
        })}</ol>}
    </section>
    {justBooked ? <section aria-label="Order booked" className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-pos-line bg-pos-goodwash px-4 py-3">
      <p role="status" className="mr-auto flex items-center gap-2.5 text-base font-bold text-pos-good"><span className="grid h-7 w-7 place-items-center rounded-full bg-pos-good text-pos-paper"><Check className="h-4 w-4" strokeWidth={3.4} /></span>Order booked</p>
      {tagCount ? <button type="button" autoFocus disabled={Boolean(printing)} onClick={printTags} className="pos-fill h-12 px-5 text-[15px]">{printing && printing !== 'receipt' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}Print {tagCount} {tagCount === 1 ? 'tag' : 'tags'}</button> : null}
      {order.tags?.length && order.containerTags?.length ? <button type="button" disabled={Boolean(printing)} onClick={() => void print('bag-tags')} className="pos-btn h-12">Bag tags</button> : null}
      {waHref ? <a href={waHref} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-[#1ea952] px-4 text-[15px] font-bold text-white"><Send className="h-5 w-5" />Send on WhatsApp</a> : null}
      <Link to="/laundry/new-order" className="pos-btn h-12 px-4 text-[15px]">Next customer<ArrowRight className="h-4 w-4" /></Link>
    </section> : null}
    {offerSend && waHref ? <section aria-label="Tell the customer" className="flex shrink-0 flex-wrap items-center gap-3 border-b border-pos-line px-4 py-3" style={{ background: tint('#1ea952', 12) }}>
      <Tile icon={MessageCircle} color="#1ea952" /><p className="mr-auto min-w-[200px] flex-1 font-bold">Tell {order.customer.name || 'the customer'} what happened. The message has the status link.</p>
      <a href={waHref} target="_blank" rel="noreferrer" onClick={() => setOfferSend(false)} className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#1ea952] px-5 text-[15px] font-bold text-white"><Send className="h-5 w-5" />Send on WhatsApp</a>
      <button type="button" onClick={() => setOfferSend(false)} className="pos-btn h-12">Not now</button>
    </section> : null}
    {notice ? <div role="status" className="flex min-h-10 shrink-0 items-center gap-3 border-b border-pos-line bg-pos-wash px-4 text-[13px] font-semibold"><span className="flex-1">{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice('')} className="grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button></div> : null}
    {cancelling ? <form onSubmit={(event) => { event.preventDefault(); if (reason.trim().length >= 3) cancel.mutate() }} className="flex shrink-0 flex-wrap items-center gap-2 border-b border-pos-line bg-pos-warnwash px-4 py-2.5"><label className="flex min-w-[220px] flex-1 items-center gap-3 font-semibold text-pos-warn"><span className="hidden sm:inline">Why cancel?</span><input autoFocus aria-label="Reason for cancelling" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Write the reason" className="pos-field flex-1 font-normal" /></label><button type="submit" disabled={reason.trim().length < 3 || cancel.isPending} className="pos-fill bg-[#b3261e] hover:bg-[#8f1e17]">{cancel.isPending ? 'Cancelling…' : 'Cancel this order'}</button><button type="button" onClick={() => setCancelling(false)} className="pos-btn">Keep it</button></form> : null}

    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <main className="flex min-w-0 flex-1 flex-col lg:min-h-0">
        <dl className="grid shrink-0 grid-cols-1 gap-2.5 border-b border-pos-line px-4 py-3 min-[480px]:grid-cols-2 xl:grid-cols-3">{facts.map(([label, value]) => { const [Icon, color] = FACT_LOOK[label] || [Shirt, C.violet]; return <div key={label} className="flex min-w-0 items-center gap-3 rounded-2xl border border-pos-line p-2.5"><Tile icon={Icon} color={color} /><div className="min-w-0"><dt className="text-xs font-semibold text-pos-copy">{label}</dt><dd title={value} className="truncate text-[15px] font-bold">{value}</dd></div></div> })}</dl>
        <div className="flex h-11 shrink-0 items-center gap-3 border-b border-pos-line px-4 text-[13px] font-semibold text-pos-copy"><span className="flex-1">{order.items.length} {order.items.length === 1 ? 'item' : 'items'}{pieces ? `, ${pieces} ${pieces === 1 ? 'piece' : 'pieces'}` : ''}</span><span className="hidden w-20 text-right sm:block">Quantity</span><span className="hidden w-20 text-right sm:block">Price</span><span className="w-20 text-right">Total</span>{garmentsOpen ? <span className="w-11" /> : null}</div>
        <div className="pos-scroll lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {order.items.map((item, index) => {
            const garment = item.garment ? garmentById.get(item.garment) : undefined
            const picture = garmentImage(garment || { name: item.garmentName }); const line = detailsFor(notes.lines, item.garmentName, item.qty)
            const extra = [line?.alias, line?.color, line?.brand, line?.packaging ? `Packing: ${line.packaging}` : '', line?.defects ? `Damage: ${line.defects}` : '', line?.remarks].filter(Boolean).join(', ')
            return <div key={`${item.garment}:${item.service}:${index}`} className="flex items-center gap-3 border-b border-pos-line px-4 py-2.5 tabular-nums">
              {picture ? <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl p-1" style={{ background: tint(C.violet, 10) }}><img src={picture} alt="" className="h-full w-full object-contain" /></span> : <Tile icon={Shirt} color={C.violet} size="lg" />}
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
        <div className="shrink-0 border-b border-t border-pos-line px-4 py-3 lg:border-t-0">
          <div className="flex items-center gap-3"><span aria-hidden="true" className="grid h-14 w-14 shrink-0 place-items-center rounded-full text-2xl font-extrabold text-white" style={{ background: `linear-gradient(135deg, ${C.violet}, ${C.pink})` }}>{(order.customer.name || '?').trim().charAt(0).toUpperCase()}</span><div className="min-w-0 flex-1"><p className="truncate text-xl font-extrabold leading-tight">{order.customer.name || 'Customer'}</p><p className="text-base tabular-nums text-pos-copy">{order.customer.phone}</p></div></div>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {order.customer.phone ? <><RoundAction href={`tel:${order.customer.phone}`} label="Call" aria="Call the customer" icon={Phone} color={C.blue} /><RoundAction href={waHref} external label="WhatsApp" aria="Write to the customer on WhatsApp" icon={MessageCircle} color="#1ea952" /></> : null}
            {order.customer.id ? <RoundAction to={`/laundry/customers/${order.customer.id}`} label="Profile" aria="Customer profile" icon={User} color={C.violet} /> : null}
            {link ? <RoundAction onClick={() => void copyLink()} label={copied ? 'Copied' : 'Link'} aria="Copy the status link" icon={copied ? Check : Copy} color={C.pink} /> : null}
          </div>
        </div>
        <dl className="flex flex-col gap-1 border-b border-pos-line px-4 py-3 tabular-nums lg:hidden">{totals}</dl>
        <div className="pos-scroll px-4 py-3.5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <ol>{(order.timeline || []).slice().reverse().map((event, index, all) => <li key={event.id} className="flex gap-3"><span className="flex flex-col items-center"><span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', index ? 'border-2 border-pos-field text-transparent' : 'text-white')} style={index ? undefined : { background: stateColor }}><Check className="h-3 w-3" strokeWidth={4} /></span>{index < all.length - 1 ? <span className="w-0.5 flex-1 bg-pos-line" /> : null}</span><div className="min-w-0 pb-3.5"><p className={cn('leading-snug', index ? 'text-pos-copy' : 'font-semibold')}>{event.action}</p><p className="text-xs text-pos-copy">{new Date(event.ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p></div></li>)}</ol>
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
            <div className="flex gap-2">{canPay && outstanding > 0 && payments.data ? <button type="button" onClick={startPaying} className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-extrabold text-white" style={{ background: C.green }}><CreditCard className="h-6 w-6" />Collect payment</button> : null}{canMove && order.state === 'Ready' ? <button type="button" onClick={() => setMove({ order, next: 'Out for Delivery' })} className="inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-extrabold text-white" style={{ background: C.orange }}><Truck className="h-6 w-6" />Send for delivery</button> : null}</div>
            {canMove && step ? <button type="button" onClick={() => setMove({ order, next: step.state })} className="inline-flex h-16 w-full items-center justify-center gap-2.5 rounded-2xl text-lg font-extrabold text-white shadow-lg transition-transform active:scale-[0.98]" style={{ background: STEPS[Math.min(stepAt + 1, STEPS.length - 1)].color }}><ArrowRight className="h-6 w-6" />{step.words}</button> : null}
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

const actionBase = 'inline-flex h-14 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-2xl border border-pos-line bg-pos-paper pl-2 pr-4 text-[15px] font-bold hover:bg-pos-soft focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-1 focus-visible:outline-brand-300 disabled:cursor-not-allowed disabled:opacity-50'
function ActionButton({ icon, color, busy, children, ...rest }: { icon: LucideIcon; color: string; busy?: boolean; children: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...rest} className={actionBase}>{busy ? <span className="grid h-10 w-10 place-items-center"><Loader2 className="h-5 w-5 animate-spin" /></span> : <MiniTile icon={icon} color={color} />}{children}</button>
}
function ActionLink({ to, icon, color, children }: { to: string; icon: LucideIcon; color: string; children: string }) {
  return <Link to={to} className={actionBase}><MiniTile icon={icon} color={color} />{children}</Link>
}
const MiniTile = ({ icon: Icon, color }: { icon: LucideIcon; color: string }) => <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: tint(color, 18), color }}><Icon className="h-5 w-5" strokeWidth={2.4} /></span>
function RoundAction({ icon: Icon, color, label, aria, to, href, external, onClick }: { icon: LucideIcon; color: string; label: string; aria: string; to?: string; href?: string; external?: boolean; onClick?: () => void }) {
  const face = <><span className="grid h-14 w-14 place-items-center rounded-2xl text-white" style={{ background: color }}><Icon className="h-7 w-7" strokeWidth={2.2} /></span><span className="text-xs font-bold">{label}</span></>
  const cls = 'flex flex-col items-center gap-1 rounded-2xl focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-300'
  if (to) return <Link to={to} aria-label={aria} className={cls}>{face}</Link>
  if (href) return <a href={href} aria-label={aria} {...(external ? { target: '_blank', rel: 'noreferrer' } : {})} className={cls}>{face}</a>
  return <button type="button" aria-label={aria} onClick={onClick} className={cls}>{face}</button>
}
