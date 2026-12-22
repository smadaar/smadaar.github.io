# Hearth TV dashboard

Static, remote-friendly dashboard for Google Calendar, Google Tasks, and weather for CW12 4QF.

The background uses a random wide photo from Lorem Picsum on each page load, with a dark overlay behind the text. Its photo endpoint works without an API key; the underlying photos are CC0. [Lorem Picsum](https://picsum.photos/)

After five minutes without keyboard, remote, touch, or pointer input, the dashboard enters an idle screensaver with a large clock and a darkened photo. The image changes every five minutes. Press any remote key or tap/click to return.

## Enable Google Calendar and Tasks

1. In Google Cloud Console, create or choose a project and enable **Google Calendar API** and **Google Tasks API**.
2. Configure the OAuth consent screen. If the app is in testing mode, add the Google account you will use as a test user.
3. Create an OAuth client ID with application type **Web application**.
4. Add the deployed site origin to **Authorized JavaScript origins** (for example, `https://example.github.io`). For local development, use the exact `http://localhost:<port>` origin.
5. Open the dashboard, choose the gear icon, and paste the client ID. Choose **Connect Google** and approve read-only Calendar and Tasks access.

The page does not contain a client secret. It saves the public client ID, access token, expiry, and selected calendar/task list in this browser's `localStorage`. Google access tokens expire; reconnect from the page when prompted. The token is readable by JavaScript running on this site's origin, so keep the page's scripts and dependencies trusted. Use HTTPS for the deployed site; `file://` is not a valid OAuth origin.

## Refresh behavior

The selected Google calendar takes two thirds of the dashboard width; Google Tasks takes the remaining third. The calendar has a weekly planner in four columns (Monday to Thursday on the first row, Friday to Sunday below) and a monthly grid. Select a day in the month grid to open its week. The task panel shows all open tasks in the selected list. Weather loads when the page opens, on the **Refresh** button, and every 15 minutes. Calendar and tasks refresh on the same cadence while the Google token remains valid. Use the D-pad up/down while either list is focused to scroll. After the Google token expires, choose **Connect Google** to authorize a fresh token.

Weather coordinates are looked up from the UK postcode on first load and cached in this browser; weather data is provided by Open-Meteo.
