import React, { useContext, useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, Phone, Wallet, Pencil, Archive, Receipt, UsersRound, Plus, Printer, Snowflake, Lock, MessageSquare, History } from 'lucide-react'
import { formatMoney, paymentMethodLabelKey, remainingAmount, groupLabel } from '../lib/format.js'
import { todayISO, formatUTCDate, formatDateTime } from '../lib/date.js'
import { AdminContext } from '../context/AdminContext.jsx'
import { useLanguage } from '../i18n/LanguageContext.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import Select from '../components/Select.jsx'
import DatePicker from '../components/DatePicker.jsx'
import Modal from '../components/Modal.jsx'
import Spinner from '../components/Spinner.jsx'
import ReceiptModal from '../components/ReceiptModal.jsx'
import MoneyInput from '../components/MoneyInput.jsx'
import { useSafeBack } from '../lib/useSafeBack.js'

const PAY_METHODS = ['cash', 'bank_transfer', 'card', 'click', 'payme']

const CARD = 'bg-white rounded-2xl border border-slate-100 p-5 shadow-sm dark:bg-[#161F30] dark:border-slate-800/80 dark:shadow-black/40'
const EMPTY = 'flex flex-col items-center text-center py-6 text-slate-400 text-xs gap-2 dark:text-slate-600'

// dated, multi-entry comments on this student - opens as its own popup (unlike GroupDetails.jsx's
// "Izohlar" tab, which is inline on the page) per explicit request, and unlike group comments this
// one supports editing an existing entry, not just adding/deleting.
const CommentsModal = ({ studentId, onClose }) => {
  const { getStudentComments, addStudentComment, updateStudentComment, deleteStudentComment } = useContext(AdminContext)
  const { t } = useLanguage()
  const [comments, setComments] = useState(null)
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editText, setEditText] = useState('')

  const load = () => getStudentComments(studentId).then(setComments)
  useEffect(() => { load() }, [])

  const submit = async (e) => {
    e.preventDefault()
    if (!text.trim() || submitting) return
    setSubmitting(true)
    const ok = await addStudentComment(studentId, text)
    setSubmitting(false)
    if (ok) { setText(''); load() }
  }

  const startEdit = (c) => { setEditingId(c._id); setEditText(c.text) }

  const saveEdit = async (e) => {
    e.preventDefault()
    if (!editText.trim()) return
    const ok = await updateStudentComment(studentId, editingId, editText)
    if (ok) { setEditingId(null); load() }
  }

  const remove = async (commentId) => {
    await deleteStudentComment(studentId, commentId)
    load()
  }

  return (
    <Modal title={t('commentsTitle')} onClose={onClose}>
      <form onSubmit={submit} className='flex gap-2 mb-4'>
        <input placeholder={t('addCommentPlaceholder')} value={text} onChange={e => setText(e.target.value)}
          className='flex-1 px-3 py-2 rounded-lg bg-[#f5f5f7] border-none text-sm dark:bg-[#1E293B] dark:text-slate-200' />
        <button type='submit' disabled={submitting} className='px-4 py-2 rounded-lg bg-accent text-white text-sm font-medium disabled:opacity-50 dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10'>
          {t('sendBtn')}
        </button>
      </form>
      <div className='flex flex-col gap-2 max-h-96 overflow-y-auto'>
        {(comments || []).map(c => (
          <div key={c._id} className='bg-[#f5f5f7] dark:bg-[#1E293B] rounded-xl px-3 py-2'>
            {editingId === c._id ? (
              <form onSubmit={saveEdit} className='flex gap-2'>
                <input autoFocus value={editText} onChange={e => setEditText(e.target.value)}
                  className='flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-sm dark:bg-[#0F172A] dark:border-slate-700 dark:text-slate-200' />
                <button type='submit' className='px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-medium dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA]'>{t('save')}</button>
                <button type='button' onClick={() => setEditingId(null)} className='px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-medium'>{t('cancel')}</button>
              </form>
            ) : (
              <>
                <div className='flex justify-between items-start gap-2'>
                  <p className='text-slate-700 dark:text-slate-300 text-sm whitespace-pre-wrap break-words'>{c.text}</p>
                  <div className='flex gap-2 flex-shrink-0'>
                    <button onClick={() => startEdit(c)} className='text-muted text-xs'>{t('edit')}</button>
                    <button onClick={() => remove(c._id)} className='text-muted text-xs'>{t('removeBtn')}</button>
                  </div>
                </div>
                <p className='text-muted text-xs mt-1'>
                  {c.authorId?.name} · {formatDateTime(c.createdAt)}{c.editedAt ? ` · ${t('editedLabel')}` : ''}
                </p>
              </>
            )}
          </div>
        ))}
        {comments && comments.length === 0 && <p className='text-muted text-sm'>{t('noCommentsYet')}</p>}
      </div>
    </Modal>
  )
}

// read-only list of every past freeze/unfreeze cycle (User.freezeHistory) - the only place this is
// ever visible, since the live frozen/frozenAt/frozenReason fields shown on the profile card itself
// only ever describe the CURRENT state and get wiped the moment a student unfreezes. Newest first.
const FreezeHistoryModal = ({ history, onClose }) => {
  const { t } = useLanguage()
  const sorted = [...history].sort((a, b) => new Date(b.frozenAt) - new Date(a.frozenAt))
  return (
    <Modal title={t('freezeHistoryTitle')} onClose={onClose}>
      <div className='flex flex-col gap-2 max-h-96 overflow-y-auto'>
        {sorted.map((f, i) => (
          <div key={f._id || i} className='bg-[#f5f5f7] dark:bg-[#1E293B] rounded-xl px-3 py-2.5'>
            <div className='flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300'>
              <Snowflake size={13} strokeWidth={1.75} className='text-blue-500 flex-shrink-0' />
              <span className='font-medium'>{formatUTCDate(f.frozenAt)}</span>
              <span className='text-muted'>→</span>
              {f.unfrozenAt
                ? <span className='font-medium'>{formatUTCDate(f.unfrozenAt)}</span>
                : <span className='text-blue-600 dark:text-blue-400 font-medium'>{t('frozenBadge')}</span>}
            </div>
            {f.reason && <p className='text-muted text-xs mt-1'>{f.reason}</p>}
          </div>
        ))}
        {sorted.length === 0 && <p className='text-muted text-sm'>{t('noFreezeHistoryYet')}</p>}
      </div>
    </Modal>
  )
}

