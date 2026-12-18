import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Splash } from './CloudScreens';
import Logo from './Logo';

// /oauth/consent: the page Supabase sends people to when they connect an AI client (Claude, ChatGPT, Cursor...) to the
// read-only insights connector (supabase/functions/insights-mcp). It signs the person in with Google if needed, checks that
// they are an Admin, Project Manager or Team member, and asks them to allow or deny the client. Viewers and uninvited
// accounts are turned away here (and again by the connector and the database, migration 0014).
export const CONSENT_PATH = '/oauth/consent';
export const isConsentPage = () => typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === CONSENT_PATH;

const btn = { padding: '9px 16px', borderRadius: 8, fontWeight: 600, cursor: 'pointer', border: '1px solid var(--line)' };

async function connectorRole(userId) {
  try { await supabase.rpc('claim_invites'); } catch (e) { /* nothing to claim */ }
  const [ad, mb] = await Promise.all([
    supabase.from('app_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    supabase.from('project_members').select('role').eq('user_id', userId),
  ]);
  if (ad.error || mb.error) return { error: (ad.error || mb.error).message };
  if (ad.data) return { role: 'Admin' };
  const roles = (mb.data || []).map((m) => m.role);
  if (roles.includes('pm')) return { role: 'Project Manager' };
  if (roles.includes('member')) return { role: 'Team member' };
  return { role: '', viewer: roles.includes('viewer') };
}

export default function OAuthConsent() {
  const authId = new URLSearchParams(window.location.search).get('authorization_id') || '';
  const [session, setSession] = useState(undefined);
  const [state, setState] = useState({ step: 'loading' });

  useEffect(() => {
    if (!supabase) return undefined;
    supabase.auth.getSession().then(({ data }) => setSession(data.session || null));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s || null));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !authId) return undefined;
    let off = false;
    (async () => {
      const who = await connectorRole(session.user.id);
      if (off) return;
      if (who.error) { setState({ step: 'error', text: who.error }); return; }
      const det = await supabase.auth.oauth.getAuthorizationDetails(authId);
      if (off) return;
      if (det.error || !det.data) { setState({ step: 'error', text: (det.error && det.error.message) || 'This sign-in request is not valid or has expired. Start again from your AI app.' }); return; }
      // already allowed before: Supabase answers with where to go back to
      if (!('authorization_id' in det.data) && det.data.redirect_url) { window.location.assign(det.data.redirect_url); return; }
      if (!who.role) {
        const res = await supabase.auth.oauth.denyAuthorization(authId, { skipBrowserRedirect: true });
        if (off) return;
        setState({ step: 'refused', viewer: who.viewer, back: res.data && res.data.redirect_url });
        return;
      }
      setState({ step: 'ask', role: who.role, client: (det.data.client && det.data.client.name) || 'An AI app', redirect: det.data.redirect_uri || '' });
    })();
    return () => { off = true; };
  }, [session, authId]);

  if (!supabase) return <Splash><div className="msg">This app is not connected to its database here, so AI apps cannot be connected.</div></Splash>;
  if (!authId) return <Splash><div className="msg">This page is opened by an AI app when you connect it to Sprint Control. Start from the AI app.</div></Splash>;
  if (session === undefined) return <Splash><div className="msg">Loading…</div></Splash>;

  if (!session) {
    const signIn = () => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.href } });
    return (
      <Splash>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}><Logo size={28} /><b>Sprint Control</b></div>
        <p style={{ marginTop: 0 }}>Sign in to connect an AI app to your projects. It will only be able to <b>read</b>.</p>
        <button type="button" className="btn primary" style={btn} onClick={signIn}>Continue with Google</button>
      </Splash>
    );
  }

  const decide = async (allow) => {
    setState((s) => ({ ...s, busy: true }));
    const res = allow
      ? await supabase.auth.oauth.approveAuthorization(authId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authId, { skipBrowserRedirect: true });
    if (res.error || !res.data || !res.data.redirect_url) { setState({ step: 'error', text: (res.error && res.error.message) || 'Could not finish. Start again from your AI app.' }); return; }
    window.location.assign(res.data.redirect_url);
  };

  if (state.step === 'loading') return <Splash><div className="msg">Checking your access…</div></Splash>;
  if (state.step === 'error') return <Splash><b>Could not connect</b><p className="msg">{state.text}</p></Splash>;
  if (state.step === 'refused') {
    return (
      <Splash>
        <b>AI connector not available for this account</b>
        <p className="msg">
          {state.viewer
            ? 'The AI connector is for Admins, Project Managers and Team members. Your account has Viewer access only.'
            : 'This account (' + (session.user.email || '') + ') has not been invited to any project.'}{' '}
          Ask the admin if you need it.
        </p>
        {state.back && <a href={state.back}>Back to the AI app</a>}
      </Splash>
    );
  }
  return (
    <Splash>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}><Logo size={28} /><b>Sprint Control</b></div>
      <h2 style={{ fontSize: 18, margin: '0 0 8px' }}>Allow {state.client} to read your projects?</h2>
      <p className="msg" style={{ marginTop: 0 }}>Signed in as {session.user.email} ({state.role}).</p>
      <ul style={{ paddingLeft: 18, lineHeight: 1.5 }}>
        <li>It can <b>read</b> sprint status, overdue work, blockers, workload and risks for the projects you can open{state.role === 'Team member' ? '' : ', and budget figures'}.</li>
        <li>It <b>cannot change anything</b>: no edits, no invitations, no uploads.</li>
        <li>It sees only what you see in the app. You can disconnect it from the AI app at any time.</li>
      </ul>
      {state.redirect && <p className="msg">After you choose, you return to: {state.redirect}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button type="button" className="btn primary" style={btn} disabled={state.busy} onClick={() => decide(true)}>Allow read-only access</button>
        <button type="button" className="btn" style={btn} disabled={state.busy} onClick={() => decide(false)}>Deny</button>
      </div>
    </Splash>
  );
}
