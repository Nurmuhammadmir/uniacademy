import mongoose from "mongoose"
import User from "../models/User.js"
import Group from "../models/Group.js"
import Account from "../models/Account.js"
import LedgerEntry from "../models/LedgerEntry.js"
import { getOrCreateAccount, postEntry, computePeriodCost, dateOnlyUTC, startOfNextMonthUTC, formatAmount } from "./ledger.service.js"
import { countScheduledDaysInRange } from "./scheduleDays.service.js"

// the kinds computeCoveredDebtPeriodsBatch (the ONLY teacher-revenue/salary-facing consumer of this
// fold logic) is allowed to ever see - deliberately excludes 'opening_balance' (see LedgerEntry.js's
// own comment on that kind) so a director's manual balance correction (directorController.js's
// adjustStudentBalance) can never be mistaken for real cash a teacher earned a revenue share on.
export const ALLOCATION_KINDS = ['debt', 'payment', 'refund', 'expense', 'discount', 'debt_reversal']
// same fold+FIFO math, but for DISPLAY-ONLY reads (computeAccountAllocation, hence
// computeCourseOwed/computeCourseCovered/computeCourseStatement, and computeReconciliation's own
// query) - these exist purely to answer "what does this student actually currently owe", so an
// opening_balance correction MUST count as cash there (otherwise a director who just told the system
// "this student owes 0" would still see them owing the old amount on the very next report they open)
// even though it must stay invisible to the salary-facing set above. Confirmed real bug, found live:
// before this split existed, computeReconciliation/computeCourseOwed stayed frozen at their
// pre-correction figures forever, silently disagreeing with the account's own real, corrected balance.
export const DISPLAY_KINDS = [...ALLOCATION_KINDS, 'opening_balance']

