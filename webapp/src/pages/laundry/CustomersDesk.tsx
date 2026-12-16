import { type FormEvent, useDeferredValue, useMemo, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Phone, Plus, Search, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useDialogFocus } from '@/components/laundry/useDialogFocus'
import { shortDay } from '@/components/laundry/pos/status'
import { apiGet, apiPost, operatorErrorMessage } from '@/lib/api'
import { isWebOnly, sessionFromStoredCloud } from '@/lib/cloudAuth'
import { canUseUi } from '@/lib/permissions'
import { cn, formatMoney } from '@/lib/utils'

type Customer = { id: string; name: string; phone: string }
type Insight = { customers: Array<{ customerId: string; orderCount: number; revenue: number; lastOrderDate: string | null }> }
type OnlineOnly = { name: string; phone: string; orderCount: number; lastOrderAt: string }
type View = 'all' | 'regular' | 'away' | 'never' | 'app'
const DAY = 86_400_000
const AWAY_DAYS = 45
const STEP = 80

/** Every customer of the shop: find one, see what they are worth, open the profile. */
export default function CustomersDesk() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const term = useDeferredValue(search.trim())
  const [view, setView] = useState<View>('all')
  const [sort, setSort] = useState<'recent' | 'spent'>('recent')
  const [shown, setShown] = useState(STEP)
  const [adding, setAdding] = useState(false)
  const session = useQuery({ queryKey: ['auth-session'], queryFn: () => isWebOnly ? Promise.resolve(sessionFromStoredCloud()) : apiGet<{ user: { roles: string[] } | null }>('/auth/session') })
  const canCreate = canUseUi(session.data?.user?.roles, 'customers.create')
  const customers = useQuery({ queryKey: ['laundry-customers', term], queryFn: () => apiGet<Customer[]>(`/laundry/customers?search=${encodeURIComponent(term)}`), placeholderData: keepPreviousData })
  const insights = useQuery({ queryKey: ['customer-insights'], queryFn: () => apiGet<Insight>('/laundry/customer-insights'), staleTime: 30_000 })
  const online = useQuery({ queryKey: ['laundry-customers-online-only'], queryFn: () => apiGet<OnlineOnly[]>('/laundry/customers/online-only'), staleTime: 30_000, retry: false })
  const people = useMemo(() => {
    const facts = new Map((insights.data?.customers || []).map((row) => [row.customerId, row]))
    const rows = (customers.data || []).map((customer) => { const fact = facts.get(customer.id); return { ...customer, orders: fact?.orderCount || 0, spent: fact?.revenue || 0, last: fact?.lastOrderDate || '' } })
    return rows.sort((a, b) => sort === 'spent' ? b.spent - a.spent : b.last.localeCompare(a.last))
  }, [customers.data, insights.data, sort])
  const away = (last: string) => Boolean(last) && Date.now() - new Date(last).getTime() > AWAY_DAYS * DAY
  const groups: Record<Exclude<View, 'app'>, typeof people> = { all: people, regular: people.filter((row) => row.orders >= 2), away: people.filter((row) => away(row.last)), never: people.filter((row) => !row.orders) }
  const appRows = (online.data || []).filter((row) => !term || `${row.name} ${row.phone}`.toLowerCase().includes(term.toLowerCase()))
  const tabs: Array<[View, string, number]> = [['all', 'All', groups.all.length], ['regular', 'Regular', groups.regular.length], ['away', `Not seen for ${AWAY_DAYS} days`, groups.away.length], ['never', 'No orders', groups.never.length], ['app', 'App only', appRows.length]]
  const rows = view === 'app' ? [] : groups[view]

  return <div className="flex h-[calc(100dvh-62px)] flex-col md:h-[100dvh]">
    <header className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2.5 pt-4 md:px-5">
      <h1 className="mr-2 w-full font-figure text-[28px] font-extrabold leading-none tracking-tight sm:w-auto">Customers</h1>
      <label className="flex h-11 min-w-0 flex-1 items-center sm:basis-[220px] gap-2 rounded-[10px] border border-pos-line px-3 focus-within:border-pos-brand md:max-w-[420px]"><Search className="h-4 w-4 shrink-0 text-pos-copy" strokeWidth={2.4} /><input autoFocus={typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches} aria-label="Search customers" value={search} onChange={(event) => { setSearch(event.target.value); setShown(STEP) }} onKeyDown={(event) => { if (event.key === 'Enter' && rows[0]) navigate(`/laundry/customers/${rows[0].id}`) }} placeholder="Phone or name" className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-pos-copy" />{search ? <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="-mr-2 grid h-9 w-9 place-items-center"><X className="h-4 w-4" /></button> : null}</label>
      <div className="flex gap-2 md:ml-auto"><select aria-label="Sort customers" value={sort} onChange={(event) => setSort(event.target.value as 'recent' | 'spent')} className="pos-field hidden !w-auto text-[13px] sm:block font-semibold"><option value="recent">Latest first</option><option value="spent">Most spent first</option></select>
        {canCreate ? <button type="button" onClick={() => isWebOnly ? setAdding(true) : navigate('/laundry/customers?new=1')} className="pos-fill"><Plus className="h-4 w-4" strokeWidth={2.6} /><span className="hidden sm:inline">New customer</span><span className="sr-only sm:hidden">New customer</span></button> : null}</div>
    </header>
    <div role="tablist" aria-label="Customer groups" className="pos-bare flex shrink-0 gap-1 overflow-x-auto border-b border-pos-line px-4 pb-2.5 md:px-5">{tabs.map(([id, label, count]) => <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => { setView(id); setShown(STEP) }} className={cn('flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold', view === id ? 'bg-pos-ink text-pos-paper' : 'text-pos-copy hover:bg-pos-soft')}>{label}<span className={view === id ? 'opacity-75' : 'font-normal'}>{count}</span></button>)}</div>
    <div className="pos-scroll min-h-0 flex-1 overflow-y-auto">
      {customers.isLoading ? <div role="status" className="grid h-52 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-pos-brand" /><span className="sr-only">Opening customers</span></div>
        : customers.isError && !customers.data ? <div role="alert" className="grid justify-items-center gap-3 p-12"><p>The customers could not be loaded.</p><button type="button" onClick={() => void customers.refetch()} className="pos-btn">Try again</button></div>
          : view === 'app' ? <>{appRows.length ? <p className="border-b border-pos-line px-4 py-2.5 text-[13px] text-pos-copy md:px-5">These people ordered in the LNDRY app but have never been to your counter.</p> : null}{appRows.map((row) => <div key={row.phone || row.name} className="flex min-h-[58px] items-center gap-4 border-b border-pos-line px-4 md:px-5"><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{row.name || 'App customer'}</span><span className="text-[13px] tabular-nums text-pos-copy">{row.phone}</span></span><span className="text-pos-copy">{row.orderCount} app {row.orderCount === 1 ? 'order' : 'orders'}</span></div>)}</>
            : <>{rows.length ? <div className="sticky top-0 z-10 hidden h-10 items-center gap-4 border-b border-pos-line bg-pos-paper px-5 text-[13px] font-semibold text-pos-copy md:flex"><span className="flex-1">Customer</span><span className="w-[140px]">Phone</span><span className="w-[80px] text-right">Orders</span><span className="w-[120px] text-right">Spent</span><span className="w-[120px] text-right">Last visit</span><span className="w-11" /></div> : null}
              {rows.slice(0, shown).map((row) => <div key={row.id} className="relative flex min-h-[58px] items-center gap-4 border-b border-pos-line px-4 py-1.5 hover:bg-pos-soft md:px-5">
                <Link to={`/laundry/customers/${row.id}`} className="min-w-0 flex-1 after:absolute after:inset-0"><span className="block truncate text-[15px] font-semibold">{row.name || 'No name'}</span><span className="block text-[13px] text-pos-copy md:hidden"><span className="tabular-nums">{row.phone}</span>{row.orders ? `, ${row.orders} ${row.orders === 1 ? 'order' : 'orders'}, ${formatMoney(row.spent)}` : ', no orders'}</span></Link>
                <span className="hidden w-[140px] tabular-nums text-pos-copy md:block">{row.phone}</span><span className="hidden w-[80px] text-right tabular-nums md:block">{row.orders || '–'}</span><span className="hidden w-[120px] text-right font-semibold tabular-nums md:block">{row.spent ? formatMoney(row.spent) : '–'}</span><span className={cn('hidden w-[120px] text-right md:block', away(row.last) && 'text-pos-warn')}>{shortDay(row.last) || '–'}</span>
                <a href={`tel:${row.phone}`} aria-label={`Call ${row.name || row.phone}`} className="relative grid h-11 w-11 place-items-center rounded-[10px] text-pos-link hover:bg-pos-wash"><Phone className="h-4 w-4" /></a>
              </div>)}</>}
      {rows.length > shown ? <div className="p-4 text-center"><button type="button" onClick={() => setShown((count) => count + STEP)} className="pos-btn">Show more ({rows.length - shown} left)</button></div> : null}
      {!customers.isLoading && !customers.isError && !(view === 'app' ? appRows.length : rows.length) ? <p className="p-12 text-center text-pos-copy">{term ? `No customer matches "${term}".` : 'No customers here yet.'}</p> : null}
    </div>
    {adding ? <NewCustomer start={term} onClose={() => setAdding(false)} onSaved={(id) => navigate(`/laundry/customers/${id}`)} /> : null}
  </div>
}

