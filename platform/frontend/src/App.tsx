import { useEffect, useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { SocketProvider } from './context/SocketContext';
import { AuthProvider } from './context/AuthContext';
import { RoomProvider, useRoom } from './context/RoomContext';
import { PlayingNowProvider } from './context/PlayingNowContext';
import { SearchProvider } from './context/SearchContext';
import { SongsProvider } from './context/SongsContext';
import { QueueProvider } from './context/QueueContext';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { ToastProvider } from './components/common/Toast';
import { Header } from './components/layout/Header';
import { SearchView } from './components/views/SearchView';
import { SongView } from './components/views/SongView';
import { PlayingNowView } from './components/views/PlayingNow';
import { QueueView } from './components/views/QueueView';
import { PlaylistView } from './components/views/PlaylistView';
import { MyPicksView } from './components/views/MyPicksView';
import { SandboxView } from './components/views/SandboxView';
import { SandboxTabletPage } from './components/views/SandboxTablet';
import { PlaygroundView } from './components/views/PlaygroundView';
import { preloadBackgrounds } from './utils/backgrounds';
import { installViewportScrollGuard, resetPageScroll } from './utils/viewportScrollGuard';

import './App.css';

// Default room for redirects
const DEFAULT_ROOM = import.meta.env.VITE_DEFAULT_ROOM || 'alon';

// Preload backgrounds once on app start
preloadBackgrounds().catch(err => {
  console.warn('Some backgrounds failed to preload:', err);
});

// Inner layout component that uses hooks requiring room context
function RoomContent() {
  // Keyboard shortcuts for admin verse navigation (needs PlayingNowContext)
  useKeyboardShortcuts();
  const { room } = useRoom();
  const { pathname } = useLocation();

  useEffect(() => installViewportScrollGuard(), []);

  // Every screen starts at its top.
  useLayoutEffect(() => {
    document.querySelector('.app')?.scrollTo(0, 0);
    resetPageScroll();
  }, [pathname]);

  useEffect(() => {
    if (room?.displayName) {
      document.title = room.displayName;
    }
  }, [room?.displayName]);

  return (
    <div className="app">
      <Header />
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}

// Layout for room-scoped routes - includes all room-specific providers
// This MUST be inside a Route with :username param for useParams to work
function RoomLayout() {
  return (
    <RoomProvider>
      <ToastProvider>
        <PlayingNowProvider>
          <SearchProvider>
            <QueueProvider>
              <RoomContent />
            </QueueProvider>
          </SearchProvider>
        </PlayingNowProvider>
      </ToastProvider>
    </RoomProvider>
  );
}

function App() {
  return (
    <BrowserRouter>
      <SocketProvider>
        <AuthProvider>
          <SongsProvider>
            <Routes>
              {/* Tools - not room-scoped */}
              <Route path="/tools/sandbox" element={<SandboxView />} />
              <Route path="/tools/sandbox/tablet" element={<SandboxTabletPage />} />
              <Route path="/tools/playground" element={<PlaygroundView />} />
              
              {/* Redirect root paths to default room */}
              <Route path="/" element={<Navigate to={`/${DEFAULT_ROOM}`} replace />} />
              <Route path="/admin" element={<Navigate to={`/${DEFAULT_ROOM}/admin`} replace />} />
              <Route path="/login" element={<Navigate to={`/${DEFAULT_ROOM}/admin`} replace />} />
              
              {/* Legacy routes - redirect to default room */}
              <Route path="/song/:id" element={<Navigate to={`/${DEFAULT_ROOM}/song/:id`} replace />} />
              <Route path="/playing-now" element={<Navigate to={`/${DEFAULT_ROOM}/playing-now`} replace />} />
              <Route path="/queue" element={<Navigate to={`/${DEFAULT_ROOM}/queue`} replace />} />
              
              {/* Room-scoped routes - RoomLayout provides all room context + header */}
              <Route path="/:username" element={<RoomLayout />}>
                <Route index element={<SearchView />} />
                <Route path="admin" element={<SearchView />} />
                <Route path="song/:id" element={<SongView />} />
                <Route path="playing-now" element={<PlayingNowView />} />
                <Route path="queue" element={<QueueView />} />
                <Route path="playlist" element={<PlaylistView />} />
                <Route path="my-picks" element={<MyPicksView />} />
              </Route>
              
              {/* Fallback */}
              <Route path="*" element={<Navigate to={`/${DEFAULT_ROOM}`} replace />} />
            </Routes>
          </SongsProvider>
        </AuthProvider>
      </SocketProvider>
    </BrowserRouter>
  );
}

export default App;
