// Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isHousingOrUtilityCategory, isWageCategory, monthEstimates, shiftYm, type EstimateEntry } from '../src/lib/estimates.ts'

const entry = (date: string, category: string, subcategory: string, amount: number, type = 'expense', description = subcategory): EstimateEntry => ({
  date,
  type,
  category,
  subcategory,
  description,
  amount
})

// Six made-up months (June to November): two paychecks a month (three in August), rent, and an
// electric bill that spikes in the summer.
function history(): EstimateEntry[] {
  const out: EstimateEntry[] = []
  const electric = [90, 180, 200, 170, 100, 80]
  ;['06', '07', '08', '09', '10', '11'].forEach((month, i) => {
    out.push(entry(`2026-${month}-01`, 'Wages', 'Paycheck', 2000, 'income', 'Paycheck'))
    out.push(entry(`2026-${month}-15`, 'Wages', 'Paycheck', 2000, 'income', 'Paycheck'))
    if (month === '08') out.push(entry('2026-08-29', 'Wages', 'Paycheck', 2000, 'income', 'Paycheck'))
    out.push(entry(`2026-${month}-01`, 'Rent/Mortgage', 'Rent/Mortgage', 1200, 'expense', 'Rent'))
    out.push(entry(`2026-${month}-10`, 'Utilities', 'Electricity', electric[i], 'expense', i === 5 ? 'Electric bill' : 'Power'))
    out.push(entry(`2026-${month}-20`, 'Food', 'Groceries', 300))
  })
  out.push(entry('2026-07-05', 'Wages', 'Other', 500, 'income', 'Bonus'))
  return out
}

const byKey = (lines: ReturnType<typeof monthEstimates>) => Object.fromEntries(lines.map((line) => [line.key, line]))

test('shiftYm crosses year ends both ways', () => {
  assert.equal(shiftYm('2026-01', -1), '2025-12')
  assert.equal(shiftYm('2026-12', 1), '2027-01')
  assert.equal(shiftYm('2026-03', -6), '2025-09')
})

test('wage categories are found by name', () => {
  assert.ok(isWageCategory('Wages'))
  assert.ok(isWageCategory('Salary'))
  assert.ok(isWageCategory('Pay'))
  assert.ok(!isWageCategory('Other'))
  assert.ok(!isWageCategory('Paypal refunds'))
})

test('only rent/mortgage and utility categories get estimates', () => {
  assert.ok(isHousingOrUtilityCategory('Rent/Mortgage'))
  assert.ok(isHousingOrUtilityCategory('Rent'))
  assert.ok(isHousingOrUtilityCategory('Mortgage'))
  assert.ok(isHousingOrUtilityCategory('Housing'))
  assert.ok(isHousingOrUtilityCategory('Utilities'))
  assert.ok(!isHousingOrUtilityCategory('Subscriptions'))
  assert.ok(!isHousingOrUtilityCategory('Insurance/Taxes'))
  assert.ok(!isHousingOrUtilityCategory('Food'))
  assert.ok(!isHousingOrUtilityCategory('Parent care'))
  assert.ok(!isHousingOrUtilityCategory('Current account fees'))
})

test('an empty month gets the usual paychecks, rent and bills, using medians', () => {
  const lines = byKey(monthEstimates(history(), '2026-12', ['Wages'], ['Rent/Mortgage', 'Utilities']))
  // Two paychecks (the median count), not the 2.17 average a three-paycheck month would give.
  assert.equal(lines['income|Wages|Paycheck'].amount, 4000)
  assert.equal(lines['income|Wages|Paycheck'].usualCount, 2)
  assert.equal(lines['expense|Rent/Mortgage|Rent/Mortgage'].amount, 1200)
  // Median of 80, 90, 100, 170, 180, 200 = 135; the average would be 136.67.
  assert.equal(lines['expense|Utilities|Electricity'].amount, 135)
  assert.equal(lines['expense|Utilities|Electricity'].description, 'Electric bill')
  // A one-off bonus is not regular, and categories not asked for are left out.
  assert.equal(lines['income|Wages|Other'], undefined)
  assert.equal(lines['expense|Food|Groceries'], undefined)
})

test('income comes first, then the biggest bills', () => {
  const lines = monthEstimates(history(), '2026-12', ['Wages'], ['Rent/Mortgage', 'Utilities'])
  assert.deepEqual(
    lines.map((line) => line.subcategory),
    ['Paycheck', 'Rent/Mortgage', 'Electricity']
  )
})

test('entries already in the month replace their estimate', () => {
  const entries = [
    ...history(),
    entry('2026-12-01', 'Wages', 'Paycheck', 2100, 'income'),
    entry('2026-12-01', 'Rent/Mortgage', 'Rent/Mortgage', 1250)
  ]
  const lines = byKey(monthEstimates(entries, '2026-12', ['Wages'], ['Rent/Mortgage', 'Utilities']))
  // One of two paychecks is in: the other one is still estimated.
  assert.equal(lines['income|Wages|Paycheck'].amount, 2000)
  assert.equal(lines['income|Wages|Paycheck'].enteredCount, 1)
  // Rent is in (even at a different amount), so it's no longer an estimate.
  assert.equal(lines['expense|Rent/Mortgage|Rent/Mortgage'], undefined)
  assert.ok(lines['expense|Utilities|Electricity'])

  const filled = [...entries, entry('2026-12-15', 'Wages', 'Paycheck', 2100, 'income'), entry('2026-12-09', 'Utilities', 'Electricity', 95)]
  assert.deepEqual(monthEstimates(filled, '2026-12', ['Wages'], ['Rent/Mortgage', 'Utilities']), [])
})

test('only the months before the estimated one count', () => {
  // Estimating August (with nothing entered) looks at February to July; September on doesn't count.
  const lines = byKey(monthEstimates(history().filter((e) => !e.date.startsWith('2026-08')), '2026-08', ['Wages'], ['Utilities']))
  assert.equal(lines['income|Wages|Paycheck'].monthsSeen, 2)
  assert.equal(lines['expense|Utilities|Electricity'].amount, 135) // median of 90 and 180
})

test('a bill seen in fewer than half the recent months is not estimated', () => {
  const entries = [...history(), entry('2026-09-03', 'Utilities', 'Water', 40), entry('2026-11-03', 'Utilities', 'Water', 40)]
  assert.equal(byKey(monthEstimates(entries, '2026-12', [], ['Utilities']))['expense|Utilities|Water'], undefined)
  const regular = [...entries, entry('2026-10-03', 'Utilities', 'Water', 44)]
  assert.equal(byKey(monthEstimates(regular, '2026-12', [], ['Utilities']))['expense|Utilities|Water'].amount, 40)
})

test('with too little history there is nothing to estimate', () => {
  const entries = [entry('2026-11-01', 'Rent/Mortgage', 'Rent/Mortgage', 1200)]
  assert.deepEqual(monthEstimates(entries, '2026-12', [], ['Rent/Mortgage']), [])
})
