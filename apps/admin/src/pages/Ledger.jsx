import React, { useContext, useEffect, useMemo, useState } from 'react'
import { Lock } from 'lucide-react'
import { AdminContext } from '../context/AdminContext.jsx'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import Select from '../components/Select.jsx'
import DatePicker from '../components/DatePicker.jsx'
import { formatMoney, paymentMethodLabelKey, groupLabel } from '../lib/format.js'
import { firstOfMonthISO, todayISO, formatUTCDate, formatDateTime } from '../lib/date.js'

const EXPENSE_METHOD_LABEL = { cash: 'expenseMethod_cash', card: 'expenseMethod_card', click: 'expenseMethod_click', bank_transfer: 'expenseMethod_bank_transfer', payme: 'expenseMethod_payme', apelsin: 'expenseMethod_apelsin' }

// the whole-business "every financial operation" view - every payment received AND every expense
// paid out (rent, marketing, salary, refunds, everything), one chronological timeline, running
// balance - not scoped to a single student, this is the branch's own cash position
const BusinessLedger = ({ t }) => {
  const { getBusinessLedger } = useContext(AdminContext)
  const [dateFrom, setDateFrom] = useState(firstOfMonthISO())
  const [dateTo, setDateTo] = useState(todayISO())
  const [data, setData] = useState(null)
  const [methodFilter, setMethodFilter] = useState(null)

  useEffect(() => { getBusinessLedger({ dateFrom, dateTo }).then(d => { if (d) setData(d) }) }, [dateFrom, dateTo])

  const methodLabel = (m) => t(EXPENSE_METHOD_LABEL[m] || m)
  const toggleMethodFilter = (m) => setMethodFilter(cur => cur === m ? null : m)
  const visibleEntries = data ? (methodFilter ? data.entries.filter(e => e.method === methodFilter) : data.entries) : []

  return (
    <div className='bg-bg-elevated border border-hairline rounded-2xl p-5 mb-8'>
      <p className='text-ink font-medium mb-3'>{t('businessLedgerSectionTitle')}</p>
      <div className='flex flex-wrap gap-3 items-end mb-4'>
        <div>
          <p className='text-xs text-muted mb-1'>{t('dateFromLabel')}</p>
          <DatePicker value={dateFrom} onChange={setDateFrom} />
        </div>
        <div>
          <p className='text-xs text-muted mb-1'>{t('dateToLabel')}</p>
          <DatePicker value={dateTo} onChange={setDateTo} />
        </div>
      </div>

      {!data ? <p className='text-muted text-sm'>{t('loading')}</p> : (
        <>
          <div className='grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-4'>
            <div className='bg-bg rounded-xl p-3'>
              <p className='text-muted text-xs mb-1'>{t('openingBalanceLabel')}</p>
              <p className='font-mono text-ink'>{formatMoney(data.openingBalance)}</p>
            </div>
            <div className='bg-bg rounded-xl p-3'>
              <p className='text-muted text-xs mb-1'>{t('totalInLabel')}</p>
              <p className='font-mono text-accent dark:text-[#818CF8]'>+{formatMoney(data.totalIn)}</p>
            </div>
            <div className='bg-bg rounded-xl p-3'>
              <p className='text-muted text-xs mb-1'>{t('totalOutLabel')}</p>
              <p className='font-mono text-red-500 dark:text-rose-400'>-{formatMoney(data.totalOut)}</p>
            </div>
            <div className='bg-bg rounded-xl p-3'>
              <p className='text-muted text-xs mb-1'>{t('closingBalanceLabel')}</p>
              <p className='font-mono text-ink'>{formatMoney(data.closingBalance)}</p>
            </div>
          </div>

          <p className='text-ink font-medium'>{t('paymentMethodAccountsTitle')}</p>
          <p className='text-muted text-xs mb-2'>{t('paymentMethodLifetimeNote')}</p>
          <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 mb-4'>
            {data.byMethod.map(m => (
              <button key={m.method} onClick={() => toggleMethodFilter(m.method)}
                className={`text-left rounded-xl p-3 ${methodFilter === m.method ? 'bg-accent text-white dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10' : 'bg-bg text-ink'}`}>
                <p className={`text-xs mb-1 ${methodFilter === m.method ? 'text-white/80' : 'text-muted'}`}>{methodLabel(m.method)}</p>
                <p className='font-mono text-sm'>{formatMoney(m.balance)}</p>
              </button>
            ))}
          </div>

          {methodFilter && (
            <p className='text-muted text-xs mb-2'>{t('methodHistoryHint', { method: methodLabel(methodFilter) })} <button onClick={() => setMethodFilter(null)} className='text-accent dark:text-[#818CF8]'>{t('clearFilters')}</button></p>
          )}

          <div className='overflow-x-auto'>
            <table className='w-full text-sm'>
              <thead>
                <tr className='text-left text-muted border-b border-hairline'>
                  <th className='px-3 py-2 font-medium'>{t('dateCol')}</th>
                  <th className='px-3 py-2 font-medium'>{t('operationTypeCol')}</th>
                  <th className='px-3 py-2 font-medium'>{t('categoryLabel')}</th>
                  <th className='px-3 py-2 font-medium'>{t('basisCol')}</th>
                  <th className='px-3 py-2 font-medium text-right'>{t('amountCol')}</th>
                  <th className='px-3 py-2 font-medium text-right'>{t('balanceAfterCol')}</th>
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((e, i) => (
                  <tr key={i} className='border-b border-hairline last:border-0'>
                    <td className='px-3 py-2.5 text-muted whitespace-nowrap'>{formatDateTime(e.date)}</td>
                    <td className='px-3 py-2.5'>
                      <span className={`text-xs font-medium px-2 py-1 rounded-full ${e.type === 'credit' ? 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]' : 'bg-hairline text-muted'}`}>
                        {e.entryKind === 'correction' ? t('ledgerCorrectionType') : e.entryKind === 'refund' ? t('ledgerRefundType') : e.type === 'credit' ? t('ledgerInType') : t('ledgerOutType')}
                      </span>
                    </td>
                    <td className='px-3 py-2.5 text-ink text-xs'>{e.sourceType === 'payment' ? t('ledgerPaymentCategory') : e.category}</td>
                    <td className='px-3 py-2.5 text-ink text-xs'>
                      {e.description}
                      {e.type === 'credit' && e.refunded && ` · ${t('refundedBadge')}`}
                      {e.type === 'debit' && e.teacherName && ` · ${e.teacherName}`}
                      {e.method && ` · ${t(e.type === 'credit' ? paymentMethodLabelKey(e.method) : (EXPENSE_METHOD_LABEL[e.method] || e.method))}`}
                      {e.amountFrom != null && ` · ${formatMoney(e.amountFrom)} → ${formatMoney(e.amountTo)}`}
                      {e.correctedTo != null && ` · ${t('ledgerCorrectedTo', { amount: formatMoney(e.correctedTo) })}`}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono ${e.type === 'credit' ? 'text-accent dark:text-[#818CF8]' : 'text-red-500 dark:text-rose-400'}`}>
                      {e.type === 'credit' ? '+' : '-'}{formatMoney(e.amount)}
                    </td>
                    <td className='px-3 py-2.5 text-right font-mono text-ink'>{formatMoney(e.balanceAfter)}</td>
                  </tr>
                ))}
                {visibleEntries.length === 0 && (
                  <tr><td colSpan={6} className='px-3 py-6 text-center text-muted'>{t('noLedgerEntriesYet')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

const STATUS_STYLE = {
  owes: 'bg-red-500/10 text-red-600 dark:bg-red-500/10 dark:text-red-400',
  credit: 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]',
  settled: 'bg-hairline text-muted',
}

const StatusBadge = ({ status, owed, balance, t }) => (
  <span className={`text-xs font-medium px-3 py-1 rounded-full ${STATUS_STYLE[status]}`}>
    {status === 'owes' ? t('statusOwes', { amount: formatMoney(owed) })
      : status === 'credit' ? t('statusCredit', { amount: formatMoney(balance) })
      : t('statusSettled')}
  </span>
)

// one course's chronological Debit/Credit ledger - date / type / amount / basis / running balance,
// same shape as a bank statement's было-приход-расход-стало columns. Only Credit (Payment) rows are
// deletable - Debit rows are computed proration chunks, not real documents, so there's nothing to
// delete there; deleting the payment that produced them removes them from the replay automatically.
const CourseStatement = ({ course, onDeletePayment, t }) => (
  <div className='bg-bg-elevated border border-hairline rounded-2xl p-5 mb-4'>
    <div className='flex justify-between items-center mb-3'>
      <p className='text-ink font-medium'>{course.languageName}{course.levelName ? ` · ${course.levelName}` : ''}</p>
      <StatusBadge status={course.status} owed={course.owed} balance={course.balance} t={t} />
    </div>
    {course.price == null && <p className='text-muted text-sm mb-2'>{t('noLevelPricedYet')}</p>}
    <div className='overflow-x-auto'>
      <table className='w-full text-sm'>
        <thead>
          <tr className='text-left text-muted border-b border-hairline'>
            <th className='px-3 py-2 font-medium'>{t('dateCol')}</th>
            <th className='px-3 py-2 font-medium'>{t('operationTypeCol')}</th>
            <th className='px-3 py-2 font-medium'>{t('basisCol')}</th>
            <th className='px-3 py-2 font-medium text-right'>{t('amountCol')}</th>
            <th className='px-3 py-2 font-medium text-right'>{t('balanceAfterCol')}</th>
            <th className='px-3 py-2 font-medium'></th>
          </tr>
        </thead>
        <tbody>
          {/* a discount is deliberately invisible everywhere outside the student's own profile
              (confirmed spec) - it still settles the balance the entries below already reflect
              (balanceAfter accounts for it), it just never appears as its own row here */}
          {course.entries.filter(e => e.kind !== 'discount').map((e, i) => (
            <tr key={i} className='border-b border-hairline last:border-0'>
              <td className='px-3 py-2.5 text-muted whitespace-nowrap'>{formatDateTime(e.date)}</td>
              <td className='px-3 py-2.5'>
                <span className={`text-xs font-medium px-2 py-1 rounded-full ${e.type === 'credit' ? 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]' : 'bg-hairline text-muted'}`}>
                  {e.type === 'credit' ? t('creditType') : t('debitType')}
                </span>
              </td>
              <td className='px-3 py-2.5 text-ink text-xs'>
                {e.kind === 'debt_reversal'
                  ? t('unusedDaysReturnedBasis', { period: `${formatUTCDate(e.periodStart)}–${formatUTCDate(e.periodEnd)}` })
                  : e.type === 'credit'
                    ? `${t(paymentMethodLabelKey(e.method))}${e.refunded ? ` · ${t('refundedBadge')}` : e.refundedAmount > 0 ? ` · ${t('refundedAmountHint', { amount: formatMoney(e.refundedAmount) })}` : ''}`
                    : `${formatUTCDate(e.periodStart)}–${formatUTCDate(e.periodEnd)}`}
              </td>
              <td className={`px-3 py-2.5 text-right font-mono ${e.type === 'credit' ? 'text-accent dark:text-[#818CF8]' : 'text-red-500 dark:text-rose-400'}`}>
                {e.type === 'credit' ? '+' : '-'}{formatMoney(e.amount)}
              </td>
              <td className='px-3 py-2.5 text-right font-mono text-ink'>{formatMoney(e.balanceAfter)}</td>
              <td className='px-3 py-2.5 text-right no-print'>
                {e.paymentId && (
                  e.date.slice(0, 10) === todayISO() ? (
                    <button onClick={() => onDeletePayment(e.paymentId)} className='px-2.5 py-1 rounded-lg bg-bg border border-hairline text-muted text-xs font-medium'>
                      {t('deleteBtn')}
                    </button>
                  ) : (
                    <span title={t('paymentLockedHint')} className='inline-flex items-center gap-1 text-slate-300 dark:text-slate-600 text-xs'><Lock size={13} strokeWidth={1.75} /></span>
                  )
                )}
              </td>
            </tr>
          ))}
          {course.entries.filter(e => e.kind !== 'discount').length === 0 && (
            <tr><td colSpan={6} className='px-3 py-6 text-center text-muted'>{t('noLedgerEntriesYet')}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  </div>
)

const Ledger = () => {
  const { students, groups, getStudentStatement, getReconciliation, deletePayment } = useContext(AdminContext)
  const { t } = useLanguage()

  const [studentSearch, setStudentSearch] = useState('')
  const [statementStudentId, setStatementStudentId] = useState('')
  const [statement, setStatement] = useState(null)
  const [loadingStatement, setLoadingStatement] = useState(false)

  const [scope, setScope] = useState('student')
  const [reconStudentId, setReconStudentId] = useState('')
  const [reconGroupId, setReconGroupId] = useState('')
  const [dateFrom, setDateFrom] = useState(firstOfMonthISO())
  const [dateTo, setDateTo] = useState(todayISO())
  const [reconciliation, setReconciliation] = useState(null)
  const [loadingRecon, setLoadingRecon] = useState(false)

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase()
    if (!q) return students
    return students.filter(s => s.name?.toLowerCase().includes(q) || s.phone?.includes(q))
  }, [students, studentSearch])

  const openStatement = async (studentId) => {
    setStatementStudentId(studentId)
    setStatement(null)
    setLoadingStatement(true)
    const data = await getStudentStatement(studentId)
    setLoadingStatement(false)
    if (data) setStatement(data)
  }

  const onDeletePayment = async (paymentId) => {
    const ok = await deletePayment(paymentId)
    if (ok) openStatement(statementStudentId)
  }

  const runReconciliation = async () => {
    if (scope === 'student' && !reconStudentId) return
    if (scope === 'group' && !reconGroupId) return
    setLoadingRecon(true)
    setReconciliation(null)
    const data = await getReconciliation({ scope, studentId: reconStudentId, groupId: reconGroupId, dateFrom, dateTo })
    setLoadingRecon(false)
    if (data) setReconciliation(data)
  }

  return (
    <div>
      <p className='font-display text-2xl text-ink mb-6'>{t('ledgerTitle')}</p>

      {/* ==== Business Ledger (all financial operations - payments AND expenses/salary) ==== */}
      <BusinessLedger t={t} />

      {/* ==== Student Statement (лицевой счёт) ==== */}
      <div className='grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8'>
        <div className='lg:col-span-1 bg-bg-elevated border border-hairline rounded-2xl p-4 max-h-[60vh] overflow-y-auto'>
          <p className='text-ink font-medium mb-2'>{t('statementSectionTitle')}</p>
          <input value={studentSearch} onChange={e => setStudentSearch(e.target.value)} placeholder={t('searchByNameOrPhone')}
            className='w-full px-3 py-2 rounded-lg bg-bg border border-hairline text-sm mb-3' />
          <div className='flex flex-col gap-2'>
            {filteredStudents.map(s => (
              <button key={s._id} onClick={() => openStatement(s._id)}
                className={`text-left px-3 py-2.5 rounded-lg text-sm font-medium ${statementStudentId === s._id ? 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]' : 'bg-bg border border-hairline text-ink'}`}>
                {s.name}
              </button>
            ))}
            {filteredStudents.length === 0 && <p className='text-muted text-sm'>{t('noStudentsYet')}</p>}
          </div>
        </div>

        <div className='lg:col-span-2'>
          {!statementStudentId ? (
            <p className='text-muted text-sm'>{t('selectPersonHint')}</p>
          ) : loadingStatement || !statement ? (
            <p className='text-muted text-sm'>{t('loading')}</p>
          ) : (
            <div>
              <p className='text-ink font-medium mb-3'>{statement.studentName} <span className='text-muted text-xs font-mono'>{statement.studentPhone}</span></p>
              {statement.courses.map(c => <CourseStatement key={String(c.languageId)} course={c} onDeletePayment={onDeletePayment} t={t} />)}
              {statement.courses.length === 0 && <p className='text-muted text-sm'>{t('noCoursesYetPlain')}</p>}
            </div>
          )}
        </div>
      </div>

      {/* ==== Reconciliation (Акт сверки) ==== */}
      <div className='bg-bg-elevated border border-hairline rounded-2xl p-5'>
        <p className='text-ink font-medium mb-3'>{t('reconciliationSectionTitle')}</p>
        <div className='flex flex-wrap gap-3 items-end mb-4 no-print'>
          <div className='flex gap-2'>
            {[['student', 'scopeStudent'], ['group', 'scopeGroup'], ['branch', 'scopeBranch']].map(([key, labelKey]) => (
              <button key={key} onClick={() => setScope(key)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${scope === key ? 'bg-accent text-white dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10' : 'bg-bg border border-hairline text-muted'}`}>
                {t(labelKey)}
              </button>
            ))}
          </div>
          {scope === 'student' && (
            <Select className='w-48' value={reconStudentId} onChange={setReconStudentId} placeholder={t('selectStudent')}
              options={[{ value: '', label: t('selectStudent') }, ...students.map(s => ({ value: s._id, label: s.name }))]} />
          )}
          {scope === 'group' && (
            <Select className='w-48' value={reconGroupId} onChange={setReconGroupId} placeholder={t('selectGroupLabel')}
              options={[{ value: '', label: t('selectGroupLabel') }, ...groups.map(g => ({ value: g._id, label: `${groupLabel(g)}${g.name ? ` (${g.languageId?.name} · ${g.levelId?.name} · ${g.teacherId?.name})` : ` · ${g.teacherId?.name}` }` }))]} />
          )}
          <div>
            <p className='text-xs text-muted mb-1'>{t('dateFromLabel')}</p>
            <DatePicker value={dateFrom} onChange={setDateFrom} />
          </div>
          <div>
            <p className='text-xs text-muted mb-1'>{t('dateToLabel')}</p>
            <DatePicker value={dateTo} onChange={setDateTo} />
          </div>
          <button onClick={runReconciliation} className='px-5 py-2 rounded-lg bg-accent text-white dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10 text-sm font-medium transition-colors'>{t('runReconciliationBtn')}</button>
          {reconciliation && (
            <button onClick={() => window.print()} className='px-4 py-2 rounded-lg bg-bg border border-hairline text-muted text-sm font-medium'>{t('printBtn')}</button>
          )}
        </div>

        {loadingRecon && <p className='text-muted text-sm'>{t('loading')}</p>}

        {reconciliation && (
          <div className='print-area'>
            <p className='text-muted text-xs mb-3'>{t('reconciliationPeriodLabel', { from: dateFrom, to: dateTo })}</p>

            <div className='grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-4'>
              <div className='bg-bg rounded-xl p-3'>
                <p className='text-muted text-xs mb-1'>{t('openingBalanceLabel')}</p>
                <p className='font-mono text-ink'>{formatMoney(reconciliation.totals.openingBalance)}</p>
              </div>
              <div className='bg-bg rounded-xl p-3'>
                <p className='text-muted text-xs mb-1'>{t('totalChargesLabel')}</p>
                <p className='font-mono text-red-500 dark:text-rose-400'>-{formatMoney(reconciliation.totals.charges)}</p>
              </div>
              <div className='bg-bg rounded-xl p-3'>
                <p className='text-muted text-xs mb-1'>{t('totalPaymentsAmount')}</p>
                <p className='font-mono text-accent dark:text-[#818CF8]'>+{formatMoney(reconciliation.totals.payments)}</p>
              </div>
              <div className='bg-bg rounded-xl p-3'>
                <p className='text-muted text-xs mb-1'>{t('closingBalanceLabel')}</p>
                <p className='font-mono text-ink'>{formatMoney(reconciliation.totals.closingBalance)}</p>
              </div>
            </div>

            {reconciliation.totals.owed > 0 && (
              <p className='text-red-600 dark:text-red-400 text-sm font-medium mb-3'>{t('discrepancyWarning', { amount: formatMoney(reconciliation.totals.owed) })}</p>
            )}

            {reconciliation.groupRevenue && (
              <div className='bg-bg rounded-xl p-4 mb-4'>
                <p className='text-ink font-medium mb-2'>{t('groupRevenueTitle')}</p>
                <div className='flex justify-between text-sm mb-1'>
                  <span className='text-muted'>{t('collectedFromStudentsLabel')}</span>
                  <span className='font-mono text-accent dark:text-[#818CF8]'>+{formatMoney(reconciliation.groupRevenue.totalRevenue)}</span>
                </div>
                {reconciliation.groupRevenue.teacherSalary && (
                  <div className='flex justify-between text-sm'>
                    <span className='text-muted'>{t('teacherSalaryLabel', { name: reconciliation.groupRevenue.teacherName })}</span>
                    <span className='font-mono text-ink'>{formatMoney(reconciliation.groupRevenue.teacherSalary.total)}{reconciliation.groupRevenue.teacherSalary.remaining <= 0 ? ` · ${t('paidBadge')}` : ''}</span>
                  </div>
                )}
                <p className='text-muted text-[11px] mt-2'>{t('groupRevenueNote')}</p>
              </div>
            )}

            <div className='overflow-x-auto'>
              <table className='w-full text-sm'>
                <thead>
                  <tr className='text-left text-muted border-b border-hairline'>
                    <th className='px-3 py-2 font-medium'>{t('studentCol')}</th>
                    <th className='px-3 py-2 font-medium'>{t('courseCol')}</th>
                    <th className='px-3 py-2 font-medium text-right'>{t('openingBalanceLabel')}</th>
                    <th className='px-3 py-2 font-medium text-right'>{t('totalChargesLabel')}</th>
                    <th className='px-3 py-2 font-medium text-right'>{t('totalPaymentsAmount')}</th>
                    <th className='px-3 py-2 font-medium text-right'>{t('closingBalanceLabel')}</th>
                    <th className='px-3 py-2 font-medium'>{t('statusCol')}</th>
                  </tr>
                </thead>
                <tbody>
                  {reconciliation.rows.map((r, i) => (
                    <tr key={i} className={`border-b border-hairline last:border-0 ${r.discrepancy ? 'bg-red-500/5' : ''}`}>
                      <td className='px-3 py-2.5 text-ink'>{r.studentName}</td>
                      <td className='px-3 py-2.5 text-muted text-xs'>{r.levelId ? t('courseWithLevel') : t('noLevelYet')}</td>
                      <td className='px-3 py-2.5 text-right font-mono'>{formatMoney(r.openingBalance)}</td>
                      <td className='px-3 py-2.5 text-right font-mono text-red-500 dark:text-rose-400'>-{formatMoney(r.charges)}</td>
                      <td className='px-3 py-2.5 text-right font-mono text-accent dark:text-[#818CF8]'>+{formatMoney(r.payments)}</td>
                      <td className='px-3 py-2.5 text-right font-mono'>{formatMoney(r.closingBalance)}</td>
                      <td className='px-3 py-2.5'>
                        <span className={`text-xs font-medium px-2 py-1 rounded-full ${r.discrepancy ? 'bg-red-500/10 text-red-600 dark:bg-red-500/10 dark:text-red-400' : 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]'}`}>
                          {r.discrepancy ? t('discrepancyBadge', { amount: formatMoney(r.owed) }) : t('reconciledBadge')}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {reconciliation.rows.length === 0 && (
                    <tr><td colSpan={7} className='px-3 py-6 text-center text-muted'>{t('noLedgerEntriesYet')}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default Ledger
