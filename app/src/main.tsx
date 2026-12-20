import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { BeretMailLoader, GlobalAILoadingOverlay } from './components/BeretMailLoader.tsx';
import './index.css';

const isLoaderPreview =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has('preview-loader');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isLoaderPreview ? (
      <BeretMailLoader fullscreen rotatePhrases width={700} />
    ) : (
      <>
        <App />
        <GlobalAILoadingOverlay />
      </>
    )}
  </StrictMode>
);
