import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store/StoreContext';
import { supabase } from '../lib/supabase';
import { Modal } from './UI';
import { uid } from '../lib/tasks';
import { ROLE_HINT, ROLE_LABEL, grantable } from '../lib/access';

const clean = (e) => String(e || '').trim().toLowerCase();
const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// Who can sign in to this project (project_members) and who is invited (project_invites).
// Shown on the Stakeholders tab, which only Admins and Project Managers can open.
export function useLogins() {
  const { S, cloud, role } = useStore();
  const [admins, setAdmins] = useState(new Set()); // emails of Admins; only an Admin can read this list
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    if (!cloud) return;
    const [m, i] = await Promise.all([
      supabase.from('project_members').select('user_id,email,role').eq('project_id', S.id).order('created_at', { ascending: true }),
      supabase.from('project_invites').select('id,email,role').eq('project_id', S.id).order('created_at', { ascending: true }),
    ]);
    if (m.error || i.error) return setErr('Could not load logins: ' + (m.error || i.error).message);
    setErr('');
    setMembers(m.data || []);
    setInvites(i.data || []);
    if (role === 'admin') {
      const a = await supabase.rpc('list_accounts');
      if (!a.error) setAdmins(new Set((a.data || []).filter((x) => x.is_admin).map((x) => clean(x.email))));
    }
  }, [S.id, cloud, role]);
  useEffect(() => { load(); }, [load]);
  const memberOf = (email) => (email ? members.find((m) => clean(m.email) === clean(email)) : null);
  const inviteOf = (email) => (email ? invites.find((i) => clean(i.email) === clean(email)) : null);
  const isAdmin = (email) => !!email && admins.has(clean(email));
  return { members, invites, err, load, memberOf, inviteOf, isAdmin };
}

function useActions(L, setMsg) {
  const { S, role } = useStore();
  const mayChange = (r) => role === 'admin' || (role === 'pm' && (r === 'member' || r === 'viewer'));
  const setRole = async (m, r) => {
    const up = await supabase.from('project_members').update({ role: r }).eq('project_id', S.id).eq('user_id', m.user_id);
    if (up.error) setMsg('Could not change the role: ' + up.error.message);
    L.load();
  };
  const remove = async (m) => {
    const del = await supabase.from('project_members').delete().eq('project_id', S.id).eq('user_id', m.user_id);
    if (del.error) setMsg('Could not remove the login: ' + del.error.message);
    L.load();
  };
  const dropInvite = async (i) => {
    const del = await supabase.from('project_invites').delete().eq('id', i.id);
    if (del.error) setMsg('Could not cancel the invitation: ' + del.error.message);
    L.load();
  };
  return { mayChange, setRole, remove, dropInvite };
}

function RoleSelect({ value, onChange, label }) {
  const { role } = useStore();
  const options = grantable(role);
  return (
    <select className="c" style={{ minWidth: 130 }} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {[value].concat(options.filter((o) => o !== value)).map((o) => (<option key={o} value={o}>{ROLE_LABEL[o]}</option>))}
    </select>
  );
}

// The Login cell of one stakeholder row.
export function LoginCell({ person, email, L, onGive, setMsg }) {
  const { cloud } = useStore();
  const a = useActions(L, setMsg);
  const m = L.memberOf(email);
  const inv = !m && L.inviteOf(email);
  if (L.isAdmin(email)) return <span className="cell msg" title="Admins can open every project">Admin{email && clean(email) === clean(cloud.email) ? ' (you)' : ''}</span>;
  if (m) {
    const self = m.user_id === cloud.userId;
    return (
      <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <span className="pill good">Can sign in</span>
        {a.mayChange(m.role) && !self ? <RoleSelect value={m.role} onChange={(r) => a.setRole(m, r)} label={'Login role of ' + person.name} /> : <span className="msg">{ROLE_LABEL[m.role]}{self ? ' (you)' : ''}</span>}
        {a.mayChange(m.role) && !self && <button className="x" onClick={() => a.remove(m)} aria-label={'Remove the login of ' + person.name} title="Remove their login to this project">✕</button>}
      </span>
    );
  }
  if (inv) {
    return (
      <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
        <span className="pill warn">Invited</span><span className="msg" style={{ whiteSpace: "nowrap" }}>{ROLE_LABEL[inv.role]}</span>
        <button className="x" onClick={() => a.dropInvite(inv)} aria-label={'Cancel the invitation of ' + person.name} title="Cancel the invitation">✕</button>
      </span>
    );
  }
  if (person.left) return <span className="cell msg">No login</span>;
  return <button className="btn" onClick={() => onGive(person)}>Give access</button>;
}

