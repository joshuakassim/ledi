import React, { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const MOODS = ['Cozy', 'Low Energy', 'Playful', 'Focused', 'Sensitive', 'Overwhelmed', 'Energized', 'Calm'];
const SYMPTOMS = ['Cramps', 'Headache', 'Fatigue', 'Bloating', 'Good Sleep', 'Restless'];

async function api(path, options = {}, token) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export default function App() {
  const [token, setToken] = useState(localStorage.getItem('ledi_token') || '');
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('home');
  const [toast, setToast] = useState('');

  const [authMode, setAuthMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'tracker' });

  const [trackerData, setTrackerData] = useState(null);
  const [partnerData, setPartnerData] = useState(null);
  const [pairing, setPairing] = useState(null);
  const [notes, setNotes] = useState([]);
  const [joinCode, setJoinCode] = useState('');
  const [periodDate, setPeriodDate] = useState(new Date().toISOString().slice(0, 10));
  const [noteDraft, setNoteDraft] = useState({ title: '', body: '', trigger_type: 'anytime', trigger_value: '', image_data: null });

  const notify = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  useEffect(() => {
    if (!token) return;
    api('/api/me', {}, token)
      .then((d) => setUser(d.user))
      .catch(() => {
        localStorage.removeItem('ledi_token');
        setToken('');
      });
  }, [token]);

  useEffect(() => {
    if (!user) return;
    loadAll();
  }, [user]);

  useEffect(() => {
    const accent = trackerData?.cycle?.accent || partnerData?.accent || '#8E84A8';
    const bg = trackerData?.cycle?.bg || partnerData?.bg || '#FAF8F5';
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--bg', bg);
  }, [trackerData, partnerData]);

  async function loadAll() {
    const p = await api('/api/pairing/status', {}, token);
    setPairing(p);
    const n = await api('/api/notes', {}, token);
    setNotes(n.notes);
    if (user.role === 'tracker') {
      setTrackerData(await api('/api/tracker/dashboard', {}, token));
    } else {
      setPartnerData(await api('/api/partner/dashboard', {}, token));
    }
  }

  async function handleAuth(e) {
    e.preventDefault();
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const d = await api(endpoint, { method: 'POST', body: JSON.stringify(form) });
      localStorage.setItem('ledi_token', d.token);
      setToken(d.token);
      setUser(d.user);
    } catch (err) {
      notify(err.message);
    }
  }

  async function toggleMood(tag) {
    const curr = trackerData.checkin.mood_tags || [];
    const next = curr.includes(tag) ? curr.filter((x) => x !== tag) : [...curr, tag].slice(0, 3);
    const updated = { ...trackerData.checkin, mood_tags: next };
    setTrackerData({ ...trackerData, checkin: updated });
    await api('/api/tracker/checkin', { method: 'POST', body: JSON.stringify(updated) }, token);
    notify('Mood updated');
  }

  async function toggleSymptom(tag) {
    const curr = trackerData.checkin.symptoms || [];
    const next = curr.includes(tag) ? curr.filter((x) => x !== tag) : [...curr, tag];
    const updated = { ...trackerData.checkin, symptoms: next };
    setTrackerData({ ...trackerData, checkin: updated });
    await api('/api/tracker/checkin', { method: 'POST', body: JSON.stringify(updated) }, token);
  }

  async function logPeriodStart() {
    await api('/api/tracker/period', { method: 'POST', body: JSON.stringify({ start_date: periodDate }) }, token);
    await loadAll();
    notify('Cycle updated');
  }

  async function saveJournal() {
    await api('/api/tracker/checkin', { method: 'POST', body: JSON.stringify(trackerData.checkin) }, token);
    notify('Private journal saved');
  }

  async function generateCode() {
    await api('/api/pairing/generate', { method: 'POST' }, token);
    await loadAll();
  }

  async function joinPairing() {
    try {
      await api('/api/pairing/join', { method: 'POST', body: JSON.stringify({ code: joinCode }) }, token);
      await loadAll();
      notify('Connected!');
    } catch (err) {
      notify(err.message);
    }
  }

  async function sendNote(e) {
    e.preventDefault();
    try {
      await api('/api/notes', { method: 'POST', body: JSON.stringify(noteDraft) }, token);
      setNoteDraft({ title: '', body: '', trigger_type: 'anytime', trigger_value: '', image_data: null });
      await loadAll();
      notify('Note sent to vault');
    } catch (err) {
      notify(err.message);
    }
  }

  function handleNoteImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setNoteDraft((d) => ({ ...d, image_data: reader.result }));
    reader.readAsDataURL(file);
  }

  if (!user) {
    return (
      <div className="app-shell">
        <div className="card" style={{ marginTop: 40 }}>
          <h1 style={{ margin: '0 0 4px', fontWeight: 600 }}>Ledi</h1>
          <p style={{ color: 'var(--muted)', margin: '0 0 18px' }}>A calm, private space for both of you.</p>
          <form onSubmit={handleAuth}>
            {authMode === 'register' && (
              <>
                <input placeholder="First name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  <option value="tracker">I am tracking my cycle</option>
                  <option value="partner">I am joining as a partner</option>
                </select>
              </>
            )}
            <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <input type="password" placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <button className="btn" type="submit">{authMode === 'login' ? 'Sign In' : 'Create Account'}</button>
          </form>
          <button className="btn secondary" style={{ marginTop: 10 }} onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}>
            {authMode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
          </button>
          {toast && <p style={{ color: 'var(--accent)', fontSize: '0.88rem', marginTop: 10 }}>{toast}</p>}
        </div>
      </div>
    );
  }

  const widgetUrl = `${API}/api/widget/${user.role}?token=${user.widget_token}`;

  return (
    <div className="app-shell">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>Ledi</h2>
          <small style={{ color: 'var(--muted)' }}>Hi, {user.name}</small>
        </div>
        {toast && <span className="badge">{toast}</span>}
      </header>

      {tab === 'home' && user.role === 'tracker' && trackerData && (
        <>
          <div className="card phase-hero">
            <span className="badge">{trackerData.cycle.phase} Phase</span>
            <h3 style={{ margin: '10px 0 4px' }}>
              {trackerData.cycle.has_data ? `Day ${trackerData.cycle.cycle_day}` : 'Welcome to Ledi'}
            </h3>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.92rem' }}>
              {trackerData.cycle.nudge}
            </p>
            {trackerData.unread_notes > 0 && (
              <p style={{ margin: '10px 0 0', fontSize: '0.88rem', color: 'var(--accent)', fontWeight: 600 }}>
                {trackerData.unread_notes} unread note{trackerData.unread_notes > 1 ? 's' : ''} waiting in your Vault
              </p>
            )}
          </div>

          <div className="card">
            <strong>Mood Tags <small style={{ color: 'var(--muted)', fontWeight: 400 }}>(shared with partner, up to 3)</small></strong>
            <div className="chip-row">
              {MOODS.map((m) => (
                <button key={m} className={`chip ${(trackerData.checkin.mood_tags || []).includes(m) ? 'active' : ''}`} onClick={() => toggleMood(m)}>
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="card">
            <strong>Private Check-In <small style={{ color: 'var(--muted)', fontWeight: 400 }}>(never shared)</small></strong>
            <div className="chip-row" style={{ marginBottom: 12 }}>
              {SYMPTOMS.map((s) => (
                <button key={s} className={`chip ${(trackerData.checkin.symptoms || []).includes(s) ? 'active' : ''}`} onClick={() => toggleSymptom(s)}>
                  {s}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              placeholder="Private note for yourself..."
              value={trackerData.checkin.journal || ''}
              onChange={(e) => setTrackerData({ ...trackerData, checkin: { ...trackerData.checkin, journal: e.target.value } })}
            />
            <button className="btn secondary" onClick={saveJournal}>Save Private Note</button>
          </div>

          <div className="card">
            <strong>Log Period Start</strong>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input type="date" style={{ marginBottom: 0 }} value={periodDate} onChange={(e) => setPeriodDate(e.target.value)} />
              <button className="btn" style={{ width: 'auto', whiteSpace: 'nowrap' }} onClick={logPeriodStart}>Log</button>
            </div>
          </div>
        </>
      )}

      {tab === 'home' && user.role === 'partner' && partnerData && (
        <>
          {!partnerData.paired ? (
            <div className="card">
              <h3>Connect with your partner</h3>
              <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>Ask her for the 6-character code in her Ledi Settings.</p>
              <input placeholder="e.g. LDI-482" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} />
              <button className="btn" onClick={joinPairing}>Connect</button>
            </div>
          ) : partnerData.paused ? (
            <div className="card">
              <h3>Sharing is paused</h3>
              <p style={{ color: 'var(--muted)', margin: 0 }}>She has temporarily paused sharing right now.</p>
            </div>
          ) : (
            <div className="card phase-hero">
              <span className="badge">{partnerData.phase} Phase</span>
              <h3 style={{ margin: '10px 0 4px' }}>
                {partnerData.tracker_name} {partnerData.cycle_day ? `• Day ${partnerData.cycle_day}` : ''}
              </h3>
              <p style={{ color: 'var(--muted)', fontSize: '0.9rem', margin: '0 0 12px' }}>{partnerData.nudge}</p>
              <strong style={{ fontSize: '0.85rem' }}>Today's mood tags</strong>
              <div className="chip-row">
                {partnerData.mood_tags.length ? partnerData.mood_tags.map((m) => (
                  <span key={m} className="badge">{m}</span>
                )) : <small style={{ color: 'var(--muted)' }}>No mood tags logged today yet.</small>}
              </div>
              <button className="btn" style={{ marginTop: 14 }} onClick={() => setTab('vault')}>
                Drop a Note in Her Vault
              </button>
            </div>
          )}
        </>
      )}

      {tab === 'vault' && (
        <>
          {user.role === 'partner' && (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Send a Handwritten Note</h3>
              <form onSubmit={sendNote}>
                <input placeholder="Title (e.g. Open when you're tired)" value={noteDraft.title} onChange={(e) => setNoteDraft({ ...noteDraft, title: e.target.value })} required />
                <textarea rows={3} placeholder="Write something warm..." value={noteDraft.body} onChange={(e) => setNoteDraft({ ...noteDraft, body: e.target.value })} />
                <select value={noteDraft.trigger_type} onChange={(e) => setNoteDraft({ ...noteDraft, trigger_type: e.target.value })}>
                  <option value="anytime">Anytime</option>
                  <option value="phase">For a specific phase</option>
                  <option value="mood">For a specific mood tag</option>
                </select>
                {noteDraft.trigger_type !== 'anytime' && (
                  <input
                    placeholder={noteDraft.trigger_type === 'phase' ? 'Menstrual / Follicular / Ovulatory / Luteal' : 'e.g. Low Energy'}
                    value={noteDraft.trigger_value}
                    onChange={(e) => setNoteDraft({ ...noteDraft, trigger_value: e.target.value })}
                  />
                )}
                <label style={{ fontSize: '0.82rem', color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
                  Optional: attach a photo of a handwritten note
                </label>
                <input type="file" accept="image/*" onChange={handleNoteImage} />
                <button className="btn" type="submit">Send to Vault</button>
              </form>
            </div>
          )}

          {notes.length === 0 ? (
            <div className="card"><p style={{ color: 'var(--muted)', margin: 0 }}>No notes yet.</p></div>
          ) : (
            notes.map((n) => (
              <div key={n.id} className="note-paper" onClick={() => user.role === 'tracker' && !n.is_read && api(`/api/notes/${n.id}/read`, { method: 'PATCH' }, token).then(loadAll)}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{n.title}</strong>
                  {n.trigger_value && <span className="badge">{n.trigger_value}</span>}
                </div>
                {n.image_data && <img src={n.image_data} alt={n.title} style={{ width: '100%', borderRadius: 12, marginTop: 10 }} />}
                {n.body && <p className="handwritten">{n.body}</p>}
                {user.role === 'tracker' && (
                  <button
                    className="btn secondary"
                    style={{ marginTop: 8, padding: '6px 10px', width: 'auto', fontSize: '0.8rem' }}
                    onClick={(e) => { e.stopPropagation(); api(`/api/notes/${n.id}/favorite`, { method: 'PATCH' }, token).then(loadAll); }}
                  >
                    {n.is_favorite ? '★ Saved' : '☆ Save'}
                  </button>
                )}
              </div>
            ))
          )}
        </>
      )}

      {tab === 'settings' && (
        <>
          {user.role === 'tracker' && (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Partner Sharing (Phase & Mood Only)</h3>
              <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>
                Private symptoms, flow intensity, and journal entries are never sent to your partner.
              </p>
              {!pairing?.pairing ? (
                <button className="btn" onClick={generateCode}>Generate Pairing Code</button>
              ) : (
                <>
                  <p>Code: <strong>{pairing.pairing.code}</strong></p>
                  <button
                    className="btn secondary"
                    onClick={() =>
                      api('/api/pairing/settings', { method: 'PATCH', body: JSON.stringify({ is_paused: !pairing.pairing.is_paused }) }, token).then(loadAll)
                    }
                  >
                    {pairing.pairing.is_paused ? 'Resume Sharing' : 'Pause Sharing'}
                  </button>
                </>
              )}
            </div>
          )}

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Homescreen Widget URL</h3>
            <p style={{ color: 'var(--muted)', fontSize: '0.86rem' }}>
              Paste this into <strong>Scriptable</strong> (iPhone) or <strong>KWGT</strong> (Android) for a live homescreen widget:
            </p>
            <input readOnly value={widgetUrl} onClick={(e) => { e.target.select(); navigator.clipboard?.writeText(widgetUrl); notify('Copied URL'); }} />
          </div>

          <button className="btn secondary" onClick={() => { localStorage.removeItem('ledi_token'); setToken(''); setUser(null); }}>
            Sign Out
          </button>
        </>
      )}

      <nav className="nav-bar">
        <button className={`nav-btn ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>Home</button>
        <button className={`nav-btn ${tab === 'vault' ? 'active' : ''}`} onClick={() => setTab('vault')}>Vault</button>
        <button className={`nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>Settings</button>
      </nav>
    </div>
  );
}
