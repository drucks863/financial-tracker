// State figures and checks for the Mortgage page. Plain data; the page picks a state and uses it
// for its starting numbers (untouched fields follow the state) and for the "checks" list.
//
// - taxRate: effective property tax rate (tax paid ÷ home value) averaged over all homeowners, from the
//   Tax Foundation's state data as listed by Rocket Mortgage (2024 data, read 2026-12-21). Where assessment
//   caps keep long-time owners' bills low, a new buyer pays more, so `buyerTaxRate` overrides it.
// - insurance: average yearly homeowners premium for $400,000 of dwelling coverage, $300,000 liability,
//   $1,000 deductible (NerdWallet, May 2026; national average $2,490). Scaled to the home's price.

export interface StateInfo {
  code: string
  name: string
  taxRate: number
  insurance: number
  /** what a new buyer pays, where it differs a lot from the all-owner average */
  buyerTaxRate?: number
  /** value off the taxable value for a homestead (Florida) */
  homesteadExemption?: number
  /** yearly cap on the taxable value's growth once it's your home */
  taxCap?: number
  /** state taxes on the mortgage at closing, share of the loan */
  mortgageTaxRate?: number
}

/** The coverage the insurance averages assume. */
export const INSURANCE_BASIS = 400_000
export const US_AVERAGE: StateInfo = { code: 'US', name: 'US average', taxRate: 0.01, insurance: 2_490 }

// Florida: homestead takes $25,000 off all property taxes and another $25,000 off the non-school taxes
// (on assessed value from $50,000 to $75,000). School taxes are about a third of a typical bill, so the
// second $25,000 counts as about $16,250 here.
const FL_SCHOOL_SHARE = 0.35
export const FL_HOMESTEAD = 25_000 + 25_000 * (1 - FL_SCHOOL_SHARE)

const STATE_EXTRAS: Record<string, Partial<StateInfo>> = {
  // Save Our Homes keeps long-time owners' assessed values low; a buyer pays the full county and city
  // millage on the price, usually about 1.4–2.2%. Doc stamps on the note (0.35%) and intangible tax on the
  // mortgage (0.2%) are due at closing.
  FL: { buyerTaxRate: 0.016, homesteadExemption: FL_HOMESTEAD, taxCap: 0.03, mortgageTaxRate: 0.0055 },
  // Prop 13: 1% of the purchase price plus local voter-approved bonds, usually 1.1–1.25%; 2% yearly cap.
  CA: { buyerTaxRate: 0.0115, taxCap: 0.02 }
}