function NewCustomer({ start, onClose, onSaved }: { start: string; onClose: () => void; onSaved: (id: string) => void }) {
  const client = useQueryClient()
  const digits = start.replace(/\D/g, '')
  const [name, setName] = useState(digits.length >= 5 ? '' : start)
  const [phone, setPhone] = useState(digits.length >= 5 ? digits.slice(-10) : '')
  const focus = useDialogFocus<HTMLFormElement, HTMLInputElement>(onClose)
  const save = useMutation({ mutationFn: () => apiPost<Customer>('/laundry/customers', { name: name.trim(), phone }), onSuccess: (created) => { void client.invalidateQueries({ queryKey: ['laundry-customers'] }); void client.invalidateQueries({ queryKey: ['customer-insights'] }); onSaved(created.id) } })
  const ready = Boolean(name.trim()) && phone.length === 10 && !save.isPending
  const submit = (event: FormEvent) => { event.preventDefault(); if (ready) save.mutate() }
  return <div className="fixed inset-0 z-[60] grid items-start bg-[#17151f]/50 sm:place-items-center sm:p-5"><form ref={focus.dialogRef} onKeyDown={focus.onKeyDown} tabIndex={-1} onSubmit={submit} role="dialog" aria-modal="true" aria-label="Add new customer" className="flex w-full flex-col gap-3.5 rounded-b-2xl bg-pos-paper p-5 outline-none sm:max-w-[440px] sm:rounded-2xl">
    <div className="flex items-center justify-between"><h2 className="font-figure text-[22px] font-bold">New customer</h2><button type="button" aria-label="Close" onClick={onClose} className="-mr-2 grid h-11 w-11 place-items-center rounded-lg hover:bg-pos-wash"><X className="h-5 w-5" /></button></div>
    <label className="pos-label">Customer name<input ref={focus.initialFocusRef} value={name} maxLength={100} autoComplete="off" onChange={(event) => setName(event.target.value)} placeholder="Type the name" className="pos-field h-[52px] text-lg font-semibold" /></label>
    <label className="pos-label">Phone number<input value={phone} type="tel" inputMode="numeric" autoComplete="off" onChange={(event) => { const value = event.target.value.replace(/\D/g, ''); setPhone((value.length > 10 ? value.replace(/^(91|0)/, '') : value).slice(0, 10)) }} placeholder="10-digit number" className="pos-field h-[52px] text-lg font-semibold tabular-nums" /></label>
    {save.isError ? <p role="alert" className="text-[13px] text-pos-danger">{operatorErrorMessage(save.error, 'The customer could not be saved.')}</p> : null}
    <div className="flex gap-2.5"><button type="button" onClick={onClose} className="pos-btn h-12 flex-1 text-sm">Cancel</button><button disabled={!ready} className="pos-fill h-12 flex-[2] text-[15px]">{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save customer</button></div>
  </form></div>
}
