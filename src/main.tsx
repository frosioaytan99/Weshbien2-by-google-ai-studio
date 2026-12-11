import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === 'string' ? args[0] : '';
    if (first.includes('[GSI_LOGGER]') && first.includes('Failed to open popup window')) {
      console.warn(...args);
      return;
    }
    origError.apply(console, args);
  };
}

createRoot(document.getElementById('root')!).render(<App />);