// the actual fold+FIFO math, given an already-fetched list of one account's entries (any kind in
// ALLOCATION_KINDS) - factored out so computeAccountAllocation (one account) and
// computeCoveredDebtPeriodsBatch (many accounts, one bulk query) share this ONE implementation
// instead of two copies that already drifted apart once (computeCoveredDebtPeriodsBatch's own
// predecessor never learned about debt_reversal at all, so a group's revenue calc kept crediting a
// teacher for days a student was refunded for after leaving - a real bug, caught by the reversal
// feature's own verification test, not by inspection). Exported so studentLedger.service.js's
// computeReconciliation can share it too, instead of the THIRD separate inline copy it used to carry
// (confirmed real bug, found live: that copy's own query never included 'debt_reversal' at all, so
// the "Акт сверки" report overstated what a removed/frozen student owed by exactly however much had
// been returned to them).
export const foldReversalsAndAllocate = (entries) => {
    // a debt_reversal (posted when a student is removed from a group mid-period - see
    // removeStudentFromGroup) directly shrinks the exact debt entry it corrects (sourceId points at
    // it), folded in right here before either pass below runs - so the rest of this function, and
    // every caller of it, never needs to know reversals exist at all. This is deliberately NOT
    // treated as "cash available" the way a payment/discount is: it's not money that arrived, it's
    // the underlying charge itself turning out smaller than first billed, so it correctly shrinks
    // both what the student owes AND the teacher's revenue share for that period, instead of
    // (wrongly) freeing up cash that could cover some OTHER course's debt.
    const reversedAmountByDebtId = new Map()
    for (const e of entries) {
        if (e.kind === 'debt_reversal' && e.sourceType === 'ledgerEntry' && e.sourceId) {
            const key = String(e.sourceId)
            reversedAmountByDebtId.set(key, (reversedAmountByDebtId.get(key) || 0) + e.amount)
        }
    }
    // originalAmount/reversedAmount are carried alongside the (possibly folded) amount so a display
    // layer can still show the debt row's real, as-posted amount (matching its own immutable
    // description) instead of a silently-shrunk number that would no longer match what its own
    // description says it is - see studentLedger.service.js's computeCourseStatement.
    // a plain object, not a clone of the Mongoose document - every caller only ever reads plain
    // fields off these (.amount, .languageId, ._id, ...), and trying to keep it a real Document (e.g.
    // via Object.create(Object.getPrototypeOf(e))) crashes the moment anything touches a
    // schema-mapped property, since that half-built clone has none of Document's own internal
    // (un-enumerable) bookkeeping state a real one gets from its constructor.
    const relevantEntries = entries
        .filter(e => e.kind !== 'debt_reversal')
        .map(e => {
            if (e.kind !== 'debt') return e
            const reversed = reversedAmountByDebtId.get(String(e._id)) || 0
            if (!reversed) return e
            const plain = typeof e.toObject === 'function' ? e.toObject() : e
            return { ...plain, amount: e.amount - reversed, originalAmount: e.amount, reversedAmount: reversed }
        })

    // pass 1: total cash the wallet has ever actually received, regardless of which course (if any)
    // it was nominally recorded against - a discount/expense settles a debt exactly like a real
    // payment as far as teacher revenue is concerned, a refund gives cash back out. 'opening_balance'
    // (a director's manual balance correction) counts here too - it can only ever reach this function
    // via computeAccountAllocation's own DISPLAY_KINDS query, never via computeCoveredDebtPeriodsBatch's
    // ALLOCATION_KINDS-only query, so treating it as cash here is safe for teacher revenue by
    // construction: this branch never runs on the entry list salary calculation actually reads.
    // a 'payment' entry carrying priorityLanguageId (admin picked a course in the pay modal because
    // the student has 2+ groups) is kept OUT of this shared pool and into its own per-language pool
    // instead - confirmed real complaint: the student meant this payment for course A, but an older,
    // unrelated course B's debt was sitting first in the oldest-debt-first queue below and grabbed it
    // out of the shared pool, crediting B's teacher instead of A's.
    let cashAvailable = 0
    const priorityCashByLanguage = new Map()
    for (const e of relevantEntries) {
        // a downward payment correction is a 'payment' leg that INCREASES what the student owes
        const cash = e.direction === 'increase' ? -e.amount : e.amount
        if (e.kind === 'payment' && e.priorityLanguageId) {
            const key = String(e.priorityLanguageId)
            priorityCashByLanguage.set(key, (priorityCashByLanguage.get(key) || 0) + cash)
        } else if (e.kind === 'payment' || e.kind === 'expense' || e.kind === 'discount' || e.kind === 'opening_balance') {
            cashAvailable += cash
        } else if (e.kind === 'refund') {
            cashAvailable -= e.amount
        }
    }

    // pass 2a: spend oldest debt first as before, but a debt first draws down its OWN course's
    // priority pool (if any earmarked cash exists for it) before touching the shared pool - so a
    // directed payment can't be captured by an older, unrelated course's debt.
    const allocations = []
    for (const e of relevantEntries) {
        if (e.kind !== 'debt') continue
        const languageKey = String(e.languageId)
        const priorityPool = priorityCashByLanguage.get(languageKey) || 0
        const fromPriority = Math.min(e.amount, Math.max(0, priorityPool))
        priorityCashByLanguage.set(languageKey, priorityPool - fromPriority)
        allocations.push({ entry: e, covered: fromPriority })
    }
    // directed cash left over once its own course has no more unpaid debt joins the shared pool -
    // a directed payment that overshoots its course's debt isn't money stuck forever, it's exactly
    // the same surplus-flows-to-the-next-debt behavior the shared pool already has.
    for (const leftover of priorityCashByLanguage.values()) {
        if (leftover > 0) cashAvailable += leftover
    }
    // pass 2b: top up whatever each debt still lacks from the shared pool, oldest debt first - same
    // fairness order as before, just applied to what's left after priority cash already landed.
    for (const a of allocations) {
        const stillOwed = a.entry.amount - a.covered
        const fromGeneral = Math.min(stillOwed, Math.max(0, cashAvailable))
        cashAvailable -= fromGeneral
        a.covered += fromGeneral
    }
    return allocations
}

// a payment is a deposit into the student's ONE shared wallet, never earmarked for a specific
// course (confirmed spec: no per-course payment - paying just adds to the account's overall
// balance). So "how much of course X's debt is still unpaid" can't be answered by looking at course
// X's own entries in isolation anymore - it has to walk the WHOLE account's chronological history
// (every course interleaved) applying its cash oldest-debt-first, then ask how much of THAT
// allocation landed on course X's own debts. This is the one place that walk happens for a single
// account; every per-course figure (owed, covered-for-teacher-revenue) is a filter over this SAME
// result, so they can never silently disagree with each other or with the account's own stored
// balance. computeCoveredDebtPeriodsBatch below runs the identical foldReversalsAndAllocate logic
// for many accounts at once instead of calling this in a loop.
export const computeAccountAllocation = async (accountId) => {
    const entries = await LedgerEntry.find({
        accountId: new mongoose.Types.ObjectId(accountId), kind: { $in: DISPLAY_KINDS },
    }).sort({ date: 1, _id: 1 })
    return foldReversalsAndAllocate(entries)
}

