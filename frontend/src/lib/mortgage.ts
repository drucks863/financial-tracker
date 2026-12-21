// Mortgage math for the Mortgage simulator page. Pure functions on plain numbers, tested in
// tests/mortgage.test.ts.
//
// Month by month, the way a lender and an escrow account work it out:
// - Principal and interest: the standard fixed payment; extra principal (monthly, and once a year)
//   comes straight off the balance, so the loan ends early and the payment stays the same.
// - Escrow: property tax (on the price less any exemption, such as a homestead exemption) and
//   homeowners and flood insurance as a twelfth of the year's bill. Tax rises each year by `taxGrowth`
//   (a state cap such as Florida's Save Our Homes can hold it down); insurance and HOA dues by
//   `costGrowth`. Special assessments on the tax bill (a CDD, Mello-Roos) stay flat.
// - PMI: only when you put down less than 20%. A yearly share of the original loan, charged until
//   the balance reaches 78% of the price (when it's cancelled automatically under the Homeowners
//   Protection Act) or the middle of the term, whichever is first.
// - Upkeep isn't in the payment but is a real cost of owning: a yearly share of the home's value.
// - The home's value grows by `appreciation` a year; equity is value minus what you owe.

export interface MortgageInputs {
  price: number
  /** share of the price, 0–1 */
  downPayment: number
  /** yearly interest rate, 0–1 */
  rate: number
  termYears: number
  /** discount points: share of the loan paid at closing */
  points: number
  /** other closing costs: share of the price */
  closingCosts: number
  /** property tax a year: share of the taxable value (the price less `taxExemption`) */
  propertyTaxRate: number
  /** value taken off the price before tax (a homestead exemption) */
  taxExemption?: number
  /** yearly rise in property tax; defaults to costGrowth */
  taxGrowth?: number
  /** special assessments on the tax bill a year (CDD, Mello-Roos), flat */
  assessmentsYearly?: number
  /** state taxes on the mortgage paid at closing (Florida's doc stamps and intangible tax): share of the loan */
  mortgageTaxRate?: number
  insuranceYearly: number
  floodInsuranceYearly?: number
  /** PMI a year: share of the original loan */
  pmiRate: number
  hoaMonthly: number
  /** upkeep a year: share of the home's value */
  maintenanceRate: number
  /** yearly rise in tax, insurance, HOA */
  costGrowth: number
  /** yearly change in the home's value */
  appreciation: number
  extraMonthly: number
  /** extra principal once a year, with the 12th payment of each year */
  extraYearly: number
}

export interface MortgageMonth {
  /** 0 = first payment */
  index: number
  interest: number
  /** scheduled principal plus any extra */
  principal: number
  extra: number
  /** balance after this payment */
  balance: number
  tax: number
  /** special assessments on the tax bill */
  assessments: number
  /** homeowners plus flood insurance */
  insurance: number
  pmi: number
  hoa: number
  maintenance: number
  /** home value at the end of the month */
  value: number
}

export interface MortgageYear {
  /** 1 = the first 12 payments */
  year: number
  principal: number
  interest: number
  tax: number
  assessments: number
  insurance: number
  pmi: number
  hoa: number
  maintenance: number
  /** everything paid this year, upkeep included */
  total: number
  balance: number
  value: number
  equity: number
}

/** PMI is cancelled automatically once the balance reaches this share of the original price. */
export const PMI_ENDS_AT = 0.78

/** The fixed monthly principal and interest payment. */
export function monthlyPayment(loan: number, rate: number, termYears: number): number {
  const months = Math.round(termYears * 12)
  if (loan <= 0 || months <= 0) return 0
  const monthlyRate = rate / 12
  return monthlyRate ? (loan * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months)) : loan / months
}

export const loanAmount = (inputs: Pick<MortgageInputs, 'price' | 'downPayment'>): number =>
  Math.max(0, inputs.price * (1 - Math.min(1, Math.max(0, inputs.downPayment))))

/** Cash due at closing: down payment, points, state mortgage taxes and other closing costs. */
export function cashToClose(inputs: MortgageInputs) {
  const loan = loanAmount(inputs)
  const down = inputs.price - loan
  const points = loan * inputs.points
  const mortgageTax = loan * (inputs.mortgageTaxRate || 0)
  const closing = inputs.price * inputs.closingCosts
  return { down, points, mortgageTax, closing, total: down + points + mortgageTax + closing }
}

