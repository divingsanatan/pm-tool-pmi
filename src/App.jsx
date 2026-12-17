import { lazy, Suspense, useState } from 'react';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import { useStore } from './store/StoreContext';
import SprintView from './tabs/SprintView';
import OutsideBanner from './components/OutsideBanner';
import MobileNav from './components/MobileNav';
import DemoBar from './components/DemoBar';
import Logo from './components/Logo';
import { tabAllowed } from './lib/access';

// Each screen is downloaded the first time it is opened, so the first load stays small. The sprint list is the usual landing page and loads with the app.
const Dashboard = lazy(() => import('./tabs/Dashboard'));
const Timeline = lazy(() => import('./tabs/Timeline'));
const Activity = lazy(() => import('./tabs/Activity'));
const Budget = lazy(() => import('./tabs/Budget'));
const Raci = lazy(() => import('./tabs/Raci'));
const Stakeholders = lazy(() => import('./tabs/Stakeholders'));
const Raid = lazy(() => import('./tabs/Raid'));
const Change = lazy(() => import('./tabs/Change'));
const DraftSprint = lazy(() => import('./tabs/DraftSprint'));
const BacklogView = lazy(() => import('./tabs/BacklogView'));
const Loading = () => <div className="msg" style={{ padding: 24 }}>Loading…</div>;

const VIEWS = { dash: Dashboard, time: Timeline, budget: Budget, people: Stakeholders, raci: Raci, raid: Raid, change: Change, activity: Activity };

export default function App() {
  const { S, nav, role } = useStore();
  const [sb, setSb] = useState(false);
  const View = (tabAllowed(role, nav.tab) && VIEWS[nav.tab]) || Dashboard;

  return (
    <div className={'app' + (sb ? ' sb-open' : '')}>
      <Sidebar onNavigate={() => { setSb(false); window.scrollTo(0, 0); }} />
      <div className="sb-bg" onClick={() => setSb(false)} />
      <div className="content">
        <div className="mbar">
          <Logo className="mbar-logo" />
          <b>{S.meta.name}</b>
        </div>
        <DemoBar />
        <Suspense fallback={<Loading />}>
        {nav.view === 'draft' ? (
          <div className="wrap" key={S.id + ':draft:' + nav.draftId}>
            <DraftSprint />
          </div>
        ) : nav.view === 'sprint' ? (
          <div className="wrap" key={S.id + ':' + nav.sprintId}>
            {nav.sprintId === 'backlog' ? <BacklogView /> : <SprintView />}
          </div>
        ) : (
          <div className="wrap" key={S.id}>
            <Header />
            <OutsideBanner />
            <main>
              <View />
            </main>
          </div>
        )}
        </Suspense>
      </div>
      <MobileNav onMenu={() => setSb(true)} onNavigate={() => { setSb(false); window.scrollTo(0, 0); }} />
    </div>
  );
}
