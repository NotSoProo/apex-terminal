# NSF² · NotSoFolio Alpha

A trading journal built for one trader, in two worlds behind one switch: **Personal** (Zerodha Kite F&O, MCX and equity,
offline MCX trades, your own ₹) and **Prop** (FundingPips, FundedNext, BrightFunded or any MT5 account, the firms' $). It shows P&L **after** every charge and tax (Zerodha's exact figures for synced days), your capital through
deposits and withdrawals, what prop firms really paid you, trade plans locked before the entry and compared with what you
did, discipline flags asked as questions (revenge trades, overtrading, stops not followed, losers cut before the stop),
a daily review that stays until every trade is reviewed, orders split by lot limits combined into one trade, weekly and
monthly reviews, a position-size
calculator, an options calculator built around your futures levels, MT5 history import, a cockpit per prop account
(room left today and to the max-loss line in losses at your size, target, trading days, payouts, rule checks), and the
same data on phone and computer.

Live: <https://apex-terminal-chi.vercel.app> · deploys from `main` on Vercel (Hobby plan, functions in Mumbai `bom1`).

## How it fits together

```
 Browser (React 19 + Vite SPA, installable, works offline)
   ├─ IndexedDB ........ trades, fills, ignored fills, sync base      (src/lib/storage.js)
   ├─ localStorage ..... settings, reviews, UI state, cloud config, and a mirror of the trade data while it fits
   └─ service worker ... the app itself, for offline opens            (src/sw.js)
                         a tab left open checks for a newer deploy when you return to it (and
                         every half hour) and offers Reload (src/app/boot.js useNewVersion)
        │  fetch with x-nsf-passcode
        ▼
 Vercel Functions (api/)
   ├─ /api/data ........ cloud copy: GET / PUT, daily backups        (api/_lib/sync.js)
   ├─ /api/kite/start .. signed Zerodha login URL                     (api/_lib/kite-handlers.js)
   ├─ /api/kite/callback  token exchange, account pin
   └─ /api/kite/sync ... today's fills, open positions, positions carried in, holdings, margins, exact charges per order
        │
        ▼
 Private Vercel Blob store: nsf/state.json, nsf/backups/YYYY-MM-DD.json, nsf/kite-session.json
```

**The frame (#84 phase 4a).** Five tabs: **Today · Invest · Kite · Prop · Review**, a rail on a computer
(`src/app/Rail.jsx`) and a dock on a phone (`Dock` in the same file). Under them, or under the header's ⋯ on a phone
(**More**, `src/components/MoreMenu.jsx`): Offline, Tools (Calculator, Options, Prop), Students (a link to NSF² Learn),
Data, Accounts and Settings. The header (`src/app/Topbar.jsx`) has the screen's name (gold on your books, silver on
Prop), the date, Dashboard · Trades on a book, Your books · Prop on Review and Data, + to add a trade on a book, and one
**₹ / R / Hide** switch on every screen. The Personal · Prop switch is gone: Kite, Offline and Prop are each their own
place. Books not rebuilt yet (Today, Kite, Offline, Prop, Review) keep their current screens inside the frame until
phases 4b–4g; Invest shows the holdings and MTF panels. NSF² Learn has three tabs: Today, Trades, Review. Font: Inter
(self-hosted, `@fontsource-variable/inter`).

