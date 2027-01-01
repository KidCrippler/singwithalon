import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useSocket } from './SocketContext';
import { useRoom } from './RoomContext';
import { useToast } from '../components/common/Toast';
import { stateApi, songsApi, playlistApi } from '../services/api';
import type { PlayingState, SongStatusPayload, PlaylistWithSongs } from '../types';

interface PlayingNowContextValue {
  state: PlayingState;
  isLoading: boolean;
  
  // Viewer mode lock system
  viewerModeLocked: boolean;
  viewerDisplayMode: 'lyrics' | 'chords';  // Viewer's setting (used when locked)
  viewerVersesEnabled: boolean;            // Viewer's setting (used when locked)
  toggleViewerLock: () => void;            // Toggle lock (initializes from admin on lock-on)
  setViewerDisplayMode: (mode: 'lyrics' | 'chords') => void;
  setViewerVersesEnabled: (enabled: boolean) => void;
  
  // Computed effective values (locked ? viewer : admin)
  effectiveDisplayMode: 'lyrics' | 'chords';
  effectiveVersesEnabled: boolean;
  
  // Viewer's local override for key offset (null = use admin preference)
  viewerKeyOverride: number | null;
  setViewerKeyOverride: (override: number | null) => void;
  // Computed effective key offset
  effectiveKeyOffset: number;
  // Is viewer out of sync with admin's key?
  isKeyOutOfSync: boolean;
  
  // Verse bounds tracking (set by PlayingNowView when it calculates verses)
  maxVerseIndex: number;
  setMaxVerseIndex: (max: number) => void;
  
  // Playlist state
  activePlaylist: PlaylistWithSongs | null;
  playlistLength: number;

  // A song was picked and the server hasn't confirmed it yet
  isChangingSong: boolean;

  // Actions. Failures are reported to the user here; the returned promises
  // resolve to whether the action succeeded.
  setSong: (songId: number, trigger?: 'search' | 'song_view') => Promise<boolean>;
  clearSong: () => void;
  nextVerse: () => void;
  prevVerse: () => void;
  setVerse: (index: number) => void;
  setKeyOffset: (offset: number) => void;
  setKeyOffsetAndSync: (offset: number) => void;
  syncKeyToAll: () => void;
  setDisplayMode: (mode: 'lyrics' | 'chords') => void;
  toggleVersesEnabled: () => void;

  // Playlist actions
  nextPlaylistSong: () => void;
  prevPlaylistSong: () => void;
  jumpToPlaylistSong: (position: number) => Promise<boolean>;
  refreshPlaylist: () => void;

  // Playlist played tracking (per-playlist, localStorage-persisted)
  playlistPlayedSongIds: number[];
  resetPlaylistPlayed: () => void;
}

const defaultState: PlayingState = {
  currentSongId: null,
  currentVerseIndex: 0,
  currentKeyOffset: 0,
  displayMode: 'lyrics',
  versesEnabled: false,
  projectorWidth: null,
  projectorHeight: null,
  projectorLinesPerVerse: null,
  activePlaylistId: null,
  playlistPosition: -1,
  song: null,
  pendingSongIds: [],
  playedSongIds: [],
};

// Socket events that carry playing state. One arriving while the state is being
// fetched may be newer than the response.
const STATE_EVENTS = new Set([
  'song:changed', 'song:cleared', 'verse:changed', 'mode:changed', 'verses:toggled',
  'projector:resolution', 'songs:status-changed', 'playlist:position-changed', 'playlist:activated',
]);

const REFRESH_ATTEMPTS = 5;
const REFRESH_RETRY_MS = 2000;

const PlayingNowContext = createContext<PlayingNowContextValue | null>(null);

