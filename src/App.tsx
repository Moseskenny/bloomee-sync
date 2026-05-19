import { useEffect, useState, useCallback } from 'react';
import { Music, ArrowRight, CheckCircle, RefreshCw, LogOut, Heart, ListMusic, Library, CheckSquare, Square } from 'lucide-react';
import { redirectToSpotify, getStoredToken, storeTokenResponse, clearStoredToken } from './spotifyAuth';

const CLIENT_ID = "8be132cceb7742c8830662d305f40266";
const REDIRECT_URI = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost"
  ? "http://127.0.0.1:5173/"
  : "https://YOUR_SUBDOMAIN.vercel.app/";

interface SpotifyArtist {
  name: string;
}

interface SpotifyTrackItem {
  track: {
    name: string;
    duration_ms: number;
    artists: SpotifyArtist[];
    album: { name: string };
  };
}

interface SpotifyPlaylist {
  id: string;
  name: string;
  description: string | null;
  tracks: { total: number };
  images: { url: string }[];
  owner: { display_name: string };
}

type SyncMode = 'idle' | 'liked' | 'playlists' | 'playlist_tracks' | 'select';

export default function App() {
  const [token, setToken] = useState<string | null>(getStoredToken);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [songCount, setSongCount] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [mode, setMode] = useState<SyncMode>('idle');
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [fetchedTracks, setFetchedTracks] = useState<SpotifyTrackItem[]>([]);
  const [fetchedName, setFetchedName] = useState<string>('');
  const [selectedTracks, setSelectedTracks] = useState<Set<number>>(new Set());
  const [selectAll, setSelectAll] = useState(true);
  const [showContent, setShowContent] = useState(false);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    const verifier = localStorage.getItem("spotify_code_verifier");

    if (code && verifier) {
      window.history.replaceState({}, document.title, window.location.pathname);
      setStatus('loading');

      fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          code_verifier: verifier,
        }),
      })
      .then(res => res.json())
      .then(data => {
        if (data.error || !data.access_token) {
          localStorage.removeItem("spotify_access_token");
          localStorage.removeItem("spotify_code_verifier");
          setToken(null);
          setStatus('error');
          setErrorMsg('Authorization failed. Please try again.');
        } else {
          setToken(data.access_token);
          storeTokenResponse(data);
          setStatus('idle');
        }
      })
      .catch(() => {
        setStatus('error');
        setErrorMsg('Network error during authorization.');
      });
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setShowContent(true), 50);
    return () => clearTimeout(timer);
  }, [status, mode]);

  const reset = useCallback(() => {
    setStatus('idle');
    setMode('idle');
    setPlaylists([]);
    setFetchedTracks([]);
    setFetchedName('');
    setSelectedTracks(new Set());
    setSelectAll(true);
    setSongCount(0);
    setErrorMsg('');
  }, []);

  const handleLogin = async () => {
    setStatus('loading');
    if (!window.crypto?.subtle) {
      setErrorMsg('Web Crypto API not available. Open via http://127.0.0.1:5173/ in a modern browser.');
      setStatus('error');
      return;
    }
    try {
      await redirectToSpotify(CLIENT_ID, REDIRECT_URI);
    } catch (err) {
      console.error('redirectToSpotify error:', err);
      setErrorMsg('Failed to initialize Spotify authorization. Check console for details.');
      setStatus('error');
    }
  };

  const handleLogout = () => {
    clearStoredToken();
    setToken(null);
    reset();
  };

  const paginatedFetch = async (url: string): Promise<SpotifyTrackItem[]> => {
    if (!token) throw new Error("Not authenticated");
    const allTracks: SpotifyTrackItem[] = [];
    let nextUrl: string | null = url;

    while (nextUrl) {
      const response = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem("spotify_access_token");
        setToken(null);
        setStatus('error');
        throw new Error("Session cache cleared. Please click 'Connect Spotify Library' again to grab a fresh valid token.");
      }

      if (response.status === 429) {
        const retryAfter = response.headers.get("Retry-After");
        const wait = Math.max(parseInt(retryAfter || "2"), 1);
        await new Promise(r => setTimeout(r, wait * 1000));
        continue;
      }

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const data = await response.json();
      allTracks.push(...data.items);
      setSongCount(allTracks.length);
      nextUrl = data.next;
    }

    return allTracks;
  };

  const downloadBloomeeJson = (name: string, tracks: SpotifyTrackItem[]) => {
    const bloomeeData = {
      playlistName: name,
      createdAt: new Date().toISOString(),
      tracks: tracks.map((item: SpotifyTrackItem, index: number) => ({
        id: index + 1,
        title: item.track.name,
        artist: item.track.artists.map((a: SpotifyArtist) => a.name).join(", "),
        album: item.track.album.name,
        duration: Math.floor(item.track.duration_ms / 1000).toString(),
        subtitle: item.track.artists[0]?.name || "Unknown Artist",
        type: "youtube"
      }))
    };

    const blob = new Blob([JSON.stringify(bloomeeData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = "bloomee_spotify_sync.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const syncLikedSongs = async () => {
    if (!token) return;
    setStatus('loading');
    setMode('liked');
    setErrorMsg('');

    try {
      const tracks = await paginatedFetch("https://api.spotify.com/v1/me/tracks?limit=50");
      if (tracks.length === 0) {
        setStatus('error');
        setErrorMsg('No liked songs found in your library.');
        return;
      }
      setFetchedTracks(tracks);
      setFetchedName("Spotify Liked Songs");
      setSelectedTracks(new Set(tracks.map((_, i) => i)));
      setSelectAll(true);
      setStatus('idle');
      setMode('select');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Sync failed');
    }
  };

  const loadPlaylists = async () => {
    if (!token) return;
    setStatus('loading');
    setMode('playlists');
    setErrorMsg('');

    try {
      const response = await fetch('https://api.spotify.com/v1/me/playlists?limit=50', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem("spotify_access_token");
        setToken(null);
        setStatus('error');
        setErrorMsg("Session cache cleared. Please click 'Connect Spotify Library' again to grab a fresh valid token.");
        return;
      }
      if (!response.ok) throw new Error('Failed to fetch playlists');
      const data = await response.json();
      if (data.items.length === 0) {
        setStatus('error');
        setErrorMsg('No playlists found in your library.');
        return;
      }
      setPlaylists(data.items);
      setStatus('idle');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load playlists');
    }
  };

  const syncPlaylist = async (playlist: SpotifyPlaylist) => {
    if (!token) return;
    setStatus('loading');
    setMode('playlist_tracks');
    setErrorMsg('');

    try {
      const tracks = await paginatedFetch(
        `https://api.spotify.com/v1/playlists/${playlist.id}/tracks?limit=50`
      );
      if (tracks.length === 0) {
        setStatus('error');
        setErrorMsg(`Playlist "${playlist.name}" has no tracks.`);
        return;
      }
      setFetchedTracks(tracks);
      setFetchedName(playlist.name);
      setSelectedTracks(new Set(tracks.map((_, i) => i)));
      setSelectAll(true);
      setStatus('idle');
      setMode('select');
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Sync failed');
    }
  };

  const toggleTrack = (index: number) => {
    setSelectedTracks(prev => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index); else next.add(index);
      setSelectAll(next.size === fetchedTracks.length);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectAll) {
      setSelectedTracks(new Set());
      setSelectAll(false);
    } else {
      setSelectedTracks(new Set(fetchedTracks.map((_, i) => i)));
      setSelectAll(true);
    }
  };

  const downloadSelected = () => {
    const selected = fetchedTracks.filter((_, i) => selectedTracks.has(i));
    if (selected.length === 0) return;
    downloadBloomeeJson(fetchedName, selected);
    setSongCount(selected.length);
    setStatus('success');
  };

  const transitionClass = showContent
    ? 'opacity-100 translate-y-0'
    : 'opacity-0 translate-y-3';

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-[#0b0b0f] relative overflow-hidden select-none">
      <div className="absolute top-[-10%] left-[-10%] w-[450px] h-[450px] bg-green-500/5 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[450px] h-[450px] bg-emerald-500/5 rounded-full blur-[140px] pointer-events-none" />

      <div className={`w-full max-w-sm bg-[#111115] border border-zinc-900 rounded-3xl p-8 shadow-2xl relative z-10 transition-all duration-500 ease-out ${transitionClass} flex flex-col`}>
        <div className="flex flex-col items-center text-center">
          <div className="h-12 w-12 bg-zinc-900 border border-zinc-800/60 rounded-2xl flex items-center justify-center mb-4 shadow-md">
            <Music className="h-5 w-5 text-green-400"/>
          </div>
          <h1 className="text-lg font-medium tracking-tight text-zinc-200">Bloomee Bridge</h1>
          <p className="text-xs text-zinc-500 mt-1">Pack your playlist for ad-free listening</p>
        </div>

        <div className="flex-1 flex flex-col justify-center py-8">
          {!token ? (
            <button
              onClick={handleLogin}
              disabled={status === 'loading'}
              className="w-full h-11 flex items-center justify-center gap-2 bg-zinc-100 hover:bg-zinc-200 text-zinc-950 font-medium text-xs tracking-wide rounded-xl transition-all duration-200 shadow-md active:scale-[0.98]"
            >
              Connect Spotify Library
              <ArrowRight className="h-3.5 w-3.5"/>
            </button>
          ) : (
            <div className="space-y-4">
              {status === 'idle' && mode === 'idle' && (
                <div className="space-y-3 transition-all duration-300 ease-out">
                  <button
                    onClick={syncLikedSongs}
                    className="w-full h-11 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 text-zinc-950 font-medium text-xs tracking-wide rounded-xl transition-all duration-200 shadow-md active:scale-[0.98]"
                  >
                    <Heart className="h-3.5 w-3.5"/>
                    Sync Liked Songs
                  </button>
                  <button
                    onClick={loadPlaylists}
                    className="w-full h-11 flex items-center justify-center gap-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium text-xs tracking-wide rounded-xl transition-all duration-200 shadow-md active:scale-[0.98]"
                  >
                    <ListMusic className="h-3.5 w-3.5"/>
                    Choose a Playlist
                  </button>
                </div>
              )}

              {status === 'idle' && mode === 'playlists' && (
                <div className="transition-all duration-300 ease-out">
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                      <Library className="h-3 w-3"/> Your Playlists
                    </p>
                    <button
                      onClick={reset}
                      className="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors duration-200"
                    >
                      Back
                    </button>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1 custom-scroll">
                    {playlists.map((playlist) => (
                      <button
                        key={playlist.id}
                        onClick={() => syncPlaylist(playlist)}
                        className="w-full flex items-center gap-3 bg-zinc-900/40 hover:bg-zinc-800/60 border border-zinc-900 rounded-xl p-3 transition-all duration-200 active:scale-[0.98] text-left group"
                      >
                        <div className="h-10 w-10 rounded-lg bg-zinc-800 flex-shrink-0 overflow-hidden">
                          {playlist.images?.[0]?.url ? (
                            <img src={playlist.images[0].url} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center">
                              <Music className="h-4 w-4 text-zinc-600"/>
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-zinc-300 truncate">{playlist.name}</p>
                          <p className="text-[10px] text-zinc-500">{playlist.tracks.total} tracks</p>
                        </div>
                        <ArrowRight className="h-3 w-3 text-zinc-600 flex-shrink-0 group-hover:text-zinc-400 transition-colors duration-200"/>
                      </button>
                    ))}
                  </div>
                </div>
              )}

            {status === 'idle' && mode === 'select' && (
              <div className="transition-all duration-300 ease-out">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs font-medium text-zinc-400 truncate max-w-[180px]">{fetchedName}</p>
                  <button
                    onClick={reset}
                    className="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors duration-200 flex-shrink-0"
                  >
                    Back
                  </button>
                </div>
                <button
                  onClick={toggleSelectAll}
                  className="flex items-center gap-1.5 mb-2 text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors duration-200"
                >
                  {selectAll
                    ? <CheckSquare className="h-3 w-3 text-green-400"/>
                    : <Square className="h-3 w-3 text-zinc-500"/>}
                  {selectAll ? `${fetchedTracks.length} selected` : 'Select all'}
                </button>
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1 custom-scroll mb-3">
                  {fetchedTracks.map((item, index) => (
                    <button
                      key={index}
                      onClick={() => toggleTrack(index)}
                      className="w-full flex items-center gap-2 bg-zinc-900/30 hover:bg-zinc-800/40 border border-zinc-900 rounded-lg p-2 transition-all duration-150 text-left"
                    >
                      {selectedTracks.has(index)
                        ? <CheckSquare className="h-3 w-3 text-green-400 flex-shrink-0"/>
                        : <Square className="h-3 w-3 text-zinc-600 flex-shrink-0"/>}
                      <span className="text-[10px] text-zinc-500 w-5 flex-shrink-0 text-right">{index + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-medium text-zinc-300 truncate">{item.track.name}</p>
                        <p className="text-[9px] text-zinc-500 truncate">
                          {item.track.artists.map((a: SpotifyArtist) => a.name).join(", ")}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
                <button
                  onClick={downloadSelected}
                  disabled={selectedTracks.size === 0}
                  className="w-full h-10 flex items-center justify-center gap-2 bg-green-500 hover:bg-green-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-medium text-xs tracking-wide rounded-xl transition-all duration-200 shadow-md active:scale-[0.98]"
                >
                  <Heart className="h-3.5 w-3.5"/>
                  Sync Selected ({selectedTracks.size})
                </button>
              </div>
            )}

            {status === 'loading' && (
              <div className="bg-zinc-900/40 border border-zinc-900 p-4 rounded-xl flex flex-col items-center text-center transition-all duration-300 ease-out">
                <RefreshCw className="h-4 w-4 text-green-400 animate-spin mb-2"/>
                <p className="text-xs font-medium text-zinc-300">
                  {mode === 'playlists' ? 'Loading Playlists...' :
                   mode === 'playlist_tracks' ? 'Fetching tracks...' :
                   mode === 'select' ? 'Preparing selection...' :
                   'Reading Liked Tracks...'}
                </p>
                {songCount > 0 && (
                  <p className="text-[10px] text-zinc-500 mt-0.5 animate-pulse">Found {songCount} songs...</p>
                )}
              </div>
            )}

              {status === 'success' && (
                <div className="bg-green-500/5 border border-green-500/10 p-5 rounded-xl flex flex-col items-center text-center transition-all duration-300 ease-out">
                  <CheckCircle className="h-5 w-5 text-green-400 mb-2"/>
                  <p className="text-xs font-medium text-green-400">Export Complete!</p>
                  <p className="text-[10px] text-zinc-400 mt-0.5 mb-3">{songCount} songs packed successfully into JSON.</p>
                  <button
                    onClick={reset}
                    className="px-3 h-7 text-[10px] font-medium border border-zinc-800 text-zinc-400 rounded-lg hover:bg-zinc-900 transition-all duration-200"
                  >
                    Sync Another
                  </button>
                </div>
              )}

              {status === 'error' && (
                <div className="bg-red-500/5 border border-red-500/10 p-4 rounded-xl text-center transition-all duration-300 ease-out">
                  <p className="text-[11px] font-medium text-red-400">{errorMsg || 'An error occurred.'}</p>
                  <button
                    onClick={reset}
                    className="mt-2 px-3 h-7 text-[10px] border border-zinc-800 text-zinc-300 rounded-lg hover:bg-zinc-900 transition-all duration-200"
                  >
                    Back
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-zinc-900 text-[10px] text-zinc-500">
                <span>Secure Session ✓</span>
                <button
                  onClick={handleLogout}
                  className="hover:text-zinc-300 flex items-center gap-1 transition-all duration-200"
                >
                  <LogOut className="h-2.5 w-2.5"/> Disconnect
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-zinc-900/60 text-center flex items-center justify-center gap-1 text-[10px] font-mono tracking-wider text-zinc-600 uppercase">
          Made with <Heart className="h-2.5 w-2.5 text-pink-500/60 fill-pink-500/10"/> for a real friend
        </div>
      </div>
    </div>
  );
}