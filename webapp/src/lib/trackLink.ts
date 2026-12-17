import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/api'
import { CLOUD_API_BASE } from '@/lib/cloudAuth'
import type { LaundryOrder, LaundryState } from '@/lib/laundry'
import { formatMoney } from '@/lib/utils'

/** The customer's status page. Opened from WhatsApp, so it must work with no sign-in. */
export function trackUrl(token?: string) {
  if (!token) return ''
  const origin = typeof window !== 'undefined' && /^https?:/.test(window.location.origin) ? window.location.origin : 'https://pos.lndry.in'
  return `${origin}${import.meta.env.BASE_URL}#/track/${token}`
}

export type TrackView = {
  orderNumber: string; status: string; customerName: string; customerPhone: string
  placedAt: string; orderDate: string | null; expectedDeliveryDate: string | null; deliveryMode: string | null
  items: Array<{ name: string; serviceName: string; qty: number; unit: string }>
  totalPaise: number; paidPaise: number; balancePaise: number
  store: { name: string; phone: string | null; address: string | null }
  events: Array<{ status: string; at: string }>
}

export async function fetchTrack(token: string): Promise<TrackView> {
  const res = await fetch(`${CLOUD_API_BASE}/public/track/${encodeURIComponent(token)}`)
  const body = await res.json().catch(() => ({}))
  if (!res.ok || body?.success === false) throw Object.assign(new Error(body?.message || 'This link is not valid'), { status: res.status })
  return body.data as TrackView
}

type Template = { key: string; body: string; active: boolean }
const TEMPLATE_FOR: Partial<Record<LaundryState, string>> = { Booked: 'order-booked', 'Picked Up': 'order-booked', 'In Process': 'order-processing', Ready: 'order-done', Delivered: 'order-delivered' }
const day = (value?: string) => { const date = new Date(`${String(value || '').slice(0, 10)}T00:00:00`); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }
/** wa.me needs the country code; a bare 10-digit number is an Indian mobile. */
export const whatsappNumber = (phone: string) => { const digits = phone.replace(/\D/g, ''); return digits.length === 10 ? `91${digits}` : digits }

/** Saved templates and the store name, shared by every screen that can send an update. */
export function useMessageKit() {
  const templates = useQuery({ queryKey: ['laundry-message-templates'], queryFn: () => apiGet<Template[]>('/laundry/message-templates'), staleTime: 60_000 })
  const store = useQuery({ queryKey: ['laundry-store-name'], queryFn: () => apiGet<{ businessName?: string }>('/settings/store'), staleTime: 300_000 })
  return { templates: templates.data, brand: store.data?.businessName || 'LNDRY' }
}

/** The WhatsApp text for the order's current step, always carrying the status link. */
export function statusMessage(order: LaundryOrder, kit: { templates?: Template[]; brand: string }) {
  const link = trackUrl(order.trackToken)
  const template = kit.templates?.find((item) => item.key === TEMPLATE_FOR[order.state] && item.active)
  const balance = order.state === 'Cancelled' || order.paymentStatus === 'Paid' ? 0 : Math.max(0, order.grandTotal - (order.amountPaid || 0))
  const values: Record<string, string> = {
    Brand: kit.brand, TeamName: kit.brand, CustomerName: order.customer.name || 'there', CustomerPhone: order.customer.phone, OrderNo: order.orderNumber, InvoiceNo: order.invoiceNumber || order.orderNumber,
    OrderDate: day(order.orderDate), DeliveryDate: day(order.expectedDeliveryDate), TotalGarments: String(order.items.reduce((sum, item) => sum + item.qty, 0)),
    TotalAmount: formatMoney(order.grandTotal), Paid: formatMoney(order.amountPaid || 0), Balance: formatMoney(balance), OverallPendingAmount: formatMoney(balance),
    TrackOrderUrl: link, Remarks: '', StainDetails: '', PackageDetails: '', InvoiceUrl: '', ImageDownloadPage: '', ReviewSection: '',
  }
  const fallback = `Hi ${values.CustomerName}, your ${kit.brand} order ${order.orderNumber} is ${order.state === 'In Process' ? 'being washed' : order.state === 'Delivered' ? 'delivered' : order.state === 'Out for Delivery' ? 'out for delivery' : order.state.toLowerCase()}.`
  let text = (template?.body || fallback).replace(/\{([A-Za-z]+)\}/g, (_, name: string) => values[name] ?? '')
  // A template saved before status links existed still gets the link.
  if (link && !(template?.body || '').includes('{TrackOrderUrl}')) text = `${text.trimEnd()}\n\nSee every step of your order: ${link}`
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

export const whatsappLink = (order: LaundryOrder, kit: Parameters<typeof statusMessage>[1]) =>
  order.customer.phone ? `https://wa.me/${whatsappNumber(order.customer.phone)}?text=${encodeURIComponent(statusMessage(order, kit))}` : ''