export function PlayingNowProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PlayingState>(defaultState);
  const [isLoading, setIsLoading] = useState(true);
  
  // Viewer mode lock system
  const [viewerModeLocked, setViewerModeLocked] = useState(false);
  const [viewerDisplayMode, setViewerDisplayMode] = useState<'lyrics' | 'chords'>('lyrics');
  const [viewerVersesEnabled, setViewerVersesEnabled] = useState(false);
  
  // Viewer's local override for key offset (null = use admin preference)
  const [viewerKeyOverride, setViewerKeyOverride] = useState<number | null>(null);
  
  // Verse bounds tracking (set by PlayingNowView when it calculates verses)
  const [maxVerseIndex, setMaxVerseIndex] = useState(0);

  // Playlist state
  const [activePlaylist, setActivePlaylist] = useState<PlaylistWithSongs | null>(null);

  // Playlist played tracking — persisted to localStorage per playlist
  const [playlistPlayed, setPlaylistPlayed] = useState<Record<number, number[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem('playlistPlayed') || '{}');
    } catch { return {}; }
  });

  const markPlaylistSongPlayed = useCallback((playlistId: number, songId: number) => {
    setPlaylistPlayed(prev => {
      const current = prev[playlistId] || [];
      if (current.includes(songId)) return prev;
      const updated = { ...prev, [playlistId]: [...current, songId] };
      localStorage.setItem('playlistPlayed', JSON.stringify(updated));
      return updated;
    });
  }, []);

  const resetPlaylistPlayed = useCallback(() => {
    if (!state.activePlaylistId) return;
    setPlaylistPlayed(prev => {
      const updated = { ...prev };
      delete updated[state.activePlaylistId!];
      localStorage.setItem('playlistPlayed', JSON.stringify(updated));
      return updated;
    });
  }, [state.activePlaylistId]);

  const playlistPlayedSongIds = (state.activePlaylistId ? playlistPlayed[state.activePlaylistId] : null) || [];

  const [isChangingSong, setIsChangingSong] = useState(false);

  const { socket, isConnected, isRoomJoined, joinRoom } = useSocket();
  const { roomUsername, getSessionId } = useRoom();
  const { showFailure } = useToast();

  // Latest song and room, readable from async code
  const currentSongIdRef = useRef(state.currentSongId);
  useEffect(() => { currentSongIdRef.current = state.currentSongId; }, [state.currentSongId]);
  const loadedRoomRef = useRef<string | null>(null);
  const refreshIdRef = useRef(0);
  const stateEventCountRef = useRef(0);

  // Bring this device up to date with the server.
  // The server doesn't store key changes made during a song, so as long as the song
  // is the same the key shown here is kept - otherwise a short Wi-Fi drop would
  // reset the player's transposition mid-song.
  const refreshState = useCallback(async () => {
    if (!roomUsername) return;
    const refreshId = ++refreshIdRef.current;

    for (let attempt = 1; attempt <= REFRESH_ATTEMPTS; attempt++) {
      const eventsBefore = stateEventCountRef.current;
      try {
        const fresh = await stateApi.get(roomUsername);
        if (refreshId !== refreshIdRef.current) return; // superseded by a newer refresh
        if (eventsBefore !== stateEventCountRef.current && attempt < REFRESH_ATTEMPTS) continue;

        const keepKey = loadedRoomRef.current === roomUsername &&
          fresh.currentSongId === currentSongIdRef.current;
        loadedRoomRef.current = roomUsername;
        setState(prev => keepKey ? { ...fresh, currentKeyOffset: prev.currentKeyOffset } : fresh);
        if (!keepKey) setViewerKeyOverride(null);
        return;
      } catch (error) {
        console.error('Failed to refresh room state:', error);
        await new Promise(resolve => setTimeout(resolve, REFRESH_RETRY_MS));
        if (refreshId !== refreshIdRef.current) return;
      }
    }
  }, [roomUsername]);

  // Computed effective values: when locked, use viewer's settings; otherwise use admin's
  const effectiveDisplayMode = viewerModeLocked ? viewerDisplayMode : state.displayMode;
  const effectiveVersesEnabled = viewerModeLocked ? viewerVersesEnabled : state.versesEnabled;
  
  // Computed effective key offset: viewer override takes precedence if set
  const effectiveKeyOffset = viewerKeyOverride ?? state.currentKeyOffset;
  
  // Is viewer out of sync with admin's key?
  const isKeyOutOfSync = effectiveKeyOffset !== state.currentKeyOffset;

  // Toggle lock - when turning ON, initialize viewer settings from admin's current state
  const toggleViewerLock = useCallback(() => {
    setViewerModeLocked(prev => {
      if (!prev) {
        // Turning lock ON - initialize viewer settings from admin's current state
        setViewerDisplayMode(state.displayMode);
        setViewerVersesEnabled(state.versesEnabled);
      }
      // Turning lock OFF - no action needed, we just use admin's state
      return !prev;
    });
  }, [state.displayMode, state.versesEnabled]);

  // Join socket room when room changes
  useEffect(() => {
    if (!socket || !isConnected || !roomUsername) return;
    
    const sid = getSessionId();
    joinRoom(roomUsername, sid);
  }, [socket, isConnected, roomUsername, joinRoom, getSessionId]);

  // Fetch initial state when room is available
  useEffect(() => {
    if (!roomUsername) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    refreshState().finally(() => setIsLoading(false));
  }, [roomUsername, refreshState]);

  // Changes made while this device was disconnected were broadcast without it, so
  // catch up every time the room is (re)joined.
  useEffect(() => {
    if (isRoomJoined) refreshState();
  }, [isRoomJoined, refreshState]);

  useEffect(() => {
    if (!socket) return;
    const countStateEvent = (event: string) => {
      if (STATE_EVENTS.has(event)) stateEventCountRef.current++;
    };
    socket.onAny(countStateEvent);
    return () => { socket.offAny(countStateEvent); };
  }, [socket]);

  // Listen for socket events
  useEffect(() => {
    if (!socket) return;

    socket.on('song:changed', (payload: { songId: number; verseIndex: number; keyOffset: number; displayMode: 'lyrics' | 'chords'; versesEnabled: boolean }) => {
      setState(prev => ({
        ...prev,
        currentSongId: payload.songId,
        currentVerseIndex: payload.verseIndex,
        currentKeyOffset: payload.keyOffset,
        displayMode: payload.displayMode,
        versesEnabled: payload.versesEnabled,
      }));
      // Initialize viewer's key to admin's key (but as their own independent offset)
      setViewerKeyOverride(payload.keyOffset);
    });

    socket.on('song:cleared', () => {
      setState(prev => ({
        ...prev,
        currentSongId: null,
        currentVerseIndex: 0,
        currentKeyOffset: 0,
        song: null,
      }));
    });

    socket.on('verse:changed', (payload: { verseIndex: number }) => {
      setState(prev => ({
        ...prev,
        currentVerseIndex: payload.verseIndex,
      }));
    });

    // Admin pushed key to all viewers - sync viewer's key to admin's
    socket.on('key:sync', (payload: { keyOffset: number }) => {
      setState(prev => ({
        ...prev,
        currentKeyOffset: payload.keyOffset,
      }));
      setViewerKeyOverride(payload.keyOffset);
    });

    socket.on('mode:changed', (payload: { displayMode: 'lyrics' | 'chords' }) => {
      setState(prev => ({
        ...prev,
        displayMode: payload.displayMode,
      }));
    });

    socket.on('projector:resolution', (payload: { width: number; height: number; linesPerVerse: number }) => {
      setState(prev => ({
        ...prev,
        projectorWidth: payload.width,
        projectorHeight: payload.height,
        projectorLinesPerVerse: payload.linesPerVerse,
      }));
    });

    socket.on('verses:toggled', (payload: { versesEnabled: boolean }) => {
      setState(prev => ({
        ...prev,
        versesEnabled: payload.versesEnabled,
      }));
    });

    socket.on('songs:status-changed', (payload: SongStatusPayload) => {
      setState(prev => ({
        ...prev,
        pendingSongIds: payload.pendingSongIds,
        playedSongIds: payload.playedSongIds,
      }));
    });

    socket.on('playlist:position-changed', (payload: { position: number; songId: number }) => {
      setState(prev => {
        if (prev.activePlaylistId) {
          markPlaylistSongPlayed(prev.activePlaylistId, payload.songId);
        }
        return { ...prev, playlistPosition: payload.position };
      });
      setActivePlaylist(prev => prev ? { ...prev, position: payload.position } : null);
    });

    socket.on('playlist:activated', (payload: { playlistId: number }) => {
      setState(prev => ({ ...prev, activePlaylistId: payload.playlistId, playlistPosition: -1 }));
    });

    return () => {
      socket.off('song:changed');
      socket.off('song:cleared');
      socket.off('verse:changed');
      socket.off('key:sync');
      socket.off('mode:changed');
      socket.off('projector:resolution');
      socket.off('verses:toggled');
      socket.off('songs:status-changed');
      socket.off('playlist:position-changed');
      socket.off('playlist:activated');
    };
  }, [socket, markPlaylistSongPlayed]);

  // Fetch song metadata when currentSongId changes
  useEffect(() => {
    if (state.currentSongId) {
      songsApi.get(state.currentSongId)
        .then(song => {
          setState(prev => ({ ...prev, song }));
        })
        .catch(console.error);
    }
  }, [state.currentSongId]);

  // Admin actions - all via REST API (server broadcasts via socket)
  // All actions now require roomUsername
  const setSong = useCallback(async (songId: number, trigger: 'search' | 'song_view' = 'search') => {
    if (!roomUsername) return false;
    setIsChangingSong(true);
    try {
      await stateApi.setSong(roomUsername, songId, trigger);
      // Same values the server broadcasts; applied here too so the old song never
      // flashes up if the response beats the broadcast.
      setState(prev => prev.currentSongId === songId ? prev : {
        ...prev, currentSongId: songId, currentVerseIndex: 0, currentKeyOffset: 0,
      });
      return true;
    } catch (error) {
      showFailure('השיר לא הוחלף', error);
      return false;
    } finally {
      setIsChangingSong(false);
    }
  }, [roomUsername, showFailure]);

  const clearSong = useCallback(() => {
    if (!roomUsername) return;
    stateApi.clearSong(roomUsername).catch(error => showFailure('השיר לא נוקה', error));
  }, [roomUsername, showFailure]);

  // Move a verse back or forth: update the screen at once, undo it if the server refuses
  const stepVerse = useCallback((delta: 1 | -1) => {
    if (!roomUsername) return;
    const songId = state.currentSongId;
    const move = (by: number) => setState(prev => prev.currentSongId !== songId ? prev : {
      ...prev,
      currentVerseIndex: Math.max(0, prev.currentVerseIndex + by),
    });
    move(delta);
    // Then sync with server (which broadcasts to other clients)
    const request = delta === 1 ? stateApi.nextVerse(roomUsername) : stateApi.prevVerse(roomUsername);
    request.catch(error => {
      move(-delta);
      showFailure('הפסוק לא הוחלף', error);
    });
  }, [roomUsername, state.currentSongId, showFailure]);

  const nextVerse = useCallback(() => {
    // Don't call API if we're already at or beyond the max verse
    if (state.currentVerseIndex < maxVerseIndex) stepVerse(1);
  }, [state.currentVerseIndex, maxVerseIndex, stepVerse]);

  const prevVerse = useCallback(() => {
    if (state.currentVerseIndex > 0) stepVerse(-1);
  }, [state.currentVerseIndex, stepVerse]);

  const setVerse = useCallback((verseIndex: number) => {
    if (!roomUsername) return;
    stateApi.setVerse(roomUsername, verseIndex).catch(error => showFailure('הפסוק לא הוחלף', error));
  }, [roomUsername, showFailure]);

  // Admin key change - local only, no server call
  const setKeyOffset = useCallback((keyOffset: number) => {
    setState(prev => ({
      ...prev,
      currentKeyOffset: keyOffset,
    }));
  }, []);

  // Set admin's key locally AND broadcast it to all viewers (takes the offset
  // explicitly to avoid broadcasting a stale closure value). If the broadcast fails
  // the admin keeps the new key: it's theirs to choose, only the viewers missed it.
  const setKeyOffsetAndSync = useCallback((keyOffset: number) => {
    setKeyOffset(keyOffset);
    if (!roomUsername) return;
    stateApi.syncKey(roomUsername, keyOffset)
      .catch(error => showFailure('הסולם לא נשלח לצופים', error));
  }, [roomUsername, setKeyOffset, showFailure]);

  // Sync admin's current key to all viewers
  const syncKeyToAll = useCallback(() => {
    setKeyOffsetAndSync(state.currentKeyOffset);
  }, [setKeyOffsetAndSync, state.currentKeyOffset]);

  const setDisplayMode = useCallback((displayMode: 'lyrics' | 'chords') => {
    if (!roomUsername) return;
    const previous = state.displayMode;
    // Optimistic update
    setState(prev => ({ ...prev, displayMode }));
    stateApi.setMode(roomUsername, displayMode).catch(error => {
      setState(prev => ({ ...prev, displayMode: previous }));
      showFailure('מצב התצוגה לא הוחלף', error);
    });
  }, [roomUsername, state.displayMode, showFailure]);

  const toggleVersesEnabled = useCallback(() => {
    if (!roomUsername) return;
    const toggle = () => setState(prev => ({ ...prev, versesEnabled: !prev.versesEnabled }));
    // Optimistic update
    toggle();
    stateApi.toggleVerses(roomUsername).catch(error => {
      toggle();
      showFailure('מצב הפסוקים לא הוחלף', error);
    });
  }, [roomUsername, showFailure]);

  // Playlist: stable fetch function — doesn't depend on state so it doesn't trigger cascades
  const refreshPlaylist = useCallback(() => {
    if (!roomUsername) return;
    playlistApi.getActive(roomUsername)
      .then(setActivePlaylist)
      .catch(() => setActivePlaylist(null));
  }, [roomUsername]);

  // Re-fetch active playlist only when activePlaylistId actually changes
  useEffect(() => {
    if (!state.activePlaylistId) {
      setActivePlaylist(null);
      return;
    }
    refreshPlaylist();
  }, [state.activePlaylistId, refreshPlaylist]);

  // Playlist actions
  const nextPlaylistSong = useCallback(() => {
    if (!roomUsername) return;
    playlistApi.next(roomUsername).catch(error => showFailure('השיר לא הוחלף', error));
  }, [roomUsername, showFailure]);

  const prevPlaylistSong = useCallback(() => {
    if (!roomUsername) return;
    playlistApi.prev(roomUsername).catch(error => showFailure('השיר לא הוחלף', error));
  }, [roomUsername, showFailure]);

  const jumpToPlaylistSong = useCallback(async (position: number) => {
    if (!roomUsername) return false;
    try {
      await playlistApi.jump(roomUsername, position);
      return true;
    } catch (error) {
      showFailure('השיר לא הוחלף', error);
      return false;
    }
  }, [roomUsername, showFailure]);

  const playlistLength = activePlaylist?.songs.length ?? 0;

  return (
    <PlayingNowContext.Provider value={{
      state,
      isLoading,
      viewerModeLocked,
      viewerDisplayMode,
      viewerVersesEnabled,
      toggleViewerLock,
      setViewerDisplayMode,
      setViewerVersesEnabled,
      effectiveDisplayMode,
      effectiveVersesEnabled,
      viewerKeyOverride,
      setViewerKeyOverride,
      effectiveKeyOffset,
      isKeyOutOfSync,
      maxVerseIndex,
      setMaxVerseIndex,
      activePlaylist,
      playlistLength,
      isChangingSong,
      setSong,
      clearSong,
      nextVerse,
      prevVerse,
      setVerse,
      setKeyOffset,
      setKeyOffsetAndSync,
      syncKeyToAll,
      setDisplayMode,
      toggleVersesEnabled,
      nextPlaylistSong,
      prevPlaylistSong,
      jumpToPlaylistSong,
      refreshPlaylist,
      playlistPlayedSongIds,
      resetPlaylistPlayed,
    }}>
      {children}
    </PlayingNowContext.Provider>
  );
}

export function usePlayingNow() {
  const context = useContext(PlayingNowContext);
  if (!context) {
    throw new Error('usePlayingNow must be used within a PlayingNowProvider');
  }
  return context;
}
