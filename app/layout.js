import './globals.css';

export const metadata = {
  title: 'Tatkal Digital Queue | Zero-Cost Railway Token System',
  description: 'Biometric-verified digital queue replacement for overnight railway Tatkal lines.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
