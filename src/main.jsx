import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
import './mobile.css';
import CloudGate from './components/CloudGate';
import { UIProvider } from './components/UI';
import OAuthConsent, { isConsentPage } from './components/OAuthConsent';

// /oauth/consent is the AI connector's sign-in page (OAuthConsent.jsx); everything else is the app.
createRoot(document.getElementById('root')).render(
  isConsentPage() ? (
    <StrictMode>
      <OAuthConsent />
    </StrictMode>
  ) : (
  <StrictMode>
    <CloudGate>
      <UIProvider>
        <App />
      </UIProvider>
    </CloudGate>
  </StrictMode>
  )
);
