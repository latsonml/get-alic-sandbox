/**
 * Rule-based transaction categorizer — the deterministic fallback when Heron
 * enrichment is unavailable or still processing. Heron's answer (higher
 * confidence) overwrites these provisional values when it lands.
 */

export interface ProvisionalEnrichment {
  category: string;
  merchant: string | null;
  confidence: number;
}

const RULES: { pattern: RegExp; category: string }[] = [
  { pattern: /gusto|adp|paychex|payroll|justworks|rippling/i, category: 'payroll' },
  { pattern: /property|realty|rent(?!al car)|landlord|wework/i, category: 'rent' },
  { pattern: /electric|power|water|gas co|utility|utilities|internet|comcast|verizon|at&t/i, category: 'utilities' },
  { pattern: /insurance|ins prem|geico|hartford|hiscox/i, category: 'insurance' },
  { pattern: /shopify|quickbooks|intuit|slack|google|adobe|zoom|notion|github|aws|stripe fee/i, category: 'software' },
  { pattern: /advance|capital fund|funding|merchant cash|mca|daily pmt|rapid/i, category: 'loan_payment' },
  { pattern: /loan pmt|sba|amex loan|lending/i, category: 'loan_payment' },
  { pattern: /transfer|xfer|zelle|venmo|wire (in|out)/i, category: 'transfer' },
  { pattern: /supply|supplier|wholesale|distribut|restaurant depot|sysco|costco|coffee/i, category: 'inventory' },
  { pattern: /irs|tax|franchise tax/i, category: 'taxes' },
];

export function categorize(name: string, merchantName: string | null, amountCents: number): ProvisionalEnrichment {
  const haystack = `${name} ${merchantName ?? ''}`;
  for (const rule of RULES) {
    if (rule.pattern.test(haystack)) {
      return { category: rule.category, merchant: merchantName ?? cleanMerchant(name), confidence: 0.6 };
    }
  }
  if (amountCents > 0) {
    return { category: 'revenue', merchant: merchantName ?? cleanMerchant(name), confidence: 0.55 };
  }
  return { category: 'other_expense', merchant: merchantName ?? cleanMerchant(name), confidence: 0.4 };
}

/** "SQUARE INC DES:SETTLEMENT 0423" → "Square Inc" */
export function cleanMerchant(raw: string): string | null {
  const cleaned = raw
    .replace(/\b(des|id|ref|ach|ppd|ccd|web)[:#]?\S*/gi, '')
    .replace(/[0-9*#]{3,}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned
    .toLowerCase()
    .split(' ')
    .slice(0, 4)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
