// Business overview for one date range. Money comes from the backend's own report (payments on the day they were
// received, expenses, dues), never from adding up the order list in the browser.
import { listOf, route, rupees, type Real } from './core'
import { laundryOrder, type RealOrder } from './orders'
import { localDateKey } from '@/lib/utils'

type Get = Real['get']
export const addDays = (date: Date, days: number) => { const next = new Date(date); next.setDate(next.getDate() + days); return next }

export type OverviewReport = {
  orders: number; sales: number; collected: number; due: number; dueOrders: number; expenses: number; net: number
  status: { booked: number; washing: number; ready: number; delivered: number; cancelled: number }
  payments: Array<{ mode: string; amount: number }>
  garments: Array<{ name: string; quantity: number; amount: number }>
  daily: Array<{ date: string; sales: number; collected: number; expenses: number }>
}
export type Overview = {
  from: string; to: string; current: OverviewReport; previous: { from: string; to: string; sales: number; collected: number; orders: number; expenses: number; net: number } | null
  services: Array<{ name: string; quantity: number; amount: number }>
  customers: { total: number; repeat: number; top: Array<{ id: string; name: string; phone: string; orders: number; amount: number }> }
  /** True when the range has more orders than were read for services and customers. Money is always complete. */
  partial: boolean
}

export async function report(get: Get, from: string, to: string): Promise<OverviewReport> {
  const raw = await get(`/vendor/pos/report?from=${from}&to=${to}`)
  const r = raw?.report || raw
  if (!r || typeof r.orderCount !== 'number') throw new Error('The report could not be read.')
  return {
    orders: r.orderCount, sales: rupees(r.revenuePaise), collected: rupees(r.collectionPaise), due: rupees(r.duesPaise), dueOrders: r.duesOrderCount || 0, expenses: rupees(r.expensesPaise), net: rupees(r.netPaise),
    status: { booked: r.ordersByStatus.booked, washing: r.ordersByStatus.inProcess, ready: r.ordersByStatus.ready, delivered: r.ordersByStatus.delivered, cancelled: r.ordersByStatus.cancelled },
    payments: ([['Cash', 'cashPaise'], ['UPI', 'upiPaise'], ['Card', 'cardPaise'], ['Bank', 'bankPaise'], ['LNDRY wallet', 'walletPaise']] as const).map(([mode, key]) => ({ mode, amount: rupees(r.paymentMix[key]) })).filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount),
    garments: (r.topGarments || []).map((row: { name: string; qty: number; revenuePaise: number }) => ({ name: row.name, quantity: Number(row.qty) || 0, amount: rupees(row.revenuePaise) })),
    daily: (r.daily || []).map((row: { date: string; revenuePaise: number; collectionPaise: number; expensesPaise: number }) => ({ date: String(row.date).slice(0, 10), sales: rupees(row.revenuePaise), collected: rupees(row.collectionPaise), expenses: rupees(row.expensesPaise) })),
  }
}

const PAGE = 500
const MAX_PAGES = 6
async function ordersBetween(get: Get, from: string, to: string) {
  const all: RealOrder[] = []
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = listOf(await get(`/vendor/counter/orders?from=${from}&to=${to}&limit=${PAGE}&offset=${page * PAGE}`)) as RealOrder[]
    all.push(...rows)
    if (rows.length < PAGE) return { orders: all, partial: false }
  }
  return { orders: all, partial: true }
}

route('GET', '/laundry/overview', async ({ get, query }): Promise<Overview> => {
  const from = query.get('from') || localDateKey(); const to = query.get('to') || from
  const start = new Date(`${from}T00:00:00`); const length = Math.round((new Date(`${to}T00:00:00`).getTime() - start.getTime()) / 86_400_000) + 1
  const before = { from: localDateKey(addDays(start, -length)), to: localDateKey(addDays(start, -1)) }
  const [current, previous, listed] = await Promise.all([
    report(get, from, to),
    report(get, before.from, before.to).catch(() => null),
    ordersBetween(get, from, to).catch(() => ({ orders: [] as RealOrder[], partial: true })),
  ])
  const services = new Map<string, { quantity: number; amount: number }>()
  const people = new Map<string, { id: string; name: string; phone: string; orders: number; amount: number }>()
  for (const order of listed.orders.map(laundryOrder)) {
    if (order.state === 'Cancelled') continue
    for (const item of order.items) { const row = services.get(item.serviceName) || { quantity: 0, amount: 0 }; row.quantity += item.qty; row.amount += item.amount; services.set(item.serviceName, row) }
    const id = order.customer.id || order.customer.phone
    const person = people.get(id) || { id: order.customer.id || '', name: order.customer.name, phone: order.customer.phone, orders: 0, amount: 0 }
    person.orders += 1; person.amount += order.grandTotal; people.set(id, person)
  }
  return {
    from, to, current, partial: listed.partial,
    previous: previous ? { ...before, sales: previous.sales, collected: previous.collected, orders: previous.orders, expenses: previous.expenses, net: previous.net } : null,
    services: [...services].map(([name, row]) => ({ name, ...row })).sort((a, b) => b.amount - a.amount),
    customers: { total: people.size, repeat: [...people.values()].filter((person) => person.orders > 1).length, top: [...people.values()].sort((a, b) => b.amount - a.amount).slice(0, 8) },
  }
})