const BASE: StateInfo[] = [
  { code: 'AL', name: 'Alabama', taxRate: 0.0037, insurance: 4285 },
  { code: 'AK', name: 'Alaska', taxRate: 0.0094, insurance: 1385 },
  { code: 'AZ', name: 'Arizona', taxRate: 0.0048, insurance: 3415 },
  { code: 'AR', name: 'Arkansas', taxRate: 0.0056, insurance: 4955 },
  { code: 'CA', name: 'California', taxRate: 0.0070, insurance: 1820 },
  { code: 'CO', name: 'Colorado', taxRate: 0.0050, insurance: 3910 },
  { code: 'CT', name: 'Connecticut', taxRate: 0.0154, insurance: 2135 },
  { code: 'DE', name: 'Delaware', taxRate: 0.0054, insurance: 1365 },
  { code: 'FL', name: 'Florida', taxRate: 0.0078, insurance: 2845 },
  { code: 'GA', name: 'Georgia', taxRate: 0.0079, insurance: 3225 },
  { code: 'HI', name: 'Hawaii', taxRate: 0.0029, insurance: 900 },
  { code: 'ID', name: 'Idaho', taxRate: 0.0050, insurance: 2195 },
  { code: 'IL', name: 'Illinois', taxRate: 0.0188, insurance: 3240 },
  { code: 'IN', name: 'Indiana', taxRate: 0.0076, insurance: 2985 },
  { code: 'IA', name: 'Iowa', taxRate: 0.0133, insurance: 3765 },
  { code: 'KS', name: 'Kansas', taxRate: 0.0121, insurance: 5455 },
  { code: 'KY', name: 'Kentucky', taxRate: 0.0074, insurance: 3795 },
  { code: 'LA', name: 'Louisiana', taxRate: 0.0055, insurance: 2020 },
  { code: 'ME', name: 'Maine', taxRate: 0.0098, insurance: 1525 },
  { code: 'MD', name: 'Maryland', taxRate: 0.0092, insurance: 2375 },
  { code: 'MA', name: 'Massachusetts', taxRate: 0.0100, insurance: 1645 },
  { code: 'MI', name: 'Michigan', taxRate: 0.0119, insurance: 2415 },
  { code: 'MN', name: 'Minnesota', taxRate: 0.0100, insurance: 3615 },
  { code: 'MS', name: 'Mississippi', taxRate: 0.0058, insurance: 4445 },
  { code: 'MO', name: 'Missouri', taxRate: 0.0089, insurance: 3805 },
  { code: 'MT', name: 'Montana', taxRate: 0.0061, insurance: 3765 },
  { code: 'NE', name: 'Nebraska', taxRate: 0.0144, insurance: 6015 },
  { code: 'NV', name: 'Nevada', taxRate: 0.0050, insurance: 1635 },
  { code: 'NH', name: 'New Hampshire', taxRate: 0.0150, insurance: 1500 },
  { code: 'NJ', name: 'New Jersey', taxRate: 0.0188, insurance: 1480 },
  { code: 'NM', name: 'New Mexico', taxRate: 0.0063, insurance: 2800 },
  { code: 'NY', name: 'New York', taxRate: 0.0130, insurance: 1710 },
  { code: 'NC', name: 'North Carolina', taxRate: 0.0066, insurance: 3025 },
  { code: 'ND', name: 'North Dakota', taxRate: 0.0092, insurance: 3510 },
  { code: 'OH', name: 'Ohio', taxRate: 0.0136, insurance: 2080 },
  { code: 'OK', name: 'Oklahoma', taxRate: 0.0079, insurance: 7255 },
  { code: 'OR', name: 'Oregon', taxRate: 0.0081, insurance: 1705 },
  { code: 'PA', name: 'Pennsylvania', taxRate: 0.0126, insurance: 1720 },
  { code: 'RI', name: 'Rhode Island', taxRate: 0.0112, insurance: 2230 },
  { code: 'SC', name: 'South Carolina', taxRate: 0.0049, insurance: 3205 },
  { code: 'SD', name: 'South Dakota', taxRate: 0.0100, insurance: 3965 },
  { code: 'TN', name: 'Tennessee', taxRate: 0.0052, insurance: 4220 },
  { code: 'TX', name: 'Texas', taxRate: 0.0140, insurance: 4915 },
  { code: 'UT', name: 'Utah', taxRate: 0.0048, insurance: 1810 },
  { code: 'VT', name: 'Vermont', taxRate: 0.0151, insurance: 1170 },
  { code: 'VA', name: 'Virginia', taxRate: 0.0078, insurance: 2265 },
  { code: 'WA', name: 'Washington', taxRate: 0.0075, insurance: 1880 },
  { code: 'WV', name: 'West Virginia', taxRate: 0.0051, insurance: 2465 },
  { code: 'WI', name: 'Wisconsin', taxRate: 0.0132, insurance: 2175 },
  { code: 'WY', name: 'Wyoming', taxRate: 0.0053, insurance: 1805 },
]

export const STATES: StateInfo[] = BASE.map((state) => ({ ...state, ...STATE_EXTRAS[state.code] }))

export const stateByCode = (code: string | null | undefined): StateInfo => STATES.find((state) => state.code === code) ?? US_AVERAGE

