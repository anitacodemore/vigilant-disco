import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppWalletProvider } from "@/components/providers/AppWalletProvider";
import Link from "next/link";
import { ClientWalletButton } from "@/components/ClientWalletButton";
import { Toaster } from "react-hot-toast";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Candy pNFT Terminal",
  description: "Mint, Lock, and Update your pNFTs securely",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <AppWalletProvider>
          {/* Navigation Bar */}
          <nav className="fixed top-0 w-full z-50 glass-panel border-b border-t-0 border-l-0 border-r-0 border-white/10 px-6 py-4">
            <div className="max-w-7xl mx-auto flex items-center justify-between">
              <Link href="/" className="flex items-center gap-2 group">
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-brand-500 to-sky-400 flex items-center justify-center text-white font-bold opacity-90 group-hover:opacity-100 transition-opacity shadow-[0_0_15px_rgba(139,92,246,0.5)]">
                  C
                </div>
                <span className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-white/70">
                  Candy Terminal
                </span>
              </Link>
              
              <div className="flex items-center gap-6">
                <div className="hidden md:flex gap-6 text-sm font-medium text-white/70">
                  <Link href="/" className="hover:text-white transition-colors">Dashboard</Link>
                  <Link href="/mint" className="hover:text-white transition-colors">Mint</Link>
                </div>
                <div className="wallet-adapter-wrapper">
                  <ClientWalletButton />
                </div>
              </div>
            </div>
          </nav>

          {/* Main content padding for fixed nav */}
          <main className="pt-24 min-h-screen">
            {children}
          </main>
          
          <Toaster 
            position="bottom-right"
            toastOptions={{
              className: '!bg-black/90 !text-white !border !border-white/10 !backdrop-blur-md',
              style: {
                background: 'rgba(0,0,0,0.8)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.1)',
                backdropFilter: 'blur(10px)',
              }
            }}
          />
        </AppWalletProvider>
      </body>
    </html>
  );
}
