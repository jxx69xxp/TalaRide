import type { Metadata, Viewport } from 'next'
import { JetBrains_Mono, Plus_Jakarta_Sans, Space_Grotesk } from 'next/font/google'
import './globals.css'

const body = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-body' })
const heading = Space_Grotesk({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-heading' })
const code = JetBrains_Mono({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-code' })

export const metadata: Metadata = {
  title: 'TalaRide',
  description: 'Car-care log that works offline',
  appleWebApp: { capable: true, title: 'TalaRide', statusBarStyle: 'default' },
  icons: { apple: '/icons/icon-192.png' },
}

export const viewport: Viewport = { themeColor: '#903f00', width: 'device-width', initialScale: 1 }

const register = `if('serviceWorker' in navigator&&${JSON.stringify(process.env.NODE_ENV === 'production')})addEventListener('load',()=>navigator.serviceWorker.register('/sw.js'))`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full antialiased ${body.variable} ${heading.variable} ${code.variable}`}>
      <body className="min-h-full flex flex-col">
        {children}
        <script dangerouslySetInnerHTML={{ __html: register }} />
      </body>
    </html>
  )
}
