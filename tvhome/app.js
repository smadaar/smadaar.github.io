const $ = (selector) => document.querySelector(selector);
const STORE = { clientId: 'hearth.google.clientId', token: 'hearth.google.accessToken', expiry: 'hearth.google.expiresAt', calendar: 'hearth.google.calendarId', tasklist: 'hearth.google.taskListId', location: 'hearth.weather.coordinates' };
const SCOPES = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/tasks.readonly';
const BBC_FEED = 'https://feeds.bbci.co.uk/news/rss.xml';
const REFRESH_MS = 15 * 60 * 1000;
let calendars = [];
let taskLists = [];
let tokenClient;
let lastUpdated = { news: null, weather: null };

function updateDateTime() {
  const now = new Date();
  $('#clock').textContent = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(now);
  $('#date').textContent = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now).toUpperCase();
}
updateDateTime();
setInterval(updateDateTime, 30_000);

// Random wide photo on each page load, with a strong overlay to keep TV text legible.
document.documentElement.style.setProperty('--ambient-photo', `url("https://picsum.photos/1920/1080?random=${Date.now()}")`);

function setStatus(selector, text) { $(selector).textContent = text; }
function setBusy(button, busy, label = 'REFRESH') {
  button.disabled = busy;
  button.classList.toggle('is-loading', busy);
  if (button.id === 'refresh-button') button.innerHTML = busy ? '<span aria-hidden="true">↻</span> UPDATING' : '<span aria-hidden="true">↻</span> REFRESH';
  if (button.id === 'google-connect') button.textContent = busy ? 'Connecting…' : label;
}
function tokenIsValid() {
  const token = localStorage.getItem(STORE.token);
  const expiry = Number(localStorage.getItem(STORE.expiry) || 0);
  return Boolean(token && expiry > Date.now() + 30_000);
}
function getToken() { return tokenIsValid() ? localStorage.getItem(STORE.token) : null; }
function saveToken(response) {
  const expiresIn = Number(response.expires_in || 3600);
  localStorage.setItem(STORE.token, response.access_token);
  localStorage.setItem(STORE.expiry, String(Date.now() + expiresIn * 1000));
}
function clearToken() {
  localStorage.removeItem(STORE.token);
  localStorage.removeItem(STORE.expiry);
  calendars = [];
  taskLists = [];
}
function htmlEscape(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('visible'), 4500);
}

