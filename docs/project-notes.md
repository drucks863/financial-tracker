# Project notes

Things to remember between work sessions. Keep this current; newest decisions win.

## Goal

A personal web app that replaces the "Cash Flow 'YY" Google Sheets and the net worth tab of
"Net Worth / Retirement Calculator". One place to see current and historical cash flow,
monthly and yearly averages, and net worth.

## Requirements (from Devin, 2026-10-24)

- Amounts are entered manually.
- Same categories/subcategories as the sheets, and adding more must be easy.
- Lots of charts and visuals.
- Import past data; export to CSV and XLSX.
- Behind a login (not needed for the prototype).
- Mobile first.

## Stack

- Backend: Spring Boot, Kotlin, JUnit tests, Gradle.
- Frontend: Vue 3 + PrimeVue, **TypeScript**, Vite, npm. Strict mode; `npm run typecheck` runs vue-tsc.
  Domain types live in `frontend/src/types.ts`.
- AWS: DynamoDB, S3, Lambda + CloudFront (Lambda replaced Elastic Beanstalk on 2026-11-01 for cost).
- **Monorepo.** The Vue UI gets bundled into the Spring Boot app (jar locally, Lambda zip on AWS), but must
  also run on its own locally (`npm run dev` in `frontend/`, proxying `/api` to `localhost:8080`).

## Code style

- Descriptive names over abbreviations, including injected services (`financeService: FinanceService`,
  not `svc`) and lambda parameters that do more than a one-liner (Devin, 2026-10-24).
- JSON field names stay as they are in `frontend/src/types.ts` (`ym`, `k401`...) so the API and the
  store keep matching; renaming one means renaming it on both sides.

## AWS

- **No AWS actions of any kind until Devin says so** (Devin, 2026-10-27). Never use his own AWS
  credentials; deploying goes to the company account, set up when he's ready. Code and config in the
  repo are fine; running anything against AWS is not. Plan and commands: `docs/deploy.md`.
- Devin's personal account is the AWS CLI profile `personal` (`aws login --profile personal`, temporary
  browser credentials, only on his computer, so AWS steps run through Remote Control). Always pass
  `--profile personal`; his default profile is the work account and is off limits (2026-11-01).
  The profile must be signed in as an admin IAM user, not the account's root user (Devin, 2026-11-01);
  check with `aws sts get-caller-identity --profile personal` before any change. Don't commit the
  account ID here (public repo).
- Hosting: **AWS Lambda** behind CloudFront's free `*.cloudfront.net` address, no domain for now. Devin wants it
  under $5/month (2026-11-01); Beanstalk dropped because any always-on server is ~$7+ with the IPv4 charge.
  `PUBLIC_URL` sets the Google redirect URI. Steps and settings: `docs/deploy.md`.
- Live in AWS (2026-11-01, us-east-1): DynamoDB table `financial-tracker` (on-demand, PITR, TTL on `expiresAt`),
  IAM role `financial-tracker-lambda`, private bucket `financial-tracker-deploy-<account id>`, Lambda
  `financial-tracker` (alias `live`, public function URL), CloudFront distribution in front (comment
  "financial-tracker"). Google sign-in configured (client in Devin's Google Cloud project, allowed email = his
  Gmail, app in Testing mode). Devin signed in successfully 2026-11-01. Site address: see the CloudFront
  distribution (also in the project thread).
- Deploying an update: build `lambdaZip` from main, upload, update-function-code, publish-version, move `live`
  (`docs/deploy.md` → Updating). Done via Remote Control on Devin's Mac until CI deploys exist.

## Git

- Branch names are short and descriptive (e.g. `initial-backend`), with no `claude/` prefix (Devin, 2026-10-24).

## Repo layout

```
frontend/   Vue 3 + PrimeVue app (TypeScript, Vite)
backend/    Spring Boot 4 + Kotlin API (Gradle module `:backend`)
deploy/     the table's IAM policy
docs/       these notes, the todo list, deploy.md
```

## Backend (started 2026-10-24)

- Spring Boot 4.1, Kotlin 2.3, Java 17 (toolchain, and Gradle itself via `gradle/gradle-daemon-jvm.properties`), Jackson 3, JUnit 5. Gradle wrapper at the repo root,
  backend is the `:backend` module. Package `app.financetracker`.
