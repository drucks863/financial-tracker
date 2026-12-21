// Month estimates: typical paychecks, rent/mortgage and utility bills for a month that isn't filled in yet,
// so the Overview can show roughly where the month will land. Estimates are never saved as entries;
// a line goes away as soon as its real entries are in.
//
// Each line is one subcategory (Wages › Paycheck, Utilities › Electricity...). Its typical month is
// worked out from the months before the one being estimated:
// - amount per entry: the median entry, so a one-off (a bonus, a winter power bill, a third paycheck)
//   doesn't drag the estimate around the way an average would;
// - entries per month: the median count, so two paychecks a month stays two even when a few months
//   had three.
// A month still missing some of its usual entries gets the missing ones as the estimate. Only
// subcategories seen in at least half the recent months (and at least twice) count as regular.
// Pure functions, no store imports, so they run under `node --test`.

import { median } from './trend-stats.ts'

export interface EstimateEntry {
  date: string
  type: string
  category: string
  subcategory: string
  description: string
  amount: number
}

export interface EstimateLine {
  /** `type|category|subcategory` */
  key: string
  type: 'income' | 'expense'
  category: string
  subcategory: string
  /** most recent description used for this subcategory, for the Add entry prefill */
  description: string
  /** estimated amount still to come this month */
  amount: number
  /** median single entry */
  perEntry: number
  /** usual number of entries a month */
  usualCount: number
  /** entries already in this month */
  enteredCount: number
  /** how many recent months the subcategory showed up in */
  monthsSeen: number
}

/** How many months before the estimated one are looked at. */
export const LOOKBACK_MONTHS = 6

/** YYYY-MM shifted by a number of months. */
export function shiftYm(ym: string, months: number): string {
  const [year, month] = ym.split('-').map(Number)
  const index = year * 12 + (month - 1) + months
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

const norm = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '')
/** Income categories that hold pay: "Wages", "Salary", "Paycheck", "Pay". */
export const isWageCategory = (name: string): boolean => /wage|salar|paycheck|^pay$/.test(norm(name))
/**
 * Expense categories the Cash flow estimates cover: rent or mortgage and utilities ("Rent/Mortgage",
 * "Rent", "Mortgage", "Housing", "Utilities"). Devin, 2026-12-21: besides pay, nothing else, not even
 * other categories marked essential.
 */
export const isHousingOrUtilityCategory = (name: string): boolean =>
  name
    .toLowerCase()
    .split(/[^a-z]+/)
    .some((word) => /^(rent|rents|rental|mortgage|mortgages|housing|utility|utilities)$/.test(word))

/**
 * Estimated lines for `ym`.
 * @param incomeCategories income categories to estimate (usually the wage ones)
 * @param expenseCategories expense categories to estimate (usually the essential ones: rent, utilities)
 */
export function monthEstimates(entries: EstimateEntry[], ym: string, incomeCategories: string[], expenseCategories: string[]): EstimateLine[] {
  const inScope = (entry: EstimateEntry) =>
    entry.type === 'income' ? incomeCategories.includes(entry.category) : entry.type === 'expense' && expenseCategories.includes(entry.category)
  const first = shiftYm(ym, -LOOKBACK_MONTHS)
  const isRecent = (entryYm: string) => entryYm >= first && entryYm < ym

  // Months with anything at all entered; a gap in the data shouldn't make a bill look irregular.
  const activeMonths = new Set<string>()
  interface History {
    type: 'income' | 'expense'
    category: string
    subcategory: string
    amounts: number[]
    countByMonth: Map<string, number>
    lastDate: string
    description: string
    enteredCount: number
  }
  const items = new Map<string, History>()
  for (const entry of entries) {
    const entryYm = entry.date.slice(0, 7)
    const recent = isRecent(entryYm)
    if (recent) activeMonths.add(entryYm)
    if (!inScope(entry) || (!recent && entryYm !== ym)) continue
    const key = `${entry.type}|${entry.category}|${entry.subcategory}`
    let item = items.get(key)
    if (!item) {
      item = {
        type: entry.type as 'income' | 'expense',
        category: entry.category,
        subcategory: entry.subcategory,
        amounts: [],
        countByMonth: new Map(),
        lastDate: '',
        description: '',
        enteredCount: 0
      }
      items.set(key, item)
    }
    if (entryYm === ym) {
      item.enteredCount++
      continue
    }
    item.amounts.push(entry.amount)
    item.countByMonth.set(entryYm, (item.countByMonth.get(entryYm) || 0) + 1)
    if (entry.date >= item.lastDate) {
      item.lastDate = entry.date
      item.description = entry.description
    }
  }

  const needed = Math.max(2, Math.ceil(activeMonths.size / 2))
  const lines: EstimateLine[] = []
  for (const [key, item] of items) {
    const monthsSeen = item.countByMonth.size
    if (monthsSeen < needed) continue
    const usualCount = Math.max(1, Math.round(median([...item.countByMonth.values()])))
    const perEntry = median(item.amounts)
    const missing = usualCount - item.enteredCount
    if (missing <= 0 || perEntry <= 0) continue
    lines.push({
      key,
      type: item.type,
      category: item.category,
      subcategory: item.subcategory,
      description: item.description || item.subcategory,
      amount: Math.round(missing * perEntry * 100) / 100,
      perEntry,
      usualCount,
      enteredCount: item.enteredCount,
      monthsSeen
    })
  }
  // Income first, then the biggest bills.
  return lines.sort((a, b) => (a.type === b.type ? b.amount - a.amount : a.type === 'income' ? -1 : 1))
}
