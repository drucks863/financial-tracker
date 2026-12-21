// Run with `npm test`. Made-up numbers only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byYear, cashToClose, monthlyPayment, rentVsBuy, schedule, summarize, PMI_ENDS_AT, type MortgageInputs } from '../src/lib/mortgage.ts'

const close = (actual: number, expected: number, within = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= within, `${actual} should be within ${within} of ${expected}`)

const BASE: MortgageInputs = {
  price: 250_000,
  downPayment: 0.2,
  rate: 0.06,
  termYears: 30,
  points: 0,
  closingCosts: 0.03,
  propertyTaxRate: 0.01,
  insuranceYearly: 1_800,
  pmiRate: 0.006,
  hoaMonthly: 0,
  maintenanceRate: 0.01,
  costGrowth: 0,
  appreciation: 0,
  extraMonthly: 0,
  extraYearly: 0
}

test('payment matches the textbook figures', () => {
  // $200,000 at 6% for 30 years is $1,199.10; for 15 years $1,687.71
  close(monthlyPayment(200_000, 0.06, 30), 1199.1)
  close(monthlyPayment(200_000, 0.06, 15), 1687.71)
  close(monthlyPayment(120_000, 0, 10), 1000)
  assert.equal(monthlyPayment(0, 0.06, 30), 0)
})

test('the schedule pays the loan off in exactly the term, interest adds up', () => {
  const rows = schedule(BASE)
  assert.equal(rows.length, 360)
  close(rows.at(-1)!.balance, 0)
  const payment = monthlyPayment(200_000, 0.06, 30)
  close(rows[0].interest, 1000)
  close(rows[0].principal, payment - 1000)
  const interest = rows.reduce((total, row) => total + row.interest, 0)
  close(interest, payment * 360 - 200_000, 0.5)
})

test('escrow: tax and insurance as a twelfth, rising each year with costGrowth', () => {
  const rows = schedule({ ...BASE, costGrowth: 0.03, hoaMonthly: 100 })
  close(rows[0].tax, 2500 / 12)
  close(rows[0].insurance, 150)
  close(rows[11].insurance, 150)
  close(rows[12].insurance, 150 * 1.03)
  close(rows[12].hoa, 103)
  close(rows[24].tax, (2500 * 1.03 * 1.03) / 12)
})

test('no PMI at 20% down', () => {
  const summary = summarize(BASE)
  assert.equal(summary.totalPmi, 0)
  assert.equal(summary.pmiMonths, 0)
})

test('PMI with less down stops once the balance reaches 78% of the price', () => {
  const inputs = { ...BASE, downPayment: 0.05 }
  const rows = schedule(inputs)
  close(rows[0].pmi, (237_500 * 0.006) / 12)
  const last = rows.findLastIndex((row) => row.pmi > 0)
  // the month it was charged started above 78%; the next one starts at or below it
  assert.ok(rows[last - 1].balance > 250_000 * PMI_ENDS_AT)
  assert.ok(rows[last].balance <= 250_000 * PMI_ENDS_AT)
  assert.ok(rows.slice(last + 1).every((row) => row.pmi === 0))
})

test('PMI never runs past the middle of the term', () => {
  // 3% down at a high rate: the balance is still above 78% at year 15
  const rows = schedule({ ...BASE, downPayment: 0.03, rate: 0.1 })
  const charged = rows.filter((row) => row.pmi > 0).length
  assert.equal(charged, 180)
})

test('extra principal pays it off early and saves interest, payment unchanged', () => {
  const summary = summarize({ ...BASE, extraMonthly: 200, extraYearly: 1_000 })
  assert.ok(summary.months < 360)
  assert.equal(summary.baseMonths, 360)
  assert.ok(summary.totalInterest < summary.baseInterest - 50_000)
  close(summary.payment, monthlyPayment(200_000, 0.06, 30))
  close(summary.rows.at(-1)!.balance, 0)
  // the 12th payment carries the yearly extra
  close(summary.rows[11].extra, 1_200)
  close(summary.rows[10].extra, 200)
  // never pays more principal than is owed
  const principal = summary.rows.reduce((total, row) => total + row.principal, 0)
  close(principal, 200_000, 0.5)
})

