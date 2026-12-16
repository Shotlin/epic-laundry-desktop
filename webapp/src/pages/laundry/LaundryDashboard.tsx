import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ChevronRight, Loader2, Plus, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { OrderStatusDialog, type StatusMove, type StatusOverride } from '@/components/laundry/OrderStatusDialog'
import { STATUS, balanceOf, dueWords, nextStep } from '@/components/laundry/pos/status'
import { apiGet, apiPost } from '@/lib/api'
import type { LaundryDashboard as DashboardData, LaundryOrder } from '@/lib/laundry'
import { canUseUi } from '@/lib/permissions'
import { isWebOnly, sessionFromStoredCloud } from '@/lib/cloudAuth'
import { cn, formatMoney, localDateKey } from '@/lib/utils'

/** The shop's day on one screen: money, where every order is, and what must leave today. */
export default function LaundryDashboard() {
  const navigate = useNavigate()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['laundry-dashboard'], queryFn: () => apiGet<DashboardData>('/laundry/dashboard'), refetchInterval: 60_000 })
  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => isWebOnly ? Promise.resolve(sessionFromStoredCloud()) : apiGet<{ user: { roles: string[] } | null }>('/auth/session') })
  const roles = session.data?.user?.roles
  const [search, setSearch] = useState('')
  const [move, setMove] = useState<StatusMove | null>(null)
  const transition = useMutation({
    mutationFn: ({ move: wanted, override }: { move: StatusMove; override?: StatusOverride }) => apiPost<LaundryOrder>(`/laundry/orders/${wanted.order.id}/transition`, { state: wanted.next, expectedVersion: wanted.order.version, ...override }),
    onSuccess: () => { setMove(null); for (const key of ['laundry-dashboard', 'laundry-orders', 'laundry-order', 'laundry-dispatch']) void client.invalidateQueries({ queryKey: [key] }) },
  })
  const data = query.data
  if (query.isError) return <div role="alert" className="grid min-h-[80dvh] place-content-center justify-items-center gap-3 p-6 text-center"><p className="font-figure text-xl font-bold">Today could not be loaded</p><p className="text-pos-copy">Check the internet and try again.</p><button type="button" onClick={() => void query.refetch()} className="pos-fill">Try again</button></div>
  if (!data) return <div role="status" className="grid min-h-[80dvh] place-items-center"><Loader2 className="h-7 w-7 animate-spin text-pos-brand" /><span className="sr-only">Opening today</span></div>

  const home = data.home
  const stages = [
    ['booked', 'Booked', 'Start washing these', home?.stages.Booked ?? data.kpis.booking],
    ['washing', 'Washing', 'In work now', home?.stages['In Process']],
    ['ready', 'Ready', 'Waiting for the customer', home?.stages.Ready],
    ['out', 'Out for delivery', 'With the captain', home?.stages['Out for Delivery'] ?? data.kpis.delivery],
  ] as const
  const todo = [
    { label: 'Online orders to accept', count: data.kpis.orderRequests, to: '/laundry/online-orders?filter=AwaitingAcceptance' },
    { label: 'Pickups without a captain', count: home?.unassignedPickups ?? 0, to: '/laundry/dispatch' },
    { label: 'Deliveries without a captain', count: home?.unassignedDeliveries ?? 0, to: '/laundry/dispatch' },
    { label: 'Express orders', count: home?.express ?? 0, to: '/laundry/orders' },
    { label: 'Bills on hold', count: home?.heldBills ?? 0, to: '/laundry/new-order' },
    { label: 'Quality problems', count: home?.qualityProblems ?? 0, to: '/laundry/quality-claims' },
    { label: 'Return requests', count: home?.returns ?? 0, to: '/laundry/returns' },
  ].filter((item) => item.count > 0)
  const week = home?.week || (data.trend.length ? data.trend.map((day) => ({ date: day.date, sales: day.orderValue, collected: day.collected })) : null)
  const due: LaundryOrder[] = home?.dueOrders || []
  const canMove = canUseUi(roles, 'orders.transition')

  return <div className="flex flex-col gap-3 p-4 md:p-5 lg:h-[100dvh] lg:min-h-[600px] lg:overflow-hidden">
    <header className="flex shrink-0 flex-wrap items-center gap-3">
      <h1 className="mr-auto font-figure text-[28px] font-extrabold leading-none tracking-tight">{new Date(`${localDateKey()}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
      <form onSubmit={(event) => { event.preventDefault(); if (search.trim()) navigate(`/laundry/orders?search=${encodeURIComponent(search.trim())}`) }} className="flex h-11 w-full items-center gap-2 rounded-[10px] border border-pos-line px-3 focus-within:border-pos-brand sm:w-[320px]"><Search className="h-4 w-4 shrink-0 text-pos-copy" strokeWidth={2.4} /><input aria-label="Find an order" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Order number, phone or name" className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-pos-copy" /></form>
      {canUseUi(roles, 'orders.create') ? <Link to="/laundry/new-order" className="pos-fill hidden sm:inline-flex"><Plus className="h-4 w-4" strokeWidth={2.6} />New order</Link> : null}
    </header>

    <section aria-label="Money today" className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-xl border border-pos-line bg-pos-line lg:grid-cols-4">
      <Money label="Received today" value={formatMoney(home?.collected ?? data.kpis.collection)} to="/laundry/statistics" />
      <Money label="Sales today" value={formatMoney(home?.sales ?? data.kpis.todayRevenue)} to="/laundry/statistics" />
      <Money label="Customers still owe" value={home ? formatMoney(home.due) : String(data.kpis.pendingOrders)} to="/laundry/orders?tab=due" />
      <Money label="Cash drawer" value={home ? home.cashRegister ? 'Open' : 'Closed' : 'Check'} detail={home?.cashRegister || (home ? 'Open it to take cash' : undefined)} to="/laundry/cash-closing" />
    </section>

    <section aria-label="Where the orders are" className="grid shrink-0 grid-cols-2 gap-2.5 lg:grid-cols-4">{stages.map(([tab, label, hint, count]) => <Link key={tab} to={`/laundry/orders?tab=${tab}`} className="group flex items-center gap-3 rounded-xl bg-pos-wash px-4 py-3 transition-colors hover:bg-brand-100 dark:hover:bg-pos-soft"><span className="font-figure text-[38px] font-extrabold leading-none tracking-tight text-pos-link">{count ?? '–'}</span><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold leading-tight">{label}</span><span className="hidden text-[13px] text-pos-copy sm:block">{hint}</span></span><ChevronRight className="hidden h-5 w-5 text-pos-link transition-transform group-hover:translate-x-0.5 sm:block" /></Link>)}</section>

    <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]">
      <section aria-label="Due today" className="flex min-w-0 flex-col rounded-xl border border-pos-line lg:min-h-0">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-pos-line pl-4 pr-2"><h2 className="text-[15px] font-bold">Due today or late{home?.dueCount ? <span className="ml-2 text-pos-copy">{home.dueCount}</span> : null}</h2><Link to="/laundry/orders" className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-pos-link hover:bg-pos-wash">All orders<ArrowRight className="h-3.5 w-3.5" /></Link></div>
        <div className="pos-scroll [&>:nth-child(n+7)]:hidden lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:[&>:nth-child(n+7)]:flex">
          {due.map((order) => { const step = nextStep(order); const when = dueWords(order); const balance = balanceOf(order); return <div key={order.id} className="relative flex items-center gap-3 border-b border-pos-line px-4 py-2.5 last:border-0 hover:bg-pos-soft">
            <Link to={`/laundry/orders/${order.id}`} className="min-w-0 flex-1 after:absolute after:inset-0"><span className="flex items-baseline gap-2"><strong className="truncate text-[15px] font-semibold">{order.customer.name || order.customer.phone}</strong><span className="shrink-0 text-[13px] text-pos-copy">{order.orderNumber}</span></span><span className="text-[13px]"><span className={cn('font-semibold', when.late ? 'text-pos-danger' : 'text-pos-copy')}>{when.text}</span><span className="text-pos-copy">, {order.itemCount} {order.itemCount === 1 ? 'item' : 'items'}{balance ? `, ${formatMoney(balance)} to collect` : ', paid'}</span></span></Link>
            <span className={cn('hidden shrink-0 rounded-md px-2 py-1 text-xs font-bold sm:block', STATUS[order.state].tone)}>{STATUS[order.state].words}</span>
            {step && canMove ? <button type="button" onClick={() => { transition.reset(); setMove({ order, next: step.state }) }} className="pos-btn relative z-10 w-[132px] text-pos-link">{step.words}</button> : null}
          </div> })}
          {!due.length ? <p className="grid h-full min-h-[160px] place-content-center p-6 text-center text-pos-copy">{home ? 'Nothing is due today. Everything is on time.' : `${data.kpis.upcomingDeliveries} orders are due. Open Orders to see them.`}</p> : null}
        </div>
      </section>
      <div className="flex min-w-0 flex-col gap-3 lg:min-h-0">
        <section aria-label="To do" className="pos-scroll shrink-0 rounded-xl border border-pos-line lg:max-h-[58%] lg:overflow-y-auto">
          <h2 className="flex h-12 items-center border-b border-pos-line px-4 text-[15px] font-bold">To do</h2>
          {todo.map((item) => <Link key={item.label} to={item.to} className="flex h-12 items-center gap-3 border-b border-pos-line px-4 last:border-0 hover:bg-pos-soft"><span className="flex-1">{item.label}</span><span className="font-figure text-lg font-bold text-pos-link">{item.count}</span><ChevronRight className="h-4 w-4 text-pos-copy" /></Link>)}
          {!todo.length ? <p className="px-4 py-5 text-pos-copy">Nothing is waiting for you.</p> : null}
        </section>
        {week?.length ? <WeekBars days={week} /> : null}
      </div>
    </div>
    <OrderStatusDialog move={move} pending={transition.isPending} error={transition.error} onConfirm={(override) => move && transition.mutate({ move, override })} onClose={() => { transition.reset(); setMove(null) }} onReload={() => { transition.reset(); setMove(null); void query.refetch() }} />
  </div>
}

function Money({ label, value, detail, to }: { label: string; value: ReactNode; detail?: string; to: string }) {
  return <Link to={to} className="bg-pos-paper px-4 py-3 transition-colors hover:bg-pos-soft"><span className="block text-[13px] text-pos-copy">{label}</span><span className="flex flex-wrap items-baseline gap-x-2"><span className="font-figure text-[26px] font-extrabold leading-tight tracking-tight">{value}</span>{detail ? <span className="truncate text-[13px] text-pos-copy">{detail}</span> : null}</span></Link>
}

/** Sales of the last seven days. One measure, so one colour; today is the solid bar. */
function WeekBars({ days }: { days: Array<{ date: string; sales: number; collected: number }> }) {
  const top = Math.max(...days.map((day) => day.sales), 1)
  const total = days.reduce((sum, day) => sum + day.sales, 0)
  return <Link to="/laundry/statistics" aria-label={`Sales in the last ${days.length} days: ${formatMoney(total)}. Open the overview.`} className="flex min-h-[170px] flex-1 flex-col rounded-xl border border-pos-line px-4 pb-3 pt-3 hover:bg-pos-soft lg:min-h-0">
    <span className="flex items-baseline justify-between"><span className="text-[15px] font-bold">Last 7 days</span><span className="font-figure text-lg font-bold">{formatMoney(total)}</span></span>
    <span className="mt-2 flex min-h-0 flex-1 items-end gap-2">{days.map((day, index) => <span key={day.date} title={`${new Date(`${day.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}: sales ${formatMoney(day.sales)}, received ${formatMoney(day.collected)}`} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"><span className={cn('w-full max-w-[36px] rounded-t-[4px]', index === days.length - 1 ? 'bg-pos-brand' : 'bg-brand-200 dark:bg-brand-700')} style={{ height: `${Math.max(day.sales ? 4 : 1, day.sales / top * 78)}%` }} /><span className={cn('text-xs', index === days.length - 1 ? 'font-bold' : 'text-pos-copy')}>{new Date(`${day.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}</span></span>)}</span>
  </Link>
}
