import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckSquare, Download, Filter, Loader2, Plus, RefreshCw, Search, Send, X } from 'lucide-react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import OrderSummaryPage from '@/components/laundry/OrderSummaryPage'
import { OrderStatusDialog, type StatusMove, type StatusOverride } from '@/components/laundry/OrderStatusDialog'
import { STATUS, balanceOf, dueWords, isOpen, nextStep, shortDay } from '@/components/laundry/pos/status'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { apiGet, apiPost, operatorErrorMessage } from '@/lib/api'
import { isWebOnly, sessionFromStoredCloud } from '@/lib/cloudAuth'
import type { LaundryOrder, LaundryState } from '@/lib/laundry'
import { canUseUi } from '@/lib/permissions'
import { cn, formatMoney, localDateKey } from '@/lib/utils'
import { useMessageKit, whatsappLink } from '@/lib/trackLink'

type OrderPage = { items: LaundryOrder[]; total: number; page: number; pageSize: number; totalPages: number }
type Tab = 'open' | 'booked' | 'washing' | 'ready' | 'out' | 'due' | 'given' | 'all'
const TABS: Array<{ id: Tab; label: string; match: (order: LaundryOrder) => boolean }> = [
  { id: 'open', label: 'Open', match: isOpen },
  { id: 'booked', label: 'Booked', match: (order) => order.state === 'Booked' || order.state === 'Picked Up' },
  { id: 'washing', label: 'Washing', match: (order) => order.state === 'In Process' },
  { id: 'ready', label: 'Ready', match: (order) => order.state === 'Ready' },
  { id: 'out', label: 'Out', match: (order) => order.state === 'Out for Delivery' },
  { id: 'due', label: 'To collect', match: (order) => balanceOf(order) > 0 },
  { id: 'given', label: 'Given', match: (order) => order.state === 'Delivered' },
  { id: 'all', label: 'All', match: () => true },
]
// Links made for the old page (?queue=…) still open the right list.
const OLD_QUEUE: Record<string, Tab> = { pending: 'open', booking: 'booked', delivery: 'out', delivered: 'given', 'pickup-unassigned': 'booked', 'delivery-due': 'open', 'delivery-unassigned': 'ready', express: 'open' }
const LOAD = isWebOnly ? 500 : 100
const STEP = 60