// how much is still owed for ONE specific course (languageId) - a simple filter over the account's
// one shared-wallet allocation above, not a second/independent computation.
export const computeCourseOwed = async (accountId, languageId) => {
    const allocations = await computeAccountAllocation(accountId)
    let debt = 0, covered = 0
    for (const a of allocations) {
        if (String(a.entry.languageId) !== String(languageId)) continue
        debt += a.entry.amount
        covered += a.covered
    }
    return debt - covered
}

// how much of ONE specific course's debt has actually been settled (by any money in the wallet,
// regardless of which course it was originally paid toward) - the direct counterpart to
// computeCourseOwed, used wherever a "total paid toward this course" figure is shown.
export const computeCourseCovered = async (accountId, languageId) => {
    const allocations = await computeAccountAllocation(accountId)
    return allocations.filter(a => String(a.entry.languageId) === String(languageId)).reduce((sum, a) => sum + a.covered, 0)
}

// which course(s) one specific payment's own money actually ended up settling - there is no stored
// field to read this off of anymore (Payment.languageId/groupId/teacherId are a dead legacy
// attribution snapshot, never set since the shared-wallet rework - see Payment.js's own comment),
// since a payment's cash is pooled and spent oldest-debt-first across every course interleaved.
// Computed by diffing the account's FIFO allocation with and without this one payment's entry in
// the pool: whatever extra `covered` a debt gains BECAUSE this payment's cash is there is exactly
// what this payment paid toward it. Pure/sync so a caller already holding one account's full entry
// list (e.g. a finance-list page batching many payments for the same few students) can reuse it
// without a second DB round-trip per payment.
export const computeCoverageFromEntries = (entries, paymentEntryId) => {
    const withPayment = foldReversalsAndAllocate(entries)
    const withoutPayment = foldReversalsAndAllocate(entries.filter(e => String(e._id) !== String(paymentEntryId)))
    const coveredBefore = new Map(withoutPayment.map(a => [String(a.entry._id), a.covered]))
    const coverage = []
    for (const a of withPayment) {
        if (a.entry.kind !== 'debt') continue
        const delta = a.covered - (coveredBefore.get(String(a.entry._id)) || 0)
        if (delta > 0) {
            coverage.push({
                languageId: a.entry.languageId, levelId: a.entry.levelId, groupId: a.entry.groupId,
                teacherId: a.entry.teacherId, amount: delta, periodStart: a.entry.periodStart, periodEnd: a.entry.periodEnd,
            })
        }
    }
    return coverage.sort((x, y) => y.amount - x.amount)
}

// DB-fetching convenience wrapper for a single payment detail page (list pages batch-fetch entries
// themselves and call computeCoverageFromEntries directly - see financeOverview.service.js)
export const computePaymentCoverage = async (accountId, paymentEntryId) => {
    const entries = await LedgerEntry.find({
        accountId: new mongoose.Types.ObjectId(accountId), kind: { $in: DISPLAY_KINDS },
    }).sort({ date: 1, _id: 1 })
    return computeCoverageFromEntries(entries, paymentEntryId)
}

