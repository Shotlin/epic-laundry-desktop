// Garment details (colour, stains, what is inside a bag…) have no columns of their own on the backend. They are
// written into the order notes, one line per garment: `Shirt x2 — color White; stains A`. This file is the only
// place that writes and reads that format, so opening an order for editing gets the details back.

export type LineDetails = { alias?: string; pieceCount?: number; breakdown?: Record<string, number>; stains?: string[]; remarks?: string; color?: string; brand?: string; packaging?: string; defects?: string }
type NamedGarment = { id: string; name: string; unit: string }
export type ParsedLine = Omit<LineDetails, 'breakdown'> & { name: string; qty: number; inside: Array<{ name: string; count: number }> }

const FIELDS = ['color', 'brand', 'packaging', 'defects'] as const

export function composeOrderNotes(remarks: string, lines: Array<LineDetails & { garment: string; qty: number }>, garmentById: Map<string, NamedGarment>): string {
  const details = lines.map((line) => {
    const garment = garmentById.get(line.garment); const kg = garment?.unit === 'Kilogram'; const parts: string[] = []
    if (line.alias) parts.push(`${kg ? 'bag' : 'alias'} "${line.alias}"`)
    if (line.pieceCount) parts.push(`${line.pieceCount} pieces`)
    if (line.breakdown && Object.keys(line.breakdown).length) parts.push(`inside: ${Object.entries(line.breakdown).map(([id, count]) => `${garmentById.get(id)?.name || 'item'} x${count}`).join(', ')}`)
    if (line.stains?.length) parts.push(`stains ${line.stains.join('/')}`)
    if (!kg) for (const field of FIELDS) if (line[field]) parts.push(`${field} ${line[field]}`)
    if (line.remarks) parts.push(line.remarks)
    return parts.length ? `${garment?.name || 'Garment'} ${kg ? `${line.qty} kg` : `x${line.qty}`} — ${parts.join('; ')}` : ''
  }).filter(Boolean)
  return [remarks.trim(), ...details].filter(Boolean).join('\n').slice(0, 1000)
}

export function parseOrderNotes(notes: string | undefined): { remarks: string; lines: ParsedLine[] } {
  const remarks: string[] = []; const lines: ParsedLine[] = []
  for (const raw of String(notes || '').split('\n')) {
    const match = /^(.+?) (?:([\d.]+) kg|x([\d.]+)) — (.*)$/.exec(raw.trim())
    if (!match) { remarks.push(raw); continue }
    const line: ParsedLine = { name: match[1].trim(), qty: Number(match[2] || match[3]), inside: [] }; const extra: string[] = []
    for (const part of match[4].split('; ')) {
      const alias = /^(?:bag|alias) "(.*)"$/.exec(part); const pieces = /^(\d+) pieces$/.exec(part); const inside = /^inside: (.*)$/.exec(part)
      const stains = /^stains (.*)$/.exec(part); const field = /^(color|brand|packaging|defects) (.*)$/.exec(part)
      if (alias) line.alias = alias[1]
      else if (pieces) line.pieceCount = Number(pieces[1])
      else if (inside) line.inside = inside[1].split(', ').map((chunk) => { const item = /^(.*) x(\d+)$/.exec(chunk); return { name: item ? item[1] : chunk, count: item ? Number(item[2]) : 1 } })
      else if (stains) line.stains = stains[1].split('/')
      else if (field) line[field[1] as typeof FIELDS[number]] = field[2]
      else extra.push(part)
    }
    if (extra.length) line.remarks = extra.join('; ')
    lines.push(line)
  }
  return { remarks: remarks.join('\n').trim(), lines }
}

/** The details written for one garment line: same name and quantity first, then same name. */
export function detailsFor(lines: ParsedLine[], name: string, qty: number): ParsedLine | undefined {
  const same = lines.filter((line) => line.name.toLowerCase() === name.trim().toLowerCase())
  return same.find((line) => line.qty === qty) || same[0]
}