**Kite and Offline: a page each (#84 phase 4b, `src/pages/Book.jsx`, figures in `src/lib/bookPage.js`).** Top to
bottom: **Status** (capital, hidden until tapped; Room and which limit binds; At risk to the stops; Today; Risk per trade;
the week ceiling's bar, with what it would be if every stop hit and how many full-size losses are left) → **Dashboard**
(Week · Month · FY · All: the net after charges with its time-weighted return and the gross, the curve with its peak and
how far below it you are, then Won against the win rate that breaks even and Payoff) → **Live** (open positions under
the idea they lean on, the exposure card, plans) → **Trades** (this week's, by day; on a computer a table with the trade
you pick beside it, j / k to move, r to review; on a phone a tap opens it in the journal) → **Money** (the net, charges as
a share of gross, deposits and withdrawals, Ledger) → **All insights** (`/kite/insights`: every analysis card for the
book on one screen, until its own screen in 4f). No Dashboard · Trades switch on these two: the journal and All insights
are a step down, with the header's back step. The header has Kite's sync time (a tap syncs; the day's login when it's
needed), Bring in, and +. Nothing in how money is counted changed: the same sums as before, shown in new places.

**Prop: its page (#84 phase 4c, `src/pages/PropPage.jsx`).** The same layout as Kite's: **Do now** (a settled cycle
waiting for the ₹ that reached your bank, with Enter ₹) → **Status** (prop money, payouts − fees this financial year;
the account nearest to breaking a line and what's left; the next payout; what's pending in funded; the nearest
account's line as a bar) → **Dashboard** (the net after commission and swap with its % of account size) → **Accounts**
(nearest to breach first, each against the line that binds, daily or overall; a tap opens the row with its cockpit and
Open goes to the account's own page, `/prop/<account>`; passed and failed fold into "ended") → **Live** → **Trades** (the
account beside each) → **Money** (payouts − fees, the challenges) → **All insights** (`/prop/insights[/<account>]`). An
account's page has its cockpit on top, and the header's back step returns to all of Prop. The order of the accounts
is `propRowsOf` in `src/lib/bookPage.js`. NSF² Learn keeps its dashboard until 4g. Money is counted as before.

**Today (#84 phase 4d, `src/pages/TodayPage.jsx`).** How each book stands, what to do now, what's waiting for review. No
charts, no strip, no Dashboard · Trades switch, no rail summary: the old combined Kite + Offline dashboard is gone, each
book's analysis is on its own page and its All insights. **Do now** holds only what to act on this minute (Kite's login
or a stale sync, a settled prop cycle's ₹, a payout's ₹, a prop account's limit, an idea past your limits); everything
else waits in the bell. Then a summary per book, each opening its tab: **Kite** (booked today, open and at risk, the
week ceiling's bar and room, live ideas, Offline's line, risk per trade), **Invest** (your equity after the MTF loan,
MTF holdings), **Prop** (payouts − fees this FY, the next payout, live positions, each account's line nearest first):
three columns on a computer, tiles on a phone. Then one **To review** queue across the books (the review bar keeps its
Review and Skip) and the ₹ books' journal. The header's date says what's open (`marketLineAt` in `src/lib/figures.js`,
MCX's evening session on NSE holidays included). Every figure is the one its book's page shows; nothing new is counted.

**Invest, first version (#84 phase 4e, `src/pages/Invest.jsx`, `src/lib/investFy.js`).** What your holdings made this
financial year, after charges and MTF interest: **sold this year** (a sale less what its shares cost, the oldest
first), **on what you hold** (its change from that cost to Kite's price now), charges (Zerodha's delivery rate card,
each stock's buys and sales a day: an estimate until the funds statement) and MTF interest. Shares held on 1 April
count from 31 March's close, from Console's holdings statement as on that day; without it, the page says whether this
year's trades account for everything Kite holds (then nothing was held on 1 April) or which holdings are older. Then
what you hold (the holdings and MTF panels), the round trips closed this year, and **Bring in**: Console's equity
tradebook (the buys and sales Kite's daily sync didn't see; delivery stays out of the journal) and the 31 March
statement. Today's Invest tile shows the same year. Not your taxable gain, and never trading capital or trading P&L.

**Review, five tabs (#84 phase 4f, `src/pages/Review.jsx`, `src/components/Reviews.jsx`).** **Day** (`/review`): one
queue of trades to review across the books (`reviewQueueOf` in `src/lib/review.js`, one *Review* to start), the Bias card
and what closed today. **Week** (`/review/week`, a week by its ISO id: `/review/week/2026-W49`): each book's week (net,
trades, won, average R; return on its own capital when capital is shown), the ₹ books' weekly ceiling for that week
(`weekCeilingOf`), then the weekly review, its answers kept as you type until you save. **Month** (`/review/month/2026-11`):
each book's close (Kite tradebook and statement, MTF interest, prop payouts, Offline confirmed), then the monthly review.
**Insights**: a book's All insights (`/kite/insights`, …), its cards grouped by the spec's questions (edge, setups, rules,
exits, risk, when, costs, mood), with a picker for Kite, Offline, Prop and each prop account in use. **Playbook**
(`/review/playbook`): the setups and the checklist. Sunday and the 1st open Week and Month (no pop-ups). **Plans are
retired**: no Lock plan, no Plans or Planning cards; the plans you locked stay readable under Data. The options calculator
has its own address, `/tools/options`.

**NSF² Learn's layout (#84 phase 4g).** The students' app keeps three tabs, with everything else under More in the
header (their accounts, Data, the Prop calculator, Settings and sync), and is silver throughout. **Today**: the day so
far across their prop accounts (each on its own firm's day), the account nearest to breach, a card per account (today's
line with its reset, the overall line, what's left to pass or its payout; a tap opens its page with the cockpit), the
review queue, a rule from the Playbook (one a day, in turn), and their prop money this FY. **Trades**: their dashboard,
then the journal; Bring in takes an MT5 report or a paste. **Review**: the same tabs as yours, trimmed to prop (Week's
Prop row, Month's payouts); Prop's insights open with the strategy pool (phase 7, below).

**The strategy pool (#84 phase 7, `src/lib/strategyPool.js`, `src/lib/strategy.js`, `api/_lib/cohort.js`).** Everyone
trading the strategy (you and every student) adds their reviewed NSS 4H and NSS 1H trades, closed from 14 Dec 2026, to
one pool. It sits at the top of Prop's All insights in both apps, with **Pool · Mine**: Pool is everyone's totals, Mine
your own trades worked out on the device, by the same rules. Three questions: does each setup work (expectancy, win rate,
average win and loss on A+ and A trades), which checklist lines carry the edge (average R aligned vs not), and the share
of trades by the book each month. Every figure says how many trades it rests on; ratios wait for 20. A trade's checklist
must have been saved before the exit or within 24 hours of it, else it's left out (and counted), so hindsight can't lift
the figures. Only quantitative fields are pooled (setup, market, direction, the checklist, the checklist's grade, the
exit without its why, R, hold time, hour, phase, book); how you entered, fear exits, mistakes, notes and lessons never
leave your device, and no money, account, firm or id ever travels. Which field goes where is one list
(`REVIEW_FIELDS`), so a new review changes that list and nothing else; a changed field starts its pool from zero.

How it flows: each sync carries the journal's rows (cleaned again on the server, stored beside the data: no extra
write). NSF² Learn's `/api/data?cohort` adds up every journal's rows and yours (from your server's `/api/data?cohort&rows`, with the
shared key) and returns totals only, at most every 3 hours; your server relays them to your app (at most every 30
minutes), so your app still talks only to its own server. An unchanged journal costs one 304 read. Needs `COHORT_KEY`,
the same value on both projects (below); without it your app says the pool isn't set up and Mine still works.

**The review's additions (Dec 2026, `src/lib/reviewExtras.js`, `src/components/ReviewExtras.jsx`).** The trade review
and the strategy pool stay as they were; around them:
- **Target:** the review asks for it beside the stop (needed from 15 Dec 2026 on; reviews before keep theirs) and shows
  the reward it planned in R.
- **Mistakes:** "+ Mistake" on the review (or from the day's check) logs one on the trade or the whole day: the mistake,
  your thought process, your mindset and what set it off, picked from lists you edit in Settings → Mistake lists.
- **Setups not taken:** missed or chose not to, from Quick add ("Log it as not taken") or Review → Day: market, time,
  setup, direction, entry, stop, target, why, and what price did; measured in R from its own prices, never money. They
  belong to a book (Kite or Prop; NSF² Learn: Prop) and show under their day in that book's journal (on the book's own
  view, with its dates and setup filter), in Review → Day (step through the days) and in the month.
- **After the session (Review → Day):** was each market's daily bias right, did price reach the draw on liquidity,
  which scenario played out, did you follow the plan, one line.
- **Review → Month:** the numbers (trades, win rate, net R, rules followed; every rule followed vs a rule missed, each
  with win rate and average R; mistakes with their count, cost in R and usual trigger; setups not taken), then your
  words (strengths, weaknesses, patterns, lessons, priorities), replacing the five older questions (old answers stay
  shown).
All of it is personal (never in the pool) and lives in `reviews` as one entry each (`mistake_…`, `setup_…`, `day_…`),
so sync merges them one by one.

**Addresses (#84 phase 3b, new ones 4a, `src/app/routes.js`).** Each screen has its own address: `/today` (with `/trades`),
`/kite` and `/offline` (each with `/trades` and `/insights`), `/prop` (with `/trades` and `/insights`, and `/<account>` when it
isn't All prop, e.g. `/prop/trades/a_fn`),
`/invest`, `/review`, `/data`, `/tools`, `/tools/calculator`, `/tools/prop`. An address opens its screen (a link, a
refresh); `/` opens where you left off. Moving to another screen is a step for Back and Forward; picking an account on
the chips only updates the address. The old `/personal/…` and `/prop/dashboard|import|calculator|review` addresses still
open their screens and are put right. Vercel serves the app at each of these (`vercel.json` rewrites), and offline the
service worker does. `#add` and Zerodha's `#kite=…` work on any address.

Every device keeps a **full copy** of the data and works without the cloud. The cloud copy exists to move changes
between devices and to keep daily backups.

### Source layout

| Path | What lives there |
| --- | --- |
| `src/lib/` | Pure logic, importable from Node for unit tests: the money figures every screen shows (`figures.js`: the shell's today and room today, the month's drawdown scale, discipline, at risk, risk per trade, a view's capital and 1R, prop states and totals, the weekly ceiling, Kite's book status; screens only display them), charges (`charges.js`), trade maths (`trades.js`), option pricing and the options calculator (`options.js`, `optcalc.js`), accounts and views (`accounts.js`), capital, ledger and prop money (`capital.js`), trade plans (`plans.js`), Kite CSV/positions engine (`kite.js`), MT5 report reader (`mt5.js`), prop programs, rules, the firm's clock and the cockpit (`prop.js`), your risk per trade per account and its changes (`risk.js`), behaviour flags (`flags.js`), what a review needs and early exits (`review.js`), one name per market (`instruments.js`), the bias and its card (`bias.js`), orders combined into one trade (`groups.js`), the "needs you" list (`needs.js`), sync merge (`merge.js`), cloud client (`cloud.js`), storage, dates, money formatting, periods, chart series |
| `src/App.jsx`, `src/app/` | The app put together (#84 phase 3a): `App.jsx` runs the parts below in order and lays out the screen. `routes.js` (each screen's address, Back and Forward), `boot.js` (the first load, the new-version check), `useAppData` (your data and saving it on this device, backup files), `useNavState` (the page, sheet and quick-add form open), `useWorld` (Personal or Prop, the account in view, who the app is for), `useToast`, `useCloudSync` (upload, download, the merge, connecting, conflicts), `useKite` (login, the daily sync, the pledged/MTF log), `useTradeActions` (edits, plans, deletes, Kite fixes, stops, restore), `useFigures` (views, capital and R, the shell's figures, risk, prop states), `useNeeds` (the bell, Needs you, the review bar, Kite's book items), `useNavigation` (moving around, Offline under More, what a nudge opens), `useBookActions` (Kite's statement and capital, MT5 and pasted imports, prop accounts, payouts); then `Rail` (the rail and the phone's dock, phase 4a; tabs in `tabs.js`), `Topbar`, `PageHost`, `Overlays` |
| `src/books/` | The books (#84 phase 3c): one folder per venue (`invest`, `kite`, `prop`, `offline`, `exness`), each saying what it is: label, world, currency, accounts, where it sits (tabs or More), an on/off switch (Exness: on while its account isn't archived), editions (NSF² Learn has Prop only) and where its data comes from. Plain facts, no imports: `lib/accounts.js` reads them for the accounts kept out of view while a book is off and those kept under More. Phase 4 builds each book's page from here |
| `src/pages/` | Dashboard, Trades (journal), Calculator, Import, Review (the phone's Review tab) |
| `src/components/` | Quick add, Accounts & capital, plans (card, editor, plan vs actual, planning stats), Settings (cloud, backups), weekly/monthly reviews, the daily review bar and the 🔔 (`Notify.jsx`), a trade's Finish block (`Finish.jsx`), review mode (`ReviewMode.jsx`), keyboard shortcuts (`Keys.jsx`), recovery screen, restore |
| `src/ui/` | Design kit, theme, hooks (`useDraft` for text fields over big data) |
| `api/` | Vercel functions; the logic is in `api/_lib/` with storage, clock and network passed in so it can be tested |
| `tests/` | Unit tests (`node --test`) and browser suites (Playwright, Python) — see [tests/README.md](tests/README.md) |

## Data model

| Key | Shape | Notes |
| --- | --- | --- |
| `trades` | `[{ id, source, platform, market, stockName, direction, entry, exitPrice, qty, multiplier, pnl, status, date, exitDate, entryTime, segment, … review fields }]` | `source: "manual"` (quick add), `"kite_import"` (built from fills) or `"plan"` (below). `platform` is the account id; trades on accounts you add in $ carry `cur: "$"`. Review fields: `grade` (A+, A, B, C), `setupTag`, `mistakeTag`, `mood`, `exitType`, `liquidity` (clear draw on liquidity: Yes/No), `dailyBias`/`ltfBias` (Bullish \| Bearish \| Neutral) with `dailyNote`/`ltfNote`, `failed` (`["Macro", "Weekly", "Daily", "LTF"]` or `["None"]`), the checklist `planVsImpulse` (Plan \| Impulse), `filterBroken`, `filterAvoid` (losers), `managed`, `profitsOk` (winners), `takeAgain` (Yes \| No), `stopLoss`, `target`, `plannedTarget`, `whatLearned` (key lesson), `chart`; older trades may also carry `whyEntered`, `whatWentWrong`, `riskFollowed`, `entryTiming` (no longer asked; the two notes still show), `checklist`, `flagAnswers` (`{ "Revenge trade": { a: "yes" \| "no", why } }`, by flag label; older `dismissedFlags` read as "no"), `afterExit` (after an early exit price hit: `target` \| `stop` \| `neither`), `reviewSkipped`, `planId` (+ `edits`: stop/target changes with their time), `plannedRisk` (a prop trade's 1R in $ you set; #84 3e), `checklistAt` (when its checklist was first saved, the earliest across devices; #84 3e)… Orders combined into one trade share a `groupId`; the first carries `groupPrimary` and the review |
| plans (in `trades`) | `{ id: "p_…", source: "plan", status: "Planned" \| "Filled" \| "Cancelled", platform, stockName, market, direction, entry, stopLoss, target, qty, confidence, plannedAt, history: [{ at, …numbers }], tradeId?, cancelReason? }` | Locked from the calculator. Nothing is frozen: every save adds to `history` with its time. Kite positions link themselves (same instrument and direction, entered after the plan, only when unambiguous); other accounts link when you log the entry from the plan |
| `fills` | `[{ key, sym, side, qty, price, date, time, ts, orderId, exchange, segment, expiry, oc? }]` | One per broker fill, keyed `kite:EXCH:trade_id`, so CSV uploads and daily syncs never double count. Kite positions are **rebuilt** from fills (FIFO per symbol) and inherit review work by id or shared fill; the open part of a partial close hands its review to the trade it closes into (`trades.js fillReview`: what the trade lacks, and every lesson written). A carried position you delete stays deleted on the days after (no new copy from the next carried record, no phantom short when it's sold). `oc`: Zerodha's exact charges for the fill's order, shared over positions by quantity |
| `ignored` | `["kite:NFO:…", "mt5:<login>:<position>", "paste:<account>:<row>", "gone:<account>:t:<ticket>", "gone:<account>:f:<mt5\|paste>:<fingerprint>"]` | What you deleted, so it stays deleted on re-import: Kite fill keys, and for prop trades the way they came in plus `gone:` keys that keep them out when they come back the other way (report ↔ paste), on any device: their MT5 tickets (a trade stays out only when every ticket in it was deleted), and where no ticket can tell (FundingPips' table) a counted fingerprint (instrument, side, open minute, size; `#1`, `#2`…), so only as many look-alikes stay out as you deleted. Kite's *Restore deleted* and *Clear Kite imports* leave the prop keys alone |
| `settings` | `{ totalCapital, accounts, ledger, weeklyCeilingPct, defaultRiskPct, maxRiskPct, stopPresets, maxTradesDay, propMaxTradesDay, … }` | `totalCapital` is the **starting** capital of your ₹ accounts. `maxTradesDay` (Kite & Offline) and `propMaxTradesDay` (all prop accounts; each 3 by default) are each world's trades a day: only the trades past it, in the order taken, are flagged as overtrading; Exness counts on its own. Revenge and tilt re-entries look across worlds (it's you either way). `accounts: { [id]: { name, kind: "broker" \| "prop", cur, size, split, archived, … } }` (the four originals keep their old names as ids); a prop account is one MT5 login with `firm, program, phase (p1 \| p2 \| funded), status, login, start, run, risk, myDaily, commission, tz, rules`; a ₹ account has `startCapital, risk, add` (and `lotFee`). Every account can carry `riskLog: [{ from, risk, add }]`, the days its risk changed (`from: "0000"` for before the first change). `ledger: { [id]: { date, type: deposit \| withdrawal \| payout \| fee, account, amount (₹), usd? } }`. `bias: { [day]: { [market]: { macro, macroNote, weekly, weeklyNote, daily, dailyNote, keepWeekly } } }` (the Bias card, below; a pick is saved under the day it counts from), `biasMarketsFrom` (#75's markets from that day). #84 3e: `dailyDDLimit` / `monthlyDDLimit` (editable in Settings), `dayLevel: { [account]: { v, day } }` (a prop day's loss level typed from the firm's dashboard), `investLog: { [day]: { h: { SYM: [qty, last, close] }, loan, int } }` (Invest's daily record) and `mtf[sym].callPct` (the stock's MTF margin %, needed for a call). Maps, so each account, entry and bias merges on its own |
| `reviews` | `{ "2026-09": {…}, "week_2026-10-05": {…} }` | Weekly and monthly reviews |
| `kiteLive` | `{ syncedAt, positions, missing }` | Last Kite snapshot (floating P&L, never counted in stats) |

**Money.** Net P&L = gross − charges. Charges follow Zerodha's rate card by segment and by the date of each side
(F&O STT changed on 1 Oct 2024 and 1 Apr 2026): brokerage per executed order, STT/CTT, exchange, SEBI, stamp duty, GST,
DP charges on delivery sells. MCX options have their own: CTT 0.05% on the sell premium, MCX's 0.0418% on premium,
stamp 0.003% on the buy (`COM_OPT`); currency (CDS/BCD) from the Kite API gets currency rates, its options no STT and
NSE's 0.0311% on premium (`CDS_OPT`). Settling at expiry isn't
an order, so it carries no brokerage. A trade added by hand says what it was (futures, options or shares) so its
charges follow. Days synced from Kite use Zerodha's own figures instead (its charges API, per order).
A broker account can charge a flat commission per lot instead, with nothing on top (Accounts & capital → the account:
`lotFee`, once a trade or on each side). Offline does: ₹5,000 a lot, once a trade, unless changed. Lots are the quantity
for trades added here (whose multiplier is the contract's ₹ per point), or units over the contract size for older ones.
All dates are India dates (IST), whatever the device's timezone.

**Accounts you own part of.** A broker account can be partly a partner's (Accounts & capital → the account: "Your
share", `share` %). Offline is 50% yours (a friend owns the rest). Its trades are kept as the account traded them, and
their money counts at your share everywhere: P&L, charges, net, R, capital, returns, the weekly ceiling, every stat
(`trades.js setAccountShares`, `shareOf`; a combined trade's orders count it once). Sizing stays on the whole position:
the calculator sizes it at your risk per trade and shows your part of its risk and target, and a trade's risk % and the
over-risk checks judge the whole position (`riskOf`, `riskPctOf`), while "risked …R" is your part (`yourRiskOf`). A
trade's detail shows your share and the account's own net. Logging one, you enter the account's numbers.

**Options calculator.** Built for buying an option in place of a future: you give the futures levels from your chart
(entry, SL, target, and how soon you expect the target) and the option from Kite's chain (strike, premium, expiry; IV and
delta as cross-checks). It prices with Black-76 on the future (`src/lib/options.js`), takes the volatility from the
premium so the chosen strike is priced exactly, counts time to expiry to the hour (MCX 23:30, NSE 15:30 IST by default),
and returns the premium at your entry, SL and target, lots for your risk % of capital now (charges included), the future
sized for the same risk beside it, nearby strikes at the same IV, the breakeven move, the 1R premium, what a late move
is worth, and the chance of touching the target in time (`src/lib/optcalc.js`). Lot size, strike step, tick, expiry
time and futures margin are kept per instrument in `settings.optionPresets`. A locked option plan keeps the futures
levels (`under`) and links to the Kite fill by symbol (`CRUDEOIL 8500 CE` ↔ `CRUDEOIL26NOV8500CE`).

**Your money vs prop money.** Every view is in one currency. *Personal* is every ₹ account: your own money, with capital
= starting capital + deposits − withdrawals + net P&L, taken as it stood at the time for risk %, the weekly ceiling
(capital on Monday), drawdown mode (capital on the 1st) and returns (time-weighted, below). Prop accounts trade
the firm's money: their P&L stays in $ (never converted), risk % is of the account size, and only payouts less fees (₹,
from the ledger) count as yours — on Personal the *Prop money* card is that line alone (the top card carries Kite's net).

**Kite's own book** (`kiteBook.js`, #77; Personal / Kite only). *The strip* under the header, phone and desktop:
Capital · Room · At risk · Today, one line (shorter labels on a phone, never wrapping); tap Capital to show or hide it,
remembered on the device; tap Today for today on the Dashboard. *The top card* follows the period: its return is
time-weighted (each day's net on that day's capital after its money in or out, the days chained), so deposits,
withdrawals and a capital you set never move it, and it's hidden beside rupees while capital is (ST4). Its net also
takes off the period's account charges. *Charges & taxes ›* breaks it down: trade charges (brokerage, STT, exchange,
GST, stamp, SEBI) and account charges (AMC, Kite Connect, account fees, delayed-payment interest); *Deposits ·
Withdrawals ›* lists the trading money in and out. A month not yet checked with Kite is in the bell, not on the card.
*The funds statement* (Console → Funds → Statement, CSV) is the month close's second drop. Console's file is one ledger
for equity and commodity (its cost centres name the segment); the MTF loan ledger, if dropped too, is left out. Each line
is kept once by an id made from what it is (`ks_<id>`), so uploads repeated or overlapping add nothing: deposits and
withdrawals (a hand entry of the same type and amount within ±3 days is the same money, matched; two that could match are
asked), charges (`type: "charge"`, `book: "trading"` for AMC, Kite Connect, account and payment-gateway fees and
delayed-payment interest; `"investments"` for DP, pledge and MTF interest, which only the Investments card shows, its
actual interest replacing the estimate through the statement's last date), cash into or out of investments
(`type: "investment"`: delivery settlements, MTF margin) and anything not recognised (`unsorted`, one tap to sort or
ignore). Settlements and the margin Kite blocks and gives back each day aren't imported; each month's closing balance
is kept (`settings.kiteCash`, with the margin still blocked added back). A DP charge on a stock a journal trade sold that
day goes on the trade (`dpCharge`). Statement money that matches no hand entry is trading money unless you mark it Investing
(Accounts & capital, one tap on the entry); investing money never moves trading capital or the return. *Trading money
into investments and back* (`investmentFlows`): money a delivery or MTF buy, MTF margin or their DP, pledge and interest
take from Kite's cash comes from investing money first, then leaves trading capital that day; what a sale brings back
returns to it, up to what trading put in. An investment's loss is never trading P&L, and the return never sees any of it. *Trading capital* is a figure you set
once a month (`type: "capital-set"`, `{ amount, date }`): from its day Kite's capital is that amount + trading money in
and out + P&L − account charges, and the jump is money in or out, never a return. The sheet says *Kite total ₹A −
investments ₹B = ₹Z* (A: Kite's cash, from the statement's closing balance or the sync, + trades closed but not settled
+ what open F&O / MCX positions took from the cash; B: investing money still in Kite's cash), then *NSF² has ₹W · Kite has ₹Z · difference ₹D*
with what explains it and what doesn't, and [Use ₹Z] [Keep ₹W] [Other…]. It's the month close's last step, Recalculate
in Accounts & capital, and the bell on each 1st once you've set one. The statement's opening balance (what Kite held when
its earliest file starts, `settings.kiteOpening`) is offered once as the capital from the 1st of that month (1 Apr for a
statement from the year's start), as a set like any other, so trades before it keep theirs; the bell also says when trading capital is more
than Kite holds. No automatic transfers.

**Accounts & capital** shows the world you're in. Personal: your capital, then a tab per ₹ account (Kite, Offline…)
with its own starting capital (`accounts[id].startCapital`) and its own deposits and withdrawals. Until any account has
one, the single starting capital is Kite's; once they do, each account's capital is its start + its money in/out + its
trades' net P&L, personal capital is their sum (`totalCapital` follows), and on an account's chip risk per trade and
returns use that account's capital (the weekly ceiling and drawdown mode stay on all your own money). Prop: what the
firms paid you, your prop accounts (each with the challenge fee you paid, kept as its `l_fee_<id>` ledger entry) and
their payouts and fees. A file of `{ "nsf": "add-trades", "trades": [...] }` given to Restore backup only adds the
trades you don't have (past trades known by P&L alone: `pnlOnly`, no prices, shown "P&L only"). Restore and add-trades
leave out trades whose dates aren't written `YYYY-MM-DD` (03/11/2026 could be either day) and say how many; a date
written another way that got in some other route shows as written and never stops the app (`trades.js tradeDatesOk`,
`dates.js isDay`, `fmtDay`; a prop account's cockpit that still can't be worked out is left empty).

**Investments and pledged margin.** Your demat holdings are long-term investments, not trades. Each Kite sync also reads
`/portfolio/holdings` (quantity incl. T+1, pledged and MTF shares, which Kite leaves out of `quantity`: a fully pledged
stock comes as quantity 0 with its `collateral_quantity`; average, last price, day change) and
`/user/margins`, both segments (equity and commodity: since Zerodha's single ledger one pool of money and pledged margin
funds equity and MCX F&O alike). Accounts & capital → Personal → Investments and a dashboard card (Personal and Kite)
show value, P&L, today, what's pledged and its margin, and the exchanges' 50:50 rule: at least half the F&O margin in use
(SPAN + exposure, equity and MCX) must be cash or liquid funds; pledged stocks may fund the rest. Your money pays first
(`available.cash` less option premium, plus pledged liquid funds), pledged stocks fund what it doesn't cover, and only
what they fund beyond the half is a shortfall: 0.035% a day + GST on what's held overnight, and ₹20 more per F&O order
while it's over ₹5L (Zerodha, from April 2026). A negative cash balance (a debit) isn't cash: the shortfall grows by it,
and the card shows the debit's own interest, 0.05% a day (no GST); that part of the shortfall isn't charged the
shortfall's rate as well. The card shows its working (margin in use, cash) to check against
Kite's Funds page. Kite's `utilised.stock_collateral` / `liquid_collateral` are the pledged margin split by kind, not
what's in use (they read the full amount with nothing open), so only the liquid part is read. A commodity segment that
merely repeats the equity one is counted once. The
pledged margin counts in risk per trade on Kite and Personal (₹80 capital + ₹20 pledged → 1% = ₹1), and in the
calculators on Kite. A Kite trade's risk and R are measured on that same base (its day's capital plus that day's pledged
margin, from 16 Oct 2026 when pledged margin started counting), so a trade sized at 2.5% shows 2.5R risked and isn't
called over risk. Sizing uses the same base: the calculator and the sidebar's risk per trade are on capital at the
start of today (a win closed this morning counts from tomorrow, as the journal judges it). A stop on the wrong side of
the entry risks nothing. Each Kite sync records the pledged margin when it changes (`settings.pledgedLog`, by day); R in the
Personal and Kite views (and the header) is 1% of capital plus today's pledged margin. Returns (time-weighted) stay on
your own capital. Delivery equity is never a trade: an equity position is a trade only when opened and closed the
same day or traded intraday (MIS); a delivery buy, or selling shares you've held, stays out of the journal (its fills
are kept).

**MTF** (`lib/mtf.js`). A holding bought on MTF is partly Zerodha's money: you put up the margin, Zerodha lends the
rest and charges 0.04% a day on it (₹40 a lakh), every day from the next trading day after you buy (T+1: weekends and
NSE holidays skipped, `dates.js NSE_HOLIDAYS`) until you sell. Each sync
keeps Kite's MTF quantity, average price and the margin you put up (`mtf.initial_margin`), so borrowed = quantity ×
average − margin (until Kite says the margin, from a leverage you set: `settings.mtf[sym].lev`). Kite doesn't report the
interest charged, so it's added up here: each sync records the borrowed amounts when they change (`settings.mtfLog`, by
day; a sync that couldn't read the holdings records nothing) and every day counts at the amount last recorded. Before a
holding's first record it counts from the day after you bought it: the MTF buy in your Kite fills, or the date you set
(`settings.mtf[sym].since`, "Bought on"); not the buy day itself (T+1). A buy belongs to a holding's run when it came
after that holding was last on record (other holdings' records in between don't move it). Each holding's interest is for the current
holding: a stock sold and bought again starts afresh (the total keeps both).

Investments opens on an **MTF** tab when you hold any (All holdings beside it). Together: value, your money (the margin
you put up), borrowed, leverage, P&L (and on your money, which is what leverage multiplies), interest a day and a year
(and as a share of your money), interest paid and this month, and P&L after interest. Each holding: the same, plus its
breakeven with the interest so far and the price where the loss would equal your margin ("Margin gone at"), prices to
the paisa. With MTF the dashboard card leads with **yours**: the holdings less what's borrowed and the interest owed but not yet
debited (#84 3e: what the funds statement shows was debited already left your cash; before a statement, all of it)
(what selling everything and repaying would leave you), shown as that sum with your exposure (holdings per rupee of
yours); then the P&L after interest on your own money put in (what you paid less what's borrowed), and the interest a
day and this month. A loan Kite hasn't sized yet is left out and the card says so, until you set its leverage. Like the
rest of Investments, display only: never part of trading P&L, capital or risk per trade.

**R, your unit** (`trades.js`, `capital.js`). 1R is 1% of the capital behind a trade: its account's capital at the start
of the day it was entered (a deposit that day counts from the next; Kite and Offline each their own once split), or 1%
of a prop account's size. A trade's own R (#84 3e): Kite, Offline and Exness, net P&L ÷ that 1% (no stop needed); prop,
net ÷ the risk planned at entry (entry to the first stop × size; a stop moved later never changes it), with 1% of the
account standing in when there's no stop, or the planned risk you set on the trade (`plannedRisk`). Every trade shows what it
made in R and, when it has a stop, what it risked: "risked 2.5R → +6.0R". Averages,
the results chart (in steps of what you usually risk), the reviews, plan vs actual and the early-exits card are all in
it, and *Show amounts as R* is the same unit (so R and % of capital, once two modes, are one). Reward : risk is written
1:3, so R only ever means your unit.

**Risk per trade** (`risk.js`). Each account has its own: Kite and Offline (and each add on them) next to their capital
in Accounts & capital, every prop account (one per phase: Phase 1, Phase 2, Funded) in its rules. Settings holds the
defaults for accounts without their own. A change is dated: "2.5% until 17 Oct · 2% from 18 Oct", and the journal
judges each trade by the risk of the day it was entered (plus the add % for each add), so an old trade never turns over
or under its risk because you changed yours. Passing a phase carries your risk into the next one; a funded account
starts at 1%. Always in sight on Personal — the sidebar on a computer (the strip under the header has the rest): the chip's
account (on Personal, Kite with any account whose risk differs listed under it), halved or quartered in drawdown mode,
and what an add risks on top. The calculators start from the account's own %. The capital itself (on the strip) stays
hidden until tapped, and in Hide mode it can't be shown. Prop screens use silver where Personal uses gold.

**Exness** (`accounts.js` `ExnessUSD`). Your own money in $, in the Personal world: a small account for trying ideas,
judged in R. It has its own chip, starting capital, deposits and withdrawals (in $) and risk per trade (1% to start), so
1R is 1% of *its* capital on the day of each trade: add money as a deposit and earlier trades keep their R. It never
counts in your ₹ capital, risk per trade, weekly ceiling or the Personal overview, and its trades are flagged among
themselves (they don't make your Kite day overtrading). Personal → Import takes its MT5 report (server clock GMT); the
report's deposits and withdrawals aren't imported, you add those. The old archived Exness account, "Exness (old)",
keeps the older $ trades in the Prop world.

**Reviewing trades** (`review.js`). A trade is reviewed once it has a grade, a setup, an answer to *Clear draw on
liquidity?* and every behaviour flag answered. The stop is always asked for (it shows what you risked, and lets the
app see an exit before it), but a trade without one can still be finished. Flags are questions: the app says what it saw ("You entered within 30
minutes of booking a loss") and asks — *Yes, it was* (a mistake) or *No, I had a reason* (kept with the reason). Only
"no" takes a flag off your adherence: an unanswered flag still counts, so not reviewing never makes the record look
cleaner. Extra size over your risk per trade is a premium setup only when graded A+ (A was the top grade before A+
existed, so trades closed before 19 Oct 2026 keep counting A).

**The review, laid out** (a mentor's trade journal protocol, kept short). An open trade starts with **Finish** — grade,
setup, a clear draw on liquidity and any flags, the four things that finish a review, with the stop alongside (it shows
what you risked but never holds a review open) — and *Next to review* right there once it's done (pinned above the tab
bar on a phone). Everything else folds under **More**, open by default once the trade is reviewed. Two columns on a wide
screen, one on a phone: mistake, then the **bias**, top down: macro and weekly come from the weekly
review (read-only here, each saying whether it sided with the trade), daily and LTF are picked for this trade
(Bull / Bear / Neutral and a line each). Then *What failed?* — tap Macro, Weekly, Daily, LTF, or Nothing failed.
Then the execution checklist, a toggle a line (tap the picked one to clear it): plan or
impulse, broke a no-trade / low-probability filter, *would the filter have kept me out?* (losing trades), managed it
well, happy with how I took profits (winning trades), would I take it again; then mood and exit reason. Risk has stop,
target and planned target, each target with its reward:risk against the stop (1:3). Notes: the key lesson; a link
pasted into it becomes the trade's chart (only https links that `chartOf` accepts). Only grade, setup, liquidity and
flags are needed to finish; everything new is optional, and an amber dot marks what's still needed.

**The Bias card** (`bias.js`, `BiasCard.jsx`, #75). At the top of **Review** in both worlds (the weekly review shows
the same card): per row, market | Monthly ↑ → ↓ | Weekly ↑ → ↓ | one line, two lines a row on a phone, "N of 7 set" in the
header. Seven markets, and every trade reads its bias from one: **Nifty 50** (Nifty F&O and F&O stocks), **DXY** (USD
pairs but EURUSD: GBP, AUD, NZD the other way; JPY, CAD, CHF the same way), **EURUSD** (its own terms: EURUSD up is
bullish; no warning when it and DXY disagree), **Gold / Silver** (XAUUSD, XAGUSD, MCX gold and silver), **Oil**,
**Nasdaq / S&P** (NAS100, US100, USTEC, US500, SPX500, SPX; no Dow) and **BTC** (BTCUSD, BTCUSDT, Delta's perps and
options; no other coin). Bank Nifty, copper, crosses, the Dow and other coins have none. Exposure (`thesis.js`) still
counts EURUSD against the dollar. EURUSD, Nasdaq / S&P and BTC read their own rows from the day after this arrived
(`settings.biasMarketsFrom`, set on first open; sync keeps the earliest); trades before keep the market they had, so a
finished review doesn't reopen. Sunday's card is next week's. A **first pick** covers the whole week (from Monday) or month (from the 1st), so
one set late still reaches the trades before it; a **change** to one already set counts from the day picked under the
card (today, back to Monday), and trades before keep theirs. Tapping the arrow already picked never reaches past that
day: with an earlier day picked it moves the pick back to it; a change made today is taken back. A first pick corrected
in the same visit replaces itself. Last month's monthly carries over faint until kept (a tap,
or *Keep last month's monthly*) or changed. Neutral counts as set. Until all seven have this week's weekly and this
month's monthly, the Dashboard (both worlds) shows a slim reminder naming the markets left, and Review has a dot; no
pop-up. One name per market (`instruments.js`): a Kite contract, a trade logged by hand and a market picked from the
list are one instrument (SILVERM26NOVFUT, Silver Mini and MCX Silver Mini are all Silver Mini), and prop symbols drop
the broker suffix (XAUUSD.r → XAUUSD). Weeks saved per instrument before #51 still read for a trade on that instrument.
Saved as you pick.

**The daily review.** A bar on every screen counts the trades still to review by the day they closed — the two newest
days, then the rest together ("today 3 · yesterday 4 · 5 older"), leftovers from earlier days included — with the other
world's count beside it, and stays until they're done. *Review* opens **review mode**: one trade per screen, oldest
first, with its chart and the Finish answers; the next one comes up by itself a moment after the last answer (or stay
on it). On a laptop 1–4 grade, s sets the setup, y / n the draw on liquidity, → and ← move, Esc closes; on a phone,
swipe. In the journal, *Needs review* is the same list as rows (the bar steps aside while it's on), with *Review one by
one* above it, and once a trade's review is done, *Next to review* opens the next one still waiting. The phone's tab
bar has **Review** (today's trades and the daily, weekly and monthly reviews in one place) where Import was; Import is
in the + sheet and Settings → Your data. Keys anywhere: N new trade, ? every shortcut; in the journal j / k move,
Enter opens, 1–4 grade, s setup, / search. It counts from the day it
arrived (or from when you last turned it back on), so a history reviewed the old way doesn't nag. *Skip* takes trades
out of it for good, marked `reviewSkipped`: the weekly review counts them as skipped. Settings → Daily review turns it
off. The 🔔 in the header collects everything that needs you: the review, positions to close, missing stops, payouts,
weekly and monthly reviews (on a phone the reviews open from it).

**Early exits.** *Cut before stop* flags a loser closed before 80% of the way to its stop (not when the stop closed it,
was moved to breakeven or trailed); *Closed early* a winner closed under 60% of the way to its target. Both show what
the trade actually made in your R ("Cut before stop (−1.25R)"), worked out when shown. Owning one asks
what price did after you got out. Dashboard → Discipline → *Early exits* adds it up in money and R: holding would have
given the move to your target (twice the risk when no target was recorded), the full loss at your stop, or what you got. Open positions show the stop
and target with the same evidence ("hold to plan"). The answer that works: the stop and target as orders at entry (a
GTT OCO on Kite, SL and TP on MT5).

**One trade, several orders** (`groups.js`). Orders split by lot or size limits combine into one trade: the journal
suggests orders on the same account, instrument and direction entered within 15 minutes of each other, or pick them
with *Combine trades*. The combined trade has the size-weighted average entry and exit, the total size, P&L and costs,
one stop, target, grade and review, and the flags judge it as one trade (five lot-split orders aren't overtrading). The
orders stay underneath, so imports keep updating them and *Split back* undoes it. Kite and MT5 orders open together
are already one trade. The Trades list keeps its filters (dates, setup, result, flag, No stop, Over risk, Combine trades) behind one
*Filters* button that counts what's on, and search behind an icon, so the trades start near the top.

**Prop accounts.** One account per MT5 login; each phase of a challenge gets its own, linked by `run`, so the
Challenges card can show what each challenge cost and paid. The rules come from the program (FundingPips 2-Step,
1-Step Flex, 2-Step Flex, 2-Step Pro, Zero, the older 1-Step; FundedNext Stellar 2-Step, 1-Step, Lite, Instant;
BrightFunded 2-Step Bright, 1-Step, 2-Step Classic; or custom) and can be overridden per account. Some depend on when the
challenge was bought (`bought`, carried to each next phase; else the day its run's first phase started): Stellar Lite from 12 Oct 2026 needs 2
trading days a phase and pays every 10 business days. FundingPips 2-Step's payout plan is picked at checkout
(`payoutPlan`: Weekly 60%, Bi-Weekly 80%, Monthly 100%, On-Demand 90%; an account saved before plans gets the one its
split names): its 35% best-day rule applies to On-Demand,
and to Monthly bought from 15 Aug 2026 (with 7 profitable days of 0.5%). Payouts count from the first funded trade, then
from each payout; FundedNext 1-Step's every 5 business days (the first trade's day is day 1). FundingPips Zero keeps the
first 3% of profit as a cushion, needs 7 profitable days (0.25% of the day's balance) in every 30, and a biggest loss no
bigger than the biggest win. FundedNext Instant's and Zero's trailing max-loss line doesn't reset after a payout (the
firms say so), and the cockpit says what room that leaves. A trading day is a day a trade opened (held overnight, it
counts once); BrightFunded counts trades held a minute or more. Each account rolls to its new day on its own firm's
clock, even with nothing else changing on screen. Trades are taken in the order they closed on the firm's clock,
hand-logged ones converted from India time. A payout saved without the $ it took out counts as all the profit then
(less any cushion the firm keeps). **FundedNext's funded accounts settle by cycle** (#78; Stellar 2-Step, 1-Step and
Lite, not Instant, whose rewards are asked for and lower the balance): the first cycle runs from the first funded trade
(21 days; 1-Step 5 business days; Lite bought from 12 Oct 2026, 10), then 14 (or the same business days). A cycle that
ends in profit is settled by NSF² itself: the profit is paid and the account is back at its size, the next cycle starting
the day after, its limits, consistency and payout clock from there. One that doesn't end in profit runs on by its own
length, the balance carried. A payout on a cycle account never moves the balance by itself: it's the firm's record
of a settlement, never a second one. Dated in the cycle right after a settlement, it's that settlement's however late
(its $ the firm's figure); dated inside a cycle with none before it (saved before cycles were worked out, or a reset on
a day NSF² didn't expect) the cycle settled on it. After a settlement the cockpit and the 🔔 ask for the ₹ once it
reaches your bank: **Payout received** (every firm's funded accounts, on the cockpit) takes the ₹ and an optional $;
on a cycle account it's `received: true` (your share's $; `settles`: the settlement's day, from the prompt) and never
moves the balance; elsewhere its $ left the account as any payout's. Either way, an MT5 payout still waiting for its ₹
(3 days after to 10 before, the same $ where it's what left) gets the rupees instead of a second payout. An MT5 report's balance operation that's money already recorded is matched, not added: a payout you
typed (±3 days, its $ within a dollar, or typed without one: the report's fills it in, linked by `mt5`), or a cycle's
settlement. Days are the firm's: MT5 servers run on UTC+2, +3 during
US daylight saving, so the daily limit resets at 2:30 / 3:30 AM IST; BrightFunded's day rolls over at midnight CET
(UTC+1, +2 in EU summer: 4:30 / 3:30 AM IST), its own clock setting. FundingPips' daily limit is a % of the day's
starting balance; FundedNext's and BrightFunded's a % of the account size, from the day's start. BrightFunded's rules
are its April 2026 ones (5 trading days a phase, 80% split, first payout 30 days after the first funded trade, then
every 14; 1-Step's max loss trails the best balance until 6% up); an older account sets its own numbers. Everything is
from closed trades (the firms also count open ones). BrightFunded's dashboard history pastes in too (volume in units →
lots, the times this phone's, India, unless switched to the firm's clock; the commission is what the profit has
beyond the price move; each trade's number finds it again in the MT5 report). An account set up by hand before its
trades came in starts with its first imported trade, so the cockpit counts them.

**Views and the sidebar (Prop).** Chips: All prop, then your active accounts, next to the others from their firm.
Passed phases, failed challenges and old history get a chip only while you're looking at them (from the Challenges
card). A new account takes its firm and program from its name ("FundedNext 200K") until you pick them. The sidebar
card leads with real money: **prop money, all time**, payouts less challenge fees, always in ₹ (also in R mode; a
challenge's P&L isn't money until it's paid out, so the sidebar doesn't show it), with how much of the fees has been
earned back and, apart, the share still pending in funded accounts (your split of unpaid profit, less any cushion the
firm keeps, at the rate your past payouts came in, else about ₹95 a dollar; it counts once paid). Then one row per **active** account (passed and failed ones stay in Trades and the Challenges card): a
challenge shows % to target with a bar and the room to its max-loss line; a funded account its pending share and when
the next payout opens. A row opens that account; one account open shows its own money and row. Adherence (closed trades
with no behaviour flag) and the clean streak count what the chip shows, never the other world; the header's Today and
Last results follow the chip too. The Challenges card folds failed runs away (their fees still count in its numbers).
Prop's Accounts & capital shows prop money (payouts less fees); your personal capital lives only in the Personal world.

**MT5 import.** MT5 desktop → History → Report → Open XML or HTML. `mt5.js` reads both (the .xlsx with the browser's
own DecompressionStream; MT5 writes its XML as UTF-16), takes the stop and target each order was placed with, and
builds trades flat to flat per instrument and direction: orders sent together are one entry, adds while open are
scale-ins, partial closes are exit legs. Re-importing updates in place (keyed by position ids), keeps your review
work (a report that joins trades into one keeps each one's: `fillReview`), matches trades you added by hand, never brings back a deleted trade (nor a paste of it: `mt5.js` gone keys), and
records withdrawals as payouts waiting for the ₹ amount. An account set up before its trades came in starts with the
report's deposit, or with the first trade pasted; pasting a long history page by page, newest first, moves it back
again for each older page while the start is the day its earliest trade opened (`prop.js startToInclude`). A start on
any other day was set on purpose and stays.

**Pasting from the firm's dashboard** (`paste.js`), the phone route: copy the trade history table on the firm's website
and paste it under Prop → Import. Rows are grouped into trades exactly as the report's are; the profit column (after
commission) gives the gross and, for partial closes, the true average exit. The table lacks the stop you placed (it
shows where the stop ended), position numbers and payouts, so the next MT5 report upgrades pasted trades in place,
keeping your review work; pasting trades the report already brought in adds nothing.

FundedNext's dashboard is read too, and the account switches to the FundedNext one when there's just one. Its trade
history table is grouped by day with no times or stops, so those trades go on their day only (no firm-clock stamps,
never counted as quick trades). A row is known by what was traded, its prices and the day it closed, so the same trade
on two days is two trades. Rows pasted before the day was part of it are still recognised (numbered per day), and one
deleted under its old key keeps out one row like it per paste; trade details name the close day, and a row from the
table on the day it opened is found too. A trade's details (the eye icon, one or several pasted together) give the open and close
time to the second and the trade ID: the times are read on the firm's clock, with a switch for India time, and the
details fill in the same trade pasted from the table. Copied on a phone, the details come out either as each section's labels
and then their values (selected on the page) or row by row, each label before its own value (copied from a screenshot);
either way with the profit at the top without a label, amounts with "USD" after them, the open date with dots and
the close date with dashes. They're read into the same trades as the computer's, on their own clock setting. Each value
has to be the kind its label takes, or that trade is left out and the import says so, rather than reading it wrong. That
page's Net PnL adds the commission back instead of taking it off, so the net comes from the profit, the commission and the
swap (the import says so when the page disagrees). Both layouts can be pasted together; a trade ID counts once. When the MT5 report comes, it finds pasted trades by the trade ID
(whatever the clock), and day-only rows by an entry at their price while the trade was open, folding adds pasted as
separate rows into the one trade.

## Cloud sync

- **Turning it on:** Settings → Cloud sync → passcode (the `APP_PASSCODE` set in Vercel). A device that already has data
  is offered **Combine both** (recommended), *Use cloud only* or *Use this device only*, and told whose journal the
  passcode opens. Nothing about whose journal it is (nor a member's Prop-only app) is recorded until the choice is made.
- **Whose journal:** each device remembers whose journal it holds (`nsf_data_whose`: `owner` or `member:<id>`, from
  the cloud's replies; on a device that never synced, Personal trades, Kite fills or your own capital say it's the
  owner's). A passcode that opens someone else's (connecting your phone with your brother's) is never
  combined with or uploaded over: the only choice is to switch the device to theirs, after yours downloads as a file.
  Every upload carries `expect` and the server answers 412 without writing when the passcode opens a different journal;
  a download from one isn't applied, and a new passcode for the same journal must open the same journal. (In this app
  only your journal exists; in NSF² Learn these keep the admin's and each student's apart.)
- **Versions:** the cloud copy carries a version id. An upload names the version it was based on; if the cloud moved on,
  the server answers 409 with its copy and the app **merges** (`src/lib/merge.js`): a three-way merge against the
  copy both sides last agreed on (kept in IndexedDB). A change on one side wins; the same field changed on both → this
  device wins; deleted on one side and untouched on the other → deleted; deleted vs edited → the edit is kept (for a
  Kite position the delete wins, since its fills stay ignored; for a prop trade deleted on one device while another
  imported it again, the delete wins unless its review changed, and then it stays kept on every later sync). Combine
  both, having no shared history, keeps everything: every trade from both sides, and in settings what only one side
  has (an account, a ledger entry, a day of the MTF or pledged-margin log, a week's bias); where both have the same
  setting or record, the cloud's wins, whole (an MTF day is a snapshot, an account's fields go together). Values the app computes (behaviour flags, a Kite
  position's prices and P&L) don't count as edits. Kite positions are rebuilt from the combined fills. Writes are
  conditional (`ifMatch`), so two racing uploads can't silently overwrite each other. A reply that can't be read is
  an error — never mistaken for an empty cloud. A cloud check that answers after an upload (or another check) moved
  the device's sync point is dropped, so a late, older answer can't set it back.
- **Timing:** uploads go 10 s after you stop editing (or straight away when you leave the app); pulls happen on open
  and then at most every 5 minutes, coming back to the app or back online alike (a flaky connection can't use up the
  day's checks; edits made offline go up as soon as it's back); an unchanged cloud answers "unchanged" (etag) without sending data.
- **Size:** uploads and large replies are gzip (≈10× smaller), so many years of fills stay far inside Vercel's 4.5 MB
  request/response limits. The live copy is stored as plain JSON so an older deployment (a rollback, or a preview that
  shares the store) can still read it; daily backups are gzip.
- **Backups:** the first upload of each India day archives the previous day's final state to
  `nsf/backups/YYYY-MM-DD.json`. Settings → Cloud sync → *Daily cloud backups* lists and restores them (two steps; your
  current data downloads first). Export a file backup any time from Settings. Restoring either kind replaces the cloud
  copy too (a forced upload), even on a device that's behind it: trades another device added since aren't merged back
  in. If that upload fails (offline) it waits on the device, across a reload, until it goes through; choosing the
  cloud's copy or turning sync off drops it, and so does a refusal that won't change (another person's journal, too
  big).

### Staying inside Vercel's free plan

Vercel Blob on Hobby allows **2,000 writes** (`put`/`copy`/`list`) and **10,000 reads** a month, 1 GB storage and
10 GB transfer — and **locks the store for 30 days** if any limit is exceeded (Kite sync stops too: its session lives
there). The app is built around that:

| Guard | Where |
| --- | --- |
| Upload only when the synced data really changed; 10 s debounce | `src/app/useCloudSync.js` push, `src/lib/cloud.js` |
| Server counts its own writes per India day over a rolling 30 days, inside the state (no extra writes), and roughly counts reads too. ≥ 1,200 writes or ≥ 6,000 reads → devices space out uploads (2 min) and automatic checks (15 min); ≥ 1,800 writes → uploads pause (data stays safe on each device) | `api/_lib/sync.js` |
| One backup write per day, backup list kept in the state (no `list` calls) | `api/_lib/sync.js` |
| Pull at most every 5 min on return to the app, ≤ 40 automatic pulls and 40 automatic Kite syncs per device per day | `src/lib/cloud.js` |
| Kite session cached in the warm function, so most Kite syncs read nothing from Blob | `api/_lib/kite-handlers.js` |

Settings shows the 30-day counts. **Browsing the Blob store in the Vercel dashboard also counts as operations** —
avoid doing it often.

## Kite (Zerodha) daily sync

1. Create a Kite Connect app (Personal) at developers.kite.trade with redirect URL
   `https://<your-domain>/api/kite/callback`.
2. In Vercel → Project → Settings → Environment Variables set `KITE_API_KEY` and `KITE_API_SECRET`
   (optional: `KITE_USER_ID`, your Zerodha client id, to pin the account explicitly).
3. In the app: turn on cloud sync, then Import → *Sync Kite now* and log in. One login a day (tokens expire at 6 AM IST)
   keeps every device syncing on its own.

Logins start inside the app: `/api/kite/start` (needs the passcode) returns Zerodha's login URL carrying a signed,
10-minute `state`, which the callback checks. Only the linked Zerodha account (`KITE_USER_ID`, or the first one that
logged in) can replace the session. NSF² only calls Kite's read endpoints (`/trades`, `/portfolio/positions`) and its
charges calculator (`POST /charges/orders`, which prices orders and places nothing). If Zerodha won't price them, the
app keeps its own estimate.

Kite's `/trades` only has the day's fills, so a position opened on a day that never synced has no opening fill here, and
selling it would read as opening a short. Each sync also records what Kite says you carried into the day
(`overnight_quantity`, priced at its traded value: buy value less today's buys, over the quantity carried) as a
`kite_carry` record. Where the fills before that day don't account for it, the gap becomes the trade's entry, dated the
day it was seen carried and marked "held before" (`carriedIn`). A tradebook CSV with the real opening fill replaces it
on the next rebuild. A missing exit is never guessed: Kite's snapshot only flags it ("Closed in Kite"), and the
Open positions row takes the exit (Close) or deletes the copy ("Already logged it by hand? Delete this copy").

Exits added by hand (an expiry settlement, a close outside the synced days, or the exit of the trade you logged
yourself) are stand-ins (`via: "settlement" | "logged"`). A settlement can be at 0 (an option that expired worthless:
the whole premium is the result); settling at expiry isn't an order, so it carries no brokerage (`atExpiry`), while an
exit you add for a position closed outside the synced days was one and keeps its ₹20. Real fills win: once an upload brings the fill that closes the
position, the stand-in steps aside (or keeps only the part still open), so a position is never closed twice and the
second exit never opens a phantom one. A stand-in only closes a position that was open by its time.

**Logged by hand and in Kite** (`lib/twins.js`). A Kite trade you also logged yourself would be in the journal twice.
The same trade: Kite account, same contract (or its instrument, when you logged only that), same side, same size in
units (lots × lot size), the same entry day (on or before it for a position carried in) and, for a closed one, the same
exit day; just the one match each way. Kite's record wins and your review (stop, target, grade, notes, plan…) moves onto
it; a position Kite no longer has also takes your logged exit. Sure pairs fold by themselves (a closed one; or a position
without an exit when your entry is Kite's), with a notice and "Keep both" (which marks yours `notTwin`). Otherwise the
Open positions row shows both and asks: Merge, or keep only yours.

## Security

- `APP_PASSCODE` protects every API call. A long passphrase is safest; the app doesn't nag about it (your call).
  Wrong guesses wait 600 ms each; an address gets 20 wrong guesses a minute, and 200 a minute across all
  addresses close the door for everyone for that minute. To change it: set the new value in Vercel, redeploy, then on
  each device Settings → Cloud sync shows "Passcode rejected" with a field for the new one (no reconnecting needed).
- Uploads are capped twice: 4 MB as sent, and once unpacked 60 MB for yours, 16 MB for each journal in NSF² Learn (413), so a small
  gzip can't become a huge stored copy.
- The Zerodha callback checks the login's signed `state` before anything else: a forged or stale one gets "Tap Log in
  again" with no storage read and no call to Zerodha. Callbacks without a state (older links) are allowed only for the
  linked account, which is read from storage at most every 15 minutes, and at most 10 a minute reach Zerodha.
- Content Security Policy (`security.config.js`, sent by `vercel.json` and baked into the built page): only this site's
  scripts, styles, fonts and API; no inline scripts; no framing. Plus nosniff, `Referrer-Policy: no-referrer`,
  a restrictive `Permissions-Policy` and COOP. Fonts are bundled, so the app makes no third-party requests.
- The passcode is stored on each device you connect (localStorage) so sync works in the background; the CSP is what
  keeps injected code from reading it.
- **Never commit** a real tradebook, the passcode, API keys or personal P&L — that includes commit messages and PR text.
  Tests use synthetic fixtures and the dummy passcode `test-passcode-not-real`.

### Members moved to NSF² Learn (#84, phase 2)

This app used to take members (people journaling their own prop trading here, with a Members tab to look at theirs).
They now journal in NSF² Learn, below, and this app is yours alone:

- **The server** answers `?members` and `?member=` with 410 and never reads `nsf/members.json`, so a former member's
  passcode opens nothing (401) and the whole free allowance (1,800 writes in 30 days) is yours again. Any old
  `nsf/members.json` and `nsf/members/` in your Blob store are unused and harmless; deleting them is optional.
- **The app** has Personal · Prop only. An old `/?view=` link opens your own journal.
- **A former member's device** (its saved cloud role is `member`) stays Prop only, keeps its trades, turns its sync off
  so it stops sending a passcode that opens nothing, and says to use NSF² Learn, with **Export backup** to bring the
  trades along (restore it in NSF² Learn's Settings → Your data).

### NSF² Learn (the students' app, issue #84)

The same code built as a second app for the students: `VITE_EDITION=student` when building (`src/lib/edition.js`) and
`NSF_EDITION=student` on its server. It lives on **its own Vercel account (the student admin's)**, so the students never share
this app's free cloud allowance. The members of this app moved there in #84 phase 2.

- **What's different:** Prop only for everyone on it, the admin too: no World switch, no Personal, no Kite (its
  endpoints answer 404), no investments. Named NSF² Learn (page, home-screen icon, sidebar). Nobody opens another
  student's journal: Settings → Cloud sync lists **Students** without View, and the server refuses `?member=` there.
- **Students:** the admin passcode (`APP_PASSCODE` on that project) adds them in Settings → Cloud sync (a name and a
  passcode of 12+ characters; *Suggest one* makes one; passcodes kept only as salted scrypt hashes): up to 10 besides the admin. The free allowance is split evenly between everyone on it (`evenShare`: five people get
  360 writes each per 30 days), and uploads go 2 minutes after the last edit (still at once when you leave the app).
- **Each student's folder** is their own random name (`nsf/members/<name>-<random>/`), made when they're added: a
  student added later under a removed student's name starts empty. The admin can still give anyone a new passcode,
  so the admin is someone the students trust.
- **Same edition on both ends:** the app sends `x-nsf-edition`, and a server that isn't the same edition answers 422
  and syncs nothing (NSF² Learn's app on a project without `NSF_EDITION=student`, or this app on NSF² Learn's server).
- **Deploys:** CI's `deploy-learn` job builds the student edition and deploys it after the tests pass on `main`
  (also by hand: Actions → CI → Run workflow). The student admin needs no access to this repo. It does nothing until these
  repository secrets exist:

| Secret | What |
| --- | --- |
| `LEARN_VERCEL_TOKEN` | A token from the student admin's Vercel account (Account Settings → Tokens) |
| `LEARN_VERCEL_ORG_ID` | His account's ID (Settings → General → Team ID / Vercel ID) |
| `LEARN_ADMIN_PASSCODE` | The admin passcode for NSF² Learn (12+ characters; the student admin's) |
| `COHORT_KEY` | The strategy pool's shared key (phase 7): a long random value, the same as `COHORT_KEY` in your own Vercel project |

  Optional repository *variable* `OWNER_VERCEL_ORG_ID` (Atul's own account ID): the job then refuses to deploy the
  students onto Atul's account by mistake, where they'd use up his free allowance.

  **Setting it up once:** the student admin makes a free Vercel account and a token; Atul adds the three secrets; run CI by hand
  (it creates the `nsf-learn` project and deploys); the student admin opens the project → Storage → Create → Blob (private) →
  connect it; run CI by hand once more so the deployment sees the store. Then the admin connects in Settings → Cloud
  sync and adds the students. Nobody should browse the Blob store in the dashboard (it counts against the allowance).

### Environment variables (Vercel)

| Name | Required | Purpose |
| --- | --- | --- |
| `APP_PASSCODE` | for cloud sync | Passphrase every device uses |
| `BLOB_READ_WRITE_TOKEN` | for cloud sync | Added automatically when the Blob store is connected to the project |
| `KITE_API_KEY`, `KITE_API_SECRET` | for Kite sync | From your Kite Connect app |
| `KITE_USER_ID` | optional | Pins the Zerodha account; otherwise the first login is pinned |
| `COHORT_KEY` | for the strategy pool | The key your server and NSF² Learn's share (the same value as the `COHORT_KEY` repository secret) |
| `LEARN_URL`, `OWNER_URL` | optional | Where NSF² Learn and your app live, if not `nsf-learn.vercel.app` and `apex-terminal-chi.vercel.app` |

## Operations

- **Deploy:** merge to `main`; Vercel builds and deploys. CI (lint, build, unit and browser suites) runs on every PR.
- **Roll back:** Vercel → Deployments → Instant Rollback. The live cloud copy stays plain JSON that older versions read,
  and each device mirrors its trade data in localStorage (where versions before IndexedDB look) while it fits — about
  1.5M characters, roughly two years at a normal pace — so an older version still finds it. Every save carries a
  sequence number in both places; when you roll forward, a copy changed by the older version is combined with
  IndexedDB's (records from both kept), never swapped in wholesale, and an empty copy never wins. Past the mirror size a
  pre-IndexedDB version would start from an empty journal (and could upload it), so export a backup and turn off cloud
  sync on your devices before rolling back that far.
- **Offline / service worker:** pages load network-first (new deploys show at once) and fall back to the cached app
  after 4 s or when offline. If a service worker ever needed removing, deploy a `sw.js` that calls
  `self.registration.unregister()`.
- **Recovering data:** Settings → Restore backup (file) or Daily cloud backups; on a crash the recovery screen offers
  a backup download straight from the device's storage. If a device can't read its saved data at all, it says so and
  neither saves nor syncs until a reload works, so it can't overwrite the real data with an empty journal.
- **Speed:** the journal shows 60 trades at a time; rows away from the screen skip style, layout and paint until you
  scroll near them (`content-visibility`, not on the open row or one holding focus), and the work over the whole
  history (filters, counts, risk and R per trade, review gaps) is remembered until a trade or setting changes, so
  opening a row or coming back from the dashboard doesn't redo it.
- **Debugging:** `window.__nsf.data()` (live data), `await window.__nsf.flush()` (save now), `await window.__nsf.sync()`
  (upload now). `localStorage.nsf_sync_timing = '{"push":500}'` shortens sync timings (milliseconds) for testing.

## Development

```bash
npm install
npm run dev            # http://localhost:5173 (no API: cloud and Kite calls fail gracefully)
npm test               # lint + build + unit + browser suites (needs Python 3 + Playwright, see tests/README.md)
```

Node 22, React 19, Vite 8, Recharts 3, `@vercel/blob` 2.

## Known limits and next decisions

- Exact charges come only for days Kite synced; older CSV imports keep the rate-card estimate (Kite's calculator prices
  at today's rates, so it isn't used for history).
- A plan's "locked" time is your device's clock; proving it to other people needs a tamper-evident log (not built yet).
- Daily backups are never pruned; gzip keeps that far below 1 GB for many years.
