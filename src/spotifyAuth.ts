export function generateCodeVerifier(length: number): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  for (let i = 0; i < length; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

export async function generateCodeChallenge(codeVerifier: string): Promise<string> {
  const data = new TextEncoder().encode(codeVerifier);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function getStoredToken(): string | null {
  const token = localStorage.getItem("spotify_access_token");
  const expiry = localStorage.getItem("spotify_token_expiry");
  if (token && expiry && Date.now() < parseInt(expiry)) {
    return token;
  }
  localStorage.removeItem("spotify_access_token");
  localStorage.removeItem("spotify_token_expiry");
  return null;
}

export function storeTokenResponse(data: { access_token: string; expires_in?: number }) {
  localStorage.setItem("spotify_access_token", data.access_token);
  if (data.expires_in) {
    localStorage.setItem("spotify_token_expiry", (Date.now() + data.expires_in * 1000).toString());
  }
}

export function clearStoredToken() {
  localStorage.removeItem("spotify_access_token");
  localStorage.removeItem("spotify_token_expiry");
}

export async function redirectToSpotify(clientId: string, redirectUri: string) {
  const verifier = generateCodeVerifier(128);
  const challenge = await generateCodeChallenge(verifier);

  localStorage.setItem("spotify_code_verifier", verifier);

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: "user-library-read playlist-read-private",
    code_challenge_method: "S256",
    code_challenge: challenge,
  });

  document.location = `https://accounts.spotify.com/authorize?${params.toString()}`;
}