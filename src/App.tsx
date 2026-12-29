import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth'
import { auth, db, isFirebaseConfigured } from './firebase'
import { registerPushDevice } from './push'
import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore'
import {
  Activity, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Clock3, Heart,
  House, Moon, PawPrint, Pill, Plus, Scale, Scissors, Settings2, Sparkles,
  Stethoscope, Sun, UserRound, Trash2, Camera,
} from 'lucide-react'

type Tab = 'Home' | 'Meds' | 'Calendar' | 'Care' | 'Profile'
type EventKind = 'Medication' | 'Dental care' | 'Grooming' | 'Vet visit' | 'Other'
type CareEvent = { id: string; title: string; date: string; time?: string; kind: EventKind; note?: string; done?: boolean }
type DoseEntry = { id: string; date: string; estimated?: boolean }
type Medication = { id: string; name: string; intervalDays: number; lastGiven: string; doseHistory: DoseEntry[]; note?: string }
type WeightEntry = { id: string; date: string; value: number }
const STORE = 'ellie-pet-care-v2'
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const plusDays = (date: string, days: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate()+days); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const daysBetween = (from: string, to: string) => Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86400000)
const relativeDayLabel = (date: string) => {
  const days = daysBetween(todayISO(), date)
  if (days === 1) return 'Tomorrow'
  if (days > 1) return `In ${days} days`
  return 'Today'
}
const plusMonths = (date: string, months: number) => {
  const [year, month, day] = date.split('-').map(Number)
  const target = new Date(year, month - 1 + months, 1, 12)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, lastDay))
  return `${target.getFullYear()}-${String(target.getMonth()+1).padStart(2,'0')}-${String(target.getDate()).padStart(2,'0')}`
}
const nextMedicationDate = (med: Medication): string | null => {
  const history = [...(med.doseHistory || [])].sort((a, b) => a.date.localeCompare(b.date))
  const lastDate = history[history.length - 1]?.date || med.lastGiven
  if (!lastDate) return null
  if (med.id === 'simparica') {
    const doseCount = Math.max(history.length, med.lastGiven ? 1 : 0)
    return plusMonths(lastDate, doseCount % 2 === 1 ? 1 : 2)
  }
  if (med.id === 'guard-m' || med.id === 'drontal') return plusMonths(lastDate, 3)
  return plusDays(lastDate, med.intervalDays)
}
const medicationScheduleLabel = (med: Medication) => {
  if (med.id === 'simparica') return '2 months on · 1 month pause'
  if (med.id === 'guard-m') return 'Every 3 months · Simparica pause month'
  if (med.id === 'drontal') return 'Every 3 calendar months'
  return `Every ${med.intervalDays} days`
}
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2,8)}`
const initialMeds: Medication[] = [
  { id: 'simparica', name: 'Simparica', intervalDays: 60, lastGiven: '', doseHistory: [] },
  { id: 'guard-m', name: 'Guard M', intervalDays: 90, lastGiven: '', doseHistory: [] },
  { id: 'drontal', name: 'Drontal', intervalDays: 90, lastGiven: '', doseHistory: [] },
]
const estimatedDoseDates: Record<string, string[]> = {
  simparica: ['2025-12-21', '2026-01-21', '2026-03-21', '2026-04-21', '2026-06-21', '2026-07-21', '2026-09-21', '2026-10-21', '2026-12-21'],
  'guard-m': ['2025-11-21', '2026-02-21', '2026-05-21', '2026-08-21', '2026-11-21'],
  drontal: ['2026-01-06', '2026-04-06', '2026-07-06', '2026-10-06'],
}
function addEstimatedMedicationHistory(source: typeof defaultData): typeof defaultData {
  let changed = false
  const meds = source.meds.map(med => {
    const dates = estimatedDoseDates[med.id]
    if (!dates?.length) return med
    const existing = new Set((med.doseHistory || []).map(dose => dose.date))
    const additions = dates
      .filter(date => !existing.has(date))
      .map(date => ({ id: `estimated-${med.id}-${date}`, date, estimated: true }))
    if (!additions.length) return med
    changed = true
    const doseHistory = [...(med.doseHistory || []), ...additions].sort((a, b) => a.date.localeCompare(b.date))
    return { ...med, doseHistory, lastGiven: doseHistory[doseHistory.length - 1]?.date || med.lastGiven }
  })
  return changed ? { ...source, meds } : source
}
const DEFAULT_PHOTO = '/ellie-photo.webp'
const defaultData = { events: [] as CareEvent[], meds: initialMeds, weights: [] as WeightEntry[], photo: DEFAULT_PHOTO, teethDone: '', teethHistory: [] as string[] }
function loadData(): typeof defaultData {
  try {
    const raw = localStorage.getItem(STORE)
    if (raw) {
      const parsed = JSON.parse(raw)
      const meds = Array.isArray(parsed.meds) ? parsed.meds.map((m: Partial<Medication>) => ({
        ...m,
        doseHistory: Array.isArray(m.doseHistory) ? m.doseHistory : (m.lastGiven ? [{ id: `legacy-${m.id}`, date: m.lastGiven }] : []),
      })) : initialMeds
      return { ...defaultData, ...parsed, meds, teethHistory: Array.isArray(parsed.teethHistory) ? parsed.teethHistory : (parsed.teethDone ? [parsed.teethDone] : []) }
    }
  } catch { /* use defaults if stored data is unreadable */ }
  return defaultData
}
function formatDate(s: string) { if (!s) return 'Not set'; return new Date(`${s}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) }
function monthLabel(d: Date) { return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) }
function GlassCard({ children, className = '' }: { children: ReactNode; className?: string }) { return <section className={`glass-card ${className}`}>{children}</section> }
function Page({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) { return <div className="page-view"><div className="page-heading"><h1>{title}</h1><p>{subtitle}</p></div>{children}</div> }

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushStatus, setPushStatus] = useState('')
  const [data, setData] = useState(loadData)
  const [storageWarning, setStorageWarning] = useState(false)
  const [cloudReady, setCloudReady] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const cloudReadyRef = useRef(false)
  const lastCloudJson = useRef('')
  const pendingCloudJson = useRef<string | null>(null)
  const [tab, setTab] = useState<Tab>('Home')
  const [dark, setDark] = useState(false)
  const [month, setMonth] = useState(() => new Date())
  const [selectedDate, setSelectedDate] = useState(todayISO())
  const [showEventForm, setShowEventForm] = useState(false)
  const [eventTitle, setEventTitle] = useState('')
  const [eventDate, setEventDate] = useState(todayISO())
  const [eventTime, setEventTime] = useState('09:00')
  const [eventKind, setEventKind] = useState<EventKind>('Other')
  const [eventNote, setEventNote] = useState('')
  const [showMedForm, setShowMedForm] = useState(false)
  const [medName, setMedName] = useState('')
  const [medInterval, setMedInterval] = useState('60')
  const [medLastGiven, setMedLastGiven] = useState('')
  const [medFormMessage, setMedFormMessage] = useState('')
  const [weightInput, setWeightInput] = useState('')
  const [weightDateInput, setWeightDateInput] = useState(todayISO())
  const [showWeightForm, setShowWeightForm] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!auth) { setAuthReady(true); return }
    return onAuthStateChanged(auth, nextUser => { setUser(nextUser); setAuthReady(true) })
  }, [])

  const enablePushNotifications = async () => {
    if (!user) return
    setPushBusy(true)
    setPushStatus('')
    try {
      const result = await registerPushDevice(user.uid)
      setPushStatus(result.message)
    } catch (error) {
      console.error('Push registration failed:', error)
      setPushStatus('Could not register this device. Check the VAPID key and browser permissions, then try again.')
    } finally {
      setPushBusy(false)
    }
  }

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault()
    if (!auth) return
    setAuthBusy(true); setAuthError('')
    try { await signInWithEmailAndPassword(auth, email.trim(), password); setPassword('') }
    catch { setAuthError('Could not sign in. Check your email and password, then try again.') }
    finally { setAuthBusy(false) }
  }

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify(data)); setStorageWarning(false) }
    catch { setStorageWarning(true) }
  }, [data])

  useEffect(() => {
    cloudReadyRef.current = cloudReady
  }, [cloudReady])

  useEffect(() => {
    const firestore = db
    if (!user || !firestore) {
      setCloudReady(false)
      cloudReadyRef.current = false
      setSyncMessage('')
      return
    }

    let active = true
    let unsubscribe: (() => void) | undefined
    const recordRef = doc(firestore, 'users', user.uid, 'appData', 'main')
    setCloudReady(false)
    cloudReadyRef.current = false
    setSyncMessage('Connecting to cloud…')

    const connect = async () => {
      try {
        const initialLocalData = loadData()
        const initial = await runTransaction<typeof defaultData>(firestore, async transaction => {
          const snapshot = await transaction.get(recordRef)
          const storedData = snapshot.exists()
            ? snapshot.data().data as typeof defaultData
            : initialLocalData
          const migratedData = addEstimatedMedicationHistory({
            ...defaultData,
            ...storedData,
            meds: Array.isArray(storedData.meds) ? storedData.meds : defaultData.meds,
          })
          if (!snapshot.exists() || migratedData !== storedData) {
            transaction.set(recordRef, { data: migratedData, updatedAt: serverTimestamp() })
          }
          return migratedData
        })
        if (!active) return
        setData({ ...defaultData, ...initial })
        lastCloudJson.current = JSON.stringify(initial)
        setCloudReady(true)
        cloudReadyRef.current = true
        setSyncMessage('Synced')
        unsubscribe = onSnapshot(recordRef, snapshot => {
          if (!active || !snapshot.exists()) return
          const remoteData = snapshot.data().data as typeof defaultData
          const remoteJson = JSON.stringify(remoteData)
          // Do not let an older snapshot overwrite a newer local edit awaiting upload.
          if (pendingCloudJson.current && remoteJson !== pendingCloudJson.current) {
            setSyncMessage('Saving…')
            return
          }
          if (remoteJson !== lastCloudJson.current) {
            lastCloudJson.current = remoteJson
            setData({ ...defaultData, ...remoteData })
          }
          if (pendingCloudJson.current === remoteJson) pendingCloudJson.current = null
          setSyncMessage('Synced')
        }, () => setSyncMessage('Cloud sync error'))
      } catch (error) {
        console.error('Firestore connection failed:', error)
        if (active) setSyncMessage('Cloud connection failed')
      }
    }

    void connect()
    return () => { active = false; unsubscribe?.() }
  }, [user])

  useEffect(() => {
    const firestore = db
    if (!user || !firestore || !cloudReady) return
    const json = JSON.stringify(data)
    if (json === lastCloudJson.current) return
    pendingCloudJson.current = json
    setSyncMessage('Saving…')
    const timeout = window.setTimeout(async () => {
      try {
        await runTransaction(firestore, async transaction => {
          const recordRef = doc(firestore, 'users', user.uid, 'appData', 'main')
          transaction.set(recordRef, { data, updatedAt: serverTimestamp() })
        })
        lastCloudJson.current = json
        if (pendingCloudJson.current === json) pendingCloudJson.current = null
        setSyncMessage('Synced')
      } catch (error) {
        console.error('Firestore save failed:', error)
        if (pendingCloudJson.current === json) pendingCloudJson.current = null
        setSyncMessage('Cloud save failed')
      }
    }, 350)
    return () => window.clearTimeout(timeout)
  }, [data, user, cloudReady])
  const update = (patch: Partial<typeof data>) => setData((d: typeof data) => ({ ...d, ...patch }))
  const medicationEvents = useMemo<CareEvent[]>(() => data.meds.flatMap(m => {
    const firstDue = nextMedicationDate(m)
    if (!firstDue) return []
    const dates: string[] = []
    let due = firstDue
    for (let index = 0; index < 6; index++) {
      dates.push(due)
      if (m.id === 'simparica') {
        const previousDoseCount = Math.max((m.doseHistory || []).length, m.lastGiven ? 1 : 0) + index
        due = plusMonths(due, previousDoseCount % 2 === 1 ? 2 : 1)
      } else if (m.id === 'guard-m' || m.id === 'drontal') {
        due = plusMonths(due, 3)
      } else {
        due = plusDays(due, m.intervalDays)
      }
    }
    return dates.map((date, index) => ({
      id: `next-${m.id}-${index}`,
      title: m.name,
      date,
      kind: 'Medication' as EventKind,
      note: date < todayISO() ? 'Overdue dose' : 'Scheduled dose',
    }))
  }), [data.meds])
  const doseEvents = useMemo(() => data.meds.flatMap(m => m.doseHistory.map(d => ({
    id: `dose-${m.id}-${d.id}`, title: m.name, date: d.date, kind: 'Medication' as EventKind, note: d.estimated ? 'Estimated historical dose' : 'Dose recorded', done: true,
  }))), [data.meds])
  const dentalHistorySorted = [...data.teethHistory].sort()
  const dentalLastDate = dentalHistorySorted[dentalHistorySorted.length - 1]
  const dentalNextDate = dentalLastDate ? plusDays(dentalLastDate, 2) : todayISO()
  const dentalDueToday = dentalNextDate <= todayISO() && !data.teethHistory.includes(todayISO())
  const todayCareEvents = data.events.filter(event => event.date === todayISO() && !event.done)
  const scheduledDentalEvent: CareEvent[] = dentalNextDate > todayISO()
    ? [{ id: 'next-dental-care', title: 'Teeth cleaning', date: dentalNextDate, kind: 'Dental care', note: 'Every 2 days' }]
    : []
  const allEvents = useMemo(() => [...data.events, ...doseEvents, ...medicationEvents], [data.events, doseEvents, medicationEvents])
  const selectedEvents = allEvents.filter(e => e.date === selectedDate).sort((a,b) => a.title.localeCompare(b.title))
  const dueMeds = data.meds.filter(m => {
    const nextDue = nextMedicationDate(m)
    return nextDue !== null && nextDue <= todayISO() && !m.doseHistory.some(d => d.date === todayISO())
  }).sort((a,b) => (nextMedicationDate(a) || '').localeCompare(nextMedicationDate(b) || ''))
  const todayCareCount = (dentalDueToday ? 1 : 0) + dueMeds.length + todayCareEvents.length
  const upcoming = [...data.events.filter(event => !event.done && event.date > todayISO()),
    ...medicationEvents.filter(event => event.date > todayISO()),
    ...scheduledDentalEvent]
    .sort((a,b) => a.date.localeCompare(b.date))
    .filter((event, index, list) => list.findIndex(item => item.id === event.id) === index)
    .slice(0,5)
  const nav: { name: Tab; icon: typeof House }[] = [ { name: 'Home', icon: House }, { name: 'Meds', icon: Pill }, { name: 'Calendar', icon: CalendarDays }, { name: 'Care', icon: Heart }, { name: 'Profile', icon: UserRound } ]
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const offset = (firstDay.getDay() + 6) % 7
  const daysInMonth = new Date(month.getFullYear(), month.getMonth()+1, 0).getDate()
  const calendarCells = [...Array(offset).fill(null), ...Array.from({length: daysInMonth}, (_,i) => i+1)]
  const saveEvent = (e: FormEvent) => { e.preventDefault(); if (!eventTitle.trim()) return; update({ events: [...data.events, { id: uid(), title: eventTitle.trim(), date: eventDate, time: eventTime, kind: eventKind, note: eventNote.trim() }] }); setSelectedDate(eventDate); setMonth(new Date(`${eventDate}T12:00:00`)); setShowEventForm(false); setEventTitle(''); setEventNote('') }
  const addMedication = (e: FormEvent) => {
    e.preventDefault()
    const name = medName.trim()
    const interval = Number(medInterval)
    if (!name || !Number.isInteger(interval) || interval < 1) {
      setMedFormMessage('Enter a medication name and a valid interval of at least 1 day.')
      return
    }
    const medication: Medication = {
      id: uid(),
      name,
      intervalDays: interval,
      lastGiven: medLastGiven,
      doseHistory: medLastGiven ? [{ id: uid(), date: medLastGiven }] : [],
    }
    setData(current => ({ ...current, meds: [...current.meds, medication] }))
    setMedName('')
    setMedLastGiven('')
    setMedFormMessage('')
    setShowMedForm(false)
  }
  const saveWeight = (e: FormEvent) => { e.preventDefault(); const value = Number(weightInput); if (!(value > 0) || !weightDateInput) return; update({ weights: [...data.weights, { id: uid(), date: weightDateInput, value }].sort((a,b) => a.date.localeCompare(b.date)) }); setWeightInput(''); setWeightDateInput(todayISO()); setShowWeightForm(false) }
  const markGiven = (med: Medication) => {
    const today = todayISO()
    const current = data.meds.find(m => m.id === med.id)
    if (!current || current.doseHistory.some(d => d.date === today)) return
    const entry = { id: uid(), date: today }
    update({ meds: data.meds.map(m => m.id === med.id ? { ...m, lastGiven: today, doseHistory: [...m.doseHistory, entry] } : m) })
  }
  const toggleTeeth = () => {
    const today = todayISO()
    if (data.teethHistory.includes(today)) return
    const teethHistory = [...data.teethHistory, today].sort()
    update({ teethHistory, teethDone: today })
  }
  const markEventDone = (eventId: string) => {
    update({ events: data.events.map(event => event.id === eventId ? { ...event, done: true } : event) })
  }
  const handlePhoto = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return
    const image = new Image()
    const reader = new FileReader()
    reader.onload = () => {
      image.onload = () => {
        const maxSide = 1000
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        update({ photo: canvas.toDataURL('image/jpeg', 0.78) })
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }
  const latestWeight = [...data.weights].sort((a,b) => b.date.localeCompare(a.date))[0]
  const weightSeries = [...data.weights].sort((a,b) => a.date.localeCompare(b.date)).slice(-8)
  const weightValues = weightSeries.map(w => w.value)
  const weightMin = weightValues.length ? Math.min(...weightValues) - 0.15 : 0
  const weightMax = weightValues.length ? Math.max(...weightValues) + 0.15 : 1
  const weightPoints = weightSeries.map((w,i) => { const x = weightSeries.length === 1 ? 50 : 12 + i * (276 / (weightSeries.length - 1)); const y = 82 - ((w.value - weightMin) / Math.max(0.01, weightMax - weightMin)) * 64; return `${x},${y}` }).join(' ')

  if (!authReady) return <main className="app-shell"><div className="app-content"><section className="glass-card" style={{marginTop:'25vh',padding:28,textAlign:'center'}}>Loading Ellie…</section></div></main>
  if (!isFirebaseConfigured || !auth) return <main className="app-shell"><div className="app-content"><section className="glass-card" style={{marginTop:'20vh',padding:28}}><div className="eyebrow">PET CARE COMPANION</div><h1>ellie<span>.</span></h1><p>Firebase is not configured. Check your local .env.local settings and restart the development server.</p></section></div></main>
  if (!user) return <main className={dark ? 'app-shell dark' : 'app-shell'}><div className="ambient ambient-one"/><div className="ambient ambient-two"/><div className="app-content"><section className="glass-card" style={{maxWidth:420,margin:'18vh auto 0',padding:28}}><div className="eyebrow">PET CARE COMPANION</div><div className="brand">ellie<span>.</span></div><h2>Welcome back</h2><p>Sign in to access Ellie's care records.</p><form className="inline-form" onSubmit={handleSignIn}><label>Email</label><input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/><label>Password</label><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/><button className="primary-button" disabled={authBusy}>{authBusy?'Signing in…':'Sign in'}</button>{authError && <p className="page-note" role="alert">{authError}</p>}</form><p className="page-note">Account creation is disabled in the app. Use the shared account created in Firebase Console.</p></section></div></main>
  return <main className={dark ? 'app-shell dark' : 'app-shell'}>
    <div className="ambient ambient-one"/><div className="ambient ambient-two"/>
    <div className="app-content">
      <header className="topbar"><div><div className="eyebrow">PET CARE COMPANION</div><div className="brand">ellie<span>.</span></div></div><button className="icon-button glass-surface" aria-label="Toggle theme" onClick={() => setDark(!dark)}>{dark ? <Sun size={19}/> : <Moon size={19}/>}</button></header>
      {tab === 'Home' && <>
        <section className="hero"><img src={data.photo || DEFAULT_PHOTO} alt="Ellie the Miniature Schnauzer" onError={e => { const img=e.currentTarget; if (img.src !== new URL(DEFAULT_PHOTO, window.location.href).href) img.src=DEFAULT_PHOTO }}/><div className="hero-shade"/><div className="hero-copy"><span className="hero-kicker">YOUR LITTLE COMPANION</span><h1>Hello, Ellie.</h1><p>Let's take care of you today.</p></div><div className="hero-glass-mark"><PawPrint size={17}/></div></section>
        <div className="section-heading"><div><span className="eyebrow">A LITTLE ROUTINE</span><h2>Today's care</h2></div><span className="date-chip">{formatDate(todayISO())}</span></div>
        {todayCareCount > 0 ? <GlassCard className="routine-card">
          {dentalDueToday && <div className="routine-row"><div className="feature-icon sage"><Sparkles size={19}/></div><div className="row-copy"><strong>Teeth cleaning</strong><small>{dentalNextDate < todayISO() ? `Overdue since ${formatDate(dentalNextDate)} · every 2 days` : 'Due today · every 2 days'}</small></div><button className="small-action done" onClick={toggleTeeth}><CircleCheck size={14}/> Done</button></div>}
          {dentalDueToday && (dueMeds.length > 0 || todayCareEvents.length > 0) && <div className="soft-divider"/>}
          {dueMeds.map((med) => {
            const due = nextMedicationDate(med) || todayISO()
            const overdueDays = Math.max(0, daysBetween(due, todayISO()))
            return <div className="routine-row" key={med.id}>
              <div className="feature-icon sand"><Pill size={18}/></div>
              <div className="row-copy"><strong>{med.name}</strong><small>{overdueDays > 0 ? `Overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} · due ${formatDate(due)}` : 'Due today'}</small></div>
              <button className="small-action" onClick={() => markGiven(med)}>Given</button>
            </div>
          })}
          {todayCareEvents.map((event) => <div className="routine-row" key={event.id}>
            <div className="feature-icon lavender"><CalendarDays size={18}/></div>
            <div className="row-copy"><strong>{event.title}</strong><small>{event.kind}{event.time ? ` · ${event.time}` : ''}{event.note ? ` · ${event.note}` : ''}</small></div>
            <button className="small-action" onClick={() => markEventDone(event.id)}>Done</button>
          </div>)}
        </GlassCard> : <GlassCard className="routine-card"><p className="page-note">Nothing scheduled for today. Ellie is all caught up.</p></GlassCard>}
        {storageWarning && <p className="page-note">Could not save changes in this browser. Storage may be full; try using a smaller photo.</p>}
        <div className="section-heading health-heading"><div><span className="eyebrow">A HEALTHY LITTLE HABIT</span><h2>Health overview</h2></div><span className="week-chip"><Activity size={13}/> Weekly</span></div>
        <GlassCard className="weight-card"><div className="weight-topline"><div className="weight-title"><div className="feature-icon sage"><Scale size={19}/></div><div><strong>Weight tracker</strong><small>Weekly measurement</small></div></div><button className="text-link" onClick={() => setTab('Profile')}>History <ChevronRight size={14}/></button></div><div className="weight-reading"><div><div className="weight-number">{latestWeight ? latestWeight.value.toFixed(2) : '—'}<span> kg</span></div><small>{latestWeight ? `Last recorded · ${formatDate(latestWeight.date)}` : 'No measurements recorded yet'}</small></div><div className="weight-change"><span className="change-dot"/> Real records</div></div>{weightSeries.length > 0 ? <div className="weight-chart-wrap"><div className="weight-chart-heading"><span>Weight history</span><small>Last {weightSeries.length} records</small></div><svg className="weight-chart" viewBox="0 0 300 100" role="img" aria-label="Weight history chart"><line x1="8" y1="82" x2="292" y2="82"/><line x1="8" y1="50" x2="292" y2="50"/><line x1="8" y1="18" x2="292" y2="18"/>{weightSeries.length > 1 && <polyline points={weightPoints} />}{weightSeries.map((w,i) => { const x=weightSeries.length===1?150:12+i*(276/(weightSeries.length-1)); const y=82-((w.value-weightMin)/Math.max(0.01,weightMax-weightMin))*64; return <circle key={w.id} cx={x} cy={y} r="4"><title>{`${w.value.toFixed(2)} kg · ${formatDate(w.date)}`}</title></circle> })}</svg><div className="weight-chart-labels"><span>{formatDate(weightSeries[0].date)}</span><span>{formatDate(weightSeries[weightSeries.length-1].date)}</span></div></div> : <div className="weight-empty-chart"><Activity size={18}/><span>Your weight trend will appear here after the first measurement.</span></div>}<div className="weight-footer"><div><Clock3 size={15}/><span>Next weigh-in</span><strong>Weekly</strong></div><button className="add-weight" onClick={() => setShowWeightForm(!showWeightForm)}><Plus size={16}/> Add weight</button></div>{showWeightForm && <form className="inline-form" onSubmit={saveWeight}><label>Measurement date</label><input type="date" value={weightDateInput} onChange={e => setWeightDateInput(e.target.value)} required/><label>New measurement (kg)</label><div className="form-row"><input type="number" min="0.1" max="100" step="0.01" value={weightInput} onChange={e => setWeightInput(e.target.value)} required placeholder="e.g. 6.70"/><button className="primary-button">Save</button></div></form>}</GlassCard>
        <div className="section-heading coming-heading"><div><span className="eyebrow">ON YOUR RADAR</span><h2>Coming up</h2></div><button className="text-link" onClick={() => setTab('Calendar')}>Calendar <ChevronRight size={14}/></button></div>
        <GlassCard className="coming-card">{upcoming.length ? upcoming.map(ev => <div className="routine-row" key={ev.id}><div className="feature-icon lavender"><CalendarDays size={18}/></div><div className="row-copy"><strong>{ev.title}</strong><small>{relativeDayLabel(ev.date)} · {formatDate(ev.date)}{ev.time ? ` · ${ev.time}` : ''} · {ev.kind}{ev.note ? ` · ${ev.note}` : ''}</small></div></div>) : <p className="page-note">No upcoming events.</p>}</GlassCard>
      </>}
      {tab === 'Meds' && <Page title="Medications" subtitle="Medication schedule and dose history.">
        {data.meds.map(m => <GlassCard className="list-card" key={m.id}><div className="list-card-top"><div className="feature-icon sand"><Pill size={20}/></div><div className="row-copy"><strong>{m.name}</strong><small>{medicationScheduleLabel(m)} · {m.doseHistory.length} recorded doses</small></div><button className="small-action" onClick={() => update({ meds: data.meds.filter(x => x.id !== m.id) })} aria-label={`Delete ${m.name}`}><Trash2 size={15}/></button></div><div className="soft-divider"/><div className="detail-line"><span>Last given</span><strong>{formatDate(m.lastGiven)}</strong></div><div className="detail-line"><span>Next dose</span><strong>{m.lastGiven ? formatDate(nextMedicationDate(m) || '') : 'Add last dose date'}</strong></div>{!m.lastGiven && <label className="inline-date">Last given date<input type="date" value={m.lastGiven} onChange={e => update({ meds: data.meds.map(x => x.id === m.id ? {...x,lastGiven:e.target.value} : x) })}/></label>}<button className="primary-button full-button" disabled={m.doseHistory.some(d => d.date === todayISO())} onClick={() => markGiven(m)}><CircleCheck size={15}/> {m.doseHistory.some(d => d.date === todayISO()) ? 'Given today' : 'Mark as given today'}</button><div className="dose-history"><strong>Recent dose history</strong>{m.doseHistory.length ? [...m.doseHistory].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5).map(d=><div className="detail-line" key={d.id}><span>{formatDate(d.date)}</span><strong>{d.estimated ? 'Estimated' : 'Given'}</strong></div>) : <p className="page-note">No dose history recorded.</p>}</div></GlassCard>)}
        <button className="add-weight add-wide" onClick={() => { setMedFormMessage(''); setShowMedForm(!showMedForm) }}><Plus size={16}/> Add medication</button>
        {showMedForm && <GlassCard><form className="inline-form" onSubmit={addMedication}><label>Medication name</label><input value={medName} onChange={e => setMedName(e.target.value)} required placeholder="Medication name"/><label>Repeat interval (days)</label><input type="number" min="1" value={medInterval} onChange={e => setMedInterval(e.target.value)} required/><label>Last given date (optional)</label><input type="date" value={medLastGiven} onChange={e => setMedLastGiven(e.target.value)}/><button type="submit" className="primary-button">Save medication</button>{medFormMessage && <p className="page-note" role="alert">{medFormMessage}</p>}</form></GlassCard>}
        <p className="page-note">Intervals are scheduling helpers, not veterinary instructions. Confirm each medication's correct schedule with its label or veterinarian.</p>
      </Page>}
      {tab === 'Calendar' && <Page title="Calendar" subtitle="Medication dates and every important care event.">
        <GlassCard className="calendar-card"><div className="calendar-title"><button className="calendar-nav" onClick={() => setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft size={18}/></button><strong>{monthLabel(month)}</strong><button className="calendar-nav" onClick={() => setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight size={18}/></button></div><div className="calendar-grid">{['M','T','W','T','F','S','S'].map((d,i)=><span className="weekday" key={`${d}${i}`}>{d}</span>)}{calendarCells.map((day,i) => { if (!day) return <span key={`blank-${i}`}/>; const date = `${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`; const has = allEvents.some(e=>e.date===date); return <button key={date} className={`calendar-day ${date===selectedDate?'selected':''} ${has?'has-event':''}`} onClick={()=>setSelectedDate(date)}>{day}<i/></button> })}</div><div className="calendar-legend"><span><i className="legend-dot medication-dot"/> Medication / event</span><span><i className="legend-dot selected-dot"/> Selected day</span></div></GlassCard>
        <div className="section-heading"><div><span className="eyebrow">SELECTED DAY</span><h2>{formatDate(selectedDate)}</h2></div><button className="small-action" onClick={()=>{setEventDate(selectedDate);setShowEventForm(!showEventForm)}}><Plus size={14}/> Add event</button></div>
        {showEventForm && <GlassCard><form className="inline-form" onSubmit={saveEvent}><label>Event name</label><input value={eventTitle} onChange={e=>setEventTitle(e.target.value)} required placeholder="e.g. Vet appointment"/><label>Date</label><input type="date" value={eventDate} onChange={e=>setEventDate(e.target.value)} required/><label>Time</label><input type="time" value={eventTime} onChange={e=>setEventTime(e.target.value)} required/><label>Category</label><select value={eventKind} onChange={e=>setEventKind(e.target.value as EventKind)}><option>Medication</option><option>Dental care</option><option>Grooming</option><option>Vet visit</option><option>Other</option></select><label>Notes (optional)</label><input value={eventNote} onChange={e=>setEventNote(e.target.value)} placeholder="Details"/><div className="form-row"><button type="button" className="small-action" onClick={()=>setShowEventForm(false)}>Cancel</button><button className="primary-button">Save event</button></div></form></GlassCard>}
        <GlassCard className="list-card"><strong>Events on this day</strong>{selectedEvents.length ? selectedEvents.map(ev=><div className="event-row" key={ev.id}><div className="feature-icon sand">{ev.kind==='Medication'?<Pill size={18}/>:ev.kind==='Vet visit'?<Stethoscope size={18}/>:ev.kind==='Grooming'?<Scissors size={18}/>:<CalendarDays size={18}/>}</div><div className="row-copy"><strong>{ev.title}</strong><small>{ev.kind}{ev.note?` · ${ev.note}`:''}</small></div>{ev.id.startsWith('next-') ? <span className="demo-pill">Scheduled</span> : ev.id.startsWith('dose-') ? <span className="demo-pill">{ev.note === 'Estimated historical dose' ? 'Estimated' : 'Given'}</span> : <button className="small-action" onClick={()=>update({events:data.events.filter(x=>x.id!==ev.id)})} aria-label="Delete event"><Trash2 size={14}/></button>}</div>) : <p className="page-note">Nothing planned for this date. Add an event or set a last-dose date in Medications.</p>}</GlassCard>
      </Page>}
      {tab === 'Care' && <Page title="Care & wellness" subtitle="Every little detail matters."><GlassCard className="care-option"><div className="feature-icon sage"><Sparkles size={20}/></div><div className="row-copy"><strong>Dental care</strong><small>Every 2 days · {data.teethHistory.length} recorded cleanings</small></div><span className="demo-pill">Routine</span></GlassCard><GlassCard className="list-card"><strong>Dental care history</strong>{data.teethHistory.length ? [...data.teethHistory].sort((a,b)=>b.localeCompare(a)).map(d=><div className="detail-line" key={d}><span>{formatDate(d)}</span><strong>Completed</strong></div>) : <p className="page-note">No dental care entries yet.</p>}</GlassCard><GlassCard className="care-option"><div className="feature-icon sand"><Scissors size={20}/></div><div className="row-copy"><strong>Grooming</strong><small>Visits and salon history</small></div><button className="small-action" onClick={()=>{setTab('Calendar');setEventKind('Grooming');setEventTitle('Grooming');setShowEventForm(true)}}>Add visit</button></GlassCard><GlassCard className="care-option"><div className="feature-icon lavender"><Stethoscope size={20}/></div><div className="row-copy"><strong>Veterinary visits</strong><small>Appointments and medical history</small></div><button className="small-action" onClick={()=>{setTab('Calendar');setEventKind('Vet visit');setEventTitle('Vet visit');setShowEventForm(true)}}>Add visit</button></GlassCard></Page>}
      {tab === 'Profile' && <Page title="Ellie's profile" subtitle="A little profile for your best friend."><GlassCard className="profile-card"><button className="profile-photo-button" onClick={()=>photoInput.current?.click()}><img className="profile-photo" src={data.photo || DEFAULT_PHOTO} alt="Ellie" onError={e => { const img=e.currentTarget; if (img.src !== new URL(DEFAULT_PHOTO, window.location.href).href) img.src=DEFAULT_PHOTO }}/><span><Camera size={14}/> Change photo</span></button><input ref={photoInput} type="file" accept="image/*" hidden onChange={e=>handlePhoto(e.target.files?.[0])}/><h2>Ellie</h2><p>Miniature Schnauzer · Female</p><div className="soft-divider"/><div className="detail-line"><span>Birthday</span><strong>To be added</strong></div><div className="detail-line"><span>Latest weight</span><strong>{latestWeight?`${latestWeight.value.toFixed(2)} kg · ${formatDate(latestWeight.date)}`:'Not recorded'}</strong></div><div className="detail-line"><span>Veterinarian</span><strong>To be added</strong></div></GlassCard><GlassCard className="list-card"><strong>Weight history</strong>{data.weights.length ? [...data.weights].sort((a,b)=>b.date.localeCompare(a.date)).map(w=><div className="detail-line" key={w.id}><span>{formatDate(w.date)}</span><strong>{w.value.toFixed(2)} kg</strong><button className="small-action" onClick={()=>update({weights:data.weights.filter(x=>x.id!==w.id)})} aria-label="Delete weight entry"><Trash2 size={13}/></button></div>) : <p className="page-note">No weight entries yet.</p>}</GlassCard><GlassCard className="list-card"><div className="list-card-top"><Settings2 size={19}/><strong>Account</strong></div><div className="detail-line"><span>Signed in as</span><strong>{user.email}</strong></div><button className="theme-toggle" onClick={enablePushNotifications} disabled={pushBusy}>{pushBusy ? 'Enabling notifications…' : 'Enable push notifications'}<ChevronRight size={17}/></button>{pushStatus && <p className="page-note" role="status">{pushStatus}</p>}<button className="theme-toggle" onClick={()=>auth && signOut(auth)}>Sign out <ChevronRight size={17}/></button></GlassCard><GlassCard className="list-card"><div className="list-card-top"><Settings2 size={19}/><strong>App preferences</strong></div><button className="theme-toggle" onClick={()=>setDark(!dark)}>{dark?'Switch to light appearance':'Switch to dark appearance'}<ChevronRight size={17}/></button></GlassCard><p className="page-note">Your care records are synced through your shared Firebase account. Keep both devices signed in to the same account.</p></Page>}
      <nav className="bottom-nav" aria-label="Main navigation">{nav.map(({name,icon:Icon})=><button key={name} className={`nav-item ${tab===name?'active':''}`} onClick={()=>setTab(name)}><Icon size={19} strokeWidth={tab===name?2.2:1.8}/><span>{name}</span></button>)}</nav>
      <footer className="app-footer">ELLIE <span>·</span> PET CARE <span>·</span> {user && cloudReady ? syncMessage.toUpperCase() : 'LOCAL DATA'}</footer>
    </div>
  </main>
}
