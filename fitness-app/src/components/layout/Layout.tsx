import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { BottomNav } from './BottomNav';
import { Header } from './Header';
import { SyncBanner } from './SyncBanner';
import { LocalBackupBanner } from './LocalBackupBanner';
import { ErrorBoundary } from '../shared/ErrorBoundary';

interface Props {
  children: ReactNode;
  profileName: string;
  onLogout: () => void;
}

export function Layout({ children, profileName, onLogout }: Props) {
  const { pathname } = useLocation();
  return (
    <div className="min-h-screen bg-bg">
      <Header profileName={profileName} onLogout={onLogout} />
      <main className="max-w-lg mx-auto px-5 pt-2 pb-20">
        <SyncBanner />
        <LocalBackupBanner />
        <ErrorBoundary key={pathname}>{children}</ErrorBoundary>
      </main>
      <BottomNav />
    </div>
  );
}