// recognizes exactly ONE billing chunk for a student's course, if one is actually due - safe to call
// unconditionally (the enrollment flow calls it once immediately; the daily job calls it for every
// enrolled course every day) since it no-ops until the real-world date/state says a chunk is due:
//   - nothing to do if the course has no group yet, or the group's billing window hasn't reached
//     this chunk's start day yet, or the STUDENT (whole account) is frozen, or the window is past
//     the group's endDate
// Confirmed cadence: the FIRST chunk (right at enrollment) is day-prorated from the enrollment date
// to the end of that calendar month; every chunk after that is a full month, starting the 1st.
export const recognizeNextPeriod = async (student, course, { createdBy = null, enrolledAt = null } = {}) => {
    if (!course.groupId) return null
    const group = await Group.findById(course.groupId)
    if (!group) return null
    // confirmed real incident: a group with a null/non-numeric price crashed this function entirely
    // (group.price.toLocaleString() on null) - the daily cron's own try/catch now stops that from
    // taking down every OTHER student's billing too, but this ONE course would otherwise silently
    // fail to bill forever, every single day, with nothing but an invisible console.log to show for
    // it. Bailing out cleanly here instead means it just never posts (same as any other "not due
    // yet" no-op) - loud enough to notice via a stuck balance, not a crash loop nobody sees.
    if (typeof group.price !== 'number' || !Number.isFinite(group.price) || group.price < 0) return null

    const today = dateOnlyUTC(new Date())
    // enrolledAt only ever affects the very FIRST period (recognizedThrough not set yet) - once a
    // course has a real billing history, every later period is always "the 1st of whatever month is
    // next", never backdated, so this can't retroactively touch anything already recognized.
    // Confirmed spec: billing runs on plain calendar days from the enrollment/end date - it does NOT
    // look at which of those days actually have a lesson on the group's schedule.
    const firstWindowStart = enrolledAt ? dateOnlyUTC(enrolledAt) : today
    const windowStart = course.recognizedThrough ? startOfNextMonthUTC(course.recognizedThrough) : firstWindowStart
    if (windowStart > today) return null // not due yet
    if (windowStart > group.endDate) return null // course's billing window is over
    // deliberately does NOT also stop once group.levelCompletedAt is set (tried this 2026-11-19,
    // reverted same day - see git history): levelCompletedAt means the level's LESSON CONTENT is
    // exhausted, not that the group stopped meeting. Confirmed live on real data: two groups
    // (Egamberganova Nurziya's "Nurziyo" streams) kept getting real QR attendance scans into
    // mid-November, two weeks after levelCompletedAt, because nobody had migrated the roster to a
    // next-level group yet - the class just kept being taught under the same old group in the
    // meantime. Billing stopping there would mean the school teaches for free until an admin
    // notices and creates the next-level group, which can take a while since nothing in the UI
    // flags a group as level-complete at all. Confirmed spec: group.endDate (an admin-typed
    // contract date, checked above) is the only thing that should ever stop this - as long as a
    // group keeps a live roster and hasn't hit its own endDate, it keeps billing regardless of
    // curriculum/level progress.
    if (student.frozen) return null // freeze pauses billing only, whole-account - nothing posts, recognizedThrough does NOT advance, so the paused period is picked back up whenever unfrozen

    // course price is never discounted here (confirmed spec) - a discount is a separate, immediate
    // transaction (see discountApplication.service.js: a real "Chegirma" branch expense crediting the
    // student's balance), not a reduction baked into this month's charge
    //
    // computePeriodCost itself now handles BOTH partial-chunk cases (joining mid-month, and the
    // group's own endDate cutting this month short) with the same lesson-count proration, and
    // already clips windowEnd to group.endDate internally - no separate tail-end branch needed here.
    const { rawCost: cost, isFullMonth, windowEnd } = computePeriodCost(group, windowStart)

    const dayLabel = isFullMonth
        ? `${windowStart.toISOString().slice(0, 10)} – ${windowEnd.toISOString().slice(0, 10)}`
        : `${windowStart.toISOString().slice(0, 10)} – ${windowEnd.toISOString().slice(0, 10)} (partial month)`
    const description = `${dayLabel} · ${formatAmount(group.price)}/mo = ${formatAmount(cost)}`

    // a deliberately backdated first period is dated to when it actually started (windowStart), not
    // "today" (when the admin happens to be entering it), so it sorts correctly against anything
    // else backdated around the same real-world date - every other case (a normal, non-backdated
    // enrollment, or any later recurring monthly period) keeps dating by `today` exactly as before,
    // completely untouched, including the already-discussed/confirmed 3am cron timing behavior.
    const isBackdatedFirstPeriod = !course.recognizedThrough && enrolledAt
    let entry = null
    if (cost > 0) {
        const studentAccount = await getOrCreateAccount('student', student._id)
        entry = await postEntry({
            accountId: studentAccount._id,
            direction: 'increase',
            amount: cost,
            kind: 'debt',
            meta: {
                studentId: student._id, groupId: group._id, languageId: course.languageId, levelId: course.levelId,
                teacherId: group.teacherId, periodStart: windowStart, periodEnd: windowEnd,
            },
            description,
            createdBy,
            date: isBackdatedFirstPeriod ? windowStart : today,
        })
    }

    course.recognizedThrough = windowEnd
    await recomputeEnrollmentStatus(student)
    await student.save()
    return entry
}

