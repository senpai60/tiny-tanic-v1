import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { useGLTF } from '@react-three/drei'
import './index.css'
import App from './App.tsx'

// Local self-hosted Draco GLTF decoder (zero CDN dependency on mobile / iPhone Safari)
useGLTF.setDecoderPath('/draco/')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
