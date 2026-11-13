import React from 'react'
import { createRoot } from 'react-dom/client'
import 'mathlive'
import 'mathlive/fonts.css'
import './styles.css'
import App from './App'

window.addEventListener('error', event => {
  const root = document.getElementById('root')
  if (root && !root.hasChildNodes()) root.textContent = `Mr.Summaries Notes could not start: ${event.message}`
})

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
)