// flips EVERY one of a student's group-assigned courses between 'inactive'/'active' together,
// based on the account's own OVERALL pooled balance - confirmed spec: a student is "one wallet",
// not a separate purse per course, so credit built up on one course (an overpayment, a discount)
// covers debt on any other course they're enrolled in, and every course activates the moment the
// account as a whole owes nothing. This is deliberately NOT the same figure computeCourseOwed
// answers (that stays per-course, still correct/necessary for billing/teacher-revenue/discount
// math below, which must never let one teacher's course get credited for money paid toward a
// DIFFERENT teacher's course) - only this display status is judged by the pooled total.
// Courses with no group at all are left untouched - "active" means nothing for one that was never
// actually placed anywhere.
export const recomputeEnrollmentStatus = async (student) => {
    const account = await getOrCreateAccount('student', student._id)
    const status = account.balance > 0 ? 'inactive' : 'active'
    for (const course of student.courses) {
        if (course.groupId) course.enrollmentStatus = status
    }
}

// recognizeNextPeriod only ever posts ONE chunk per call (its own due-date guard already makes that
// safe to call as often as you like - it simply no-ops once nothing is due yet). This loops it until
// there's genuinely nothing left to catch up, instead of relying on the daily cron to trickle a
// backlog in one month at a time. Confirmed real incident: backdating a student's enrollment to
// several months ago used to post just that FIRST month immediately - the rest only arrived one
// month per day as the cron happened to run, so a student backdated 6 months would take 5 more days
// to actually show their real balance. Safe to loop everywhere this is called (enrollment AND the
// daily cron below) since the guard means it can never recognize something not actually due yet.
export const recognizeAllDuePeriods = async (student, course, opts = {}) => {
    const entries = []
    let entry = await recognizeNextPeriod(student, course, opts)
    while (entry) {
        entries.push(entry)
        // enrolledAt only ever matters for the very first call (recognizeNextPeriod's own
        // firstWindowStart branch only fires while recognizedThrough is still unset) - every
        // following iteration already has it set, so it takes the normal recurring path on its own
        entry = await recognizeNextPeriod(student, course, { createdBy: opts.createdBy })
    }
    return entries
}

// called once, immediately, when an admin assigns a student to a group (see adminController's
// addStudentToGroup) - posts every due debt right away (not just the first month) rather than
// waiting for the daily job, per the confirmed "debt recorded at enrollment, not lazily after
// payment" requirement. enrolledAt is optional - confirmed spec: an admin can backdate WHEN a
// student actually joined (they really joined weeks/months ago, only being entered into the system
// now), and every period's debt between then and today is prorated/posted immediately instead of
// trickling in one month per day.
export const recognizeEnrollmentDebt = async (student, course, createdBy, enrolledAt = null) => {
    const entries = await recognizeAllDuePeriods(student, course, { createdBy, enrolledAt })
    return entries[0] || null
}