/** The first year's property tax, before special assessments. */
export const yearlyPropertyTax = (inputs: Pick<MortgageInputs, 'price' | 'propertyTaxRate' | 'taxExemption'>): number =>
  Math.max(0, inputs.price - (inputs.taxExemption || 0)) * inputs.propertyTaxRate

/** Everything a month of owning costs, from one schedule row. */
export const owningCost = (row: MortgageMonth): number =>
  row.principal + row.interest + row.tax + row.assessments + row.insurance + row.pmi + row.hoa + row.maintenance

const grown = (amount: number, rate: number, years: number) => amount * Math.pow(1 + rate, years)

export function schedule(inputs: MortgageInputs): MortgageMonth[] {
  const loan = loanAmount(inputs)
  const months = Math.round(inputs.termYears * 12)
  const payment = monthlyPayment(loan, inputs.rate, inputs.termYears)
  const monthlyRate = inputs.rate / 12
  const hasPmi = loan > inputs.price * 0.8 + 0.005 && inputs.pmiRate > 0
  const rows: MortgageMonth[] = []
  let balance = loan
  for (let index = 0; index < months && balance > 0.005; index++) {
    const year = Math.floor(index / 12)
    // PMI is charged on months that start above 78% of the price, up to the middle of the term
    const pmi = hasPmi && balance > inputs.price * PMI_ENDS_AT + 0.005 && index < months / 2 ? (loan * inputs.pmiRate) / 12 : 0
    const interest = balance * monthlyRate
    const scheduled = Math.min(balance, payment - interest)
    const wantedExtra = (inputs.extraMonthly || 0) + ((index + 1) % 12 === 0 ? inputs.extraYearly || 0 : 0)
    const extra = Math.max(0, Math.min(balance - scheduled, wantedExtra))
    balance = Math.max(0, balance - scheduled - extra)
    const value = grown(inputs.price, inputs.appreciation, (index + 1) / 12)
    rows.push({
      index,
      interest,
      principal: scheduled + extra,
      extra,
      balance,
      tax: grown(yearlyPropertyTax(inputs), inputs.taxGrowth ?? inputs.costGrowth, year) / 12,
      assessments: (inputs.assessmentsYearly || 0) / 12,
      insurance: grown(inputs.insuranceYearly + (inputs.floodInsuranceYearly || 0), inputs.costGrowth, year) / 12,
      pmi,
      hoa: grown(inputs.hoaMonthly, inputs.costGrowth, year),
      maintenance: (grown(inputs.price, inputs.appreciation, year) * inputs.maintenanceRate) / 12,
      value
    })
  }
  return rows
}

/** Months rolled up into years of payments (year 1 = the first 12 payments). */
export function byYear(rows: MortgageMonth[]): MortgageYear[] {
  const years: MortgageYear[] = []
  for (const row of rows) {
    const yearIndex = Math.floor(row.index / 12)
    let year = years[yearIndex]
    if (!year) {
      year = { year: yearIndex + 1, principal: 0, interest: 0, tax: 0, assessments: 0, insurance: 0, pmi: 0, hoa: 0, maintenance: 0, total: 0, balance: 0, value: 0, equity: 0 }
      years[yearIndex] = year
    }
    year.principal += row.principal
    year.interest += row.interest
    year.tax += row.tax
    year.assessments += row.assessments
    year.insurance += row.insurance
    year.pmi += row.pmi
    year.hoa += row.hoa
    year.maintenance += row.maintenance
    year.total += owningCost(row)
    year.balance = row.balance
    year.value = row.value
    year.equity = row.value - row.balance
  }
  return years
}

export interface MortgageSummary {
  loan: number
  /** principal and interest, before extra */
  payment: number
  /** the first month's payment, split up (what the lender bills, escrow included) */
  firstMonth: { principalAndInterest: number; tax: number; assessments: number; insurance: number; pmi: number; hoa: number; total: number; maintenance: number }
  cashToClose: ReturnType<typeof cashToClose>
  months: number
  totalInterest: number
  totalPmi: number
  /** payments that include PMI (0 when there's none) */
  pmiMonths: number
  /** with no extra payments, to compare */
  baseMonths: number
  baseInterest: number
  /** principal, interest, tax, insurance, PMI and HOA over the life of the loan, plus cash to close */
  totalPaid: number
  rows: MortgageMonth[]
  years: MortgageYear[]
}

