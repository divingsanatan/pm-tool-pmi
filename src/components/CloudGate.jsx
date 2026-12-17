import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { StoreProvider } from '../store/StoreContext';
import { Login, Splash } from './CloudScreens';
import { INVITE_ONLY, demoOn, endDemo, hasAccess, startDemo } from '../lib/gate';

const signInGoogle = async () => {
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
  return error ? error.message : '';
};
const signOut = () => supabase.auth.signOut();

// Without Supabase settings: local-only mode, same as before.
// With them: sign in first, then the workspace is loaded from and saved to the cloud.
// Invite-only (lib/gate.js): a signed-in person with no access is signed out and shown why.
// Demo: the signed-out home page can open the app in local mode with sample data; nothing reaches Supabase.
export default function CloudGate({ children }) {
  const [session, setSession] = useState(undefined);
  const [demo, setDemo] = useState(() => !!supabase && demoOn());
  const [checked, setChecked] = useState(''); // user id that passed the invite check
  const [denied, setDenied] = useState(''); // email that was turned away

  useEffect(() => {
    if (!supabase || demo) return undefined;
    supabase.auth.getSession().then(({ data }) => setSession(data.session || null));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s || null));
    return () => data.subscription.unsubscribe();
  }, [demo]);

  const userId = session ? session.user.id : '';
  useEffect(() => {
    if (!INVITE_ONLY || !userId || checked === userId) return undefined;
    let off = false;
    hasAccess(supabase, userId).then(async (ok) => {
      if (off) return;
      if (ok) { setChecked(userId); return; }
      setDenied(session.user.email || 'this account');
      await supabase.auth.signOut();
    });
    return () => { off = true; };
  }, [userId, checked, session]);

  if (!supabase) return <StoreProvider>{children}</StoreProvider>;
  if (demo) {
    const exit = () => { endDemo(); setSession(undefined); setDemo(false); };
    return <StoreProvider demo={{ exit }}>{children}</StoreProvider>;
  }
  const tryDemo = () => { startDemo(); setDenied(''); setDemo(true); };
  if (session === undefined) return <Splash><div className="msg">Loading…</div></Splash>;
  if (!session) return <Login onGoogle={async () => { setDenied(''); return signInGoogle(); }} onDemo={tryDemo} denied={denied} />;
  if (INVITE_ONLY && checked !== userId) return <Splash><div className="msg">Checking your access…</div></Splash>;
  return (
    <StoreProvider key={session.user.id} cloud={{ userId: session.user.id, email: session.user.email, signOut }}>
      {children}
    </StoreProvider>
  );
}
