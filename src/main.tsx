import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { RecoveryBoundary } from './components/RecoveryBoundary';
import { LanguageProvider } from './lib/LanguageContext';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RecoveryBoundary>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </RecoveryBoundary>
  </React.StrictMode>,
);
