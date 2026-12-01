import React, { useContext, useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { SubDirectorContext } from '../context/SubDirectorContext.jsx'
import { formatMoney, paymentMethodLabelKey } from '../lib/format.js'
import { formatDateTime } from '../lib/date.js'
import { useLanguage } from '../i18n/LanguageContext.jsx'

// director sees everything admin sees, PLUS address/geo - only the director is allowed to see
// where a student lives. Read-only, same as before - director doesn't mutate students directly,
// that stays the branch admin's job.
const StudentProfile = () => {
  const { id: studentId } = useParams()
  const navigate = useNavigate()
  const { getStudentProfile, permanentlyDeleteStudent } = useContext(SubDirectorContext)
  const [data, setData] = useState(false)
  const { t } = useLanguage()

  useEffect(() => { getStudentProfile(studentId).then(setData) }, [studentId])

  const handlePermanentDelete = async () => {
    if (await permanentlyDeleteStudent(studentId)) navigate('/students')
  }

  if (!data) return <p className='text-muted'>{t('loading')}</p>

  return (
    <div>
      <div className='flex justify-between items-center mb-4'>
        <button onClick={() => navigate('/students')} className='text-muted text-sm'>‹ {t('back')}</button>
        <button onClick={handlePermanentDelete} className='text-red-500 text-xs font-medium'>{t('deletePermanentlyBtn')}</button>
      </div>

      <div className='flex flex-col gap-5'>
        <div>
          <p className='font-display text-2xl text-ink'>{data.student.name}</p>
          <p className='text-muted text-sm font-mono'>{data.student.phone}</p>
          <p className='text-muted text-xs mt-1'>{t('registeredOn', { date: new Date(data.student.createdAt).toLocaleDateString('en-GB'), branch: data.student.branchId?.name })}</p>
        </div>

        {data.student.passportInfo && (
          <div className='bg-bg-elevated border border-hairline rounded-xl p-4'>
            <p className='text-muted text-xs mb-1'>{t('passportIdInfo')}</p>
            <p className='text-ink text-sm'>{data.student.passportInfo}</p>
          </div>
        )}

        <div>
          <p className='text-ink font-medium mb-2'>{t('courses')}</p>
          <div className='grid grid-cols-1 sm:grid-cols-2 gap-3'>
            {/* only courses the student is CURRENTLY placed in a group for - a left course keeps its
                entry (groupId cleared) purely so the admin app's balance history can still trace what
                was ever billed for it, not something shown here as "currently taking" */}
            {data.courses.filter(c => c.groupId).map(c => (
              <div key={c._id} className='bg-bg-elevated border border-hairline rounded-xl p-4'>
                <div className='flex justify-between items-start mb-1'>
                  <p className='text-ink text-sm font-medium'>{c.languageId?.name} · {c.levelId?.name}</p>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${c.enrollmentStatus === 'active' ? 'bg-accent-soft text-accent dark:bg-[#1E1B4B] dark:text-[#818CF8]' : 'bg-hairline text-muted'}`}>{c.enrollmentStatus === 'active' ? t('active') : t('unpaid')}</span>
                </div>
                <p className='text-muted text-xs'>
                  {t('priceBalanceLine', { price: c.price !== null ? formatMoney(c.price) : '—' })} ·{' '}
                  <span className={c.owed > 0 ? 'text-rose-600 font-medium' : ''}>{t('courseBalanceLine', { balance: c.owed > 0 ? `-${formatMoney(c.owed)}` : formatMoney(0) })}</span>
                </p>
              </div>
            ))}
            {data.courses.filter(c => c.groupId).length === 0 && <p className='text-muted text-sm col-span-2'>{t('noCoursesYetPlain')}</p>}
          </div>
        </div>

        <div className='bg-bg-elevated border border-hairline rounded-xl p-4'>
          <p className='text-muted text-xs mb-1'>{t('address')}</p>
          <p className='text-ink'>{data.student.address || '—'}</p>
          {data.student.geo?.lat && (
            <p className='text-muted text-xs mt-1 font-mono'>{data.student.geo.lat.toFixed(5)}, {data.student.geo.lng.toFixed(5)}</p>
          )}
        </div>

        <div>
          <p className='text-ink font-medium mb-2'>{t('paymentHistory')}</p>
          <div className='flex flex-col gap-3'>
            {data.payments.map(p => (
              <div key={p._id} onClick={() => navigate('/finance/payments/' + p._id)}
                className={`flex flex-wrap justify-between items-center gap-2 text-sm bg-bg-elevated border border-hairline rounded-lg px-3 py-2 cursor-pointer hover:bg-bg transition-colors ${p.refunded ? 'opacity-50' : ''}`}>
                <span className='text-muted'>{t('paymentLine', { date: formatDateTime(p.date), admin: p.adminId?.name })}</span>
                <span className='flex flex-wrap items-center gap-2'>
                  <span className='text-xs font-medium px-2 py-1 rounded-full bg-hairline text-muted'>{t(paymentMethodLabelKey(p.method))}</span>
                  <span className='font-mono text-accent'>+{formatMoney(p.amount)}</span>
                  {p.refunded && <span className='text-xs font-medium px-2 py-1 rounded-full bg-hairline text-muted'>{t('refundedBadge')}</span>}
                </span>
              </div>
            ))}
            {data.payments.length === 0 && <p className='text-muted text-sm'>{t('noPaymentsYetPlain')}</p>}
          </div>
        </div>

        <div>
          <p className='text-ink font-medium mb-2'>{t('examResults')}</p>
          <div className='flex flex-col gap-3'>
            {data.examAttempts?.map(a => (
              <div key={a._id} className='flex flex-wrap justify-between gap-2 text-sm bg-bg-elevated border border-hairline rounded-lg px-3 py-2'>
                <span className='text-muted'>{a.examId?.languageId?.name} · {a.examId?.levelId?.name} · {t('attemptHash', { n: a.attemptNumber })}</span>
                <span className={a.passed ? 'text-accent font-mono' : 'text-red-500 font-mono'}>{a.score}%</span>
              </div>
            ))}
            {(!data.examAttempts || data.examAttempts.length === 0) && <p className='text-muted text-sm'>{t('noExamsYetPlain')}</p>}
          </div>
        </div>

        <div>
          <p className='text-ink font-medium mb-2'>{t('groupHistory')}</p>
          <div className='flex flex-col gap-3'>
            {data.groups.map(g => (
              <div key={g._id} className='flex flex-wrap justify-between gap-2 text-sm bg-bg-elevated border border-hairline rounded-lg px-3 py-2'>
                <span className='text-ink'>{g.name ? `${g.name} · ` : ''}{g.languageId?.name} · {g.levelId?.name} · {g.teacherId?.name}</span>
                <span className='text-muted'>{g.status}</span>
              </div>
            ))}
            {data.groups.length === 0 && <p className='text-muted text-sm'>{t('notPlacedYet')}</p>}
          </div>
        </div>

        {data.student.notes && (
          <div>
            <p className='text-ink font-medium mb-2'>{t('notesLabel')}</p>
            <div className='bg-bg-elevated border border-hairline rounded-xl p-4'>
              <p className='text-ink text-sm whitespace-pre-wrap'>{data.student.notes}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default StudentProfile