async function googleApi(path) {
  const token = getToken();
  if (!token) throw new Error('Google authorization expired. Select Connect Google to reconnect.');
  const response = await fetch(`https://www.googleapis.com/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) {
    clearToken();
    updateGoogleControls();
    throw new Error('Google authorization expired. Select Connect Google to reconnect.');
  }
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error?.message || `Google API returned ${response.status}.`);
  return payload;
}

function replaceOptions(select, items, selectedId, placeholder) {
  select.replaceChildren();
  if (!items.length) {
    const option = document.createElement('option'); option.textContent = placeholder; option.value = ''; select.append(option); select.disabled = true; return;
  }
  for (const item of items) {
    const option = document.createElement('option'); option.value = item.id; option.textContent = item.summary || item.title || 'Untitled'; select.append(option);
  }
  const available = items.some((item) => item.id === selectedId);
  select.value = available ? selectedId : items[0].id;
  select.disabled = false;
}

function formatTime(event) {
  if (event.start.date) return 'ALL DAY';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(event.start.dateTime));
}
function renderEvents(events) {
  const list = $('#event-list');
  const now = new Date();
  const upcoming = events.filter((event) => event.status !== 'cancelled' && (!event.end?.dateTime || new Date(event.end.dateTime) > now));
  if (!upcoming.length) {
    list.innerHTML = '<div class="empty-state"><span class="empty-icon">◷</span><strong>No more plans today</strong><span>Nothing else is scheduled on this calendar.</span></div>';
    return;
  }
  list.innerHTML = upcoming.slice(0, 5).map((event) => `<div class="event-item"><div class="event-time"><strong>${htmlEscape(formatTime(event))}</strong></div><div class="event-rule"></div><div class="event-details"><h3>${htmlEscape(event.summary || 'Busy')}</h3><p>${htmlEscape(event.location || (event.organizer?.displayName ? `With ${event.organizer.displayName}` : ''))}</p></div></div>`).join('');
}
function renderTasks(tasks) {
  const list = $('#task-list');
  const openTasks = tasks.filter((task) => task.status !== 'completed' && !task.deleted);
  if (!openTasks.length) {
    list.innerHTML = '<div class="empty-state"><span class="empty-icon">✓</span><strong>All caught up</strong><span>No open tasks in this list.</span></div>';
    return;
  }
  list.innerHTML = openTasks.slice(0, 7).map((task) => {
    const due = task.due ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(task.due)) : '';
    return `<div class="task-item"><span class="task-check" aria-hidden="true"></span><div class="task-copy"><strong>${htmlEscape(task.title || 'Untitled task')}</strong>${due ? `<span>Due ${htmlEscape(due)}</span>` : ''}</div></div>`;
  }).join('');
}

async function loadCalendars() {
  const data = await googleApi('calendar/v3/users/me/calendarList?maxResults=250');
  calendars = data.items || [];
  replaceOptions($('#calendar-select'), calendars, localStorage.getItem(STORE.calendar), 'No calendars found');
  if (!calendars.length) { $('#event-list').innerHTML = '<div class="empty-state"><strong>No readable calendars found</strong><span>Check calendar sharing in your Google account.</span></div>'; return; }
  localStorage.setItem(STORE.calendar, $('#calendar-select').value);
  await loadEvents();
}
async function loadEvents() {
  const calendarId = $('#calendar-select').value;
  if (!calendarId || !getToken()) return;
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  const params = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '25' });
  const data = await googleApi(`calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`);
  renderEvents(data.items || []);
  const chosen = calendars.find((calendar) => calendar.id === calendarId);
  setStatus('#calendar-status', chosen?.summary || 'Calendar updated');
}
async function loadTaskLists() {
  const data = await googleApi('tasks/v1/users/@me/lists?maxResults=100');
  taskLists = data.items || [];
  replaceOptions($('#tasklist-select'), taskLists, localStorage.getItem(STORE.tasklist), 'No task lists found');
  if (!taskLists.length) { $('#task-list').innerHTML = '<div class="empty-state"><strong>No task lists found</strong><span>Create one in Google Tasks first.</span></div>'; return; }
  localStorage.setItem(STORE.tasklist, $('#tasklist-select').value);
  await loadTasks();
}
async function loadTasks() {
  const listId = $('#tasklist-select').value;
  if (!listId || !getToken()) return;
  const params = new URLSearchParams({ maxResults: '100', showCompleted: 'false', showHidden: 'false' });
  const data = await googleApi(`tasks/v1/lists/${encodeURIComponent(listId)}/tasks?${params}`);
  renderTasks(data.items || []);
  const chosen = taskLists.find((list) => list.id === listId);
  setStatus('#task-status', chosen?.title || 'Google Tasks');
}
function updateGoogleControls() {
  const connected = tokenIsValid();
  $('#google-connect').textContent = connected ? 'Reconnect Google' : 'Connect Google';
  $('#google-connect').classList.toggle('connected', connected);
  if (!connected) {
    $('#calendar-select').disabled = true;
    $('#tasklist-select').disabled = true;
    setStatus('#calendar-status', 'Calendar data stays in this browser');
    setStatus('#task-status', 'Read-only view');
  }
}

function connectGoogle() {
  const clientId = localStorage.getItem(STORE.clientId)?.trim();
  if (!clientId) {
    $('#settings-dialog').showModal();
    $('#settings-feedback').textContent = 'Save your Google OAuth client ID to continue.';
    $('#client-id-input').focus();
    return;
  }
  if (!window.google?.accounts?.oauth2) {
    showToast('Google sign-in did not load. Check your internet connection and try again.');
    return;
  }
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPES,
    callback: async (response) => {
      setBusy($('#google-connect'), false);
      if (response.error || !response.access_token) { showToast(response.error_description || response.error || 'Google sign-in was cancelled.'); return; }
      saveToken(response);
      updateGoogleControls();
      try { await loadGoogleData(); showToast('Google Calendar and Tasks connected.'); }
      catch (error) { showToast(error.message); }
    },
    error_callback: (error) => { setBusy($('#google-connect'), false); showToast(error.message || 'Google sign-in could not open.'); }
  });
  setBusy($('#google-connect'), true);
  tokenClient.requestAccessToken();
}

async function loadGoogleData() {
  updateGoogleControls();
  const results = await Promise.allSettled([loadCalendars(), loadTaskLists()]);
  const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason.message);
  if (failures.length) throw new Error(failures.join(' '));
}

function relativeTime(date) {
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return 'JUST NOW';
  if (minutes < 60) return `${minutes} MIN AGO`;
  return `${Math.floor(minutes / 60)} HR AGO`;
}
async function loadNews() {
  const proxyUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(BBC_FEED)}`;
  const response = await fetch(proxyUrl, { cache: 'no-store' });
  if (!response.ok) throw new Error(`News feed returned ${response.status}`);
  const data = await response.json();
  if (data.status !== 'ok') throw new Error(data.message || 'BBC feed is temporarily unavailable.');
  const stories = (data.items || []).slice(0, 4);
  $('#news-list').innerHTML = stories.length ? stories.map((story) => {
    let url = 'https://www.bbc.co.uk/news';
    try {
      const parsed = new URL(story.link);
      if (parsed.protocol === 'https:' && /^(www\.)?bbc\.(co\.uk|com)$/i.test(parsed.hostname)) url = parsed.href;
    } catch { /* Use the BBC News landing page for invalid feed links. */ }
    const published = story.pubDate ? new Date(story.pubDate) : null;
    return `<a class="news-item focusable" href="${htmlEscape(url)}" target="_blank" rel="noreferrer"><span class="news-bullet"></span><span class="news-copy"><strong>${htmlEscape(story.title || 'BBC News story')}</strong><span>${published && !Number.isNaN(published.valueOf()) ? relativeTime(published) : 'BBC NEWS'}</span></span><span class="news-arrow">↗</span></a>`;
  }).join('') : '<div class="empty-state"><strong>No headlines available</strong><span>Try refreshing in a few minutes.</span></div>';
  lastUpdated.news = new Date();
  setStatus('#news-status', `BBC top stories · ${relativeTime(lastUpdated.news)}`);
}

async function getCoordinates() {
  const cached = localStorage.getItem(STORE.location);
  if (cached) { try { return JSON.parse(cached); } catch { localStorage.removeItem(STORE.location); } }
  const response = await fetch('https://api.postcodes.io/postcodes/CW12%204QF');
  if (!response.ok) throw new Error('Postcode lookup failed.');
  const data = await response.json();
  if (!data.result) throw new Error('Postcode CW12 4QF was not found.');
  const coordinates = { latitude: data.result.latitude, longitude: data.result.longitude };
  localStorage.setItem(STORE.location, JSON.stringify(coordinates));
  return coordinates;
}
function describeWeather(code) {
  if (code === 0) return ['Clear sky', '☀'];
  if (code <= 2) return ['Partly cloudy', '◐'];
  if (code === 3) return ['Overcast', '☁'];
  if (code <= 48) return ['Foggy', '〰'];
  if (code <= 67 || (code >= 80 && code <= 82)) return ['Rain showers', '☂'];
  if (code >= 95) return ['Thunderstorms', '⚡'];
  if (code <= 77 || code >= 85) return ['Wintry showers', '❄'];
  return ['Cloudy', '☁'];
}
async function loadWeather() {
  const { latitude, longitude } = await getCoordinates();
  const params = new URLSearchParams({ latitude, longitude, current: 'temperature_2m,weather_code', timezone: 'Europe/London' });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Weather service unavailable.');
  const data = await response.json();
  const [description, icon] = describeWeather(data.current.weather_code);
  $('#weather-temp').textContent = `${Math.round(data.current.temperature_2m)}°`;
  $('#weather-description').textContent = description;
  $('#weather-icon').textContent = icon;
  $('#weather-card').setAttribute('aria-label', `Weather in Congleton: ${Math.round(data.current.temperature_2m)} degrees, ${description}`);
  lastUpdated.weather = new Date();
}

async function refreshAll({ automatic = false } = {}) {
  const button = $('#refresh-button');
  if (!automatic) setBusy(button, true);
  const results = await Promise.allSettled([loadNews(), loadWeather()]);
  const errors = results.filter((result) => result.status === 'rejected').map((result) => result.reason.message);
  if (getToken()) {
    try { await loadGoogleData(); } catch (error) {
      errors.push(error.message);
      if (error.message.includes('expired')) {
        $('#google-connect').textContent = 'Reconnect Google';
        setStatus('#calendar-status', 'Reconnect Google to refresh');
        setStatus('#task-status', 'Reconnect Google to refresh');
      }
    }
  } else if (!automatic && localStorage.getItem(STORE.clientId)) {
    connectGoogle();
  }
  if (!automatic && errors.length) showToast(errors[0]);
  if (!automatic && !errors.length) showToast('Everything is up to date.');
  if (!automatic) setBusy(button, false);
}

$('#calendar-select').addEventListener('change', async (event) => {
  localStorage.setItem(STORE.calendar, event.target.value);
  try { await loadEvents(); } catch (error) { showToast(error.message); }
});
$('#tasklist-select').addEventListener('change', async (event) => {
  localStorage.setItem(STORE.tasklist, event.target.value);
  try { await loadTasks(); } catch (error) { showToast(error.message); }
});
$('#google-connect').addEventListener('click', () => connectGoogle());
$('#refresh-button').addEventListener('click', () => refreshAll());
$('#settings-button').addEventListener('click', () => {
  $('#client-id-input').value = localStorage.getItem(STORE.clientId) || '';
  $('#settings-feedback').textContent = '';
  $('#settings-dialog').showModal();
});
$('#save-settings').addEventListener('click', () => {
  const clientId = $('#client-id-input').value.trim();
  if (!clientId || !clientId.endsWith('.apps.googleusercontent.com')) {
    $('#settings-feedback').textContent = 'Enter a valid Google OAuth web client ID.';
    return;
  }
  if (clientId !== localStorage.getItem(STORE.clientId)) clearToken();
  localStorage.setItem(STORE.clientId, clientId);
  $('#settings-feedback').textContent = 'Saved in this browser. You can connect Google now.';
  updateGoogleControls();
  setTimeout(() => $('#settings-dialog').close(), 700);
});
$('#disconnect-button').addEventListener('click', () => {
  clearToken();
  localStorage.removeItem(STORE.clientId);
  localStorage.removeItem(STORE.calendar);
  localStorage.removeItem(STORE.tasklist);
  updateGoogleControls();
  $('#event-list').innerHTML = '<div class="empty-state"><span class="empty-icon">◷</span><strong>Connect your calendar</strong><span>Your selected calendar’s events will show here.</span></div>';
  $('#task-list').innerHTML = '<div class="empty-state"><span class="empty-icon">✓</span><strong>Your tasks, at a glance</strong><span>Connect Google to load a task list.</span></div>';
  $('#calendar-select').innerHTML = '<option>Connect Google to choose</option>';
  $('#tasklist-select').innerHTML = '<option>Connect Google to choose</option>';
  $('#settings-dialog').close();
  showToast('Saved Google connection removed from this browser.');
});

updateGoogleControls();
refreshAll({ automatic: true });
if (tokenIsValid()) loadGoogleData().catch((error) => showToast(error.message));
setInterval(() => refreshAll({ automatic: true }), REFRESH_MS);

// Make the page comfortable to browse with a Fire TV remote's directional pad.
document.addEventListener('keydown', (event) => {
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const direction = directions[event.key];
  if (!direction) return;
  const current = document.activeElement;
  // Let the D-pad operate the native calendar/task pickers while one is open.
  if (current.tagName === 'SELECT') return;
  const dialog = $('#settings-dialog');
  const scope = dialog.open ? dialog : document;
  const items = [...scope.querySelectorAll('.focusable')].filter((item) => item.getClientRects().length > 0 && !item.disabled);
  if (!items.includes(current)) { items[0]?.focus(); event.preventDefault(); return; }
  const currentRect = current.getBoundingClientRect();
  const x0 = currentRect.left + currentRect.width / 2;
  const y0 = currentRect.top + currentRect.height / 2;
  const [dx, dy] = direction;
  let nearest;
  let nearestScore = Infinity;
  for (const item of items) {
    if (item === current) continue;
    const rect = item.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const primary = dx ? (x - x0) * dx : (y - y0) * dy;
    if (primary <= 2) continue;
    const secondary = dx ? Math.abs(y - y0) : Math.abs(x - x0);
    const score = primary + secondary * 1.7;
    if (score < nearestScore) { nearest = item; nearestScore = score; }
  }
  if (nearest) { nearest.focus(); event.preventDefault(); }
});
