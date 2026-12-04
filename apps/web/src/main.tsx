import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './estilos.css';

// Aplica o tema salvo antes do primeiro desenho, sem piscar o tema errado.
const tema = localStorage.getItem('ceres.tema');
if (tema === 'claro' || tema === 'escuro') document.documentElement.dataset.tema = tema;

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
