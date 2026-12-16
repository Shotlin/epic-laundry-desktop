// Printing the papers of one counter order: garment tags, bag tags and the customer receipt.
// Used right after booking and from the order page, so both print exactly the same thing.
import { apiGet, apiPost } from '@/lib/api'
import type { LaundryQuote } from '@/lib/laundry'
import { deliverPrintDocument, type PrintOrder, type PrintSettings } from '@/lib/laundryPrint'
import { withTagFormatOverride } from '@/lib/tagFormats'

export type Receipt = { orderNumber: string; invoiceNumber?: string; customer: { name: string; phone: string }; orderDate: string; expectedDeliveryDate: string; fulfillmentMode: string; items: LaundryQuote['items']; subtotal: number; charges: number; discounts: number; taxAmount: number; grandTotal: number; paymentMode: string; paymentStatus: string }
export type TagData = { tagNumber: string; containerId?: string; tagKind?: 'garment' | 'container'; orderNumber: string; customer: string; garment: string; service: string; sequence: number; total: number; orderDate: string; expectedDeliveryDate: string; weightKg?: number }
export type BookingResult = { order?: { id: string; orderNumber: string }; receipt: Receipt; tags: TagData[]; containerTags?: TagData[] }
export type PrintKind = 'tags' | 'bag-tags' | 'receipt'
type PrintActionResult = { ok: boolean; auditRecorded: boolean }

export async function printBookingDocuments(result: BookingResult, kind: PrintKind = 'tags', pdf = false): Promise<PrintActionResult> {
  const settings = await apiGet<PrintSettings>('/laundry/print-settings').catch(() => ({} as PrintSettings))
  const order: PrintOrder = { id: result.order?.id || result.receipt.orderNumber, orderNumber: result.receipt.orderNumber, invoiceNumber: result.receipt.invoiceNumber, customer: result.receipt.customer, expectedDeliveryDate: result.receipt.expectedDeliveryDate, fulfillmentMode: result.receipt.fulfillmentMode, receipt: result.receipt }
  const physicalTags = kind === 'bag-tags' ? result.containerTags || [] : result.tags
  // Label size / printer resolution for this computer's printer (set in the Print Centre) apply here too;
  // a whole batch goes out as one job, label after label in order.
  const outcome = await deliverPrintDocument(kind === 'receipt' ? 'receipt' : 'tags', order, withTagFormatOverride(settings), physicalTags, { pdf, filename: `${result.receipt.orderNumber}-${kind}` }).catch(() => ({ ok: false, evidence: 'The document could not be prepared' }))
  const ok = outcome.ok
  let auditRecorded = false
  try { await apiPost('/laundry/print-jobs', { orderId: result.order?.id || result.receipt.orderNumber, templateId: 'recommended-a4-6', templateVersion: '1', ...(kind === 'bag-tags' ? { containerIds: physicalTags.map((tag) => tag.containerId || tag.tagNumber) } : kind === 'tags' ? { tagIds: physicalTags.map((tag) => tag.tagNumber) } : {}), documentType: kind, requestedCopies: 1, status: ok ? (pdf ? 'Downloaded' : 'Printed') : 'Cancelled', evidence: ok ? (pdf ? 'Electron printToPDF completed' : 'Native print command accepted; physical output not independently verified') : 'Operator cancelled or print command failed' }); auditRecorded = true } catch { /* the booking itself is already committed; the caller reports the missing audit record */ }
  return { ok, auditRecorded }
}

/** Print and say in plain words what happened. Never throws: a printer problem must not look like a lost order. */
export async function printAndReport(result: BookingResult, kind: PrintKind, pdf = false): Promise<string> {
  try {
    const outcome = await printBookingDocuments(result, kind, pdf)
    if (!outcome.ok) return 'Nothing was printed. Check the printer and try again.'
    if (!outcome.auditRecorded) return 'Printed, but the print history could not be saved.'
    return pdf ? 'The PDF is ready.' : 'Sent to the printer.'
  } catch (error) { return error instanceof Error ? error.message : 'The document could not be prepared. The order is saved.' }
}
