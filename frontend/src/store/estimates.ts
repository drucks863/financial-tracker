import { computed, reactive, watch } from 'vue'
import { state } from './finance'
import { localYm } from '../lib/format'
import { isHousingOrUtilityCategory, isWageCategory, monthEstimates, shiftYm, type EstimateLine } from '../lib/estimates'
import type { EntryType } from '../types'

// Estimates for typical pay, rent/mortgage and utilities not entered yet (lib/estimates.ts does the math).
// Cash flow lists them for the current month, the month before (often still being filled in) and
// later months; tapping one counts it in until its real entries are in, and then it drops out on
// its own. Which ones are counted in is kept per browser, never saved as entries. The Cash flow
// month strip reads the counted-in ones to draw each month's net with them.

const ESTIMATES_KEY = 'financial-tracker.cashflow-estimates'
function readIncluded(): Record<string, string[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(ESTIMATES_KEY) || '{}') as unknown
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, string[]>) : {}
  } catch {
    return {}
  }
}
/** Counted-in estimate keys by month (YYYY-MM). */
const included = reactive<Record<string, string[]>>(readIncluded())
watch(
  included,
  () => {
    try {
      localStorage.setItem(ESTIMATES_KEY, JSON.stringify(included))
    } catch {
      /* storage blocked: the choice just won't stick */
    }
  },
  { deep: true }
)

// Only pay, rent/mortgage and utilities get estimates (Devin, 2026-12-21): no other categories, even
// ones marked essential.
const scope = computed(() => ({
  wages: state.categories.filter((c) => c.type === 'income' && isWageCategory(c.name)).map((c) => c.name),
  bills: state.categories.filter((c) => c.type === 'expense' && isHousingOrUtilityCategory(c.name)).map((c) => c.name)
}))

/** Whether a month can get estimates: this month, the one before, or later. */
export const canEstimate = (ym: string): boolean => ym >= shiftYm(localYm(), -1)

/** Typical pay, rent/mortgage and utility bills still missing from a month. */
export function estimateLinesFor(ym: string): EstimateLine[] {
  if (!canEstimate(ym)) return []
  return monthEstimates(state.entries, ym, scope.value.wages, scope.value.bills)
}

export const isIncluded = (ym: string, line: EstimateLine): boolean => (included[ym] || []).includes(line.key)

/** The estimates counted in for a month (only ones still missing). */
export const includedLinesFor = (ym: string): EstimateLine[] => (included[ym]?.length ? estimateLinesFor(ym).filter((line) => isIncluded(ym, line)) : [])

export function toggleEstimate(ym: string, line: EstimateLine): void {
  const keys = included[ym] || []
  included[ym] = keys.includes(line.key) ? keys.filter((key) => key !== line.key) : [...keys, line.key]
}

export function includeAll(ym: string): void {
  included[ym] = estimateLinesFor(ym).map((line) => line.key)
}

/** Counted-in estimates for a month, by type and as their effect on the month's net. */
export function estimatedTotals(ym: string): Record<EntryType, number> & { net: number; count: number } {
  const lines = includedLinesFor(ym)
  const sum = (type: EntryType) => lines.filter((line) => line.type === type).reduce((a, line) => a + line.amount, 0)
  const income = sum('income')
  const expense = sum('expense')
  return { income, expense, net: income - expense, count: lines.length }
}