/** Starting numbers for a state, for a home at `price`. */
export function stateDefaults(state: StateInfo, price: number) {
  return {
    propertyTaxRate: state.buyerTaxRate ?? state.taxRate,
    insuranceYearly: Math.round((state.insurance * price) / INSURANCE_BASIS / 10) * 10,
    taxExemption: state.homesteadExemption ?? 0,
    taxCap: state.taxCap ?? null,
    mortgageTaxRate: state.mortgageTaxRate ?? 0
  }
}

export interface CheckContext {
  price: number
  loan: number
  /** 0 when not entered */
  yearBuilt: number
  roofYear: number
  insuranceYearly: number
  floodInsuranceYearly: number
  assessmentsYearly: number
  taxExemption: number
  propertyTaxRate: number
  mortgageTaxRate: number
  thisYear: number
}

export interface StateCheck {
  level: 'warn' | 'info' | 'good'
  title: string
  text: string
}

const usd = (value: number) => '$' + Math.round(value).toLocaleString('en-US')
const percent = (value: number) => `${Math.round(value * 10000) / 100}%`

/** Things to check for this state and home, most important first. */
export function stateChecks(state: StateInfo, context: CheckContext): StateCheck[] {
  const checks: StateCheck[] = []
  const age = context.yearBuilt > 0 ? context.thisYear - context.yearBuilt : null
  const roofAge = context.roofYear > 0 ? context.thisYear - context.roofYear : null
  const averageInsurance = (state.insurance * context.price) / INSURANCE_BASIS

  if (state.code === 'FL') {
    checks.push({
      level: 'warn',
      title: 'Don’t use the seller’s tax bill',
      text: 'Save Our Homes keeps a long-time owner’s taxable value low, and it resets when the home sells. From the January 1 after you buy, the tax is the county and city millage on about the price. Look up the total millage for the address (property appraiser or tax collector).'
    })
    checks.push(
      context.taxExemption > 0
        ? {
            level: 'good',
            title: 'Homestead exemption counted',
            text: `$25,000 off all property taxes, plus $25,000 more off the non-school taxes (counted as ${usd(FL_HOMESTEAD)} off the value). It starts the January 1 after you own and live in the home; apply with the county property appraiser by March 1. After that the taxable value can rise at most 3% a year (or inflation, if lower).`
          }
        : { level: 'info', title: 'No homestead exemption', text: 'Fine for a rental or second home. If you’ll live there, the homestead exemption saves about $650–700 a year at typical millage, and caps how fast the taxable value can rise.' }
    )
    if (age === null)
      checks.push({ level: 'info', title: 'Add the year built', text: 'Florida insurers price and accept homes by age: older homes need a 4-point inspection and often cost more to insure.' })
    else if (age >= 30)
      checks.push({
        level: 'warn',
        title: `4-point inspection (${age} years old)`,
        text: 'Most Florida insurers ask for one on homes about 30 years or older: roof, electrical, plumbing and heating/cooling. Old wiring (fuse boxes, aluminum), polybutylene pipes or an old water heater can mean a higher premium, repairs before coverage, or a refusal.'
      })
    if (roofAge === null)
      checks.push({ level: 'info', title: 'Add the roof’s age', text: 'The roof is the biggest factor in Florida home insurance. Check the permit date in the listing or the county’s permit records.' })
    else if (roofAge >= 15)
      checks.push({
        level: 'warn',
        title: `Roof is ${roofAge} years old`,
        text: 'Florida law stops insurers refusing a roof under 15 years old just for its age, if an inspection shows 5+ years of life left. Past 15, many won’t write a shingle roof, or charge much more. Budget for a new roof (often $15,000–$30,000) or ask for a credit.'
      })
    else
      checks.push({ level: 'good', title: `Roof is ${roofAge} year${roofAge === 1 ? '' : 's'} old`, text: 'Under 15 years, so insurers can’t refuse it for age alone if an inspection shows 5+ years of life left.' })
    checks.push({
      level: 'info',
      title: 'Wind mitigation inspection',
      text: 'About $100–$150. Hurricane straps, roof-to-wall connections and shutters or impact windows often take a large share off the windstorm part of the premium. Ask the seller for an existing report.'
    })
    checks.push(
      context.floodInsuranceYearly > 0
        ? { level: 'good', title: 'Flood insurance counted', text: `${usd(context.floodInsuranceYearly)} a year, in escrow. Homeowners policies never cover flood.` }
        : {
            level: 'warn',
            title: 'Flood isn’t covered',
            text: 'Homeowners policies don’t cover flood. Look up the address on the FEMA flood map: in a high-risk zone (A or V) the lender requires flood insurance. Outside those zones it’s optional and usually much cheaper; add a quote under Taxes, insurance and upkeep.'
          }
    )
    checks.push({
      level: 'info',
      title: 'Mortgage taxes at closing',
      text: `Florida charges doc stamps on the note (0.35%) and intangible tax on the mortgage (0.2%): ${usd(context.loan * context.mortgageTaxRate)} here, added to cash to close. Deed doc stamps are usually the seller’s.`
    })
    checks.push(
      context.assessmentsYearly > 0
        ? { level: 'good', title: 'Special assessments counted', text: `${usd(context.assessmentsYearly)} a year on the tax bill.` }
        : {
            level: 'info',
            title: 'Check for a CDD',
            text: 'Many newer Florida communities have a Community Development District or other special assessments on the tax bill, often $1,000–$3,000+ a year, sometimes for decades. The listing’s tax bill shows them as “non-ad valorem”.'
          }
    )
    checks.push({
      level: context.insuranceYearly < averageInsurance * 0.9 ? 'warn' : 'info',
      title: 'Get a real insurance quote',
      text: `The Florida average is about ${usd(averageInsurance)} a year for this price (NerdWallet, 2026), but premiums swing widely by county, distance to the coast, age and roof. Citizens Property Insurance, the state’s insurer of last resort, is common for older homes.`
    })
  } else if (state.code === 'CA') {
    checks.push({
      level: 'warn',
      title: 'Prop 13 resets on sale',
      text: 'The tax is about 1% of the price plus local bonds (usually 1.1–1.25% in all), not the seller’s bill. After that the taxable value can rise at most 2% a year.'
    })
    checks.push({ level: 'info', title: 'Check for Mello-Roos', text: 'Newer developments often have Mello-Roos or other special assessments on the tax bill; add them under Taxes, insurance and upkeep.' })
    checks.push({
      level: 'info',
      title: 'Earthquake and wildfire',
      text: 'Homeowners policies don’t cover earthquakes (the CEA sells separate coverage). In wildfire areas many insurers aren’t writing new policies, and the FAIR Plan plus a wrap-around policy can cost far more than the average.'
    })
  } else if (state.code === 'TX') {
    checks.push({
      level: 'info',
      title: 'Homestead exemption',
      text: 'Texas takes $140,000 off the value for school taxes once it’s your home (from 2025), and caps a homestead’s taxable value growth at 10% a year. Rates vary a lot by county, city, school district and MUD; use the address’s total rate.'
    })
  } else if (state.code !== 'US') {
    checks.push({
      level: 'info',
      title: 'Use the address’s own tax rate',
      text: `${percent(state.taxRate)} is the ${state.name} average across all homeowners. New buyers often pay more than long-time owners, and rates vary by county and town. Look up the rate for the address.`
    })
  }
  if (state.code !== 'FL' && state.code !== 'US' && averageInsurance > 0)
    checks.push({
      level: state.insurance >= 4_000 ? 'warn' : 'info',
      title: state.insurance >= 4_000 ? 'Insurance runs high here' : 'Get a real insurance quote',
      text: `The ${state.name} average is about ${usd(averageInsurance)} a year for this price (NerdWallet, 2026)${state.insurance >= 4_000 ? ', well above the US average, mostly from hail, wind and storm claims' : ''}. Age, roof and claims history move it a lot.`
    })
  return checks
}