// called when an admin removes a student from a group (see adminController's removeStudentFromGroup)
// - confirmed spec: the unused portion of whatever billing period is currently in progress for this
// course gets returned to the student's balance, not kept as if the full period had been taught.
// recognizeNextPeriod never posts a future period in advance (its own due-date guard), so at most
// ONE debt entry can ever have periodStart <= today <= periodEnd for a course at any moment - that's
// the one this reverses. Safe to call unconditionally: no-ops if there's no currently-open period, or
// if today is already the period's last day (nothing left to return).
//
// Prorated by ACTUAL SCHEDULED LESSONS from today onward INCLUSIVE (today itself now counts as
// unused too - confirmed spec change 2026-10-02: a student removed/frozen today didn't attend
// today's own lesson either, so it gets returned exactly like every later one in the period, not
// kept as if they'd been taught it), out of the total lessons the whole period was originally priced
// for - the same lesson-based
// proration computePeriodCost uses on the "joining mid-month" side (see its own comment for the full
// reasoning), NOT calendar days. Confirmed real bug, found live: this used to prorate by calendar
// days instead, so two students removed on the same calendar date got refunded the same fraction of
// their period even when one group's schedule had noticeably more lessons left in it than the
// other's - e.g. a group meeting 14 times that month refunded the same % as one meeting only 13
// times, even though a "day" is worth less of the group's actual teaching when there are more lessons
// packed into it. Lesson-based proration is the one consistent rule everywhere now: a cancelled/
// rescheduled lesson doesn't retroactively change anything (the schedule, not attendance, decides).
//
// asOf lets a freeze be backdated (confirmed spec: "freeze as of last Tuesday", not just "freeze
// starting right now") - every date this function would otherwise call "today" (which period(s) count
// as needing reversal, how many lessons are unused, what date the reversal itself is dated) uses asOf
// instead when given. Defaults to the real today, so every other caller (removeStudentFromGroup,
// a same-day freeze) is completely unaffected.
//
// Confirmed real bug, found live: a backdated freeze only ever reversed the ONE period open AT asOf -
// if the daily cron had already posted a further month (or two) by the time the admin actually entered
// the backdated freeze (entirely normal: the cron has no way to know a freeze is coming until it's
// actually in the system), those later, fully-unused periods were left charged in full forever, with
// nothing short of a manual balance correction to fix it. This now walks every not-yet-reversed debt
// whose periodEnd is on or after asOf: the one period asOf actually falls inside gets the existing
// lesson-prorated partial reversal (today still counts as attended), and any period that starts
// entirely AFTER asOf - impossible for a same-day call, only reachable via backdating - gets reversed
// in full (every one of its lessons is unused, since the student was already frozen for all of it).
//
// Retroactive correction, 2026-10-02: a one-off migration (not kept in this codebase) re-priced every
// historical partial-period debt that had been computed by calendar days instead of lessons (the two
// formulas agreed only by coincidence before computePeriodCost switched, so earlier entries could be
// off either direction), and topped up every already-posted partial reversal for the asOf-day-also-
// unused change below, posting one or two new correction entries per affected student/period rather
// than touching any existing (immutable) row. Confirmed with the user: applies platform-wide, both to
// freeze and to plain group removal, since they already shared this one function.
export const reverseUnusedPeriod = async (student, course, group, createdBy = null, reason = 'Removed from group', asOf = null) => {
    const studentAccount = await getOrCreateAccount('student', student._id)
    const asOfDate = asOf ? dateOnlyUTC(asOf) : dateOnlyUTC(new Date())

    const candidateDebts = await LedgerEntry.find({
        accountId: studentAccount._id, languageId: course.languageId, kind: 'debt',
        periodEnd: { $gte: asOfDate },
    }).sort({ periodStart: 1 })

    const entries = []
    for (const currentDebt of candidateDebts) {
        // confirmed real bug, found live: freezing a student then also removing them from the group (or
        // any other double call to this function before a new debt gets recognized for the same period)
        // found this SAME still-open debt entry both times and reversed its unused tail twice, refunding
        // the student for lessons they'd already been refunded for. The original debt entry is immutable
        // so it can't record "already partially reversed" on itself - checking for an existing
        // debt_reversal pointing back at it (sourceId, set below) is the only way to make this idempotent.
        const alreadyReversed = await LedgerEntry.exists({ accountId: studentAccount._id, kind: 'debt_reversal', sourceId: currentDebt._id })
        if (alreadyReversed) continue

        const periodStart = dateOnlyUTC(currentDebt.periodStart)
        const periodEnd = dateOnlyUTC(currentDebt.periodEnd)
        const isFullyAfterFreeze = periodStart > asOfDate

        let totalLessons, unusedLessons, reversalAmount
        if (isFullyAfterFreeze) {
            // the whole period happened after the freeze date - nothing in it was attended
            totalLessons = unusedLessons = countScheduledDaysInRange(group, periodStart, periodEnd)
            reversalAmount = currentDebt.amount // exact, not lesson-ratio-computed - avoids a rounding mismatch on what should be a 100% refund
        } else {
            // asOfDate itself is included as unused now (see comment block above) - was asOfDate+1
            totalLessons = countScheduledDaysInRange(group, periodStart, periodEnd)
            unusedLessons = countScheduledDaysInRange(group, asOfDate, periodEnd)
            reversalAmount = Math.round(currentDebt.amount * unusedLessons / totalLessons)
        }
        if (totalLessons <= 0 || unusedLessons <= 0 || reversalAmount <= 0) continue

        const description = isFullyAfterFreeze
            ? `${reason} ${asOfDate.toISOString().slice(0, 10)} - period starts after the freeze date, full ${formatAmount(currentDebt.amount)} returned`
            : `${reason} ${asOfDate.toISOString().slice(0, 10)} - ${unusedLessons}/${totalLessons} unused lessons of ${formatAmount(currentDebt.amount)} returned = ${formatAmount(reversalAmount)}`

        const entry = await postEntry({
            accountId: studentAccount._id,
            direction: 'decrease',
            amount: reversalAmount,
            kind: 'debt_reversal',
            meta: {
                studentId: student._id, groupId: group._id, languageId: course.languageId, levelId: course.levelId,
                teacherId: group.teacherId, periodStart: currentDebt.periodStart, periodEnd: currentDebt.periodEnd,
                sourceType: 'ledgerEntry', sourceId: currentDebt._id,
            },
            description,
            createdBy,
            date: asOfDate,
        })
        if (entry) entries.push(entry)
    }

    // confirmed real bug (found live, on production data): course.recognizedThrough was left pointing
    // at the END of the now-partially-reversed period, so re-adding this student to a group for the
    // same language later THIS SAME MONTH saw "already recognized through end of month" and silently
    // skipped billing them for the rest of it entirely - a free ride. Clearing it here (the one place
    // both removeStudentFromGroup and setStudentFreeze route through) makes recognizeNextPeriod treat
    // the next call exactly like a fresh mid-month enrollment - it re-prorates from whatever day
    // they're actually re-added/unfrozen on, instead of jumping straight to next month.
    if (entries.length > 0) course.recognizedThrough = null

    return entries[entries.length - 1] || null
}

