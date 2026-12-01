import './globals.css';

export const metadata = {
  title: 'SelfDuit',
  description: 'Student bill-splitting and budget tracker',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
