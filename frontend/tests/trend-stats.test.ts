// Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { categoryChanges, changeShare, finishedMean, linearTrend, median, rollingAverage, runningTotal, summarize } from '../src/lib/trend-stats.ts'

const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`)

test('median of odd, even and empty lists', () => {
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 3, 2]), 2.5)
  assert.equal(median([]), 0)
})

test('summarize skips months with no data and finds the extremes', () => {
  const summary = summarize([100, null, 300, 200, null, null, null, null, null, null, null, null])
  assert.equal(summary.count, 3)
  assert.equal(summary.mean, 200)
  assert.equal(summary.median, 200)
  close(summary.stdDev, Math.sqrt(20000 / 3))
  assert.deepEqual(summary.min, { value: 100, month: 0 })
  assert.deepEqual(summary.max, { value: 300, month: 2 })
})

test('summarize of an empty year', () => {
  assert.deepEqual(summarize(Array(12).fill(null)), { count: 0, mean: 0, median: 0, stdDev: 0, min: null, max: null })
})

test('summarize gives ties to the earlier month', () => {
  assert.equal(summarize([5, 5, 5]).max?.month, 0)
})

test('rolling average looks back over months with data only', () => {
  assert.deepEqual(rollingAverage([3, null, 6, 9, 12], 3), [3, null, 4.5, 6, 9])
})

test('running total stops after the last month with data', () => {
  assert.deepEqual(runningTotal([10, null, 5, 20, null, null]), [10, 10, 15, 35, null, null])
  assert.deepEqual(runningTotal([null, null]), [null, null])
})

test('linear trend fits a straight line and needs three months', () => {
  const fit = linearTrend([100, 110, 120, null, 140])!
  close(fit.slope, 10)
  close(fit.intercept, 100)
  assert.equal(linearTrend([1, 2, null]), null)
})

test('category changes, biggest move first, zero-zero rows dropped', () => {
  const rows = categoryChanges({ Food: 500, Fun: 100, Gone: 0 }, { Food: 400, Fun: 300, Gone: 0, Old: 50 })
  assert.deepEqual(
    rows.map((row) => [row.name, row.change]),
    [
      ['Fun', -200],
      ['Food', 100],
      ['Old', -50]
    ]
  )
})

test('change share', () => {
  assert.equal(changeShare(110, 100), 0.1)
  assert.equal(changeShare(-50, -100), 0.5)
  assert.equal(changeShare(10, 0), null)
})

test('finished mean leaves out the open month and empty months, unless the open month is all there is', () => {
  // Jan 3000, Feb 0 (income only), Mar 4000, Apr open at 500, rest empty
  const expenses = [3000, 0, 4000, 500, null, null, null, null, null, null, null, null]
  assert.equal(finishedMean(expenses, 3), 7000 / 3)
  assert.equal(finishedMean(expenses, -1), 7500 / 4)
  assert.equal(finishedMean([800, null, null, null, null, null, null, null, null, null, null, null], 0), 800)
  assert.equal(finishedMean(Array(12).fill(null), 0), 0)
})
