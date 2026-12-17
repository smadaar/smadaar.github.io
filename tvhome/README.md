# Hearth TV dashboard

Static, remote-friendly dashboard for Google Calendar, Google Tasks, BBC News headlines, and weather for CW12 4QF.

The background uses a random wide photo from Lorem Picsum on each page load, with a dark overlay behind the text. Its photo endpoint works without an API key; the underlying photos are CC0. [Lorem Picsum](https://picsum.photos/)

## Enable Google Calendar and Tasks

1. In Google Cloud Console, create or choose a project and enable **Google Calendar API** and **Google Tasks API**.
2. Configure the OAuth consent screen. If the app is in testing mode, add the Google account you will use as a test user.
3. Create an OAuth client ID with application type **Web application**.
4. Add the deployed site origin to **Authorized JavaScript origins** (for example, `https://example.github.io`). For local development, use the exact `http://localhost:<port>` origin.
5. Open the dashboard, choose the gear icon, and paste the client ID. Choose **Connect Google** and approve read-only Calendar and Tasks access.

The page does not contain a client secret. It saves the public client ID, access token, expiry, and selected calendar/task list in this browser's `localStorage`. Google access tokens expire; reconnect from the page when prompted. The token is readable by JavaScript running on this site's origin, so keep the page's scripts and dependencies trusted. Use HTTPS for the deployed site; `file://` is not a valid OAuth origin.

## Refresh behavior

Weather and BBC News load when the page opens, on the **Refresh** button, and every 15 minutes. Calendar and task lists refresh on the same cadence while the Google token remains valid. After it expires, choose **Connect Google** to authorize a fresh token.

BBC headline data is fetched from the BBC RSS feed through RSS2JSON because the feed does not allow direct browser cross-origin reads. Headlines link back to BBC News. Weather coordinates are looked up from the UK postcode on first load and cached in this browser; weather data is provided by Open-Meteo.
