import './globals.css';

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : 'http://localhost:3000';

// oxlint-disable-next-line react/only-export-components
export const metadata = {
  metadataBase: new URL(siteUrl),
  title: 'SelfDuit',
  description: 'Student bill-splitting and budget tracker',
  applicationName: 'SelfDuit',
  icons: { icon: '/favicon.svg' },
  openGraph: {
    title: 'SelfDuit',
    description: 'Student bill-splitting and budget tracker',
    url: '/',
    siteName: 'SelfDuit',
    type: 'website',
  },
};

// oxlint-disable-next-line react/only-export-components
export const viewport = {
  themeColor: '#00796b',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
