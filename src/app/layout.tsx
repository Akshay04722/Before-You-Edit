import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Before You Edit',
  description: 'Read the notes before you change the page.',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
