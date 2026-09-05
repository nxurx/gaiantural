import { useEffect, useState } from 'react'

function duration(seconds = 0) {
  const safe = Math.max(0, Number(seconds) || 0)
  return `${Math.floor(safe / 3600)}h ${Math.floor((safe % 3600) / 60)}m`
}

export function ShiftClockModal({ user, shift, onClockIn, busy }) {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  if (shift || user?.role !== 'agent') return null
  return <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,.72)', display: 'grid', placeItems: 'center', padding: 16 }}>
    <div className="card" style={{ width: 'min(460px, 100%)', padding: 24, border: '1px solid var(--gborder)' }}>
      <div className="section-title" style={{ marginBottom: 10 }}>Start your shift</div>
      <div style={{ fontSize: 14, color: 'var(--cream)', marginBottom: 4 }}>{user?.username}</div>
      <div style={{ fontSize: 12, color: 'var(--text)', marginBottom: 18 }}>{now.toLocaleString()}</div>
      <div className="g2" style={{ gap: 10, marginBottom: 18 }}>
        <Metric label="Shift status" value="Not clocked in" />
        <Metric label="Break allowance" value="1h 30m" />
        <Metric label="Break used" value="0m" />
        <Metric label="Call queue" value="Not started" />
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} onClick={onClockIn} disabled={busy}>{busy ? 'Clocking in...' : 'Clock in'}</button>
    </div>
  </div>
}

export function ShiftStatusPanel({ shift, onStartBreak, onEndBreak, onEndQueue, onClockOut, busy }) {
  const [tick, setTick] = useState(0)
  useEffect(() => { const id = setInterval(() => setTick(v => v + 1), 1000); return () => clearInterval(id) }, [])
  if (!shift) return null
  const elapsed = shift.elapsedSeconds + tick
  const breakUsed = shift.breakUsedSeconds + (shift.activeBreak ? tick : 0)
  const net = Math.max(0, elapsed - breakUsed)
  const queueSeconds = shift.csvSeconds + (shift.activeSession ? tick : 0)
  return <div className="card mb" style={{ border: '1px solid var(--gborder)', padding: 14 }}>
    <div className="section-head"><div className="section-title">Shift & Call Queue</div><span style={{ color: shift.activeBreak ? 'var(--y)' : 'var(--g)', fontSize: 11 }}>{shift.activeBreak ? 'On break' : 'Clocked in'}</span></div>
    <div className="g4" style={{ gap: 8 }}>
      <Metric label="Shift duration" value={duration(elapsed)} /><Metric label="Net working" value={duration(net)} />
      <Metric label="Break used / remaining" value={`${duration(breakUsed)} / ${duration(Math.max(0, shift.breakAllowanceSeconds - breakUsed))}`} />
      <Metric label="Queue session" value={shift.activeSession ? duration(queueSeconds) : 'Not active'} />
      <Metric label="Leads assigned" value={shift.leadsAssigned || 0} /><Metric label="Completed / remaining" value={`${shift.leadsCompleted || 0} / ${shift.leadsRemaining || 0}`} />
      <Metric label="Calls / connected" value={`${shift.callsAttempted || 0} / ${shift.callsConnected || 0}`} /><Metric label="Yes / No / callbacks" value={`${shift.yes || 0} / ${shift.no || 0} / ${shift.callbacks || 0}`} />
    </div>
    <div className="flex-row wrap" style={{ gap: 8, marginTop: 12 }}>
      {shift.activeBreak ? <button className="btn btn-outline btn-sm" onClick={onEndBreak} disabled={busy}>End break</button> : <button className="btn btn-outline btn-sm" onClick={onStartBreak} disabled={busy || shift.breakRemainingSeconds <= 0}>Start break</button>}
      {shift.activeSession && <button className="btn btn-outline btn-sm" onClick={onEndQueue} disabled={busy}>End CSV / queue session</button>}
      <button className="btn btn-red btn-sm" style={{ marginLeft: 'auto' }} onClick={onClockOut} disabled={busy}>End shift</button>
    </div>
  </div>
}

function Metric({ label, value }) { return <div style={{ background: 'var(--bg2)', border: '1px solid var(--line2)', borderRadius: 6, padding: '8px 10px' }}><div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: .7, opacity: .55 }}>{label}</div><div style={{ fontSize: 13, color: 'var(--cream)', marginTop: 3 }}>{value}</div></div> }