test('cash to close: down payment, points on the loan, closing costs on the price', () => {
  const cash = cashToClose({ ...BASE, points: 0.01 })
  close(cash.down, 50_000)
  close(cash.points, 2_000)
  close(cash.closing, 7_500)
  close(cash.total, 59_500)
})

test('first month bill and years roll-up', () => {
  const summary = summarize({ ...BASE, hoaMonthly: 50 })
  close(summary.firstMonth.total, monthlyPayment(200_000, 0.06, 30) + 2500 / 12 + 150 + 50)
  const years = byYear(summary.rows)
  assert.equal(years.length, 30)
  close(years[0].interest + years[0].principal, monthlyPayment(200_000, 0.06, 30) * 12)
  close(years[0].equity, 250_000 - years[0].balance)
})

test('home value grows with appreciation into equity', () => {
  const years = byYear(schedule({ ...BASE, appreciation: 0.03 }))
  close(years[9].value, 250_000 * Math.pow(1.03, 10), 0.5)
})

test('rent vs buy: cheap rent and no appreciation never breaks even; expensive rent does quickly', () => {
  const cheap = rentVsBuy(BASE, { rentMonthly: 500, rentGrowth: 0, investReturn: 0.07, sellingCosts: 0.06 }, 30)
  assert.equal(cheap.breakEvenYear, null)
  assert.equal(cheap.years.length, 30)
  const pricey = rentVsBuy({ ...BASE, appreciation: 0.03 }, { rentMonthly: 3_000, rentGrowth: 0.03, investReturn: 0.05, sellingCosts: 0.06 }, 30)
  assert.ok(pricey.breakEvenYear !== null && pricey.breakEvenYear <= 5, `break-even ${pricey.breakEvenYear}`)
})

test('rent vs buy: with no growth, no return and zero costs, buying equals renting plus the principal paid', () => {
  const inputs: MortgageInputs = { ...BASE, rate: 0, propertyTaxRate: 0, insuranceYearly: 0, closingCosts: 0, maintenanceRate: 0 }
  // owning costs the principal payment; renting at that same amount leaves nothing to invest either side
  const payment = monthlyPayment(200_000, 0, 30)
  const { years } = rentVsBuy(inputs, { rentMonthly: payment, rentGrowth: 0, investReturn: 0, sellingCosts: 0 }, 5)
  // buyer: 250k home − (200k − 5 years of principal); renter: the 50k down payment, nothing added
  close(years[4].buying, 50_000 + payment * 60, 0.5)
  close(years[4].renting, 50_000, 0.5)
})

test('exemption, tax cap, assessments, flood insurance and mortgage taxes', () => {
  const inputs: MortgageInputs = {
    ...BASE,
    propertyTaxRate: 0.02,
    taxExemption: 50_000,
    taxGrowth: 0.03,
    costGrowth: 0.08,
    assessmentsYearly: 1_200,
    floodInsuranceYearly: 600,
    mortgageTaxRate: 0.0055
  }
  const rows = schedule(inputs)
  // tax on 200k of taxable value at 2%, growing 3% (not the 8% insurance grows by)
  close(rows[0].tax, 4_000 / 12)
  close(rows[12].tax, (4_000 * 1.03) / 12)
  close(rows[12].insurance, (2_400 * 1.08) / 12)
  close(rows[0].assessments, 100)
  close(rows[40].assessments, 100)
  close(cashToClose(inputs).mortgageTax, 1_100)
  close(cashToClose(inputs).total, 50_000 + 7_500 + 1_100)
  const summary = summarize(inputs)
  close(summary.firstMonth.total, monthlyPayment(200_000, 0.06, 30) + 4_000 / 12 + 100 + 200)
})