// cash-basis on purpose (confirmed): a teacher's revenue share is only ever earned on a period
// that's actually been settled, never on debt that's merely been charged but not yet resolved -
// e.g. a student billed 100,000 who's only paid 20,000 credits the teacher's share against the
// 20,000, not the full 100,000, until more of it gets paid. A discount settles a period the same way
// a payment does (confirmed): the school books the discount as a real cost specifically so a
// promotional price never shrinks what the teacher earns - a 100,000 course discounted 50% still
// pays the teacher their full cut of 100,000, half funded by the student's own 50,000 payment, half
// by the school's own 50,000 expense. Confirmed spec: a payment is NEVER earmarked for one specific
// course - it's a deposit into the student's one shared wallet, and whichever debt happens to be
// oldest (regardless of which course) is what it pays down first.
//
// Same computation as computing one account's allocation (see computeAccountAllocation above), for
// MANY students at once - used wherever a whole group/branch's revenue needs summing (salary
// calculation, group revenue reports). Both share the exact same foldReversalsAndAllocate logic, so
// a debt_reversal (a student removed from a group mid-period - see removeStudentFromGroup) shrinks
// the teacher's revenue share here exactly as reliably as it shrinks computeCourseOwed's figure -
// these two used to be separate implementations that could (and once did) silently disagree. One
// account-wide ledger read per student (never pre-filtered to one language - a payment isn't tied to
// one, so filtering the QUERY by language would silently drop the very entries that fund a DIFFERENT
// course's debt), FIFO-allocated across every course they have, THEN filtered down to the one
// language the caller asked about. Batched (2 queries total, regardless of student count) instead of
// ~3 DB round-trips per student.
export const computeCoveredDebtPeriodsBatch = async (studentIds, languageId) => {
    const result = new Map(studentIds.map(id => [String(id), []]))
    if (studentIds.length === 0) return result

    const accounts = await Account.find({ ownerType: 'student', ownerId: { $in: studentIds } }).select('ownerId').lean()
    if (accounts.length === 0) return result // nobody here has ever had a billing event yet

    const studentIdByAccount = new Map(accounts.map(a => [String(a._id), String(a.ownerId)]))
    const rawEntries = await LedgerEntry.find({
        accountId: { $in: accounts.map(a => a._id) }, kind: { $in: ALLOCATION_KINDS },
    }).sort({ date: 1, _id: 1 })
    // a course-less 'debt' (languageId null) can only be a director's manual archive/backfill
    // correction (adjustStudentBalance) - recognizeNextPeriod, the only normal path that ever posts a
    // real course charge, always stamps languageId/groupId/teacherId, so this combination never
    // occurs for a genuine billing event. Confirmed real bug, found live 2026-10: these sat first in
    // the oldest-debt-first queue (same queue every OTHER course's debt competes in) and silently
    // swallowed real same-month cash before any teacher's own course debt got a turn, crediting a
    // teacher far less than the student actually paid that month - while the student's own balance
    // stayed correct, since computeAccountAllocation (DISPLAY_KINDS, what the balance/profile page
    // reads) is untouched by this filter and still sees these rows exactly as before. No course-less
    // debt can ever belong to ANY teacher by construction, so excluding it here only ever frees cash
    // up for a real course's teacher - it never takes revenue away from one.
    const entries = rawEntries.filter(e => !(e.kind === 'debt' && !e.languageId))

    const entriesByStudent = new Map()
    for (const e of entries) {
        const studentId = studentIdByAccount.get(String(e.accountId))
        if (!entriesByStudent.has(studentId)) entriesByStudent.set(studentId, [])
        entriesByStudent.get(studentId).push(e)
    }

    for (const [studentId, studentEntries] of entriesByStudent) {
        const covered = foldReversalsAndAllocate(studentEntries)
            .filter(a => a.covered > 0 && String(a.entry.languageId) === String(languageId))
            .map(a => ({
                studentId, languageId: a.entry.languageId, groupId: a.entry.groupId, teacherId: a.entry.teacherId,
                periodStart: a.entry.periodStart, periodEnd: a.entry.periodEnd, amount: a.covered,
            }))
        result.set(studentId, covered)
    }
    return result
}

