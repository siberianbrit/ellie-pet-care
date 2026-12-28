import { useState } from 'react'
import {
  Activity, CalendarDays, ChevronRight, CircleCheck, Clock3, Heart,
  House, Moon, PawPrint, Pill, Plus, Scale, Scissors, Settings2,
  Sparkles, Stethoscope, Sun, UserRound, Weight,
} from 'lucide-react'

type Tab = 'Home' | 'Meds' | 'Calendar' | 'Care' | 'Profile'

const demoWeight = [
  { label: 'W1', value: 6.90 },
  { label: 'W2', value: 6.85 },
  { label: 'W3', value: 6.95 },
  { label: 'W4', value: 6.70 },
]

function WeightChart() {
  const values = demoWeight
  const min = 6.55
  const max = 7.05
  const width = 320
  const height = 126
  const x = (i: number) => 12 + (i * (width - 24)) / (values.length - 1)
  const y = (v: number) => 12 + ((max - v) / (max - min)) * 82
  const points = values.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')
  const lineCommands = values.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)},${y(p.value)}`).join(' ')
  const area = `M ${x(0)},${height - 12} ${lineCommands} L ${x(values.length - 1)},${height - 12} Z`

  return (
    <div className="chart-wrap" aria-label="Demo weight trend chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img">
        <defs>
          <linearGradient id="weightFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#8ca38a" stopOpacity=".34" />
            <stop offset="100%" stopColor="#8ca38a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="weightLine" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#a5b49e" />
            <stop offset="100%" stopColor="#637e68" />
          </linearGradient>
        </defs>
        {[30, 62, 94].map((line) => (
          <line key={line} x1="8" x2="312" y1={line} y2={line} stroke="#89988b" strokeOpacity=".16" strokeDasharray="3 5" />
        ))}
        <path d={area} fill="url(#weightFill)" />
        <polyline points={points} fill="none" stroke="url(#weightLine)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        {values.map((p, i) => (
          <g key={p.label}>
            <circle cx={x(i)} cy={y(p.value)} r={i === values.length - 1 ? 8 : 5} fill="#f7faf4" stroke="#718a72" strokeWidth="2.5" />
            {i === values.length - 1 && <circle cx={x(i)} cy={y(p.value)} r="13" fill="#8ca38a" opacity=".16" />}
            <text x={x(i)} y="119" textAnchor="middle" fontSize="10" fill="#829080">{p.label}</text>
          </g>
        ))}
      </svg>
      <div className="chart-last-value"><span className="pulse-dot" /> Latest · 6.70 kg</div>
    </div>
  )
}

function GlassCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <section className={`glass-card ${className}`}>{children}</section>
}

export default function App() {
  const [tab, setTab] = useState<Tab>('Home')
  const [dark, setDark] = useState(false)
  const [teethDone, setTeethDone] = useState(false)
  const [showWeightForm, setShowWeightForm] = useState(false)
  const [weight, setWeight] = useState('6.70')
  const [savedWeight, setSavedWeight] = useState('6.70')
  const [showGroomForm, setShowGroomForm] = useState(false)
  const [groomDate, setGroomDate] = useState('2026-12-12')
  const [groomNote, setGroomNote] = useState('')

  const nav: { name: Tab; icon: typeof House }[] = [
    { name: 'Home', icon: House },
    { name: 'Meds', icon: Pill },
    { name: 'Calendar', icon: CalendarDays },
    { name: 'Care', icon: Heart },
    { name: 'Profile', icon: UserRound },
  ]

  return (
    <main className={dark ? 'app-shell dark' : 'app-shell'}>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <div className="app-content">
        <header className="topbar">
          <div>
            <div className="eyebrow">PET CARE COMPANION</div>
            <div className="brand">ellie<span>.</span></div>
          </div>
          <button className="icon-button glass-surface" aria-label="Toggle theme" onClick={() => setDark(!dark)}>
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </header>

        {tab === 'Home' && (
          <>
            <section className="hero">
              <img src="https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=1200&q=85" alt="Dog portrait placeholder" />
              <div className="hero-shade" />
              <div className="hero-copy">
                <span className="hero-kicker">YOUR LITTLE COMPANION</span>
                <h1>Hello, Ellie.</h1>
                <p>Let's take care of you today.</p>
              </div>
              <div className="hero-glass-mark"><PawPrint size={17} /></div>
            </section>

            <div className="section-heading">
              <div><span className="eyebrow">A LITTLE ROUTINE</span><h2>Today's care</h2></div>
              <span className="date-chip">25 December</span>
            </div>
            <GlassCard className="routine-card">
              <div className="routine-row">
                <div className="feature-icon sage"><Sparkles size={19} /></div>
                <div className="row-copy"><strong>Teeth cleaning</strong><small>Every 2 days</small></div>
                <button className={`small-action ${teethDone ? 'done' : ''}`} onClick={() => setTeethDone(!teethDone)}>
                  {teethDone ? <><CircleCheck size={14} /> Done</> : 'Complete'}
                </button>
              </div>
              <div className="soft-divider" />
              <button className="routine-row row-button" onClick={() => setTab('Meds')}>
                <div className="feature-icon sand"><Pill size={19} /></div>
                <div className="row-copy"><strong>Medications</strong><small>Check today's schedule</small></div>
                <ChevronRight className="row-chevron" size={18} />
              </button>
            </GlassCard>

            <div className="section-heading health-heading">
              <div><span className="eyebrow">A HEALTHY LITTLE HABIT</span><h2>Health overview</h2></div>
              <span className="week-chip"><Activity size={13} /> Weekly</span>
            </div>
            <GlassCard className="weight-card">
              <div className="weight-topline">
                <div className="weight-title">
                  <div className="feature-icon sage"><Scale size={19} /></div>
                  <div><strong>Weight tracker</strong><small>Weekly measurement</small></div>
                </div>
                <button className="text-link" onClick={() => setTab('Profile')}>History <ChevronRight size={14} /></button>
              </div>
              <div className="weight-reading">
                <div><div className="weight-number">{savedWeight}<span> kg</span></div><small>Last recorded weight</small></div>
                <div className="weight-change"><span className="change-dot" /> Latest entry</div>
              </div>
              <WeightChart />
              <div className="weight-footer">
                <div><Clock3 size={15} /><span>Next weigh-in</span><strong>In 7 days</strong></div>
                <button className="add-weight" onClick={() => setShowWeightForm(!showWeightForm)}><Plus size={16} /> Add weight</button>
              </div>
              {showWeightForm && (
                <form className="inline-form" onSubmit={(e) => { e.preventDefault(); setSavedWeight(Number(weight).toFixed(2)); setShowWeightForm(false) }}>
                  <label htmlFor="weight">New measurement (kg)</label>
                  <div className="form-row">
                    <input id="weight" type="number" min="0.1" max="100" step="0.01" value={weight} onChange={(e) => setWeight(e.target.value)} required />
                    <button className="primary-button" type="submit">Save demo</button>
                  </div>
                  <small>Demo only — this value will reset when the page reloads.</small>
                </form>
              )}
              <div className="demo-note">Illustrative trend · replace with real measurements later</div>
            </GlassCard>

            <div className="section-heading coming-heading"><div><span className="eyebrow">ON YOUR RADAR</span><h2>Coming up</h2></div></div>
            <GlassCard className="coming-card">
              <button className="routine-row row-button" onClick={() => setTab('Care')}>
                <div className="feature-icon sand"><Scissors size={19} /></div>
                <div className="row-copy"><strong>Grooming</strong><small>Last visit · 12 December (demo)</small></div>
                <ChevronRight className="row-chevron" size={18} />
              </button>
              <div className="soft-divider" />
              <button className="routine-row row-button" onClick={() => setTab('Calendar')}>
                <div className="feature-icon lavender"><Stethoscope size={19} /></div>
                <div className="row-copy"><strong>Vet visits</strong><small>Appointments & medical history</small></div>
                <ChevronRight className="row-chevron" size={18} />
              </button>
            </GlassCard>
          </>
        )}

        {tab === 'Meds' && (
          <Page title="Medications" subtitle="Ellie's medication schedule and history.">
            {['Simparica', 'Guard M', 'Drontal'].map((name, i) => (
              <GlassCard className="list-card" key={name}>
                <div className="list-card-top"><div className="feature-icon sand"><Pill size={20} /></div><div className="row-copy"><strong>{name}</strong><small>{['Every 2 months', 'Every 3 months', 'Every 3 months'][i]}</small></div><span className="demo-pill">Demo</span></div>
                <div className="soft-divider" />
                <div className="detail-line"><span>Last given</span><strong>To be imported</strong></div>
                <div className="detail-line"><span>Next dose</span><strong>To be configured</strong></div>
              </GlassCard>
            ))}
            <p className="page-note">Medication history and schedules will be entered after the visual prototype is approved.</p>
          </Page>
        )}

        {tab === 'Calendar' && (
          <Page title="Calendar" subtitle="A clear view of all important dates.">
            <GlassCard className="calendar-card">
              <div className="calendar-title"><strong>December 2026</strong><CalendarDays size={19} /></div>
              <div className="calendar-grid">
                {['M','T','W','T','F','S','S'].map((d, i) => <span className="weekday" key={`${d}${i}`}>{d}</span>)}
                {Array.from({ length: 31 }, (_, i) => <span key={i + 1} className={`calendar-day ${i + 1 === 25 ? 'selected' : ''}`}>{i + 1}</span>)}
              </div>
            </GlassCard>
            <GlassCard className="list-card"><strong>Upcoming events</strong><p className="page-note">Your vet visits, medication dates and care routines will appear here.</p></GlassCard>
          </Page>
        )}

        {tab === 'Care' && (
          <Page title="Care & wellness" subtitle="Every little detail matters.">
            <GlassCard className="care-option"><div className="feature-icon sage"><Sparkles size={20} /></div><div className="row-copy"><strong>Dental care</strong><small>Every 2 days</small></div><span className="demo-pill">Routine</span></GlassCard>
            <GlassCard className="care-option"><div className="feature-icon sand"><Scissors size={20} /></div><div className="row-copy"><strong>Grooming</strong><small>Visits and salon history</small></div><button className="small-action" onClick={() => setShowGroomForm(!showGroomForm)}>Add visit</button></GlassCard>
            {showGroomForm && <GlassCard className="list-card"><form className="inline-form" onSubmit={(e) => { e.preventDefault(); setShowGroomForm(false) }}><label htmlFor="groom-date">Visit date</label><input id="groom-date" type="date" value={groomDate} onChange={(e) => setGroomDate(e.target.value)} /><label htmlFor="groom-note">Notes</label><input id="groom-note" value={groomNote} onChange={(e) => setGroomNote(e.target.value)} placeholder="Optional notes" /><button className="primary-button" type="submit">Save demo record</button></form></GlassCard>}
            <GlassCard className="care-option"><div className="feature-icon lavender"><Heart size={20} /></div><div className="row-copy"><strong>Other care</strong><small>Nails, ears and bathing</small></div><ChevronRight size={18} /></GlassCard>
          </Page>
        )}

        {tab === 'Profile' && (
          <Page title="Ellie's profile" subtitle="A little profile for your best friend.">
            <GlassCard className="profile-card">
              <div className="profile-avatar"><PawPrint size={28} /></div>
              <h2>Ellie</h2><p>Miniature Schnauzer · Female</p>
              <div className="soft-divider" />
              <div className="detail-line"><span>Birthday</span><strong>To be added</strong></div>
              <div className="detail-line"><span>Latest weight</span><strong>{savedWeight} kg</strong></div>
              <div className="detail-line"><span>Veterinarian</span><strong>To be added</strong></div>
            </GlassCard>
            <GlassCard className="list-card"><div className="list-card-top"><Settings2 size={19} /><strong>App preferences</strong></div><button className="theme-toggle" onClick={() => setDark(!dark)}>{dark ? 'Switch to light appearance' : 'Switch to dark appearance'}<ChevronRight size={17} /></button></GlassCard>
          </Page>
        )}

        <nav className="bottom-nav" aria-label="Main navigation">
          {nav.map(({ name, icon: Icon }) => (
            <button key={name} className={`nav-item ${tab === name ? 'active' : ''}`} onClick={() => setTab(name)}>
              <Icon size={19} strokeWidth={tab === name ? 2.2 : 1.8} />
              <span>{name}</span>
            </button>
          ))}
        </nav>
        <footer className="app-footer">ELLIE <span>·</span> VISUAL PROTOTYPE <span>·</span> DEMO DATA</footer>
      </div>
    </main>
  )
}

function Page({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <div className="page-view"><div className="page-heading"><h1>{title}</h1><p>{subtitle}</p></div>{children}</div>
}