import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import './index.css'

if (typeof window !== 'undefined' && window.location.search.includes('_u=')) {
  const clean = new URL(window.location.href)
  clean.searchParams.delete('_u')
  window.history.replaceState({}, '', clean.pathname + clean.search + clean.hash)
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
