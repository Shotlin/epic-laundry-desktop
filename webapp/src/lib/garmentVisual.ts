import { garmentVisuals } from '@/assets/generated/manifest'

type Visual = { name: string; photo?: string; visual_key?: string }

// First match wins, so the more specific words come first.
const BY_NAME: Array<[RegExp, keyof typeof garmentVisuals]> = [
  [/mixed|assorted|bulk|\bkg\b/i, 'mixedClothes'],
  [/sherwani|achkan/i, 'sherwani'], [/lehenga|ghagra/i, 'lehenga'], [/salwar|punjabi suit|anarkali|churidar/i, 'salwarSuit'],
  [/saree|sari\b/i, 'foldedSaree'], [/blouse/i, 'blouse'], [/kurti/i, 'foldedKurti'], [/kurta|pyjama|pajama/i, 'foldedKurta'],
  [/hoodie|sweat ?shirt/i, 'foldedHoodie'], [/sweater|cardigan|pullover|woollen/i, 'foldedSweater'], [/jacket|coat\b(?!.*suit)|windcheater/i, 'foldedJacket'],
  [/blazer|suit/i, 'foldedBlazer'], [/shirt\s*\/\s*t/i, 'foldedShirt'], [/t[\s-]?shirt|polo|\btop\b/i, 'foldedTshirt'], [/shirt/i, 'foldedShirt'],
  [/jeans|denim/i, 'foldedJeans'], [/lower|track|jogger/i, 'trackPants'], [/trouser|\bpants?\b|chino/i, 'foldedTrouser'],
  [/dress|gown|frock|skirt/i, 'foldedDress'], [/pillow|cushion/i, 'pillowCover'], [/quilt|duvet|razai|comforter/i, 'quiltDuvet'],
  [/blanket/i, 'foldedBlanket'], [/bed ?(sheet|cover|spread)/i, 'foldedBedsheet'], [/curtain/i, 'curtain'], [/towel|napkin/i, 'towel'],
  [/carpet|rug|\bmat\b/i, 'carpetRug'], [/shoe|sneaker/i, 'shoePair'], [/sock/i, 'socksPair'], [/\btie\b|scarf|stole|dupatta/i, 'tieScarf'],
  [/toy|teddy/i, 'softToy'], [/handbag|purse/i, 'handbag'],
]

/** The shop's own photo, else the picture chosen in the catalogue, else the closest LNDRY picture for the garment's name. Empty when nothing fits. */
export function garmentImage(garment: Visual | undefined): string {
  if (!garment) return ''
  if (garment.photo) return garment.photo
  const chosen = garmentVisuals[garment.visual_key as keyof typeof garmentVisuals]
  if (chosen) return chosen
  const match = BY_NAME.find(([words]) => words.test(garment.name))
  return match ? garmentVisuals[match[1]] : ''
}
