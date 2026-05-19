# AI Coding Agent Instructions: Fix 403 Forbidden Error & Correct API Endpoints

## 🛑 Current Bug Identified
The application authenticates successfully, but throwing an `API error: 403` when attempting to fetch songs. This is caused by a hardcoded mock URL string placeholder in the endpoint pagination variable loop, alongside potential Spotify sandbox developer profile exclusions.

---

## 🛠️ Action Items for the AI Agent

### Step 1: Fix Core Spotify API URL Endpoints in `src/App.tsx`
Open **`src/App.tsx`** and replace the fetch blocks to ensure they point directly to Spotify's production endpoints. 

1. Locate the token exchange block inside `useEffect` and verify it calls the official token gateway:
   ```typescript
   // Ensure this fetch call points directly to Spotify's authentication token swap endpoint
   fetch('[https://accounts.spotify.com/api/token](https://accounts.spotify.com/api/token)', {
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
Locate the syncLikedSongs function and change the starting URL string value from the placeholder directly to the official Spotify User Library endpoint:

TypeScript
// CHANGE THIS LINE inside syncLikedSongs:
let nextUrl: string | null = "[https://api.spotify.com/v1/me/tracks?limit=50](https://api.spotify.com/v1/me/tracks?limit=50)";
Step 2: Clear Application Cache Post-Fix
Because bad tokens or incorrect session variables can get trapped inside the browser storage context:

Click the Disconnect button on the UI layer to flush old localStorage items.

Clear your browser tab cookies/cache for 127.0.0.1.

📋 Manual Checklist For User (Developer Dashboard Setup)
If the 403 error persists after the code patch, the agent requires the user to verify sandbox accounts:

Open the Spotify Developer Dashboard and click your app project.

Go to User Management in the sidebar.

Explicitly verify that the email address of the Spotify account you are logging in with is listed under the whitelisted users pool. If it isn't there, add it instantly.


and allow the user to manually select the songs they want synced instead of always choosing all the liked songs

