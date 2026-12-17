// Who may use the app, and the demo mode.
//
// INVITE_ONLY (on unless VITE_INVITE_ONLY is set to "false" in Vercel): after Google sign-in, a person who is not an Admin and
// has no login on any project (no grant in the Stakeholders Login column or the Stakeholder directory, and no pending
// invitation) is signed out straight away and told to ask the admin for an invite. The database enforces the same rule on its
// own (migrations 0009, 0010, 0013), so this check is about a clear message, not the only lock.
// To open the app to the public later: set VITE_INVITE_ONLY=false in Vercel and redeploy.
export const INVITE_ONLY = String(import.meta.env.VITE_INVITE_ONLY ?? '').trim().toLowerCase() !== 'false';

// Is this signed-in person allowed in? Pending invitations are turned into memberships first (claim_invites), so a person
// invited before their first sign-in passes. Any error other than "not set up yet" lets them through to the normal screens,
// which show the error; the database still blocks what they may not see.
export async function hasAccess(sb, userId) {
  try {
    await sb.rpc('claim_invites');
  } catch (e) {
    /* no invitation to claim */
  }
  const [ad, mb] = await Promise.all([
    sb.from('app_admins').select('user_id').eq('user_id', userId).maybeSingle(),
    sb.from('project_members').select('project_id').eq('user_id', userId).limit(1),
  ]);
  if (ad.error || mb.error) return true;
  return !!ad.data || !!(mb.data && mb.data.length);
}

// Demo mode: the app runs with sample data kept only in this browser (its own storage key, so it never mixes with real work
// saved here). Nothing is sent to Supabase. The choice lasts for this browser tab until "Exit demo".
export const DEMO_KEY = 'sprint-control-demo';
const DEMO_FLAG = 'sprint-control-demo-on';
export const demoOn = () => { try { return sessionStorage.getItem(DEMO_FLAG) === '1'; } catch (e) { return false; } };
export const startDemo = () => { try { sessionStorage.setItem(DEMO_FLAG, '1'); } catch (e) { /* storage blocked: demo lasts until reload */ } };
export const endDemo = () => { try { sessionStorage.removeItem(DEMO_FLAG); } catch (e) { /* storage blocked */ } };
export const resetDemo = () => { try { localStorage.removeItem(DEMO_KEY); } catch (e) { /* storage blocked */ } };
