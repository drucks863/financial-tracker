// Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chargesPerMonth } from '../src/lib/billing.ts'

test('billing frequencies in charges a month', () => {
  assert.equal(chargesPerMonth('Monthly'), 1)
  assert.equal(chargesPerMonth('Yearly'), 1 / 12)
  assert.equal(chargesPerMonth('Annually'), 1 / 12)
  assert.equal(chargesPerMonth('Semiannual'), 1 / 6)
  assert.equal(chargesPerMonth('Semi-annually'), 1 / 6)
  assert.equal(chargesPerMonth('Quarterly'), 1 / 3)
  assert.equal(chargesPerMonth('Weekly'), 52 / 12)
  assert.equal(chargesPerMonth('Biweekly'), 26 / 12)
  assert.equal(chargesPerMonth('Bi-weekly'), 26 / 12)
  assert.equal(chargesPerMonth('Every 2 weeks'), 26 / 12)
  assert.equal(chargesPerMonth('every two weeks'), 26 / 12)
  assert.equal(chargesPerMonth('Semi-monthly'), 2)
  assert.equal(chargesPerMonth('Twice a month'), 2)
  assert.equal(chargesPerMonth(''), 1)
  assert.equal(chargesPerMonth('whenever'), 1)
})
