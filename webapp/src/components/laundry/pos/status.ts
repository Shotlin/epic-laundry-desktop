import { nextLaundryState, type LaundryOrder, type LaundryState } from '@/lib/laundry'

/** One set of words and colours for an order's progress, used on every counter screen. */
export const STATUS: Record<LaundryState, { words: string; hint: string; tone: string }> = {
  Booked: { words: 'Booked', hint: 'Waiting to start washing', tone: 'bg-pos-wash text-pos-link' },
  'Picked Up': { words: 'Picked up', hint: 'Clothes collected from the customer', tone: 'bg-pos-wash text-pos-link' },
  'In Process': { words: 'Washing', hint: 'Work is going on now', tone: 'bg-pos-warnwash text-pos-warn' },
  Ready: { words: 'Ready', hint: 'Clean and packed. The customer can take it', tone: 'bg-pos-goodwash text-pos-good' },
  'Out for Delivery': { words: 'Out for delivery', hint: 'A captain is taking it to the customer', tone: 'bg-pos-warnwash text-pos-warn' },
  Delivered: { words: 'Given', hint: 'The customer has the clothes', tone: 'bg-pos-soft text-pos-copy' },
  Cancelled: { words: 'Cancelled', hint: 'This order was cancelled', tone: 'bg-pos-soft text-pos-danger' },
}
const WORDS: Partial<Record<LaundryState, string>> = { Booked: 'Start washing', 'Picked Up': 'Start washing', 'In Process': 'Mark as ready', Ready: 'Customer took it', 'Out for Delivery': 'Mark as delivered' }

/** The one button that moves an order forward. A ready order is normally handed over at the counter. */
export function nextStep(order: Pick<LaundryOrder, 'state'>): { state: LaundryState; words: string } | null {
  const state = order.state === 'Ready' ? 'Delivered' : nextLaundryState[order.state]
  return state ? { state, words: WORDS[order.state] || `Mark ${state}` } : null
}
export const isOpen = (order: Pick<LaundryOrder, 'state'>) => order.state !== 'Delivered' && order.state !== 'Cancelled'
export const balanceOf = (order: LaundryOrder) => order.state === 'Cancelled' || order.paymentStatus === 'Paid' ? 0 : Math.max(0, order.grandTotal - (order.amountPaid || 0))

const asDate = (value?: string) => { const date = new Date(`${String(value || '').slice(0, 10)}T00:00:00`); return Number.isNaN(date.getTime()) ? null : date }
export const shortDay = (value?: string) => asDate(value)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) || ''
/** "Today", "Tomorrow", "2 days late" or the date: what matters at the counter. */
export function dueWords(order: Pick<LaundryOrder, 'state' | 'expectedDeliveryDate'>): { text: string; late: boolean } {
  const due = asDate(order.expectedDeliveryDate)
  if (!due) return { text: 'No due date', late: false }
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000)
  if (!isOpen(order)) return { text: shortDay(order.expectedDeliveryDate), late: false }
  if (days < 0) return { text: days === -1 ? '1 day late' : `${-days} days late`, late: true }
  return { text: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : shortDay(order.expectedDeliveryDate), late: false }
}