- Packages follow **model / controller / service / repository** (Devin, 2026-10-24):
  - `model/`: data classes grouped by topic, one file each (`Category`, `Entry`, `NetWorth`, `Plan`,
    `Loan`, `Subscription`, `FinanceData`). They mirror `frontend/src/types.ts` field for field, so the
    JSON is what the store already uses. Request bodies and computed results for a topic live in its file.
  - `controller/`: one REST controller per file, thin, all under `/api`.
  - `service/`: `FinanceService` (the rules: category renames cascade to entries, categories and
    subcategories in use can't be removed, saving an entry creates its category), the math
    (`LoanMath`, `PlanCalculator`, `Summaries`) and `CurrentUser`.
  - `repository/`: `FinanceRepository` (plain per-user storage), the in-memory and DynamoDB implementations, and their config.
  - `security/`: the two security setups (no login / Google sign-in) and `GoogleUser`.
- **Storage** (`finance.storage`): `memory` (default; `InMemoryFinanceRepository`, lost on restart) or
  `dynamodb` (`DynamoDbFinanceRepository`, added 2026-10-27). A new user starts from `finance.seed`
  (default: the frontend's `seed.sample.json`, copied into the jar at build time); `bootRun` uses
  `seed.local.json` when it exists.
- **DynamoDB**: one table (`financial-tracker`), `pk` = `USER#<id>`, `sk` = `CATEGORY#id`, `ENTRY#id`,
  `ACCOUNT#id`, `SNAPSHOT#date`, `SUBSCRIPTION#id`, `PLAN`, `META` (the sample flag; a user without it
  gets seeded). `body` holds the model as the same JSON the API sends. Entries are keyed by id only and
  date-filtered after the query (a few thousand per person), so deletes don't need the date.
  Tests run against DynamoDB Local in-process (`com.amazonaws:DynamoDBLocal`, test scope, no Docker).
  With `finance.dynamodb.endpoint` set, the app uses dummy credentials and creates the table itself;
  on AWS the table is created once by hand (`docs/deploy.md`) and reached through the instance role.
- **Sign-in** (`finance.auth.mode`, added 2026-10-27): `none` (default; `LocalUser`, id `"local"`) or
  `google` (Spring Security OAuth2 login, `GoogleUser`, data keyed by the Google `sub`). Only verified
  emails in `finance.auth.allowed-emails` get in; the app won't start in google mode without the list.
  Sessions: container memory by default; `finance.auth.session-store=dynamodb` (the `aws` profile) keeps
  them as `SESSION#<id>` items in the same table (`security/DynamoDbSessionRepository`, Spring Session,
  30-day cookie), since Lambda instances share no memory.
  `/api/**` answers 401 when signed out (the UI then goes to `/oauth2/authorization/google`), pages
  redirect to Google, `/actuator/health` stays open. Session is a server-side cookie; writes need the
  `XSRF-TOKEN` cookie echoed as `X-XSRF-TOKEN` (`lib/api.ts` does this). `GET /api/me` gives name,
  email, photo for the avatar; the profile shows them with a Sign out button.
- **Profiles**: `local-dynamodb` (DynamoDB Local on :8000, `./gradlew :backend:dynamoDbLocal`) and
  `aws` (Lambda: dynamodb storage and sessions, google, public address from `PUBLIC_URL`, disk-space health
  check off since /var/task is read-only; secrets from env vars).
- Behind CloudFront the app does **not** use X-Forwarded-* (`forward-headers-strategy: framework` made every
  Lambda request a 400). `PublicUrlFilter` makes requests look like they reached `PUBLIC_URL` instead.
- **Lambda**: `LambdaHandler` (aws-serverless-java-container-springboot4) starts Spring at class load, which
  SnapStart snapshots. `./gradlew :backend:lambdaZip` packages it. The container answers in the 1.0 response
  shape; `LambdaHandler` rewrites it to 2.0 (all Set-Cookie values into `cookies`), because function URLs drop
  `multiValueHeaders` and the session cookie was being lost (sign-in loop, 2026-11-01). It also sets the
  container's default charset to UTF-8: without it, .js/.css (no charset in Content-Type) were garbled as
  ISO-8859-1 and the UI was a black page. `LambdaHandlerTest` checks both.
- A failed Google sign-in answers with a small "Sign-in didn't work" page and logs the reason, instead of
  redirecting (which looped back to Google).
- Server-side ports of the math, tested: `LoanMath` (amortization, balance by month, property value),
  `PlanCalculator` (budget setup figures), `Summaries` (month totals, net worth series). The frontend
  still computes its own; keep the two in step until it reads these.
- Health check: `/actuator/health` (open even with sign-in on).
- In this sandbox Maven Central rate-limits Gradle; a user-level init script points it at Google's
  Maven mirror. That's environment-only, not in the repo.

### API (all under `/api`, JSON)

| | |
|---|---|
| `GET /data`, `PUT /data`, `POST /data/reset` | whole document (startup load, bulk import, reset to seed) |
| `/categories` | `GET`, `POST`, `PUT /{id}`, `PATCH /{id}` (name, essential; rename cascades), `DELETE /{id}` (409 in use), `POST /{id}/subcategories`, `PUT`/`DELETE /{id}/subcategories?name=` |
| `/entries` | `GET ?year=&month=`, `POST`, `PUT /{id}`, `DELETE /{id}`, `POST /import` (`replaceMonths`) |
| `/net-worth` | `GET`, `GET /series`, `PUT`/`DELETE /accounts/{id}`, `PUT`/`DELETE /snapshots/{date}`, `POST /import` |
| `/subscriptions` | `GET`, `POST`, `PUT /{id}`, `DELETE /{id}` |
| `/plan` | `GET`, `PUT`, `GET /summary`, `GET /loans/{id}/schedule` |
| `/summary/months?year=` | per-month income, expenses, essentials, net |
| `/me` | `GET` who is signed in (`name`, `email`, `pictureUrl`, `signInRequired`) |

PUT is an upsert by the client's id, so the UI can save optimistically with ids it generates.

### Frontend ↔ API

- `frontend/src/lib/api.ts`. At startup `initStore()` tries `GET /api/data` (3 s timeout). If it answers,
  the store loads from it and every store mutation sends its change (queued, in order). If not, the
  app runs exactly like the prototype from the bundled seed and localStorage (preview, dev without API).
- The budget setup form edits `state.plan` in place; a debounced watcher PUTs `/plan`.
- Imports run inside `bulkChange()` and save the whole document with one `PUT /data`.
- A failed save shows a banner in the app shell. There is no sample-data banner (removed at Devin's ask, 2026-11-01).
- Subscriptions now have ids (older data gets `s1`, `s2`...).
- The jar's UI build (`npm run build:server`) always bundles the sample seed, never `seed.local.json`.

## Data model (mirrors the DynamoDB items to come)

- **Category**: `type` income | expense, `name`, `subcategories[]`, `essential` (expenses).
- **Entry**: `date`, `type`, `category`, `subcategory`, `description`, `amount`.
- **Account**: `name`, `group` Cash | Investments | Other assets | Debt.
- **Snapshot**: month-end `date` + balance per account.

## How the sheets work (so the app matches them)

- Expenses tab: categories with subcategory rows, Jan–Dec, Total, Average.
- Income tab: Wages (Paycheck, Other) and Other (Gifts, Refunds, Other).
- Month tabs: top block has expense totals per category, income, "Disposable income",
  Auto withdrawals (Roth 401k, HSA, taken from the paycheck) and Savings (Roth IRA, HYSA).
  Below that, each category has subcategory columns with itemized lines (description + amount).
- The Auto withdrawals / Savings boxes on the month tabs are only Devin's reminder of monthly
  contributions. **Not tracked in the app** (decided 2026-10-24); the import skips them.
- Summary tab: Income, Expenses, Expenses (Discretionary), Net savings, Ending balance per month.
- **Essentials** = Rent/Mortgage + Utilities. Discretionary = everything else.
- **Averages skip zero months** (the sheet's Average column does this). The app does the same.
- Subscriptions tab: service, price, category (Essential/Discretionary), frequency, when, paid from.
- Net worth tab: month-end columns; rows for Checking, Savings, HYSA (cash) and Taxable,
  Roth IRA, 401k, HSA, REIT (investments); Other assets and Debt sections are empty so far.
- Older years exist as separate files: Cash Flow '22, '23, '24, '25. **2026 is the standard layout going
  forward** (Devin, 2026-11-01); the older files only matter for their data.

### Older layouts and the import (checked against the real files, 2026-11-01)

- **'25, '26**: the standard layout above. '25 still says `Home › Improvements` and `Subscriptions › YouTube TV`.
- **'24**: Expenses and Income tabs like '26 (but `Insurance` and `Misc` categories), month tabs January to
  September in the old layout, October to December in the new one.
- **'22 (November and December only), '23**: no Expenses/Income tabs. Month tabs named `November 22`. Each has
  "Expenses (Recurring)" (name, amount, Bank/Card, when) ending at Total; an "Expenses" title over a row of
  column-pair headings (Groceries / Food, Household, Clothing, Truck, Entertainment, Dog, Other) with
  description/amount lines down to each column's Total; "Income (Recurring)" (Job) and "Income (Other)"
  (gifts and the like); "Savings (Recurring)" and "Result" are skipped. In '22 November the itemized block
  sits beside the recurring list instead of below it.
- The Cash Flow workbook import (`frontend/src/lib/sheet-import.ts`) reads all of these and **maps everything
  to the 2026 names**: recurring bills by name (Rent, Water, Electric, TV, Gym, Music, Amazon, Renters
  Insurance → Insurance/Taxes › Home...), column headings to categories (Household → Home › Other, Truck →
  Vehicle, Dog → Pets, Other → Everyday › Other), plus item rules (known restaurants → Food › Restaurants, Gas
  → Fuel, Sunpass, vet/food/toys/supplies for pets, hospital/doctor/pharmacy → Health/medical, gifts → Gifts).
  Renames: Insurance → Insurance/Taxes, Misc → Everyday › Other, Improvements → Projects, YouTube TV → TV.
- Where a workbook has an Expenses tab ('24 on), its totals win: older-layout lines are only kept when they
  fit a subcategory total; the rest is a "Monthly total" entry. When a new-layout month tab's lines come to
  *more* than the Expenses tab (a SUM range that stops short), the lines are kept and the preview says so.
- Rental security deposits in the old "Other" column (e.g. October '23's "New Deposit") are skipped: the money
  comes back, so it isn't spending (Devin, 2026-11-01). A pet deposit under Dog still counts.
- Which years to import (Devin, 2026-11-01): '24 fully real; '23 worth it but its bills were copied forward
  (Water/Electric are estimates) and income is the fixed "Job (30 days)" figure plus monthly gifts; '22 is only
  Nov–Dec right after moving in (mostly furniture), suggested to skip.
- Net worth: "Net worth tracker" import reads the `Net Worth Tracker` tab of "Net Worth / Retirement Calculator"
  (month-end date headings like `Oct-31-2024`, accounts in column C under Cash / Investment Accounts / Other
  Assets / Debt or Liabilities headings in column B; subtotal and net worth rows skipped). The Retirement
  Calculator and Misc tabs are ignored. Loans live on the financial profile, and the app makes counting them twice
  impossible (Devin, 2026-11-01): a Debt account named like a profile loan, or an Other assets account named like a
  loan's property (`profileCopyOf` in `lib/net-worth-import.ts`, plan check name rule), is skipped by the import (the
  preview names it), can't be added in the snapshot dialog, and isn't counted by `netWorthSeries` if it's already in
  the data (Net worth lists it under Accounts as "Not counted"). The server's `Summaries.netWorthSeries` does the same.
- The net worth import merges by account name and keeps months the file doesn't cover. While the data is still
  the sample (`sample: true`), it first removes the sample's accounts (`SAMPLE_ACCOUNT_IDS` in
  `lib/net-worth-import.ts`) and their balances (2026-11-01). Before that fix, the sample "Brokerage" stayed next
  to the sheet's "Taxable": $0 in the newest month with a −$25k change, and ~$20–25k of fake balance in every
  older month. The Cash Flow import still only replaces the months a file covers, and the sample's plan
  (salary, rent split, "Car loan") stays until edited on the profile.
- Import bug hunt (2026-11-01), fixed and covered by `npm test`:
  - Files are read with SheetJS `raw: true`, so CSV cells stay text. Without it "2026-10-01" became midnight UTC,
    which is still Sep 30 in the US: re-importing the app's own CSV moved every entry on the 1st (all sheet-imported
    entries) into the month before. `tests/entries-file.test.ts` runs in a US time zone to keep this fixed.
  - Net worth tracker: only cells with a number are balances. A blank cell (a month not filled in yet, an account not
    opened yet) used to be $0, so empty future columns became snapshots with net worth near zero (or negative after
    loans) and overwrote balances already in the app. Months with no balances at all are skipped and the preview says
    how many. A typed 0 still counts (paid-off card).
  - Cash Flow workbook: a negative Expenses tab total with no itemized lines (a refund) is imported as a negative
    expense, like the sheet sums it. It used to be dropped with a misleading "lines come to more" warning.
- The year comes from the file name (`Cash Flow '23.xlsx` → 2023), or the tab name for '22/'23.
- Known differences from the sheets, where the import is right and the sheet isn't: November '22's own
  "Total Expenses" leaves out the recurring bills; October '23 has a line typed with a decimal comma ("12,34" as text, so the
  sheet's SUM skips it; the import reads it as 12.34); October '26 Restaurants SUM stops at row 58, missing
  the last three lines. Every other month of every year matches the sheet to the cent.
- `npm test` (in `frontend/`, Node's built-in runner) covers each layout with made-up numbers. To check real
  files, keep them outside the repo (Devin's are in `~/Desktop/FinanceFiles`).

## Financial profile (plan)

- Opened from the user's avatar at the bottom of the sidebar (last tab on phones), like an
  account page; it is not in the main nav. Renamed from "My numbers" (Devin, 2026-10-24).
- With Google sign-in on, the avatar is the Google photo and the name the Google account name, with a
  Sign out button on the profile. Without sign-in (local runs, preview) the name is typed at the top of
  the page and the avatar shows initials.
- The profile is tabbed: Budget setup (the plan; was "Pay & bills"), Categories, Subscriptions, Import & export
  (also the prototype reset). There is no separate Data page; `#data` links open Import & export.
- The profile used to mark fields other screens read with a small 🔗 link marker (`UsedBy.vue`). Devin
  asked to remove them (2026-12-21); field descriptions say in plain words where a value is used.

- The app does the math. Inputs: yearly salary, pay frequency (weekly, every two weeks, twice
  a month, monthly), effective tax rate, your 401k % and company 401k %, other paycheck
  deductions as amounts per paycheck (HSA...), optional actual take-home per paycheck.
- The 401k is traditional (pre-tax) unless the "Roth (taxed now)" switch is on (`k401Roth`, missing = off).
  Devin's 401k was Roth for a while and is traditional now (Devin, 2026-12-21). With the switch on, the
  take-home estimate taxes pay less the other deductions, then takes the Roth 401k out after tax.
- **Roth share on a 401k** (Devin, 2026-12-21): his 401k holds Roth money (contributions were Roth for a while)
  and traditional money (pre-tax contributions and the match), but the brokerage window at Fidelity shows one
  balance. So Net worth keeps one balance per month and the account has `rothShare` (0–1, set from the plan's
  balance-by-source page, "Part Roth? Set the Roth share" under the account). Gains are shared in proportion, so
  only new contributions move it. Net worth shows the Roth/traditional split; Retirement's tax guess counts the
  Roth part as tax-free (`splitRothParts`). Only for Investments accounts that aren't Roth/HSA/brokerage.
- "After housing" counts each loan's payment only in months the schedule has one due (none the month before
  the first payment, the smaller last payment in the payoff month); fixed 2026-12-21 in the math audit.
- Rent and bills: a list of items, each with its monthly cost and your share %. Solo = 100%.
  No separate solo/split switch and no "everyday spending" section (Devin, 2026-10-24).
- Stored as `plan` on the data (`types.ts` `Plan`); derived figures in `store/plan.ts` (`planned`).
  Other screens should read `planned`, not recompute. Used by:
  Net worth "Expected each month", Add entry amount prefill (matched by subcategory name),
  Trends planned lines.
- **The Overview "Plan check" widget was removed** (Devin, 2026-12-21: "remove the plan section at the bottom of
  overview"). Its matching rule lives on for Add entry and Trends. History of that widget: its Rent and bills row
  (2026-11-01): the spent side counts only entries whose
  subcategory (then category) matches a Rent and bills item or an active loan by name
  (`lib/plan-match.ts`), and the row lists what it counted. It used to count every Essential
  category, so editing Rent and bills only moved the target and Devin thought it ignored them.
  "Everything else" is all other spending. Short names (under 4 letters) only match exactly, so
  insurance "Car" doesn't count as "Car loan".
  The Add entry suggestion and the Trends planned line use the same rule (`namesMatch`, `planItemsForCategory`).
  Until 2026-11-01 they had a looser one, so Insurance/Taxes › Car prefilled and planned the Car loan payment.
- Loans (amount, rate, term, first payment month, extra/month) live on the financial profile;
  `lib/loan.ts` amortizes them. Net worth adds each loan's balance as debt for every snapshot
  month (owed from the month before the first payment), so loans are never typed into snapshots.
- A loan can carry the property it bought (name, conservative market value, valued-as-of month,
  yearly change). Net worth counts it under Other assets every month (value grown/shrunk from the
  valuation month; zero before the loan closed) and shows equity = value − balance. Devin wants
  this value kept conservative; there's no live price lookup, he updates it himself.
- Debt accounts typed into snapshots count as owed whichever sign is entered.

## Simulators: what-if pages (started 2026-11-01)

- Devin wants "playground" pages that start from his real numbers and let him tweak them without changing
  anything saved. First one: **Retirement** (`#retirement`). Home budgeting is next on the todo list.
- **Nav**: real-data pages (Overview, Cash flow, Net worth, Trends) first; the simulators sit under a dashed
  plain dashed divider on desktop. Phones have five tabs (Devin, 2026-12-21: "the tabs are getting a little
  cramped on mobile"): the four real-data pages and **More**, which opens a small menu above the tab bar with the
  calculators (Retirement, Mortgage) and the financial profile (avatar). The old Retire and avatar tabs are gone
  on phones. `SimulatorShell` shows links between simulators. Input panels are dashed, so scratch numbers never
  look like saved ones.
- **No "plan" wording anywhere in the app's text** (Devin, 2026-12-21; first Retirement, then every page): amounts
  from the financial profile are "expected" (Net worth "above/below expected", Trends "Expected"). Code names keep `plan`. The
  Retirement page was simplified the same day: only You and Saving start open, Family, Home, Markets and
  In retirement fold away with a status ("Left out", "2 changed"), the spending target sits under You, and
  field hints show only while the field has focus.
- **Plumbing** (reuse it for the next simulator):
  - `lib/simulators.ts`: the list (id, label, icon, blurb). Map the view in `App.vue` (`SIMULATOR_VIEWS`).
  - `store/real-figures.ts`: `realFigures`, read-only real numbers in one place: age (from the profile's birth
    year), salary, 401k %, deductions, latest Net worth by group, and 12 full-month Cash flow averages (spending,
    income, left over; the current month is left out).
  - `lib/scenario.ts`: `useScenario(key, fromReal)`. The real inputs are rebuilt from the store each time; tweaks
    are kept as **overrides** on top, so untouched fields keep following the profile and tweaked ones stay put.
    Plain numbers only, so nothing can write back into the store. Overrides are saved in this browser only
    (localStorage `financial-tracker.scenario.<key>`), never sent to the server. Setting a field back to the real
    value (or its "Reset" link) drops the override; "Reset to my numbers" clears them all.
  - `components/SimulatorShell.vue` (header with a "never touches your profile" line, and a "Reset to my numbers" bar that sticks above the tab bar while anything is changed,
    added 2026-11-01 because Devin couldn't find the way back) and
    `components/SimField.vue` (an input with where its value came from, a dot when changed, "Reset" to go back).
- **Retirement math** (`lib/retirement.ts`, tested in `tests/retirement.test.ts`), made "realistic" at Devin's ask
  (2026-11-01): yearly steps in today's dollars (real return; saving grows with raises above inflation; mid-year
  timing). After the retire age, each year's withdrawal is the **budget** (`budgetAt`): spending target (today's $,
  default = recent average spending) − loan payments that ended (profile loans; a fixed payment also shrinks with
  inflation) + health insurance until 65 − Social Security from its start age, grossed up for a flat **tax on
  withdrawals**. Social Security defaults to an estimate (`estimateSocialSecurity`: today's salary for each year from
  22 to retirement, best 35, 2026 bend points $1,286/$7,749, earnings cap $184,500, claim-age factor) and follows
  salary and retire age until a figure is typed. Tax defaults from Net worth account names (`estimateWithdrawalTax`:
  Roth/HSA 0%, brokerage/taxable 5%, anything else 12%; Devin's "401k" was Roth for a while and is traditional now).
  **Ups and downs**: 500 seeded runs of lognormal yearly returns (median = the average return, spread = volatility);
  the headline is the earliest age that lasts in at least the chosen share of runs (default 90%), with the
  average-years age underneath; the chart shows the 10th–90th percentile band (axis capped so the average line reads).
  "Today's $ / Future $" only changes display. Only Net worth's Investments count; cash and home equity aren't drawn
  on; contribution limits and required withdrawals aren't modelled.
- **Goal: keep the nest egg** (Devin, 2026-11-02: "I don't want my nest egg decreasing during retirement. If I can't
  do that I can't retire"). Default goal = a run passes only if, in at least 3 of the last 5 year-ends of the plan
  (`KEEP_WINDOW`), the balance is at least what it was on the day you retired, in today's dollars (dips along the
  way allowed; Devin chose "most of the last 5" over "the final year" so one late crash doesn't decide it). The other goal, "Money lasts", is the
  old never-hits-zero check; a toggle at the top of the You inputs switches (stored as scenario number `keepNestEgg`).
  `neededAt` for keeping it halves its way to the smallest balance that passes (Infinity at a zero real return). The chart adds a
  dotted "Nest egg to keep" line from the retire age. On test profiles, keeping it at 80% is ~5–8 years later than
  lasting, and the chance plateaus (retiring later raises the balance to keep), so high confidence may never be met.
- **Starting assumptions** (each is an input): return 7%, inflation 3%, raises 3%, volatility 15%, 90% chance,
  retire at 65, money lasts to 95, health insurance $700/mo before 65, Social Security estimated and claimed at 67,
  other saving = recent average left over after spending, age 30 until a birth year is on the profile.
- The profile has a **Birth year** field (Pay section; `Plan.birthYear`, optional, on both sides) for the age.
- **Family and Home sections** (Devin, 2026-11-02: plans to get married, have kids and buy a home within about 5
  years). Each has a "Left out / In the plan" toggle (scenario numbers `includeFamily`, `includeHome`, default 0 so
  "your real numbers" stay as they are; switching one on counts as a change and shows the comparison line). Engine:
  `RetirementInputs.family` / `.home`, yearly amounts from `lifeAt()`; while working they change the year's saving
  (`workingFlowAt`), once retired they're budget lines (`YearBudget.family`, `.home`).
  - **Family**: married-at age (default age + 2); spouse salary (default $62,000, BLS median full-time) and saving
    rate (10%), growing with the same raises; spouse retires with you; spouse Social Security = their own estimate
    or the spousal benefit, whichever is more (half of your benefit at 67, with no credit for waiting and its own
    early cut, `spousalFactor`, 0.65 at 62; before 2026-12-21 it was half of yours after the delay credit, ~12% high
    at 70); health insurance before 65 doubles; extra retirement spending for two
    (default half your spending target, "a couple spends ~1.5×"). Kids: count (2), first at age + 3, 2 years apart;
    $1,500/mo each until 18 (USDA middle-income married couple, ~$233,610 to 17 in 2015 dollars ≈ $18,000/yr today)
    plus child care $850/mo each from birth to 5 since both parents work (Child Care Aware 2024 average ~$13,000/yr,
    less the ~$2,900 of child care already in the USDA figure; was $1,100 until 2026-11-03). College not included.
  - **Spouse pays a share** (`spouseCostShare`, default 50%, added 2026-11-03): while both work, the spouse's
    paycheck pays that share of the kids and the home (mortgage, tax, insurance, upkeep); the rest comes out of
    your saving, and the rent you stop paying is added back. Once retired, everything comes from the investments.
    Before this, the kids and home came out of Devin's saving alone, as if the spouse's pay beyond their 10%
    saving covered none of it. Devin caught it ($350k invested, $31k/yr saved, married with 2 kids, and still no
    55): two kids took the household's saving negative for years.
  - **Home**: buy at age + 4, price $410,000 (NAR 2025 median), 20% down + 3% closing taken out of investments that
    year, 6.5% 30-year fixed mortgage (shrinks with inflation, stops at payoff), 2.5% of the price a year for
    property tax, insurance and upkeep, and rent stops (default = your share of profile Rent and bills items named
    "rent", `realFigures.rentMonthly`). Home equity still isn't counted as money to retire on.
- **Accuracy round** (Devin, 2026-11-03: "go for it all", keep the UI simple). Engine core is now `planFor()` (per-year
  amounts that don't depend on the market) + `step()` (one year for one run), shared by `project()` and `chanceItLasts()`.
  - **Two pots**: `startOpen` / `openSaving` = brokerage money reachable at any age (default from Net worth account names,
    `isBrokerage`); the rest is retirement accounts. Retired spending comes from the brokerage first; retirement-account
    money before `accessAgeFor()` (60, or the retire age when retiring 55–59: rule of 55) is grossed up for a 10% penalty
    (`EARLY_PENALTY`). The down payment comes from the brokerage first. Only the total running out counts as running out.
    Without `startOpen` everything is reachable (old behaviour). Your own 401k above `LIMIT_401K_2026` ($24,500) counts
    as brokerage saving (done in the view).
  - **Flexible spending** `cutInBadYears` (default 10%): the target is cut in years the total is more than 20% below the
    balance at retirement (today's $).
  - **Spending from 75** `spendingAfter75` (default 80% of the target).
  - **Healthcare**: before 65 default raised to $850/mo per person (KFF late-50s marketplace); Medicare and medical bills
    from 65 `healthcareAfter65` default $700/mo per person (Fidelity 2025). Both double once married. While a spouse
    still works, their plan covers you (no before-65 cost).
  - **College** `collegeYearly` per child for 4 years from 18 (default $25,000, College Board public in-state), shared
    like kids' costs while the spouse works.
  - **Spouse's own retirement age** (`spouseRetireAge`, your age; scenario value 0 = same year as you, the field shows
    your retire age until typed). Until then: their saving continues, they pay their share, no "extra for two" yet.
  - **Social Security cut** `socialSecurityCut` from 2034 (default 0; ~19% if the trust fund isn't fixed).
  - Budget table columns: retire age, Social Security/Medicare age, and 75. Notes under it explain early access and cuts.
  - On a profile like Devin's ($350k, $31k/yr, married, 2 kids, $410k home, retire 55, money lasts): earliest 60 at 90%,
    54 with average years. College (~$200k for two) and Medicare are the big new costs; flexible spending gives back ~1 year.
- **Round 3** (Devin, 2026-11-03, after his own numbers showed no age working): "Extra for two" defaults to half of
  spending *minus your rent* (a couple shares the home); raises default 4% (1% above inflation; was 3%); "Money should
  last until" renamed **Plan until** with a hint per goal (keep the nest egg = checked over its last 5 years);
  optional **part-time work after retiring** (`partTimeYearly` after tax, until `partTimeUntilAge`, a budget row).
  His result was driven by ~$14.6k/mo needed at 55 (target + extra for two + insurance for two + college + home)
  with Social Security only at 67 — the math was right; the extra-for-two default was the overstated input.

- **Mortgage** (`#mortgage`, Devin 2026-12-21: "pretty detailed and as accurate as possible", next to Retirement).
  Math in `lib/mortgage.ts` (tested in `tests/mortgage.test.ts`), month by month like a lender's schedule: fixed
  principal and interest; extra principal monthly and once a year (with the 12th payment) comes off the balance;
  escrow = property tax (share of the price) and insurance as a twelfth of the year's bill, rising yearly with HOA by
  `costGrowth`; PMI only under 20% down, a yearly share of the original loan, until the balance reaches 78% of the
  price (automatic cancellation) or mid-term; upkeep (share of value) is shown as "all-in cost to own" but isn't in
  the payment. Closing is this month, first payment the month after next. **Your share** splits every figure
  (default = your share of the profile's rent items, so buying with a partner works out of the box). Affordability
  uses your salary only: payment ÷ gross (28%), plus profile loan payments (36%), vs your rent share, and your
  share of cash to close vs Net worth Cash. Charts: Balance (value, equity, owed), Yearly costs (stacked), Rent vs
  buy (`rentVsBuy`: both sides spend the same each month and whoever pays less invests the gap; the renter also
  invests the cash to close; buying = value after selling costs − balance; break-even year). Year-by-year table.
  Defaults are US figures (NAR median $410k, Freddie Mac ~7.2% Dec 2026, 1% tax, ~$2,400 insurance, 0.7% PMI,
  3% closing, 1% upkeep). No mortgage interest deduction, FHA insurance or capital gains tax.
  **State checks** (Devin, 2026-12-21: "state specific checks too, like florida specific insurance rates"): a State
  picker (kept per browser in `financial-tracker.mortgage-state`, outside the scenario so untouched fields follow it)
  sets the starting property tax rate (Tax Foundation effective rates via Rocket Mortgage, 2024 data; new-buyer
  rates for FL 1.6% and CA 1.15% where caps make the all-owner average misleading), insurance (NerdWallet May 2026
  state averages for $400k dwelling, scaled to the price) and, in `lib/states.ts`, Florida's homestead exemption
  ($25k all taxes + $25k non-school, counted as $41,250 assuming school is 35% of millage), Save Our Homes 3% tax
  cap and mortgage taxes at closing (doc stamps 0.35% + intangible 0.2% of the loan). New inputs: year built,
  roof year, homestead exemption, property tax rise, special assessments (CDD), flood insurance, state mortgage
  taxes. A "<State> checks" panel lists what to look up: FL tax reset on sale, homestead, 4-point inspection
  (30+ years), roof age vs the 15-year rule, wind mitigation, flood zones, mortgage taxes, CDDs, a real quote;
  CA Prop 13, Mello-Roos, earthquake/wildfire; TX homestead; others use the address's own rate and insurance.
  **Basic first** (Devin, 2026-12-21: "a basic what is an accurate, realistic mortgage per month", with advanced
  options to add; remove roof age, PMI and upkeep from view): the page opens on Home and loan (state, price, down,
  rate, term, closing costs, your share) and Taxes and insurance (tax rate, homestead when the state has one,
  insurance, HOA), with results limited to the payment breakdown and a **Cash to close** table. Cash to close is
  shown **in full**, with your share underneath (it used to show only the share, which Devin misread). "More
  options" (per browser, `financial-tracker.mortgage-more`) adds upkeep, flood, CDD, state mortgage taxes, cost
  rises, year built, extra principal, points, PMI (only under 20% down), renting, pay, plus the affordability,
  state checks, charts and year-by-year panels. Hidden options still apply if changed (the button shows "N
  changed"). PMI still applies automatically under 20% down. Roof age was removed. Insurance follows the state's
  average for the price entered until a quote is typed.

## The Google Sheets are reference only

The workbooks (Cash Flow '26, Net Worth / Retirement Calculator) were shared to get the
structure right. If this app works out, Devin stops using them. So: the app is the source of
truth; the sheet importers are a one-time migration path, not an ongoing sync. Don't design
features around keeping the sheets updated.

## Privacy

The GitHub repo is **public**. Never commit real figures.
`frontend/src/data/seed.local.json` holds the real data for local runs and the private
preview; it is gitignored. The repo carries `seed.sample.json`, generated by
`npm run sample-seed` with made-up numbers.

## Prototype preview

`npm run build:preview` makes one self-contained HTML file (`dist-preview/artifact.html`)
that is published as a private claude.ai artifact for review. In that preview, data is
saved in the browser only.

## Look and feel

- "Command center, but not messy" (Devin, 2026-10-24). Near-black neutral surfaces with a monochrome
  silver accent (`frontend/src/theme.ts`, tokens in `style.css`). **No yellow/brass accent** (dropped 2026-10-24). **No navy / blue-black backgrounds**
  ("that screams AI"), and not stark white-on-black either.
- Important numbers up front (KPI cards); secondary things go behind menus, dropdowns and
  "show all" buttons. Desktop nav is a narrow rail with icon + text labels (icons alone were unclear).
- Overview: Monthly/Yearly toggle, period picker, Download menu, KPI row, then draggable widgets
  (chart with a chart-type dropdown, recent activity, spending mix). Widget order is per browser.
- Dark by default; light only when `data-theme="light"` is set on `<html>`.
- The year select sits above the month scroller on every screen size.
- Month strip bars (Cash flow tab): 84px zone, one shared scale, and the baseline moves to fit the
  data (bottom when every month saved), so small months stay readable. Devin found the old 46px
  split-in-half version too flat (2026-11-01).
- Net worth "Over time" (2026-11-01): opens on **Trend**, the net worth line alone on a y-axis fitted to it
  (8% headroom), because from zero a gradual climb looked flat; the tooltip lists each group and debt.
  **Breakdown** is the old stacked view from zero (assets above, debt below). Devin left the choice to us.
- Net worth Snapshots list: on desktop it fills its panel to the height of Accounts (360px minimum) and
  scrolls inside; on phones it runs down the page with no inner scroll box (it used to stop at 360px).
- Data colors in charts (income blue, expense orange, etc.) are separate from the UI chrome.
- More color, kept restrained (Devin, 2026-11-01: "too much white", "don't go overboard"). Chrome stays
  graphite/silver; color only goes where it carries meaning, always from existing colors:
  - `--brand` (`#5fbf8f` dark, `#1d8f5e` light; `brand()` in `lib/chart-colors.ts`) is the app icon's green.
    Used for the Net worth **Trend** line (with a green wash fading to the axis), the Net worth KPI tile, and the
    active nav icon. Breakdown keeps its ink line since it sits on top of colored layers.
  - Overview KPI icon tiles are tinted like the category icons: income blue, expenses orange, net cash flow
    green/red by sign, net worth brand green.
  - Trends: the income and expense tiles get a swatch in their chart colors. Net worth Accounts: a dot in the
    account group's chart color before "Cash · …".
- Expense category colors: five palette slots go to the five biggest categories **of the year being viewed**
  (`categoryRank` in `store/ui.ts`, ties by all-time spend); everything else is grey "Other" ("Everything else"
  when a real category is called Other). Ranked all-time until 2026-11-01, which pushed a year's big categories
  into Other once older years were imported. Trends lists what's in Other under the chart, and its tooltip
  breaks the Other bar down by category (Devin asked why Other was so big).
- Trends analyst section (Devin asked for "more statistics and data analyst charts", 2026-12-21). The math is in
  `lib/trend-stats.ts` (tested): months with nothing entered are null and skipped, like the averages. Typical
  swing is the standard deviation; trend is a least-squares line, shown per month. "vs last year" compares the
  same months of the year before, so a part year is fair. Up/down chart colors are `good`/`bad` in
  `lib/chart-colors.ts`, matching `--good`/`--bad`.
- **Estimates on Cash flow** (Devin, 2026-12-21: "auto include average (or median) wage income and rent expense
  and utility expense so I can get an idea where I'm at for the month", clearly marked "estimate" until the real
  numbers are in; then "just on the cashflow page... a little section under the tab and search bar where I can
  click to add them"; a first version on the Overview was dropped). A "Not entered yet" section under the type
  tabs and search lists chips for the current month, the month before and later months. Tapping a chip counts
  it in as a dashed "Estimate" row (totals then say "est."); tapping the row opens Add entry prefilled. Which chips
  are counted in is kept per browser (localStorage `financial-tracker.cashflow-estimates`), never saved as entries,
  and other pages show recorded entries only. Math in `lib/estimates.ts` (tested): per subcategory of the wage
  income categories (`isWageCategory`: Wages, Salary, Pay...) and the rent/mortgage and utility expense
  categories by name (`isHousingOrUtilityCategory`; Devin, 2026-12-21: nothing other than pay, rent/mortgage and
  utilities, so other categories marked essential don't get estimates), over the 6 months before; **median** entry amount and median entries per month (so a bonus, a third
  paycheck or a summer power bill doesn't skew it); only subcategories seen in at least half the recent months.
  A month gets the usual entries it's still missing (one paycheck in → one more estimated; the electric bill in at
  any amount → no estimate).
  The month strip above includes counted-in estimates (Devin, 2026-12-21: December showed a loss without them):
  the recorded net stays a solid bar and the net with estimates is a dashed outline from the same baseline; the
  figure under the month is the one with estimates, dashed-underlined with "est." under it. Shared state lives in
  `store/estimates.ts`.
  The Overview shows them too (Devin, 2026-12-21: "show that accuracy on the other pages like overview"): KPI
  values include counted-in estimates with an "Estimate" tag and "$X entered so far"; the income/expense chart
  stacks a light outlined estimate block on each bar and the net line goes to the net with estimates (hollow
  point); the month picker and Spending mix mark them too. Baselines (averages, last year) stay recorded-only.
- Category icons (2026-11-01, Devin wanted repeated actions quicker to scan): every category gets a PrimeIcons
  icon picked from the words in its name (`lib/category-icons.ts`, tag icon when nothing matches), shown on a tile
  tinted with the category's chart color (`CategoryIcon.vue`). Icons carry the identity, since only the top five
  categories get a color; colors stay the chart colors so a category looks the same everywhere. Shown in Add entry,
  Cash flow, Overview (activity, category list) and Settings → Categories.
- Add entry form (2026-11-01, Devin): Description first and required. It suggests past descriptions (newest first,
  with their category), and picking one on a new entry fills in the type, category and subcategory from the last
  entry with that description. Category and subcategory are tap-to-pick chips instead of dropdowns. New entries
  focus the description, edits focus the amount.
- Chart tooltips on touch: a tap outside the chart, a scroll, or a second tap on the same bar closes it
  (`BaseChart.vue`); Chart.js alone only listens on the canvas, so the tooltip used to get stuck on phones.
  Charts don't listen to touchstart/touchmove (`events` in `BaseChart.vue`), so a finger scrolling past a
  chart doesn't pop tooltips; a tap arrives as a click and opens one.
- Dragging a finger sideways across any chart moves the tooltip along (Devin, 2026-11-02). The canvas has
  `touch-action: pan-y`, so up/down swipes still scroll the page; BaseChart's own pointer handlers scrub once a
  drag is clearly sideways (6px), and lifting the finger leaves the tooltip up like a tap.
- Popovers (the Overview period picker) close when the page or a scroll area around
  their anchor scrolls (`useCloseOnScroll` in `lib/close-on-scroll.ts`); PrimeVue's Popover otherwise stays
  put and floats over the page. Scrolling inside the popover or a dropdown it opened doesn't close it.

### App icon and favicon (Devin picked "trend line", 2026-11-01)

- A silver line ticking upward to a green dot (`#5fbf8f`) over a faint baseline, on the app's `#131312`
  panel color. Picked over "rising bars" and "budget ring".
- Sources: `frontend/icons/app-icon.svg` (full square; iOS/Android round the corners),
  `frontend/icons/app-icon-maskable.svg` (mark shrunk into Android's safe circle) and
  `frontend/public/favicon.svg` (rounded tile, no baseline, heavier line for 16px).
- PNGs in `frontend/public/` (`apple-touch-icon.png` 180, `icon-192/512.png`, `icon-maskable-512.png`,
  `favicon-32.png`) are generated: `NODE_PATH=$(npm root -g) node scripts/make-icons.ts` with a global
  Playwright. Commit the PNGs; the build just copies `public/`.
- `public/site.webmanifest`: name "Financial Tracker", home-screen label "Finances", standalone, dark theme color.
- These files are open before sign-in (`PUBLIC_ICON_PATHS` in `SecurityConfig.kt`): the manifest is fetched
  without cookies, and a phone may fetch icons before anyone signs in. Add new icon files to that list.

### Loading splash (2026-11-01)

- A Lambda cold start used to show a black page until the app mounted. `frontend/index.html` now has an inline
  splash inside `#app`: the trend-line icon drawing itself on a loop, and "Waking up, this can take a few
  seconds…" fading in after 1.5 s (so warm loads don't flash text). Inline CSS, no JS, so it paints with the HTML.
- `main.ts` awaits `initStore()` (the first API data) before mounting, and Vue's mount replaces `#app`, so the
  splash stays exactly until the data is in. Respects `prefers-reduced-motion` (static icon, pulsing dot).
- Limit: the HTML itself comes from the Lambda (CloudFront caching is off), so the very first wait, before
  the HTML arrives, still shows the browser's (or home-screen app's) background. Fixing that means serving
  `index.html` and `/assets/*` from S3 or the CloudFront cache instead of the Lambda.

## Code conventions

- Prefer long, descriptive variable names over short abbreviations, including for services
  (`financeService: FinanceService`, not `fs`). Devin, 2026-10-24. Apply to new and touched code.
- Branch names are plain and descriptive (`ui-review-fixes`), never `claude/...`.
- No pull requests: push finished work straight to main (Devin, 2026-10-27).