/** Orders section: the list, and beside it the order that is open. Booking an order lands here with that order open. */
export default function LaundryOrders() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const asked = params.get('tab') as Tab | null
  const tab: Tab = TABS.some((item) => item.id === asked) ? asked! : OLD_QUEUE[params.get('queue') || ''] || 'open'
  const [search, setSearch] = useState(params.get('search') || '')
  const term = useDeferredValue(search.trim())
  const from = params.get('from') || ''; const to = params.get('to') || ''
  const [shown, setShown] = useState(STEP)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null)
  const [notice, setNotice] = useState('')
  const [tell, setTell] = useState<LaundryOrder | null>(null)
  const kit = useMessageKit()
  const [move, setMove] = useState<StatusMove | null>(null)
  const [exporting, setExporting] = useState(false)
  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => isWebOnly ? Promise.resolve(sessionFromStoredCloud()) : apiGet<{ user: { roles: string[] } | null }>('/auth/session') })
  const canMove = canUseUi(session.data?.user?.roles, 'orders.transition')

  const orders = useQuery({
    queryKey: ['laundry-orders', 'desk', term, from, to],
    queryFn: () => apiGet<OrderPage>(`/laundry/orders?${new URLSearchParams({ ...(term ? { search: term } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), page: '1', pageSize: String(LOAD) })}`),
    placeholderData: keepPreviousData, refetchInterval: 60_000,
  })
  const all = useMemo(() => orders.data?.items || [], [orders.data])
  const counts = useMemo(() => Object.fromEntries(TABS.map((item) => [item.id, all.filter(item.match).length])) as Record<Tab, number>, [all])
  // A search looks everywhere, whatever tab is open.
  const rows = useMemo(() => term ? all : all.filter(TABS.find((item) => item.id === tab)!.match), [all, tab, term])
  useEffect(() => { setShown(STEP); setSelected([]) }, [tab, term, from, to])
  const patchParams = (change: Record<string, string>) => setParams((current) => { const next = new URLSearchParams(current); next.delete('queue'); for (const [key, value] of Object.entries(change)) value ? next.set(key, value) : next.delete(key); return next }, { replace: true })
  const query = params.toString()
  const refresh = () => { for (const key of ['laundry-orders', 'laundry-order', 'laundry-dashboard', 'laundry-dispatch']) void client.invalidateQueries({ queryKey: [key] }) }
  const send = (order: LaundryOrder, state: LaundryState, override?: StatusOverride) => apiPost<LaundryOrder>(`/laundry/orders/${order.id}/transition`, { state, expectedVersion: order.version, ...override })
  const transition = useMutation({
    mutationFn: ({ move: wanted, override }: { move: StatusMove; override?: StatusOverride }) => send(wanted.order, wanted.next, override),
    onSuccess: (updated, { move: done }) => { setMove(null); setNotice(`${done.order.orderNumber}: ${STATUS[updated.state]?.words || updated.state}`); setTell(updated.state === 'Cancelled' ? null : { ...done.order, ...updated }); refresh() },
  })

  const picked = rows.filter((order) => selected.includes(order.id))
  const step = picked.length && picked.every((order) => nextStep(order)?.state === nextStep(picked[0])?.state) ? nextStep(picked[0]) : null
  async function moveSelected() {
    if (!step) return
    const failed: string[] = []
    setNotice('')
    for (const [index, order] of picked.entries()) {
      setBulk({ done: index, total: picked.length })
      try { await send(order, step.state) } catch (error) { failed.push(order.id); setNotice(`${order.orderNumber}: ${operatorErrorMessage(error, 'could not be changed.')}`) }
    }
    setBulk(null); setSelected(failed)
    if (failed.length) setNotice((last) => `${failed.length} of ${picked.length} could not be changed and are still selected. ${last}`)
    else { setSelecting(false); setNotice(`${picked.length} ${picked.length === 1 ? 'order' : 'orders'} changed.`) }
    refresh()
  }
  async function exportExcel() {
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const sheet = XLSX.utils.json_to_sheet(rows.map((order) => ({ Order: order.orderNumber, Customer: order.customer.name, Phone: order.customer.phone, Booked: order.orderDate, Due: order.expectedDeliveryDate, Status: STATUS[order.state].words, Items: order.items.map((item) => `${item.garmentName} (${item.serviceName}) x${item.qty}`).join(', '), Total: order.grandTotal, 'To collect': balanceOf(order), Payment: order.paymentStatus })))
      const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Orders'); XLSX.writeFile(book, `lndry-orders-${localDateKey()}.xlsx`)
    } catch { setNotice('The Excel file could not be made. Try again.') } finally { setExporting(false) }
  }

  if (params.get('view') === 'customers') { const customer = params.get('customer'); return <Navigate to={customer ? `/laundry/customers/${encodeURIComponent(customer)}` : '/laundry/customers'} replace /> }
  if (!id && params.get('order')) return <Navigate to={`/laundry/orders/${encodeURIComponent(params.get('order')!)}`} replace />

  const open = (orderId: string) => navigate({ pathname: `/laundry/orders/${encodeURIComponent(orderId)}`, search: query })
  const more = rows.length > shown
  return <div className="flex h-[calc(100dvh-62px)] md:h-[100dvh]">
    <section aria-label="Order list" className={cn('min-w-0 flex-col', id ? 'hidden w-[348px] shrink-0 border-r border-pos-line xl:flex' : 'flex flex-1')}>
      <header className={cn('flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2.5 pt-4', !id && 'md:px-5')}>
        {!id ? <h1 className="mr-2 w-full font-figure text-[28px] font-extrabold leading-none tracking-tight sm:w-auto">Orders</h1> : null}
        <label className={cn('flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-pos-line px-3 focus-within:border-pos-brand', !id && 'sm:basis-[220px] md:max-w-[420px]')}><Search className="h-4 w-4 shrink-0 text-pos-copy" strokeWidth={2.4} /><input aria-label="Search orders" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && rows[0]) open(rows[0].id) }} placeholder={id ? 'Search orders' : 'Order number, phone or name'} className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-pos-copy" />{search ? <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="-mr-2 grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button> : null}</label>
        <div className={cn('flex items-center gap-2', !id && 'md:ml-auto')}>
          <Popover><PopoverTrigger asChild><button type="button" aria-label={from || to ? 'Dates chosen. Change them' : 'Choose dates'} className={cn('pos-btn', id && 'w-11 px-0', (from || to) && 'border-pos-brand bg-pos-wash text-pos-link')}><Filter className="h-4 w-4" />{!id ? <span className="hidden sm:inline">{from || to ? `${shortDay(from) || 'Start'} to ${shortDay(to) || 'today'}` : 'Dates'}</span> : null}</button></PopoverTrigger>
            <PopoverContent align="end" className="w-[min(320px,calc(100vw-24px))] rounded-xl border-pos-line bg-pos-paper p-4 font-pos text-pos-ink shadow-2xl"><div className="flex flex-col gap-3"><div className="grid grid-cols-2 gap-2"><label className="pos-label">Booked from<input type="date" value={from} max={to || undefined} onChange={(event) => patchParams({ from: event.target.value })} className="pos-field px-2 text-sm font-normal" /></label><label className="pos-label">Booked to<input type="date" value={to} min={from || undefined} onChange={(event) => patchParams({ to: event.target.value })} className="pos-field px-2 text-sm font-normal" /></label></div><button type="button" onClick={() => patchParams({ from: '', to: '' })} className="pos-btn">All dates</button></div></PopoverContent></Popover>
          {!id ? <><button type="button" aria-label="Refresh" title="Refresh" onClick={() => void orders.refetch()} className="pos-btn hidden w-11 px-0 sm:inline-flex"><RefreshCw className={cn('h-4 w-4', orders.isFetching && 'animate-spin')} /></button>
            <button type="button" disabled={!rows.length || exporting} onClick={() => void exportExcel()} className="pos-btn hidden lg:inline-flex">{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Excel</button>
            {canMove ? <button type="button" aria-pressed={selecting} onClick={() => { setSelecting((on) => !on); setSelected([]) }} className={cn('pos-btn', selecting && 'border-pos-brand bg-pos-wash text-pos-link')}><CheckSquare className="h-4 w-4" /><span className="hidden sm:inline">{selecting ? 'Stop selecting' : 'Select'}</span></button> : null}</> : null}
        </div>
      </header>
      <div role="tablist" aria-label="Orders by progress" className={cn('pos-bare flex shrink-0 gap-1 overflow-x-auto border-b border-pos-line px-4 pb-2.5', !id && 'md:px-5')}>{TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={!term && tab === item.id} onClick={() => { setSearch(''); patchParams({ tab: item.id === 'open' ? '' : item.id, search: '' }) }} className={cn('flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold', !term && tab === item.id ? 'bg-pos-ink text-pos-paper' : 'text-pos-copy hover:bg-pos-soft')}>{item.label}<span className={cn('tabular-nums', !term && tab === item.id ? 'opacity-75' : 'font-normal')}>{counts[item.id]}</span></button>)}</div>
      {notice ? <div role="status" className="flex min-h-10 shrink-0 items-center gap-2 border-b border-pos-line bg-pos-wash pl-4 pr-1 text-[13px] font-semibold"><span className="flex-1">{notice}</span>{tell && whatsappLink(tell, kit) ? <a href={whatsappLink(tell, kit)} target="_blank" rel="noreferrer" onClick={() => setTell(null)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1ea952] px-3 text-[13px] font-bold text-white"><Send className="h-4 w-4" />Tell customer</a> : null}<button type="button" aria-label="Dismiss" onClick={() => { setNotice(''); setTell(null) }} className="grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button></div> : null}

      <div className="pos-scroll min-h-0 flex-1 overflow-y-auto">
        {!id && rows.length ? <div className="sticky top-0 z-10 hidden h-10 items-center gap-4 border-b border-pos-line bg-pos-paper px-5 text-[13px] font-semibold text-pos-copy lg:flex"><span className="w-[110px]">Order</span><span className="flex-1">Customer</span><span className="hidden flex-1 xl:block">Garments</span><span className="w-[92px]">Due</span><span className="w-[124px]">Progress</span><span className="w-[90px] text-right">Total</span><span className="w-[96px] text-right">To collect</span>{canMove ? <span className="w-[146px]" /> : null}</div> : null}
        {orders.isLoading ? <div role="status" className="grid h-52 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-pos-brand" /><span className="sr-only">Opening orders</span></div>
          : orders.isError && !all.length ? <div role="alert" className="grid justify-items-center gap-3 p-12 text-center"><p>The orders could not be loaded.</p><button type="button" onClick={() => void orders.refetch()} className="pos-btn">Try again</button></div>
            : rows.slice(0, shown).map((order) => id ? <ListRow key={order.id} order={order} current={order.id === id} onOpen={() => open(order.id)} /> : <TableRow key={order.id} order={order} canMove={canMove} selecting={selecting} selected={selected.includes(order.id)} onSelect={() => setSelected((current) => current.includes(order.id) ? current.filter((value) => value !== order.id) : [...current, order.id])} onOpen={() => open(order.id)} onNext={(state) => { transition.reset(); setNotice(''); setMove({ order, next: state }) }} />)}
        {more ? <div className="p-4 text-center"><button type="button" onClick={() => setShown((count) => count + STEP)} className="pos-btn">Show more ({rows.length - shown} left)</button></div> : null}
        {!orders.isLoading && !orders.isError && !rows.length ? <div className="grid justify-items-center gap-3 p-12 text-center text-pos-copy"><p>{term ? `No order matches "${term}".` : tab === 'open' ? 'No open orders.' : 'No orders here.'}</p>{!term && tab === 'open' ? <Link to="/laundry/new-order" className="pos-fill"><Plus className="h-4 w-4" />New order</Link> : null}</div> : null}
        {!more && orders.data && orders.data.total > all.length ? <p className="p-4 text-center text-[13px] text-pos-copy">Showing the newest {all.length} orders. Search or choose dates to find older ones.</p> : null}
      </div>
      {selecting && !id ? <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-t border-pos-line px-4 py-2.5 md:px-5"><button type="button" onClick={() => setSelected(selected.length === Math.min(rows.length, shown) ? [] : rows.slice(0, shown).map((order) => order.id))} className="pos-btn">{selected.length === Math.min(rows.length, shown) ? 'Clear all' : 'Select all'}</button><span className="mr-auto font-semibold">{bulk ? `Changing ${bulk.done + 1} of ${bulk.total}…` : `${selected.length} selected`}</span>{picked.length && !step ? <span className="text-[13px] text-pos-copy">Select orders at the same stage.</span> : null}<button type="button" disabled={!step || Boolean(bulk)} onClick={() => void moveSelected()} className="pos-fill h-12 px-5">{bulk ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{step ? `${step.words} (${picked.length})` : 'Change progress'}</button></div> : null}
    </section>
    {id ? <div className="min-w-0 flex-1"><OrderSummaryPage key={id} id={id} backTo={`/laundry/orders${query ? `?${query}` : ''}`} /></div> : null}
    <OrderStatusDialog move={move} pending={transition.isPending} error={transition.error} onConfirm={(override) => move && transition.mutate({ move, override })} onClose={() => { transition.reset(); setMove(null) }} onReload={() => { transition.reset(); setMove(null); refresh() }} />
  </div>
}

const garmentWords = (order: LaundryOrder) => order.items.map((item) => `${item.garmentName.charAt(0)}${item.garmentName.slice(1).toLowerCase()} × ${item.qty}${item.unit === 'Kilogram' ? ' kg' : ''}`).join(', ')
const Progress = ({ order }: { order: LaundryOrder }) => <span className={cn('inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-bold', STATUS[order.state].tone)}>{STATUS[order.state].words}</span>

function TableRow({ order, canMove, selecting, selected, onSelect, onOpen, onNext }: { order: LaundryOrder; canMove: boolean; selecting: boolean; selected: boolean; onSelect: () => void; onOpen: () => void; onNext: (state: LaundryState) => void }) {
  const due = dueWords(order); const balance = balanceOf(order); const step = nextStep(order); const act = selecting ? onSelect : onOpen
  return <article className={cn('relative flex items-center gap-x-4 gap-y-1 border-b border-pos-line px-4 py-2.5 hover:bg-pos-soft md:px-5 lg:min-h-[58px] lg:py-1.5', selected && 'bg-pos-wash hover:bg-pos-wash')}>
    <button type="button" onClick={act} aria-pressed={selecting ? selected : undefined} aria-label={selecting ? `Select ${order.orderNumber}` : `Open ${order.orderNumber}`} className="absolute inset-0 focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-brand-300" />
    {selecting ? <span aria-hidden="true" className={cn('pointer-events-none grid h-5 w-5 shrink-0 place-items-center rounded border-2 text-xs font-bold text-white', selected ? 'border-pos-brand bg-pos-brand' : 'border-pos-field')}>{selected ? '✓' : ''}</span> : null}
    <span className="pointer-events-none hidden w-[110px] truncate font-semibold tabular-nums lg:block">{order.orderNumber}</span>
    <span className="pointer-events-none min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="truncate text-[15px] font-semibold">{order.customer.name || 'Customer'}</span><span className="shrink-0 text-[13px] text-pos-copy lg:hidden">{order.orderNumber}</span></span><span className="block truncate text-[13px] text-pos-copy"><span className="hidden lg:inline">{order.customer.phone}</span><span className="lg:hidden"><span className={cn(due.late && 'font-semibold text-pos-danger')}>{due.text}</span>, {formatMoney(order.grandTotal)}{balance ? `, ${formatMoney(balance)} to collect` : ''}</span></span></span>
    <span className="pointer-events-none hidden min-w-0 flex-1 truncate text-pos-copy xl:block">{garmentWords(order)}</span>
    <span className={cn('pointer-events-none hidden w-[92px] font-semibold lg:block', due.late && 'text-pos-danger')}>{due.text}</span>
    <span className="pointer-events-none shrink-0 lg:w-[124px]"><Progress order={order} /></span>
    <span className="pointer-events-none hidden w-[90px] text-right font-semibold tabular-nums lg:block">{formatMoney(order.grandTotal)}</span>
    <span className={cn('pointer-events-none hidden w-[96px] text-right tabular-nums lg:block', balance ? 'font-bold' : 'text-pos-good')}>{balance ? formatMoney(balance) : order.state === 'Cancelled' ? '' : 'Paid'}</span>
    {canMove ? <span className="relative hidden w-[146px] text-right sm:block">{step && !selecting ? <button type="button" onClick={() => onNext(step.state)} className="pos-btn w-full text-pos-link">{step.words}</button> : null}</span> : null}
  </article>
}

function ListRow({ order, current, onOpen }: { order: LaundryOrder; current: boolean; onOpen: () => void }) {
  const due = dueWords(order); const balance = balanceOf(order)
  return <button type="button" aria-current={current || undefined} onClick={onOpen} className={cn('block w-full border-b border-pos-line px-4 py-2.5 text-left focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-2 focus-visible:outline-brand-300', current ? 'bg-pos-wash' : 'hover:bg-pos-soft')}>
    <span className="flex items-center justify-between gap-2"><span className="truncate text-[15px] font-semibold">{order.customer.name || order.customer.phone}</span><Progress order={order} /></span>
    <span className="mt-0.5 flex items-baseline justify-between gap-2 text-[13px] text-pos-copy"><span className="truncate">{order.orderNumber}, <span className={cn(due.late && 'font-semibold text-pos-danger')}>{due.text}</span></span><span className="shrink-0 font-semibold tabular-nums text-pos-ink">{balance ? formatMoney(balance) : formatMoney(order.grandTotal)}<span className={cn('ml-1 font-normal', balance ? 'text-pos-copy' : 'text-pos-good')}>{order.state === 'Cancelled' ? '' : balance ? 'due' : 'paid'}</span></span></span>
  </button>
}
