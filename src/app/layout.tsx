import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'TalaRide',
  description: 'Car-care log that works offline',
  appleWebApp: { capable: true, title: 'TalaRide', statusBarStyle: 'default' },
  icons: { apple: '/icons/icon-192.png' },
}

export const viewport: Viewport = { themeColor: '#0f766e', width: 'device-width', initialScale: 1 }

const register = `if('serviceWorker' in navigator&&${JSON.stringify(process.env.NODE_ENV === 'production')})addEventListener('load',()=>navigator.serviceWorker.register('/sw.js'))`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {children}
        <script dangerouslySetInnerHTML={{ __html: register }} />
      </body>
    </html>
  )
}
