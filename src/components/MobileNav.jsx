import Menu from './Menu';
import { TABS } from './Header';
import { tabAllowed } from '../lib/access';
import { useStore } from '../store/StoreContext';

// Phones and small tablets only (hidden by CSS above 860px): a bar fixed to the bottom of the screen, within thumb reach,
// with the places people go most. "Projects" opens the sidebar drawer, "More" lists the rest of the project's tabs.
const Ic = ({ d }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
const I = {
  menu: <Ic d={<><path d="M4 6h16M4 12h16M4 18h10" /></>} />,
  home: <Ic d={<><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>} />,
  sprint: <Ic d={<><circle cx="12" cy="12" r="8.5" /><path d="M10.2 8.6l5 3.4-5 3.4z" fill="currentColor" stroke="none" /></>} />,
  backlog: <Ic d={<><path d="M4 13l2.2-7.2A1.5 1.5 0 0 1 7.6 4.7h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13v5.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z" /><path d="M4 13h4.5l1.5 2.5h4l1.5-2.5H20" /></>} />,
  more: <Ic d={<><circle cx="5.5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="18.5" cy="12" r="1.3" fill="currentColor" /></>} />,
};

// the sprint people most likely want: the active one, else the next planned, else the latest
export const focusSprint = (S) =>
  S.sprints.find((s) => s.status === 'Active') || S.sprints.find((s) => s.status !== 'Done') || S.sprints[S.sprints.length - 1] || null;

export default function MobileNav({ onMenu, onNavigate }) {
  const { S, nav, setNav, role } = useStore();
  const sp = focusSprint(S);
  const go = (patch) => { setNav(patch); onNavigate && onNavigate(); };
  const onDash = nav.view === 'project' && nav.tab === 'dash';
  const onSprint = nav.view === 'sprint' && nav.sprintId && nav.sprintId !== 'backlog';
  const onBacklog = nav.view === 'sprint' && nav.sprintId === 'backlog';
  const moreTabs = TABS.filter(([id]) => id !== 'dash' && tabAllowed(role, id));
  const onMore = nav.view === 'project' && nav.tab !== 'dash';
  const Btn = ({ on, icon, label, onClick, disabled }) => (
    <button type="button" className={'mn-b' + (on ? ' on' : '')} aria-current={on ? 'page' : undefined} onClick={onClick} disabled={disabled}>
      {icon}<span>{label}</span>
    </button>
  );
  return (
    <nav className="mnav" aria-label="Main">
      <Btn icon={I.menu} label="Projects" onClick={onMenu} />
      <Btn icon={I.home} label="Dashboard" on={onDash} onClick={() => go({ view: 'project', tab: 'dash' })} />
      <Btn icon={I.sprint} label={onSprint ? 'Sprint' : sp ? sp.name : 'Sprint'} on={onSprint} disabled={!sp} onClick={() => sp && go({ view: 'sprint', sprintId: sp.id })} />
      <Btn icon={I.backlog} label="Backlog" on={onBacklog} onClick={() => go({ view: 'sprint', sprintId: 'backlog' })} />
      <Menu
        className={'mn-b' + (onMore ? ' on' : '')}
        title="More project pages"
        label={<>{I.more}<span>More</span></>}
        items={moreTabs.map(([id, label]) => ({ label, active: onMore && nav.tab === id, onClick: () => go({ view: 'project', tab: id }) }))}
      />
    </nav>
  );
}
