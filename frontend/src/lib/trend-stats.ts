// Statistics for the Trends page. Plain functions over a year of monthly figures, so they can be tested
// without the store. A month with nothing entered is `null` and is left out, like the sheet's averages.

export type MonthValues = (number | null)[]

export interface Extreme {
  value: number
  /** 0–11 */
  month: number
}

export interface Summary {
  /** months with data */
  count: number
  mean: number
  median: number
  /** population standard deviation: how far a typical month is from the average */
  stdDev: number
  min: Extreme | null
  max: Extreme | null
}

const present = (values: MonthValues): Extreme[] =>
  values.flatMap((value, month) => (value === null || !Number.isFinite(value) ? [] : [{ value, month }]))

export function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function summarize(values: MonthValues): Summary {
  const points = present(values)
  const count = points.length
  if (!count) return { count, mean: 0, median: 0, stdDev: 0, min: null, max: null }
  const nums = points.map((point) => point.value)
  const mean = nums.reduce((a, b) => a + b, 0) / count
  const stdDev = Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / count)
  // ties go to the earlier month
  const min = points.reduce((best, point) => (point.value < best.value ? point : best))
  const max = points.reduce((best, point) => (point.value > best.value ? point : best))
  return { count, mean, median: median(nums), stdDev, min, max }
}

/**
 * Monthly average for the tiles and the year-over-year chart, on the same months as the Statistics table:
 * months with data, leaving out `open` (the month that isn't over yet, or -1). If that's the only month with
 * data, it's used rather than showing nothing.
 */
export function finishedMean(values: MonthValues, open: number): number {
  const done = summarize(values.map((value, month) => (month === open ? null : value)))
  return done.count ? done.mean : summarize(values).mean
}

/** Index of the last month with data, or -1. */
export function lastWithData(values: MonthValues): number {
  for (let month = values.length - 1; month >= 0; month--) if (values[month] !== null) return month
  return -1
}

/** Average of this month and the `window - 1` months with data before it; null where a month has no data. */
export function rollingAverage(values: MonthValues, window: number): MonthValues {
  const seen: number[] = []
  return values.map((value) => {
    if (value === null) return null
    seen.push(value)
    const recent = seen.slice(-window)
    return recent.reduce((a, b) => a + b, 0) / recent.length
  })
}

/** Running total through the year. Months with no data add nothing; it stops (null) after the last month with data. */
export function runningTotal(values: MonthValues): MonthValues {
  const last = lastWithData(values)
  let total = 0
  return values.map((value, month) => {
    if (month > last) return null
    total += value ?? 0
    return total
  })
}

/** Least-squares line through the months with data (x = month 0–11). Null with fewer than 3 months. */
export function linearTrend(values: MonthValues): { slope: number; intercept: number } | null {
  const points = present(values)
  if (points.length < 3) return null
  const n = points.length
  const meanX = points.reduce((a, point) => a + point.month, 0) / n
  const meanY = points.reduce((a, point) => a + point.value, 0) / n
  const sxx = points.reduce((a, point) => a + (point.month - meanX) ** 2, 0)
  const sxy = points.reduce((a, point) => a + (point.month - meanX) * (point.value - meanY), 0)
  const slope = sxx ? sxy / sxx : 0
  return { slope, intercept: meanY - slope * meanX }
}

export interface CategoryChange {
  name: string
  current: number
  previous: number
  change: number
}

/** How each category moved between two periods, biggest move first. Categories at zero in both are left out. */
export function categoryChanges(current: Record<string, number>, previous: Record<string, number>): CategoryChange[] {
  const names = new Set([...Object.keys(current), ...Object.keys(previous)])
  return [...names]
    .map((name) => {
      const now = current[name] ?? 0
      const before = previous[name] ?? 0
      return { name, current: now, previous: before, change: now - before }
    })
    .filter((row) => Math.abs(row.current) > 0.004 || Math.abs(row.previous) > 0.004)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.name.localeCompare(b.name))
}

/** Share change from `before` to `now` (0.1 = 10% more); null when there's nothing to compare against. */
export const changeShare = (now: number, before: number): number | null => (Math.abs(before) > 0.004 ? (now - before) / Math.abs(before) : null)