// the daily job - walks every student with at least one group-assigned, not-yet-completed course and
// gives each one a chance to recognize its next chunk. Each call is independently safe/idempotent
// (see recognizeNextPeriod's own due-date guard), so running this twice in a day, or missing a day
// and catching up the next, both self-correct with no special-casing needed here.
// Each course is wrapped in its own try/catch (confirmed real incident: one bad course/group used to
// throw and abort the WHOLE run - every OTHER student across every branch silently got skipped for
// the rest of that day, with no trace beyond a console.log line nobody was watching). One student's
// bad data can no longer take the entire platform's billing down for the day - it's logged and
// skipped, everyone else still gets processed normally.
export const runDailyBillingCycle = async () => {
    // confirmed real incident (found live, on production data): { 'courses.groupId': { $ne: null } }
    // looks like "at least one course has a group", but MongoDB's $ne on an ARRAY field actually
    // means "NO element equals the value" - so this only matched students whose EVERY course had a
    // group. A student with even one group-less course (removed from a group, never placed in one
    // yet - an extremely common, completely normal state) was excluded from this query ENTIRELY,
    // silently skipping billing for ALL their other, perfectly valid, group-assigned courses too,
    // forever, with zero visible symptom besides a balance that quietly stopped updating. $elemMatch
    // is the correct way to ask "does at least one array element satisfy this" in MongoDB.
    const students = await User.find({ role: 'student', courses: { $elemMatch: { groupId: { $ne: null }, courseCompleted: false } } })
    let recognized = 0
    const failures = []
    for (const student of students) {
        for (const course of student.courses) {
            if (!course.groupId || course.courseCompleted) continue
            try {
                // catches up EVERY overdue period in one pass, not just the next one - so any
                // backlog (a past outage, a bug like the two just fixed above, a backdated add that
                // bypassed the immediate catch-up) heals itself on the very next run instead of
                // trickling in one month per day forever
                const entries = await recognizeAllDuePeriods(student, course, {})
                recognized += entries.length
            } catch (error) {
                console.log('runDailyBillingCycle: failed for student', student._id, 'course', course._id, error)
                failures.push({ studentId: student._id, courseId: course._id, error: error.message })
            }
        }
    }
    return { studentsChecked: students.length, entriesRecognized: recognized, failures }
}