export function summarize(inputs: MortgageInputs): MortgageSummary {
  const rows = schedule(inputs)
  const base = inputs.extraMonthly || inputs.extraYearly ? schedule({ ...inputs, extraMonthly: 0, extraYearly: 0 }) : rows
  const sum = (list: MortgageMonth[], pick: (row: MortgageMonth) => number) => list.reduce((total, row) => total + pick(row), 0)
  const loan = loanAmount(inputs)
  const payment = monthlyPayment(loan, inputs.rate, inputs.termYears)
  const first = rows[0]
  const firstMonth = {
    principalAndInterest: payment,
    tax: first?.tax ?? yearlyPropertyTax(inputs) / 12,
    assessments: first?.assessments ?? (inputs.assessmentsYearly || 0) / 12,
    insurance: first?.insurance ?? (inputs.insuranceYearly + (inputs.floodInsuranceYearly || 0)) / 12,
    pmi: first?.pmi ?? 0,
    hoa: first?.hoa ?? inputs.hoaMonthly,
    maintenance: first?.maintenance ?? (inputs.price * inputs.maintenanceRate) / 12,
    total: 0
  }
  firstMonth.total = firstMonth.principalAndInterest + firstMonth.tax + firstMonth.assessments + firstMonth.insurance + firstMonth.pmi + firstMonth.hoa
  const close = cashToClose(inputs)
  return {
    loan,
    payment,
    firstMonth,
    cashToClose: close,
    months: rows.length,
    totalInterest: sum(rows, (row) => row.interest),
    totalPmi: sum(rows, (row) => row.pmi),
    pmiMonths: rows.filter((row) => row.pmi > 0).length,
    baseMonths: base.length,
    baseInterest: sum(base, (row) => row.interest),
    totalPaid: close.total + sum(rows, (row) => owningCost(row) - row.maintenance),
    rows,
    years: byYear(rows)
  }
}

export interface RentComparison {
  rentMonthly: number
  /** yearly rise in rent */
  rentGrowth: number
  /** what the cash would earn invested instead, a year */
  investReturn: number
  /** cost of selling (agent, title, transfer tax): share of the sale price */
  sellingCosts: number
}

export interface RentVsBuyYear {
  year: number
  /** home value minus the balance and the cost of selling, plus anything the owner invested */
  buying: number
  /** the cash to close invested, plus whatever owning would have cost beyond rent */
  renting: number
}

/**
 * Wealth after each year if you buy versus rent and invest the difference. Both sides spend the
 * same each month: whoever pays less invests the gap, earning `investReturn`. Owning costs every
 * payment, PMI, HOA and upkeep; renting costs rent. After the loan is paid off owning still costs
 * tax, insurance, HOA and upkeep, which keep rising.
 */
export function rentVsBuy(inputs: MortgageInputs, rent: RentComparison, years = 30): { years: RentVsBuyYear[]; breakEvenYear: number | null } {
  const rows = schedule(inputs)
  const monthlyReturn = Math.pow(1 + rent.investReturn, 1 / 12) - 1
  let renter = cashToClose(inputs).total
  let owner = 0
  const result: RentVsBuyYear[] = []
  let breakEvenYear: number | null = null
  for (let index = 0; index < years * 12; index++) {
    const year = Math.floor(index / 12)
    const row = rows[index]
    const owning = row
      ? owningCost(row)
      : grown(yearlyPropertyTax(inputs), inputs.taxGrowth ?? inputs.costGrowth, year) / 12 +
        (inputs.assessmentsYearly || 0) / 12 +
        grown(inputs.insuranceYearly + (inputs.floodInsuranceYearly || 0), inputs.costGrowth, year) / 12 +
        grown(inputs.hoaMonthly, inputs.costGrowth, year) +
        (grown(inputs.price, inputs.appreciation, year) * inputs.maintenanceRate) / 12
    const renting = grown(rent.rentMonthly, rent.rentGrowth, year)
    renter = renter * (1 + monthlyReturn) + Math.max(0, owning - renting)
    owner = owner * (1 + monthlyReturn) + Math.max(0, renting - owning)
    if ((index + 1) % 12 === 0) {
      const value = grown(inputs.price, inputs.appreciation, (index + 1) / 12)
      const balance = row ? row.balance : 0
      const buying = value * (1 - rent.sellingCosts) - balance + owner
      result.push({ year: year + 1, buying, renting: renter })
      if (breakEvenYear === null && buying >= renter) breakEvenYear = year + 1
    }
  }
  return { years: result, breakEvenYear }
}
