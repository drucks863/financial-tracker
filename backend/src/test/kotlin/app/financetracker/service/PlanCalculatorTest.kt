package app.financetracker.service

import app.financetracker.model.Loan
import app.financetracker.model.PayDeduction
import app.financetracker.model.PayFrequency
import app.financetracker.model.Plan
import app.financetracker.model.SharedCost
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals

class PlanCalculatorTest {
    private val plan = Plan(
        salary = 78_000.0,
        payFrequency = PayFrequency.BIWEEKLY,
        taxRate = 0.2,
        k401 = 0.1,
        match = 0.05,
        deductions = listOf(PayDeduction("d", "HSA", 100.0)),
        housing = listOf(SharedCost("r", "Rent", 2000.0, 0.5), SharedCost("w", "Water", 100.0, 1.0)),
    )

    @Test
    fun `paycheck math`() {
        val paycheck = PlanCalculator.summarize(plan).paycheck
        assertEquals(3000.0, paycheck.gross, 1e-9)
        assertEquals(300.0, paycheck.k401, 1e-9)
        assertEquals(150.0, paycheck.match, 1e-9)
        assertEquals(100.0, paycheck.deductions, 1e-9)
        // taxable = 3000 - 300 - 100 = 2600; taxes 20%
        assertEquals(520.0, paycheck.taxes, 1e-9)
        assertEquals(2080.0, paycheck.takeHome, 1e-9)
    }

    @Test
    fun `a Roth 401k comes out after tax`() {
        val paycheck = PlanCalculator.summarize(plan.copy(k401Roth = true)).paycheck
        // taxable = 3000 - 100 (HSA) = 2900; taxes 580; take-home 2900 - 580 - 300 = 2020
        assertEquals(580.0, paycheck.taxes, 1e-9)
        assertEquals(2020.0, paycheck.takeHome, 1e-9)
        // traditional unless switched on
        assertEquals(false, Plan().k401Roth)
    }

    @Test
    fun `loan payments count only in months a payment is due`() {
        // 12,000 at 0% over 1 year: 1,000 a month, March 2026 to February 2027
        val loan = Loan("l", "Car loan", 12_000.0, 0.0, 1.0, "2026-03")
        val withLoan = plan.copy(loans = listOf(loan))
        assertEquals(0.0, PlanCalculator.summarize(withLoan, "2026-02").monthly.loanPayments, 1e-9)
        assertEquals(1000.0, PlanCalculator.summarize(withLoan, "2026-03").monthly.loanPayments, 1e-9)
        assertEquals(1000.0, PlanCalculator.summarize(withLoan, "2027-02").monthly.loanPayments, 1e-9)
        assertEquals(0.0, PlanCalculator.summarize(withLoan, "2027-03").monthly.loanPayments, 1e-9)
        // with 700 extra (1,700 a month), seven payments leave 100, paid in October
        val extra = plan.copy(loans = listOf(loan.copy(extraMonthly = 700.0)))
        assertEquals(1700.0, PlanCalculator.summarize(extra, "2026-09").monthly.loanPayments, 1e-9)
        assertEquals(100.0, PlanCalculator.summarize(extra, "2026-10").monthly.loanPayments, 1e-6)
        assertEquals(0.0, PlanCalculator.summarize(extra, "2026-11").monthly.loanPayments, 1e-9)
    }

    @Test
    fun `actual take-home overrides the estimate`() {
        assertEquals(2200.0, PlanCalculator.summarize(plan.copy(takeHome = 2200.0)).paycheck.takeHome)
    }

    @Test
    fun `monthly figures use paychecks per year and my share of housing`() {
        val monthly = PlanCalculator.summarize(plan).monthly
        assertEquals(2080.0 * 26 / 12, monthly.takeHome, 1e-9)
        assertEquals(2100.0, monthly.housingTotal, 1e-9)
        assertEquals(1100.0, monthly.housingMine, 1e-9)
        assertEquals(monthly.takeHome - 1100.0, monthly.afterHousing, 1e-9)
        assertEquals(550.0 * 26 / 12, monthly.saved, 1e-9)
    }

    @Test
    fun `saved rate is share of gross salary`() {
        assertEquals(550.0 * 26 / 78_000.0, PlanCalculator.summarize(plan).savedRate!!, 1e-9)
    }
}
