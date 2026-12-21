// Validated categorical order (dataviz reference palette), light and dark steps.
// Colors follow the entity: a category keeps its slot no matter what else is shown.
const LIGHT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']
const DARK = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767']

export const OTHER_LIGHT = '#a3a29c'
export const OTHER_DARK = '#6b6a65'

// The app's own green: the dot on the app icon. Net worth's trend line and the active nav
// icon use it, so the one figure that sums everything up carries the brand color.
export const BRAND_LIGHT = '#1d8f5e'
export const BRAND_DARK = '#5fbf8f'
export const brand = (dark: boolean): string => (dark ? BRAND_DARK : BRAND_LIGHT)

// Up/down colors for charts: the same --good and --bad as the .pos/.neg text in style.css (keep in step).
export const good = (dark: boolean): string => (dark ? '#5fbf8f' : '#1d7a4a')
export const bad = (dark: boolean): string => (dark ? '#ec8a76' : '#b8432c')

export const series = (i: number, dark: boolean): string => (dark ? DARK : LIGHT)[i % 8]
export const otherColor = (dark: boolean): string => (dark ? OTHER_DARK : OTHER_LIGHT)

// Fixed roles used across the app.
export const ROLE: Record<'income' | 'expense' | 'cash' | 'investments' | 'other' | 'debt', number> = {
  income: 0, // blue
  expense: 1, // orange
  cash: 2, // aqua
  investments: 0, // blue
  other: 6, // violet
  debt: 7 // red
}

// Expense categories skip the income (blue) and expense (orange) slots so a category never
// looks like the income or expense series, and the red slot, which sits too close to pink
// and reads as "bad". Five slots, validated in stacked order in both modes; the sixth
// category and beyond share the "Other" grey.
const CATEGORY_SLOTS = [2, 3, 4, 5, 6]
export const CATEGORY_COLOR_COUNT = CATEGORY_SLOTS.length
export const categorySeries = (rankIndex: number, dark: boolean): string => series(CATEGORY_SLOTS[rankIndex], dark)

export interface ChartChrome {
  ink: string
  ink2: string
  muted: string
  grid: string
  axis: string
  surface: string
}

export function chrome(dark: boolean): ChartChrome {
  return dark
    ? { ink: '#e9e8e4', ink2: '#b4b3ad', muted: '#85847e', grid: '#222220', axis: '#3a3a37', surface: '#131312' }
    : { ink: '#161615', ink2: '#5a5a56', muted: '#787873', grid: '#efefed', axis: '#c8c8c4', surface: '#ffffff' }
}