// full profile page - registration date, every course with price/balance, full payment history
// (with inline refund), exam attempt history, every group ever been in (with add/remove tools),
// and a free-text notes section. Deliberately does NOT show address/geo - only the director is
// allowed to see a student's home location.
const StudentProfile = () => {
  const { id: studentId } = useParams()
  const navigate = useNavigate()
  const goBack = useSafeBack('/')
  const {
    getStudentProfile,
    refundPayment, updatePayment, updateStudent, deleteStudent,
    groups, addStudentToGroup, removeStudentFromGroup, linkParent, getStudentStatement, createPayment,
    setStudentFreeze, deleteDiscount,
  } = useContext(AdminContext)
  const { t } = useLanguage()
  const [data, setData] = useState(false)
  const [statement, setStatement] = useState(null)
  const [notes, setNotes] = useState('')
  const [savingNotes, setSavingNotes] = useState(false)
  const [addGroupId, setAddGroupId] = useState('')
  const [enrolledAt, setEnrolledAt] = useState(todayISO())
  const [showAddGroupModal, setShowAddGroupModal] = useState(false)
  const [editingPayment, setEditingPayment] = useState(null)
  const [editPaymentForm, setEditPaymentForm] = useState({ amount: '', method: '', comment: '' })
  const [refundingPayment, setRefundingPayment] = useState(null)
  const [refundAmount, setRefundAmount] = useState('')
  const [parentForm, setParentForm] = useState({ parentPhone: '', parentPassword: '' })
  const [savingParent, setSavingParent] = useState(false)
  const [showEditStudent, setShowEditStudent] = useState(false)
  const [editStudentForm, setEditStudentForm] = useState({ name: '', phone: '', passportInfo: '' })
  const [showPayModal, setShowPayModal] = useState(false)
  const [payForm, setPayForm] = useState({ amount: '', method: '', date: todayISO(), comment: '', priorityLanguageId: '' })
  const [submittingPayment, setSubmittingPayment] = useState(false)
  const [printingPaymentId, setPrintingPaymentId] = useState(null)
  const [showFreezeModal, setShowFreezeModal] = useState(false)
  const [showFreezeHistory, setShowFreezeHistory] = useState(false)
  const [freezeForm, setFreezeForm] = useState({ reason: '', frozenAt: todayISO() })
  const [showComments, setShowComments] = useState(false)

  const reload = () => getStudentProfile(studentId).then(d => { if (d) { setData(d); setNotes(d.student.notes || '') } })
  useEffect(() => { reload() }, [studentId])
  // "owes X" is computed live from real payment history (same math the accounting Ledger uses),
  // not stored anywhere - so it's always accurate the moment a payment/refund/enrollment happens
  useEffect(() => { getStudentStatement(studentId).then(s => { if (s) setStatement(s) }) }, [studentId])

  const saveNotes = async () => {
    setSavingNotes(true)
    await updateStudent(studentId, { notes })
    setSavingNotes(false)
  }

  const submitParent = async (e) => {
    e.preventDefault()
    setSavingParent(true)
    const ok = await linkParent(studentId, parentForm.parentPhone, parentForm.parentPassword)
    setSavingParent(false)
    if (ok) setParentForm({ parentPhone: '', parentPassword: '' })
  }

  // matches the backend's own same-day lock (adminController.js's isEditableToday) - a payment can
  // only be edited/refunded while it's still dated today
  const isEditableToday = (payment) => payment.date.slice(0, 10) === todayISO()

  const openRefund = (payment) => {
    setRefundingPayment(payment)
    setRefundAmount(String(remainingAmount(payment)))
  }

  const submitRefund = async (e) => {
    e.preventDefault()
    const ok = await refundPayment(refundingPayment._id, Number(refundAmount))
    if (ok) { setRefundingPayment(null); reload() }
  }

  const onDeleteDiscount = async (entryId) => {
    const ok = await deleteDiscount(entryId)
    if (ok) { reload(); getStudentStatement(studentId).then(s => { if (s) setStatement(s) }) }
  }

  const openEditPayment = (payment) => {
    setEditingPayment(payment)
    setEditPaymentForm({ amount: payment.amount, method: payment.method || '', comment: payment.comment || '' })
  }

  const submitEditPayment = async (e) => {
    e.preventDefault()
    const ok = await updatePayment(editingPayment._id, { amount: Number(editPaymentForm.amount), method: editPaymentForm.method, comment: editPaymentForm.comment })
    if (ok) { setEditingPayment(null); reload() }
  }

  const submitAddToGroup = async (e) => {
    e.preventDefault()
    if (!addGroupId) return
    const ok = await addStudentToGroup(addGroupId, studentId, enrolledAt)
    if (ok) { setAddGroupId(''); setEnrolledAt(todayISO()); setShowAddGroupModal(false); reload() }
  }

  const handleRemoveFromGroup = async (groupId) => {
    await removeStudentFromGroup(groupId, studentId)
    reload()
  }

  const openEditStudent = () => {
    setEditStudentForm({ name: data.student.name, phone: data.student.phone, passportInfo: data.student.passportInfo || '' })
    setShowEditStudent(true)
  }

  const submitEditStudent = async (e) => {
    e.preventDefault()
    const ok = await updateStudent(studentId, editStudentForm)
    if (ok) { setShowEditStudent(false); reload() }
  }

  const handleArchive = async () => {
    const ok = await deleteStudent(studentId)
    if (ok) navigate('/')
  }

  if (!data) return <p className='text-muted'>{t('loading')}</p>

  // data.accountBalance: positive = student owes that much, negative = credit (overpaid) - the
  // single stored balance for this student across every course (see server/models/Account.js)
  const owedTotal = Math.max(0, data.accountBalance || 0)
  const creditTotal = Math.max(0, -(data.accountBalance || 0))
  const currentGroupIds = new Set(data.groups.filter(g => g.status === 'active').map(g => String(g._id)))
  const availableGroups = groups.filter(g => g.status === 'active' && !currentGroupIds.has(String(g._id)))

  // every debt CHARGE ever posted (kind:'debt' ledger entries) across every course - the "when did
  // this student become a debtor, and for what period" half of the story, reusing the same statement
  // fetch (no extra request) since computeCourseStatement already returns both debit (debt) and
  // credit (payment) entries in one list, just filtered here to debt only, not refund reversals
  // which are also type 'debit' but aren't a NEW charge
  const debtHistory = (statement?.courses || [])
    .flatMap(cs => {
      const course = data.courses.find(c => String(c.languageId?._id) === String(cs.languageId))
      return cs.entries.filter(e => e.kind === 'debt').map(e => ({
        ...e, languageName: course?.languageId?.name, levelName: course?.levelId?.name,
      }))
    })

  // a discount is deliberately invisible everywhere except right here (confirmed spec) - no Payment
  // or Expense record backs it, it's a single quiet ledger entry on the student's own account, so
  // this is the only place pulling it out of the statement's raw entries makes sense at all
  const discountHistory = (statement?.courses || [])
    .flatMap(cs => {
      const course = data.courses.find(c => String(c.languageId?._id) === String(cs.languageId))
      return cs.entries.filter(e => e.kind === 'discount').map(e => ({
        ...e, languageName: course?.languageId?.name, levelName: course?.levelId?.name,
      }))
    })

  // confirmed spec: removing a student from a group mid-period returns the unused days' worth of
  // that period's charge to their balance (see billingCycle.service.js's reverseUnusedPeriod) - shown
  // here as its own line so it's never a silent adjustment buried inside the original debt's amount
  const debtReversalHistory = (statement?.courses || [])
    .flatMap(cs => {
      const course = data.courses.find(c => String(c.languageId?._id) === String(cs.languageId))
      return cs.entries.filter(e => e.kind === 'debt_reversal').map(e => ({
        ...e, languageName: course?.languageId?.name, levelName: course?.levelId?.name,
      }))
    })

  // debt charges, payments, discounts, and unused-day returns merged into ONE chronological timeline
  // (newest first) - so "became a debtor for 200,000 on the 12th, paid 200,000 on the 13th" reads as
  // one story instead of disconnected lists the admin has to cross-reference by eye
  const financialHistory = [
    ...data.payments.map(p => ({ type: 'payment', date: p.date, key: p._id, payment: p })),
    ...debtHistory.map(e => ({ type: 'debt', date: e.date, key: e._id, entry: e })),
    ...discountHistory.map(e => ({ type: 'discount', date: e.date, key: e._id, entry: e })),
    ...debtReversalHistory.map(e => ({ type: 'debt_reversal', date: e.date, key: e._id, entry: e })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date))

  // a Payment document has no balanceAfter of its own (that lives on the ledger entry it posted) -
  // cross-referencing by the ledger's paymentId (see studentLedger.service.js) lets every line in
  // "Balans tarixi" show the account's overall balance right after that exact transaction, so a
  // credit being drawn down to cover a newly-added course reads as a visible before/after movement
  // instead of a bare charge with no connection to the pooled balance it came out of
  const paymentBalanceAfterById = new Map(
    (statement?.courses || []).flatMap(cs => cs.entries.filter(e => e.kind === 'payment' && e.paymentId).map(e => [String(e.paymentId), e.balanceAfter]))
  )

  // same sign convention as owedTotal/creditTotal above: positive stored balance = still owes
  // (shown red, minus sign), negative = sitting in credit (shown green, plus sign)
  const formatSignedBalance = (balance) => balance > 0 ? `-${formatMoney(balance)}` : balance < 0 ? `+${formatMoney(-balance)}` : formatMoney(0)
  const balanceColorClass = (balance) => balance > 0 ? 'text-rose-500 dark:text-rose-400' : balance < 0 ? 'text-green-600 dark:text-emerald-400' : 'text-muted'

  // confirmed spec: a payment is never for one particular course - it's a deposit into the
  // student's one shared wallet. Defaults the amount to whatever the account currently owes overall
  // (nothing to suggest if they're already in credit), but the admin can freely type any amount.
  const openPayModal = () => {
    setPayForm({ amount: owedTotal > 0 ? String(owedTotal) : '', method: '', date: todayISO(), comment: '', priorityLanguageId: '' })
    setShowPayModal(true)
  }

  const submitQuickPay = async (e) => {
    e.preventDefault()
    if (submittingPayment) return
    if (!payForm.method) { toast.error(t('selectPaymentMethodWarning')); return }
    if (!payForm.amount) return
    setSubmittingPayment(true)
    const paymentId = await createPayment(studentId, Number(payForm.amount), payForm.method, payForm.date, payForm.comment, payForm.priorityLanguageId || null)
    setSubmittingPayment(false)
    if (paymentId) { setShowPayModal(false); reload(); setPrintingPaymentId(paymentId) }
  }

  // whole-account freeze (not per-course, not per-group, confirmed) - pauses billing on every one
  // of the student's courses at once. Freezing opens a small modal (reason + optional backdated
  // start date); unfreezing needs neither, so it fires immediately.
  // both branches also re-fetch `statement` (not just `reload()`) - confirmed real bug, found live
  // (director support ticket, 2026-10-25): freezing/unfreezing posts a new debt/debt_reversal (see
  // billingCycle.service.js's reverseUnusedPeriod) but `statement` only ever loads once per
  // studentId (see the useEffect above), so without this the "Balans tarixi" timeline kept showing
  // whatever reversal was there at page-load - every subsequent freeze in the same sitting looked
  // like it "returned" the exact same first amount again, with only freezeHistory's own count (read
  // straight off `data`, which `reload()` DOES refresh) visibly growing. Same fix already applied to
  // openRefund/submitEditPayment below for the same underlying staleness.
  const toggleFreeze = async () => {
    if (data.student.frozen) {
      const ok = await setStudentFreeze(studentId, false)
      if (ok) { reload(); getStudentStatement(studentId).then(s => { if (s) setStatement(s) }) }
      return
    }
    setFreezeForm({ reason: '', frozenAt: todayISO() })
    setShowFreezeModal(true)
  }

  const submitFreeze = async (e) => {
    e.preventDefault()
    const ok = await setStudentFreeze(studentId, true, freezeForm.reason, freezeForm.frozenAt)
    if (ok) {
      setShowFreezeModal(false)
      reload()
      getStudentStatement(studentId).then(s => { if (s) setStatement(s) })
    }
  }

  return (
    <div>
      <button onClick={goBack} className='plain flex items-center gap-1 text-muted text-sm mb-4 hover:text-slate-700 dark:hover:text-slate-300 transition-colors'>
        <ArrowLeft size={15} strokeWidth={1.5} /> {t('back')}
      </button>

      <div className='grid grid-cols-1 lg:grid-cols-3 gap-6'>
        {/* left column - personal info card */}
        <div className='lg:col-span-1'>
          <div className={`${CARD} flex flex-col gap-4`}>
            <div>
              <div className='flex items-center gap-2 flex-wrap'>
                <p className='text-xl font-bold text-[#1D1D1F] dark:text-[#F8FAFC]'>{data.student.name}</p>
                {data.student.frozen && (
                  <span className='text-xs px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400 flex items-center gap-1'>
                    <Snowflake size={11} strokeWidth={2} /> {t('frozenBadge')}
                  </span>
                )}
              </div>
              <p className='text-slate-600 font-medium text-sm flex items-center gap-1.5 mt-1.5 dark:text-slate-300'><Phone size={14} strokeWidth={1.5} /> {data.student.phone}</p>
              <p className='text-slate-400 text-xs mt-1 dark:text-slate-600'>{t('registeredOn', { date: new Date(data.student.createdAt).toLocaleDateString('en-GB') })}</p>
              {data.student.frozen && data.student.frozenReason && (
                <p className='text-blue-600 dark:text-blue-400 text-xs mt-1'>{data.student.frozenReason}</p>
              )}
              {data.student.freezeHistory?.length > 0 && (
                <button onClick={() => setShowFreezeHistory(true)} className='plain flex items-center gap-1 text-muted text-xs mt-1.5 hover:text-slate-700 dark:hover:text-slate-300 transition-colors'>
                  <History size={12} strokeWidth={1.75} /> {t('freezeHistoryTitle')} ({data.student.freezeHistory.length})
                </button>
              )}
            </div>

            {data.student.passportInfo && (
              <div className='bg-[#f5f5f7] rounded-xl p-3 dark:bg-slate-800/40'>
                <p className='text-slate-400 text-xs mb-1 dark:text-slate-600'>{t('passportIdInfo')}</p>
                <p className='text-slate-700 text-sm dark:text-slate-300'>{data.student.passportInfo}</p>
              </div>
            )}

            <div className='flex gap-2 pt-1'>
              <button onClick={toggleFreeze} className='flex-1 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors dark:bg-[#1E293B] dark:hover:bg-[#334155] dark:text-slate-200 dark:border-none'>
                <Snowflake size={13} strokeWidth={1.5} /> {data.student.frozen ? t('unfreezeBtn') : t('freezeBtn')}
              </button>
              <button onClick={openEditStudent} className='flex-1 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors dark:bg-[#1E293B] dark:hover:bg-[#334155] dark:text-slate-200 dark:border-none'>
                <Pencil size={13} strokeWidth={1.5} /> {t('edit')}
              </button>
              {/* confirmed spec: a student can never be permanently deleted from the admin app, only
                  archived - so there's no delete action here at all, not even hidden behind a
                  confirm step. Archiving already keeps their real history intact and reversible. */}
              <button onClick={handleArchive} className='flex-1 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors dark:bg-[#1E293B] dark:hover:bg-[#334155] dark:text-slate-200 dark:border-none'>
                <Archive size={13} strokeWidth={1.5} /> {t('archiveBtn')}
              </button>
            </div>

            <div className='border-t border-slate-100 pt-4 dark:border-slate-800/80'>
              <p className='text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5 dark:text-[#94A3B8]'>{t('notesLabel')}</p>
              <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4}
                className='w-full px-3 py-2.5 rounded-lg bg-[#f5f5f7] border-none text-sm text-[#1D1D1F] focus:outline-none focus:ring-2 focus:ring-accent/30 dark:bg-[#1E293B] dark:text-slate-200' placeholder={t('notesPlaceholder')} />
              <button onClick={saveNotes} disabled={savingNotes} className='mt-2 px-4 py-2 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50 dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10'>
                {savingNotes ? t('saving') : t('save')}
              </button>
            </div>

            <div className='border-t border-slate-100 pt-4 dark:border-slate-800/80'>
              <button onClick={() => setShowComments(true)} className='w-full py-2.5 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors dark:bg-[#1E293B] dark:hover:bg-[#334155] dark:text-slate-200'>
                <MessageSquare size={13} strokeWidth={1.5} /> {t('openCommentsBtn')}
              </button>
            </div>

            <div className='border-t border-slate-100 pt-4 dark:border-slate-800/80'>
              <p className='text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5 dark:text-[#94A3B8]'>{t('parentPhoneLabel')}</p>
              <form onSubmit={submitParent} className='flex flex-col gap-2'>
                <input placeholder={t('parentPhoneLabel')} value={parentForm.parentPhone} onChange={e => setParentForm({ ...parentForm, parentPhone: e.target.value })}
                  className='px-3 py-2 rounded-lg bg-[#f5f5f7] border-none text-sm focus:outline-none focus:ring-2 focus:ring-accent/30 dark:bg-[#1E293B] dark:text-slate-200' required />
                <PasswordInput placeholder={t('parentPasswordLabel')} value={parentForm.parentPassword} onChange={e => setParentForm({ ...parentForm, parentPassword: e.target.value })}
                  className='px-3 py-2 rounded-lg bg-[#f5f5f7] border-none text-sm focus:outline-none focus:ring-2 focus:ring-accent/30 dark:bg-[#1E293B] dark:text-slate-200' />
                <button type='submit' disabled={savingParent} className='px-4 py-2 rounded-lg bg-accent text-white text-xs font-medium disabled:opacity-50 dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10'>{t('linkParentBtn')}</button>
              </form>
              <p className='text-[11px] text-slate-400 mt-1.5 dark:text-slate-600'>{t('parentInfoOptionalHint')}</p>
            </div>
          </div>
        </div>

        {/* right column - balance, courses, payments, exams, groups */}
        <div className='lg:col-span-2 flex flex-col gap-5'>
          <div className={`${CARD} flex items-center justify-between`}>
            <div>
              <p className='text-muted text-xs mb-1'>{t('totalBalance')}</p>
              <p className={`text-2xl font-bold tracking-tight ${owedTotal > 0 ? 'text-rose-600 dark:text-rose-400' : creditTotal > 0 ? 'text-green-600 dark:text-emerald-400' : 'text-[#1D1D1F] dark:text-[#F8FAFC]'}`}>
                {owedTotal > 0 ? `-${formatMoney(owedTotal)}` : creditTotal > 0 ? `+${formatMoney(creditTotal)}` : formatMoney(0)}
              </p>
            </div>
            <div className='flex items-center gap-3'>
              <button onClick={openPayModal}
                className='flex items-center gap-1.5 bg-accent dark:bg-[#4F46E5] dark:shadow-lg dark:shadow-indigo-500/10 text-white text-xs font-semibold rounded-xl px-4 py-2 shadow-sm transition-colors'>
                <Plus size={13} strokeWidth={1.75} /> {t('recordPaymentBtn')}
              </button>
              <Wallet size={22} strokeWidth={1.5} className='text-slate-400 dark:text-slate-600' />
            </div>
          </div>

          <div className={CARD}>
            <div className='flex items-baseline justify-between gap-2 mb-2'>
              <p className='text-ink font-medium'>{t('discountsSectionTitle')}</p>
              {data.totalDiscount > 0 && <p className='text-muted text-xs'>{t('discountsTotalLabel', { amount: formatMoney(data.totalDiscount) })}</p>}
            </div>
            <div className='flex flex-col gap-2'>
              {(data.discounts || []).map(d => (
                <div key={d._id} className='flex flex-wrap justify-between items-center gap-2 text-sm bg-[#f5f5f7] rounded-lg px-3 py-2 dark:bg-slate-800/40'>
                  <span className='text-muted'>
                    {formatDateTime(d.date)}{d.languageName ? ` · ${d.languageName}` : ''}{d.givenBy ? ` · ${t('discountGivenBy', { name: d.givenBy })}` : ''}
                  </span>
                  <span className='font-mono text-accent dark:text-[#818CF8]'>-{formatMoney(d.amount)}</span>
                </div>
              ))}
              {(data.discounts || []).length === 0 && <p className='text-muted text-sm'>{t('noDiscountsGiven')}</p>}
            </div>
          </div>

          <div className={CARD}>
            {/* no standalone "add language"/"correct level" tools anymore - a course only ever
                exists because the student was added to a GROUP (which fixes its language, level,
                and price all at once - see the Groups card's "add to group" flow below). Courses
                shown here are a pure read-out of that group membership. */}
            <p className='text-ink font-medium mb-3'>{t('coursesLabel')}</p>

            <div className='flex flex-col'>
              {/* only courses the student is CURRENTLY placed in a group for - one they left keeps
                  its groupId cleared (see removeStudentFromGroup) so it drops out of this "what are
                  they enrolled in right now" list, while its full charge/payment history stays
                  intact and visible forever in the Balans tarixi card below, keyed by language not
                  by group placement */}
              {data.courses.filter(c => c.groupId).map(c => {
                const courseStatement = statement?.courses.find(cs => String(cs.languageId) === String(c.languageId?._id))
                return (
                  <div key={c._id} className='border-b border-slate-50 last:border-0 py-3 first:pt-0 last:pb-0 dark:border-slate-800/80'>
                    <div className='flex justify-between items-start gap-2'>
                      <p className='text-[#1D1D1F] text-sm font-semibold dark:text-[#F8FAFC]'>{c.languageId?.name}{c.levelId?.name ? ` · ${c.levelId.name}` : ''}</p>
                      <span className='flex items-center gap-1.5 flex-shrink-0'>
                        <span className={`text-xs px-2.5 py-1 rounded-full ${c.enrollmentStatus === 'active' ? 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]' : 'bg-rose-50 text-rose-700 border border-rose-100 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20'}`}>{c.enrollmentStatus === 'active' ? t('active') : t('unpaid')}</span>
                      </span>
                    </div>
                    <div className='grid grid-cols-2 gap-4 border-t border-slate-50 pt-3 mt-3 text-xs dark:border-slate-800/80'>
                      <div><p className='text-slate-400 mb-0.5 dark:text-slate-600'>{t('priceLabelShort')}</p><p className='text-[#1D1D1F] font-medium dark:text-[#F8FAFC]'>{c.price !== null ? formatMoney(c.price) : '—'}</p></div>
                      <div><p className='text-slate-400 mb-0.5 dark:text-slate-600'>{t('balanceLabelShort')}</p><p className={`font-medium ${c.owed > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[#1D1D1F] dark:text-[#F8FAFC]'}`}>{c.owed > 0 ? `-${formatMoney(c.owed)}` : formatMoney(0)}</p></div>
                    </div>
                    {courseStatement?.owed > 0 && (
                      <p className='text-red-600 text-xs font-medium mt-2 dark:text-red-400'>{t('statusOwes', { amount: formatMoney(courseStatement.owed) })}</p>
                    )}
                  </div>
                )
              })}
              {data.courses.filter(c => c.groupId).length === 0 && <p className='text-muted text-sm'>{t('noCoursesYetPlain')}</p>}
            </div>
          </div>

          <div className={CARD}>
            <p className='text-ink font-medium mb-2'>{t('balanceHistoryTitle')}</p>
            {financialHistory.length === 0 ? (
              <div className={EMPTY}><Receipt size={28} strokeWidth={1.5} className='text-slate-300 dark:text-slate-600' /> {t('noPaymentsYetPlain')}</div>
            ) : (
              <div className='flex flex-col gap-3'>
                {financialHistory.map(item => item.type === 'debt' ? (
                  <div key={item.key} className='flex flex-col gap-1 text-sm bg-[#f5f5f7] rounded-lg px-3 py-2 dark:bg-slate-800/40'>
                    <div className='flex justify-between items-center'>
                      <span className='text-muted'>{t('debtLine', { period: `${formatUTCDate(item.entry.periodStart)} – ${formatUTCDate(item.entry.periodEnd)}`, language: item.entry.languageName })}</span>
                      <span className='font-mono text-rose-600 dark:text-rose-400'>+{formatMoney(item.entry.amount)}</span>
                    </div>
                    <span className={`text-xs font-mono ${balanceColorClass(item.entry.balanceAfter)}`}>{t('balanceAfterLine', { amount: formatSignedBalance(item.entry.balanceAfter) })}</span>
                  </div>
                ) : item.type === 'discount' ? (
                  <div key={item.key} className='flex flex-col gap-1 text-sm bg-[#f5f5f7] rounded-lg px-3 py-2 dark:bg-slate-800/40'>
                    <div className='flex justify-between items-center'>
                      <span className='text-muted'>{t('discountLine', { date: formatDateTime(item.entry.date), language: item.entry.languageName })}</span>
                      <span className='flex items-center gap-2'>
                        <span className='font-mono text-accent dark:text-[#818CF8]'>-{formatMoney(item.entry.amount)}</span>
                        <button onClick={() => onDeleteDiscount(item.entry._id)} className='text-muted text-xs font-medium'>{t('deleteBtn')}</button>
                      </span>
                    </div>
                    <span className={`text-xs font-mono ${balanceColorClass(item.entry.balanceAfter)}`}>{t('balanceAfterLine', { amount: formatSignedBalance(item.entry.balanceAfter) })}</span>
                  </div>
                ) : item.type === 'debt_reversal' ? (
                  <div key={item.key} className='flex flex-col gap-1 text-sm bg-[#f5f5f7] rounded-lg px-3 py-2 dark:bg-slate-800/40'>
                    <div className='flex justify-between items-center'>
                      <span className='text-muted'>{t('debtReversalLine', { period: `${formatUTCDate(item.entry.periodStart)} – ${formatUTCDate(item.entry.periodEnd)}`, language: item.entry.languageName })}</span>
                      <span className='font-mono text-accent dark:text-[#818CF8]'>-{formatMoney(item.entry.amount)}</span>
                    </div>
                    <span className={`text-xs font-mono ${balanceColorClass(item.entry.balanceAfter)}`}>{t('balanceAfterLine', { amount: formatSignedBalance(item.entry.balanceAfter) })}</span>
                  </div>
                ) : (
                  <div key={item.key} className={`flex flex-col gap-1 text-sm bg-[#f5f5f7] rounded-lg px-3 py-2 dark:bg-slate-800/40 ${item.payment.refunded ? 'opacity-50' : ''}`}>
                    <div className='flex justify-between items-center'>
                    <span className='text-muted'>{t('paymentLine', { date: formatDateTime(item.payment.date), admin: item.payment.adminId?.name })}</span>
                    <span className='flex items-center gap-2'>
                      <span className='text-xs font-medium px-2 py-1 rounded-full bg-white text-muted dark:bg-[#1E293B]'>{t(paymentMethodLabelKey(item.payment.method))}</span>
                      <span className='font-mono text-accent dark:text-[#818CF8]'>-{formatMoney(item.payment.amount)}</span>
                      {item.payment.refundedAmount > 0 && (
                        <span className='text-xs text-muted'>({t('refundedAmountHint', { amount: formatMoney(item.payment.refundedAmount) })})</span>
                      )}
                      <button onClick={() => setPrintingPaymentId(item.payment._id)} title={t('printReceiptRowBtn')} className='p-1 rounded-lg text-muted hover:text-accent dark:hover:text-[#818CF8]'>
                        <Printer size={14} strokeWidth={1.75} />
                      </button>
                      {item.payment.refunded ? (
                        <span className='text-xs font-medium px-2 py-1 rounded-full bg-white text-muted dark:bg-[#1E293B]'>{t('refundedBadge')}</span>
                      ) : !isEditableToday(item.payment) ? (
                        <span title={t('paymentLockedHint')} className='inline-flex items-center gap-1 text-slate-300 dark:text-slate-600 text-xs'><Lock size={13} strokeWidth={1.75} /></span>
                      ) : (
                        <>
                          {!item.payment.refundedAmount && <button onClick={() => openEditPayment(item.payment)} className='text-accent text-xs font-medium dark:text-[#818CF8]'>{t('editPaymentBtn')}</button>}
                          <button onClick={() => openRefund(item.payment)} className='text-muted text-xs font-medium'>{t('refundBtn')}</button>
                        </>
                      )}
                    </span>
                    </div>
                    {paymentBalanceAfterById.has(String(item.payment._id)) && (
                      <span className={`text-xs font-mono ${balanceColorClass(paymentBalanceAfterById.get(String(item.payment._id)))}`}>
                        {t('balanceAfterLine', { amount: formatSignedBalance(paymentBalanceAfterById.get(String(item.payment._id))) })}
                      </span>
                    )}
                    {item.payment.comment && (
                      <p className='text-xs text-muted whitespace-pre-wrap break-words'>{t('commentCol')}: {item.payment.comment}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
            {editingPayment && (
              <div className='fixed inset-0 z-50 bg-slate-900/20 backdrop-blur-md dark:bg-[#0B0F19]/60 dark:backdrop-blur-lg transition-all duration-300 flex items-center justify-center p-4' onClick={() => setEditingPayment(null)}>
                <div className='max-w-sm w-full bg-white dark:bg-[#161F30] rounded-2xl shadow-2xl p-6 border border-slate-100 dark:border-slate-800' onClick={e => e.stopPropagation()}>
                  <p className='font-display text-lg text-[#1D1D1F] dark:text-[#F8FAFC] mb-1'>{t('editPaymentBtn')}</p>
                  <p className='text-muted text-sm mb-4'>{data.student.name}</p>
                  <form onSubmit={submitEditPayment} className='flex flex-col gap-3'>
                    <div className='flex gap-2 items-end'>
                      <MoneyInput placeholder={t('amountLabel')} value={editPaymentForm.amount} onChange={e => setEditPaymentForm({ ...editPaymentForm, amount: e.target.value })}
                        className='flex-1 px-3 py-2.5 rounded-lg bg-bg border border-hairline text-sm' required autoFocus />
                      <Select className='flex-1' value={editPaymentForm.method} onChange={(v) => setEditPaymentForm({ ...editPaymentForm, method: v })}
                        options={[
                          { value: 'cash', label: t('paymentMethodCash') },
                          { value: 'bank_transfer', label: t('paymentMethodBankTransfer') },
                          { value: 'card', label: t('paymentMethodCard') },
                          { value: 'click', label: t('paymentMethodClick') },
                          { value: 'payme', label: t('paymentMethodPayme') },
                        ]} />
                    </div>
                    <textarea placeholder={t('commentCol')} value={editPaymentForm.comment} onChange={e => setEditPaymentForm({ ...editPaymentForm, comment: e.target.value })}
                      rows={2} className='w-full px-3 py-2.5 rounded-lg bg-bg border border-hairline text-sm' />
                    <div className='flex gap-2 mt-1'>
                      <button type='submit' className='flex-1 bg-[#4F46E5] hover:bg-[#5D55FA] text-white font-semibold py-2.5 rounded-xl text-sm transition-all'>{t('save')}</button>
                      <button type='button' onClick={() => setEditingPayment(null)} className='px-4 py-2.5 text-muted text-sm'>{t('cancel')}</button>
                    </div>
                  </form>
                </div>
              </div>
            )}
            {refundingPayment && (
              <div className='fixed inset-0 z-50 bg-slate-900/20 backdrop-blur-md dark:bg-[#0B0F19]/60 dark:backdrop-blur-lg transition-all duration-300 flex items-center justify-center p-4' onClick={() => setRefundingPayment(null)}>
                <div className='max-w-sm w-full bg-white dark:bg-[#161F30] rounded-2xl shadow-2xl p-6 border border-slate-100 dark:border-slate-800' onClick={e => e.stopPropagation()}>
                  <p className='font-display text-lg text-[#1D1D1F] dark:text-[#F8FAFC] mb-1'>{t('refundBtn')}</p>
                  <p className='text-muted text-sm mb-4'>{data.student.name}</p>
                  <form onSubmit={submitRefund} className='flex flex-col gap-3'>
                    <div>
                      <p className='text-xs text-muted mb-1'>{t('refundAmountLabel', { max: formatMoney(remainingAmount(refundingPayment)) })}</p>
                      <MoneyInput value={refundAmount}
                        onChange={e => setRefundAmount(e.target.value)} className='w-full px-3 py-2.5 rounded-lg bg-bg border border-hairline text-sm' required autoFocus />
                    </div>
                    <div className='flex gap-2 mt-1'>
                      <button type='submit' className='flex-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors'>{t('refundBtn')}</button>
                      <button type='button' onClick={() => setRefundingPayment(null)} className='px-4 py-2.5 text-muted text-sm'>{t('cancel')}</button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>

          <div className={CARD}>
            <div className='flex items-center justify-between mb-3'>
              <p className='text-ink font-medium'>{t('groupHistory')}</p>
              <button onClick={() => setShowAddGroupModal(true)}
                className='flex items-center gap-1.5 bg-accent dark:bg-[#4F46E5] dark:shadow-lg dark:shadow-indigo-500/10 text-white text-xs font-semibold rounded-xl px-3.5 py-1.5 shadow-sm transition-colors'>
                <Plus size={13} strokeWidth={1.75} /> {t('addToGroupBtn')}
              </button>
            </div>
            {data.groups.length === 0 ? (
              <div className={EMPTY}><UsersRound size={28} strokeWidth={1.5} className='text-slate-300 dark:text-slate-600' /> {t('notPlacedYet')}</div>
            ) : (
              <div className='flex flex-col gap-2'>
                {data.groups.map(g => (
                  <div key={g._id} className='flex justify-between items-center text-sm bg-[#f5f5f7] rounded-xl px-3.5 py-2.5 dark:bg-slate-800/40'>
                    <div className='min-w-0'>
                      <p className='text-[#1D1D1F] font-medium truncate dark:text-[#F8FAFC]'>{g.name ? `${g.name} · ` : ''}{g.languageId?.name}{g.levelId?.name ? ` · ${g.levelId.name}` : ''}</p>
                      <p className='text-slate-400 text-xs mt-0.5 dark:text-slate-600'>{g.teacherId?.name}{g.joinedAt ? ` · ${t('joinedGroupOnLabel')} ${formatUTCDate(g.joinedAt)}` : ''}</p>
                    </div>
                    <span className='flex items-center gap-2.5 flex-shrink-0'>
                      <span className='flex items-center gap-1.5 text-muted text-xs capitalize'>
                        <span className={`w-1.5 h-1.5 rounded-full ${g.status === 'active' ? 'bg-emerald-500' : 'bg-rose-400'}`} /> {g.status}
                      </span>
                      {g.status === 'active' && (
                        <button onClick={() => handleRemoveFromGroup(g._id)} className='text-muted text-xs font-medium hover:text-rose-500 transition-colors'>{t('removeFromGroupBtn')}</button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showAddGroupModal && (
        <Modal title={t('addToGroupBtn')} onClose={() => setShowAddGroupModal(false)}>
          <form onSubmit={submitAddToGroup} className='flex flex-col gap-3'>
            <div>
              <p className='text-xs text-muted mb-1'>{t('selectGroupToAdd')}</p>
              <Select forceSearch value={addGroupId} onChange={setAddGroupId} placeholder={t('selectGroupToAdd')}
                options={availableGroups.map(g => ({
                  value: g._id, label: `${g.name ? g.name + ' · ' : ''}${g.languageId?.name}${g.levelId?.name ? ' · ' + g.levelId.name : ''} · ${g.teacherId?.name} · ${formatMoney(g.price)} · ${g.studentIds.length}/${g.capacity}`,
                }))} />
            </div>
            <div>
              {/* confirmed spec: billing starts from whichever date is actually chosen here, not
                  always today - the admin can backdate when the student really joined this group */}
              <p className='text-xs text-muted mb-1'>{t('enrolledAtLabel')}</p>
              <DatePicker value={enrolledAt} onChange={setEnrolledAt} />
            </div>
            <button type='submit' className='py-3 rounded-xl bg-accent text-white font-medium mt-1 dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10'>{t('addToGroupBtn')}</button>
          </form>
        </Modal>
      )}

      {showEditStudent && (
        <Modal title={t('edit')} onClose={() => setShowEditStudent(false)}>
          <form onSubmit={submitEditStudent} className='flex flex-col gap-3'>
            <input value={editStudentForm.name} onChange={e => setEditStudentForm({ ...editStudentForm, name: e.target.value })} placeholder={t('fullName')}
              className='px-4 py-3 rounded-xl bg-bg border border-hairline' required />
            <input value={editStudentForm.phone} onChange={e => setEditStudentForm({ ...editStudentForm, phone: e.target.value })} placeholder={t('phoneNumber')}
              className='px-4 py-3 rounded-xl bg-bg border border-hairline' required />
            <input value={editStudentForm.passportInfo} onChange={e => setEditStudentForm({ ...editStudentForm, passportInfo: e.target.value })} placeholder={t('passportIdInfo')}
              className='px-4 py-3 rounded-xl bg-bg border border-hairline' />
            <button type='submit' className='py-3 rounded-xl bg-accent text-white font-medium dark:bg-[#4F46E5] dark:hover:bg-[#5D55FA] dark:shadow-lg dark:shadow-indigo-500/10'>{t('saveChanges')}</button>
          </form>
        </Modal>
      )}

      {showPayModal && (
        <div className='fixed inset-0 z-50 bg-slate-900/20 backdrop-blur-md dark:bg-[#0B0F19]/60 dark:backdrop-blur-lg transition-all duration-300 flex items-center justify-center p-4' onClick={() => setShowPayModal(false)}>
          <div className='max-w-sm w-full bg-white dark:bg-[#161F30] rounded-2xl shadow-2xl p-6 border border-slate-100 dark:border-slate-800' onClick={e => e.stopPropagation()}>
            <p className='font-display text-lg text-[#1D1D1F] dark:text-[#F8FAFC] mb-1'>{t('recordPaymentModalTitle')}</p>
            <p className='text-muted text-sm mb-4'>{data.student.name}</p>
            <form onSubmit={submitQuickPay} className='flex flex-col gap-3'>
              <div>
                <p className='text-xs text-muted mb-1'>{t('amountLabel')}</p>
                <MoneyInput value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })}
                  className='w-full px-3 py-2.5 rounded-lg bg-bg border border-hairline text-sm' required autoFocus />
              </div>
              <div>
                <p className='text-xs text-muted mb-1'>{t('selectPaymentMethod')}</p>
                <Select value={payForm.method} onChange={(v) => setPayForm({ ...payForm, method: v })} placeholder={t('selectPaymentMethod')}
                  options={PAY_METHODS.map(m => ({ value: m, label: t(paymentMethodLabelKey(m)) }))} />
              </div>
              {data.groups.length >= 2 && (
                <div>
                  <p className='text-xs text-muted mb-1'>{t('payForGroupLabel')}</p>
                  <Select value={payForm.priorityLanguageId} onChange={(v) => setPayForm({ ...payForm, priorityLanguageId: v })} placeholder={t('payForGroupPlaceholder')}
                    options={data.groups.map(g => ({ value: String(g.languageId?._id), label: g.name ? `${g.name} · ${g.languageId?.name}` : g.languageId?.name }))} />
                  <p className='text-[11px] text-muted mt-1'>{t('payForGroupHint')}</p>
                </div>
              )}
              <div>
                <p className='text-xs text-muted mb-1'>{t('paymentDateLabel')}</p>
                <DatePicker value={payForm.date} maxDate={todayISO()} onChange={(v) => setPayForm({ ...payForm, date: v })} />
              </div>
              <div>
                <p className='text-xs text-muted mb-1'>{t('commentCol')}</p>
                <textarea value={payForm.comment} onChange={e => setPayForm({ ...payForm, comment: e.target.value })}
                  rows={2} className='w-full px-3 py-2.5 rounded-lg bg-bg border border-hairline text-sm' />
              </div>
              <button type='submit' disabled={submittingPayment}
                className='w-full bg-[#4F46E5] hover:bg-[#5D55FA] text-white font-semibold py-2.5 rounded-xl text-sm transition-all mt-4 text-center block disabled:opacity-50 flex items-center justify-center gap-2'>
                {submittingPayment && <Spinner size={14} />} {t('save')}
              </button>
            </form>
          </div>
        </div>
      )}

      {showFreezeModal && (
        <div className='fixed inset-0 z-50 bg-slate-900/20 backdrop-blur-md dark:bg-[#0B0F19]/60 dark:backdrop-blur-lg transition-all duration-300 flex items-center justify-center p-4' onClick={() => setShowFreezeModal(false)}>
          <div className='max-w-sm w-full bg-white dark:bg-[#161F30] rounded-2xl shadow-2xl p-6 border border-slate-100 dark:border-slate-800' onClick={e => e.stopPropagation()}>
            <p className='font-display text-lg text-[#1D1D1F] dark:text-[#F8FAFC] mb-1'>{t('freezeBtn')}</p>
            <p className='text-muted text-sm mb-4'>{data.student.name}</p>
            <form onSubmit={submitFreeze} className='flex flex-col gap-3'>
              <div>
                <p className='text-xs text-muted mb-1'>{t('freezeSinceDateLabel')}</p>
                <DatePicker value={freezeForm.frozenAt} maxDate={todayISO()} onChange={(v) => setFreezeForm({ ...freezeForm, frozenAt: v })} />
                <p className='text-[11px] text-muted mt-1'>{t('freezeSinceDateHint')}</p>
              </div>
              <div>
                <p className='text-xs text-muted mb-1'>{t('freezeReasonPlaceholder')}</p>
                <textarea value={freezeForm.reason} onChange={e => setFreezeForm({ ...freezeForm, reason: e.target.value })}
                  rows={2} className='w-full px-3 py-2.5 rounded-lg bg-bg border border-hairline text-sm' />
              </div>
              <button type='submit'
                className='w-full bg-[#4F46E5] hover:bg-[#5D55FA] text-white font-semibold py-2.5 rounded-xl text-sm transition-all mt-2'>
                {t('freezeBtn')}
              </button>
            </form>
          </div>
        </div>
      )}

      {printingPaymentId && <ReceiptModal paymentId={printingPaymentId} onClose={() => setPrintingPaymentId(null)} />}

      {showComments && <CommentsModal studentId={studentId} onClose={() => setShowComments(false)} />}
      {showFreezeHistory && <FreezeHistoryModal history={data.student.freezeHistory} onClose={() => setShowFreezeHistory(false)} />}
    </div>
  )
}

export default StudentProfile
