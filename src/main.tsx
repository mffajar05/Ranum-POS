import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import { useThemeStore } from './store/useThemeStore';
import App from './App';

useThemeStore.getState().initTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
