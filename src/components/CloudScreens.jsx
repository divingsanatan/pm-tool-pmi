import { useState } from 'react';
import Logo from './Logo.jsx';
import { PUBLIC_NAME, CONTACT_EMAIL } from '../lib/brand.js';
import '../landing.css';

const page = { minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20 };
const card = { width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 12 };
const input = { font: 'inherit', padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 6, background: 'var(--surface)', color: 'var(--ink)', fontSize: 16 };

export function Splash({ children }) {
  return (
    <div style={page}>
      <div className="panel" style={card}>{children}</div>
    </div>
  );
}

const FEATURES = [
  ['Sprints and backlog', 'Plan sprints, move work between sprint and backlog, and track it on a board or list.'],
  ['Timeline and dependencies', 'See the plan as a Gantt timeline and get warned when a task starts before what it depends on.'],
  ['Earned value and budget', 'Track planned, earned and actual cost (SPI / CPI) and the budget breakdown, hidden from members and viewers.'],
  ['RACI and RAID', 'Record who is responsible for what, and keep a log of risks, assumptions, issues and decisions.'],
  ['Stakeholders and change', 'Map stakeholders on a power-interest grid and track change requests and their impact.'],
  ['Reports and roles', 'Export weekly status reports as PDF, and give people admin, project manager, member or viewer access.'],
];

export function Login({ onSignIn, onGoogle }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const error = await onSignIn(email.trim(), password);
    if (error) setErr(error);
    setBusy(false);
  };

  const google = async () => {
    setBusy(true);
    setErr('');
    const error = await onGoogle();
    if (error) {
      setErr(error);
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <header className="landing-top"><Logo size={30} />{PUBLIC_NAME}</header>
      <main className="landing-main">
        <section className="landing-hero">
          <h1>Project management for teams that run in sprints</h1>
          <p className="lead">
            {PUBLIC_NAME} is a web app for planning and tracking projects. Teams plan sprints, follow progress against schedule and budget,
            and keep their RACI, RAID log, stakeholders and change requests in one place.
          </p>
          <ul className="landing-feats">
            {FEATURES.map(([t, d]) => <li key={t}><b>{t}</b>{d}</li>)}
          </ul>
          <p className="landing-note">
            Access is by invitation from a project admin or manager. Google Sign-In is used only to confirm who you are: the app receives your
            name, email address and profile picture and uses no other Google data or Google APIs. Read how data is handled in
            the <a href="/privacy">Privacy Policy</a>.
          </p>
        </section>
        <form className="panel landing-card" onSubmit={submit}>
          <h2>Sign in</h2>
          <div className="sub">Sign in to open your workspace.</div>
          {onGoogle && (
            <>
              <button className="btn primary" type="button" disabled={busy} onClick={google}>Continue with Google</button>
              <div className="msg" style={{ textAlign: 'center' }}>or use email and password</div>
            </>
          )}
          <input style={input} type="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
          <input style={input} type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required aria-label="Password" />
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {err && <div className="msg" style={{ color: 'var(--bad)' }}>{err}</div>}
          <div className="msg" style={{ textAlign: 'center' }}>
            By signing in you agree to the <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.
          </div>
        </form>
      </main>
      <footer className="landing-foot">
        <span>© {new Date().getFullYear()} {PUBLIC_NAME}</span>
        <a href="/privacy">Privacy Policy</a>
        <a href="/terms">Terms of Service</a>
        <a href={'mailto:' + CONTACT_EMAIL}>Contact</a>
      </footer>
    </div>
  );
}

const count = (w) => w.projects.reduce((n, p) => n + p.sprints.reduce((m, s) => m + s.tasks.length, 0) + p.backlog.tasks.length, 0);

// Shown once, when the cloud workspace is empty: choose what to start with
export function CloudImport({ local, onStart, email, signOut }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const go = async (build) => {
    setBusy(true);
    setErr('');
    try {
      await onStart(build());
    } catch (e) {
      setErr('Could not save to the cloud: ' + (e && e.message ? e.message : 'unknown error'));
      setBusy(false);
    }
  };

  return (
    <Splash>
      <h1>Set up your cloud workspace</h1>
      <div className="sub">Signed in as {email}. Nothing is stored in the cloud yet.</div>
      {local ? (
        <>
          <div className="msg">
            This browser has saved work: {local.projects.length} project{local.projects.length === 1 ? '' : 's'} ({local.projects.map((p) => p.meta.name).join(', ')}) with {count(local)} work items.
          </div>
          <button className="btn primary" disabled={busy} onClick={() => go(() => local)}>{busy ? 'Importing…' : 'Import the work saved in this browser'}</button>
          <div className="msg">Use the browser and device where you normally work. Your data here stays untouched as a backup.</div>
        </>
      ) : (
        <div className="msg">No saved work found in this browser. If your real work is in another browser or device, sign in there and import from it.</div>
      )}
      <button className="btn" disabled={busy} onClick={() => go(() => null)}>Start with sample data</button>
      {err && <div className="msg" style={{ color: 'var(--bad)' }}>{err}</div>}
      <button className="btn" onClick={signOut}>Sign out</button>
    </Splash>
  );
}
