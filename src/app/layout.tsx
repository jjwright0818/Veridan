import type { Metadata } from 'next';
import { Onest, JetBrains_Mono } from 'next/font/google';
import ThemeProvider from '@/components/theme/ThemeProvider';
import { AuthProvider } from '@/context/AuthContext';
import 'katex/dist/katex.min.css';
import 'mathlive/fonts.css';
import './globals.css';

const onest = Onest({
  subsets: ['latin'],
  variable: '--font-onest',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
  weight: ['400', '500'],
});

export const metadata: Metadata = {
  title: 'Veridan',
  description: 'Method-faithful AI tutoring grounded in your teacher\'s materials',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${onest.variable} ${mono.variable}`}>
      <body>
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