// Logins on this project that match no stakeholder in the list, so they can still be seen and removed.
export function OtherLogins({ emails, L, setMsg }) {
  const { cloud } = useStore();
  const a = useActions(L, setMsg);
  const known = new Set(emails.map(clean).filter(Boolean));
  const ms = L.members.filter((m) => !known.has(clean(m.email)));
  const is = L.invites.filter((i) => !known.has(clean(i.email)));
  if (!ms.length && !is.length) return null;
  return (
    <div style={{ marginTop: 12 }}>
      <h3 style={{ margin: '0 0 4px' }}>Other logins on this project</h3>
      <p className="hint">These people can open the project but are not on the stakeholder list above.</p>
      <table className="tbl">
        <tbody>
          {ms.map((m) => (
            <tr key={m.user_id}>
              <td>{m.email || '(no email)'}{m.user_id === cloud.userId ? ' (you)' : ''} <span className="pill good">Can sign in</span></td>
              <td>{a.mayChange(m.role) && m.user_id !== cloud.userId ? <RoleSelect value={m.role} onChange={(r) => a.setRole(m, r)} label={'Login role of ' + m.email} /> : ROLE_LABEL[m.role]}</td>
              <td>{a.mayChange(m.role) && m.user_id !== cloud.userId && <button className="x" onClick={() => a.remove(m)} aria-label={'Remove the login of ' + m.email}>✕</button>}</td>
            </tr>
          ))}
          {is.map((i) => (
            <tr key={i.id}>
              <td>{i.email} <span className="pill warn">Invited</span></td>
              <td>{ROLE_LABEL[i.role]}</td>
              <td><button className="x" onClick={() => a.dropInvite(i)} aria-label={'Cancel the invitation of ' + i.email}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Give one stakeholder a login: asks for an email if the directory has none, and a login role.
export function GiveAccessDialog({ person, dirEntry, dir, onClose, onDone }) {
  const { S, role, update } = useStore();
  const options = grantable(role);
  const [pick, setPick] = useState(options.includes('member') ? 'member' : options[0] || 'member');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const has = dirEntry && dirEntry.email;
  const em = has ? clean(dirEntry.email) : clean(email);

  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      if (!okEmail(em)) throw new Error('Enter a valid email address.');
      const owner = dir.find((o) => clean(o.email) === em && (!dirEntry || o.id !== dirEntry.id));
      if (!has && owner && clean(owner.name) !== clean(person.name)) throw new Error('That email already belongs to ' + owner.name + ' in the directory.');
      if (dirEntry && !has) {
        const r = await supabase.rpc('set_directory_email', { did: dirEntry.id, mail: em });
        if (r.error) throw r.error;
      } else if (!dirEntry) {
        // an older stakeholder that is not linked to the directory yet: link them to the entry with the same name, or add one
        const same = dir.find((o) => clean(o.name) === clean(person.name));
        if (same && same.email && clean(same.email) !== em) throw new Error(person.name + ' is in the directory with the email ' + same.email + '. Use that email, or ask an Admin to change it.');
        const did = same ? same.id : uid();
        const r = same ? (same.email ? { error: null } : await supabase.rpc('set_directory_email', { did, mail: em })) : await supabase.rpc('directory_create', { did, nm: person.name, rl: person.role || '', mail: em });
        if (r.error) throw r.error;
        update((p) => { const x = p.people.find((q) => q.id === person.id); if (x) x.dirId = did; });
      }
      const g = await supabase.rpc('grant_access', { pid: S.id, mail: em, r: pick });
      if (g.error) throw g.error;
      onDone(g.data === 'member' ? person.name + ' already has an account, so they can open this project now.' : person.name + ' is invited. Tell them to sign in with Google using ' + em + '.');
      onClose();
    } catch (e) {
      setErr('Could not give access: ' + (e.message || 'unknown error'));
      setBusy(false);
    }
  };

  return (
    <Modal title={'Give ' + person.name + ' a login'} onClose={onClose}>
      <p className="hint">They can then open this project with the role you choose. Someone who already has an account gets access straight away; anyone else gets an invitation for their Google sign-in.</p>
      {has ? <p className="msg">Email on file: {dirEntry.email}</p> : (
        <label className="fld">Email<input className="c w-name" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" aria-label="Email" autoFocus /></label>
      )}
      <label className="fld">Login role
        <select className="c" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Login role">
          {options.map((o) => (<option key={o} value={o}>{ROLE_LABEL[o]}</option>))}
        </select>
      </label>
      <p className="msg">{ROLE_HINT[pick]}</p>
      {err && <p className="msg" style={{ color: 'var(--bad)' }}>{err}</p>}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={busy || !em} onClick={go}>{busy ? 'Saving…' : 'Give access'}</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
