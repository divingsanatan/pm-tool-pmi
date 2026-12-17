import { useStore } from '../store/StoreContext';
import { resetDemo } from '../lib/gate';

// Shown on every screen of the demo opened from the home page: says the data is sample data kept only in this browser,
// and offers to start the demo over or leave it.
export default function DemoBar() {
  const { demo } = useStore();
  if (!demo) return null;
  const reset = () => { resetDemo(); window.location.reload(); };
  return (
    <div className="banner warn demo-bar" role="status">
      <span>Demo: sample data, saved only in this browser. Nothing is sent to the cloud. To use it for real, ask the admin for an invite.</span>
      <span className="row">
        <button className="btn" type="button" onClick={reset}>Start over</button>
        <button className="btn primary" type="button" onClick={demo.exit}>Exit demo</button>
      </span>
    </div>
  );
}
