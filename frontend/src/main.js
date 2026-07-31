import "./styles.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";
const REFRESH_MS = 45000;
const app = document.getElementById("app");
const audio = document.getElementById("player");

// Frontend state: this object remembers login, tracks, search, and active song.
const state = {
  token: localStorage.getItem("musicToken") || "",
  user: JSON.parse(localStorage.getItem("musicUser") || "null"),
  tracks: [],
  filtered: [],
  currentId: null,
  playing: false,
  query: "",
  refreshTimer: null
};

// Page layout: this HTML builds the visible login, admin upload, player, library, and comment areas.
app.innerHTML = `
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">M</div>
        <div><p>Apple style</p><h1>Music</h1></div>
      </div>

      <nav class="side-nav" aria-label="Music navigation">
        <button class="active" type="button">Listen Now</button>
        <button type="button">Browse</button>
        <button type="button">Library</button>
      </nav>

      <section class="auth-panel">
        <div class="auth-head">
          <strong id="authTitle">Login</strong>
          <button id="toggleAuth" type="button">Signup</button>
        </div>
        <input id="username" autocomplete="username" placeholder="Username" />
        <input id="password" autocomplete="current-password" type="password" placeholder="Password" />
        <button id="authButton" class="primary-button">Login</button>
        <p id="authMessage"></p>
      </section>

      <section id="uploadPanel" class="upload-panel" hidden>
        <strong>Admin upload</strong>
        <input id="songTitle" placeholder="Song title" />
        <input id="artistName" placeholder="Artist" />
        <label class="file-button">
          <input id="musicFile" type="file" accept="audio/*" />
          <span>Choose audio</span>
        </label>
        <button id="uploadButton" class="primary-button">Upload music</button>
        <p id="uploadMessage"></p>
      </section>

      <nav class="library-stats" aria-label="Library summary">
        <div><strong id="songCount">0</strong><span>Tracks</span></div>
        <div><strong id="refreshCount">45s</strong><span>Auto refresh</span></div>
      </nav>
    </aside>

    <main class="main-panel">
      <header class="topbar">
        <div class="search-wrap">
          <span>Search</span>
          <input id="searchInput" type="search" placeholder="Search uploaded music" />
        </div>
        <button id="refreshButton">Refresh</button>
      </header>

      <div class="music-layout">
        <section class="player-column">
          <section class="now-playing">
            <div class="cover-art" id="coverArt"><span>M</span></div>
            <div class="track-copy">
              <p id="statusLabel">Ready to stream</p>
              <h2 id="trackTitle">Shared Music Library</h2>
              <span id="trackArtist">Login to upload as admin, or listen to public tracks.</span>
            </div>
            <div class="audio-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
          </section>

          <section class="controls" aria-label="Player controls">
            <div class="button-row">
              <button id="previousButton" class="icon-button" title="Previous">Prev</button>
              <button id="playButton" class="play-button" title="Play">Play</button>
              <button id="nextButton" class="icon-button" title="Next">Next</button>
            </div>
            <div class="time-row">
              <span id="currentTime">0:00</span>
              <input id="seekSlider" type="range" min="0" max="1000" value="0" />
              <span id="durationTime">0:00</span>
            </div>
          </section>

          <section class="content-grid">
            <div class="section-head">
              <div><p>Backend music</p><h3>Library</h3></div>
              <button id="playAllButton">Play all</button>
            </div>
            <div id="emptyState" class="empty-state">
              <strong>No backend music yet</strong>
              <span>The admin can upload songs, and every listener will fetch them automatically.</span>
            </div>
            <div id="trackList" class="track-list" aria-live="polite"></div>
          </section>
        </section>

        <section class="comments-panel">
          <div class="section-head">
            <div><p>User comments</p><h3 id="commentsTitle">Select a track</h3></div>
          </div>
          <div id="commentsList" class="comments-list">
            <span>Play or select a track to read comments.</span>
          </div>
          <div class="comment-form">
            <input id="commentInput" placeholder="Write a comment on this music file" />
            <button id="commentButton">Comment</button>
          </div>
          <p id="commentMessage"></p>
        </section>
      </div>
    </main>
  </div>
`;

const $ = (id) => document.getElementById(id);
let signupMode = false;

// Login/signup button: switches between the two auth modes.
$("toggleAuth").addEventListener("click", () => {
  signupMode = !signupMode;
  $("authTitle").textContent = signupMode ? "Signup" : "Login";
  $("authButton").textContent = signupMode ? "Create account" : "Login";
  $("toggleAuth").textContent = signupMode ? "Login" : "Signup";
});

// Event listeners: these connect user clicks and typing to the functions below.
$("authButton").addEventListener("click", authenticate);
$("uploadButton").addEventListener("click", uploadMusic);
$("refreshButton").addEventListener("click", fetchTracks);
$("searchInput").addEventListener("input", (event) => {
  state.query = event.target.value;
  renderTracks();
});
$("playButton").addEventListener("click", togglePlay);
$("previousButton").addEventListener("click", () => moveTrack(-1));
$("nextButton").addEventListener("click", () => moveTrack(1));
$("playAllButton").addEventListener("click", () => state.filtered[0] && selectTrack(state.filtered[0].id, true));
$("commentButton").addEventListener("click", addComment);
$("trackList").addEventListener("click", (event) => {
  const row = event.target.closest("[data-id]");
  if (row) selectTrack(row.dataset.id, true);
});
$("seekSlider").addEventListener("input", () => {
  if (audio.duration) audio.currentTime = (Number($("seekSlider").value) / 1000) * audio.duration;
});

audio.addEventListener("play", () => setPlaying(true));
audio.addEventListener("pause", () => setPlaying(false));
audio.addEventListener("ended", () => moveTrack(1));
audio.addEventListener("timeupdate", updateTime);

// Auth component logic: sends login/signup data to the backend.
async function authenticate() {
  const username = $("username").value.trim();
  const password = $("password").value;
  const endpoint = signupMode ? "/api/signup" : "/api/login";
  const result = await api(endpoint, {
    method: "POST",
    body: JSON.stringify({ username, password })
  });

  if (result.error) return show("authMessage", result.error);
  state.token = result.token;
  state.user = result.user;
  localStorage.setItem("musicToken", state.token);
  localStorage.setItem("musicUser", JSON.stringify(state.user));
  show("authMessage", `${state.user.username} signed in as ${state.user.role}.`);
  renderUser();
}

// Admin upload logic: sends the selected audio file to the backend.
async function uploadMusic() {
  const file = $("musicFile").files[0];
  if (!file) return show("uploadMessage", "Choose an audio file first.");
  const form = new FormData();
  form.append("title", $("songTitle").value);
  form.append("artist", $("artistName").value);
  form.append("file", file);

  const result = await api("/api/tracks", {
    method: "POST",
    body: form,
    headers: {}
  });

  if (result.error) return show("uploadMessage", result.error);
  $("musicFile").value = "";
  $("songTitle").value = "";
  $("artistName").value = "";
  show("uploadMessage", "Uploaded. Listeners will see it on the next refresh.");
  await fetchTracks();
}

// Comment logic: sends a logged-in user's message for the selected track.
async function addComment() {
  if (!state.currentId) return show("commentMessage", "Select a track first.");
  if (!state.user) return show("commentMessage", "Login first, then write your comment.");

  const message = $("commentInput").value.trim();
  const result = await api(`/api/tracks/${state.currentId}/comments`, {
    method: "POST",
    body: JSON.stringify({ message })
  });

  if (result.error) return show("commentMessage", result.error);
  $("commentInput").value = "";
  show("commentMessage", "Comment saved.");
  await fetchTracks();
}

// Fetch logic: reloads all backend music and comments.
async function fetchTracks() {
  const result = await api("/api/tracks");
  if (result.tracks) {
    state.tracks = result.tracks;
    renderTracks();
    renderComments();
  }
}

// Shared API helper: every frontend-to-backend request uses this.
async function api(path, options = {}) {
  const headers = options.headers ?? { "Content-Type": "application/json" };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  try {
    const response = await fetch(`${API_URL}${path}`, { ...options, headers });
    return await response.json();
  } catch {
    return { error: "Backend is not running." };
  }
}

// Track selection logic: selecting a track can also start playing it.
function selectTrack(id, shouldPlay = false) {
  const track = state.tracks.find((item) => item.id === id);
  if (!track) return;
  state.currentId = id;
  updateNowPlaying(track);
  renderTracks();
  renderComments();
  if (shouldPlay) playTrack(track);
}

// Player logic: points the audio element at the backend stream URL.
function playTrack(track) {
  audio.src = `${API_URL}/api/tracks/${track.id}/stream`;
  audio.play().catch(() => showStatus("Browser blocked autoplay. Press Play again."));
}

function togglePlay() {
  if (!audio.src && state.filtered[0]) return selectTrack(state.filtered[0].id, true);
  if (audio.paused) audio.play();
  else audio.pause();
}

function moveTrack(direction) {
  const list = state.filtered.length ? state.filtered : state.tracks;
  const index = list.findIndex((track) => track.id === state.currentId);
  const next = list[index + direction] || list[direction > 0 ? 0 : list.length - 1];
  if (next) selectTrack(next.id, true);
}

// Auth render logic: shows admin upload only for the first account/admin user.
function renderUser() {
  const isAdmin = state.user?.role === "admin";
  $("uploadPanel").hidden = !isAdmin;
  if (state.user) {
    $("authTitle").textContent = state.user.username;
    $("authButton").textContent = "Signed in";
    $("authButton").disabled = true;
    $("toggleAuth").hidden = true;
  }
}

// Library render logic: draws one row for every fetched backend music file.
function renderTracks() {
  const query = state.query.trim().toLowerCase();
  state.filtered = query
    ? state.tracks.filter((track) => `${track.title} ${track.artist}`.toLowerCase().includes(query))
    : [...state.tracks];
  $("songCount").textContent = state.tracks.length;
  $("emptyState").hidden = state.filtered.length > 0;
  $("trackList").innerHTML = state.filtered.map((track) => `
    <button class="track-row ${track.id === state.currentId ? "active" : ""}" data-id="${track.id}">
      <span class="mini-cover">♪</span>
      <span class="track-meta"><strong>${escapeHtml(track.title)}</strong><span>${escapeHtml(track.artist)}</span></span>
      <span>${formatSize(track.size)}</span>
      <span>${track.comments?.length || 0} comments</span>
    </button>
  `).join("");
}

// Comment render logic: displays comments for the selected music file.
function renderComments() {
  const track = state.tracks.find((item) => item.id === state.currentId);
  $("commentsTitle").textContent = track ? track.title : "Select a track";
  $("commentInput").disabled = !track;
  $("commentButton").disabled = !track;

  if (!track) {
    $("commentsList").innerHTML = "<span>Play or select a track to read comments.</span>";
    return;
  }

  const comments = track.comments || [];
  $("commentsList").innerHTML = comments.length
    ? comments.map((comment) => `
      <article class="comment-item">
        <strong>${escapeHtml(comment.username)}</strong>
        <p>${escapeHtml(comment.message)}</p>
      </article>
    `).join("")
    : "<span>No comments yet. Be the first to write one.</span>";
}

// Now playing render logic: updates the large player header.
function updateNowPlaying(track) {
  $("trackTitle").textContent = track.title;
  $("trackArtist").textContent = track.artist;
  showStatus("Now playing");
  const hue = Math.abs(hashCode(track.id)) % 360;
  $("coverArt").style.background = `linear-gradient(145deg, hsl(${hue} 75% 55%), hsl(${(hue + 85) % 360} 70% 42%))`;
}

// Time render logic: keeps the seek bar and timer synced with the audio tag.
function updateTime() {
  $("currentTime").textContent = formatTime(audio.currentTime);
  $("durationTime").textContent = formatTime(audio.duration);
  if (audio.duration) $("seekSlider").value = (audio.currentTime / audio.duration) * 1000;
}

// Playback render logic: changes Play/Pause text and animated bars.
function setPlaying(value) {
  state.playing = value;
  $("playButton").textContent = value ? "Pause" : "Play";
  document.querySelector(".app-shell").classList.toggle("playing", value);
}

// Auto refresh logic: refetches music/comments every 45 seconds.
function startAutoRefresh() {
  let remaining = REFRESH_MS / 1000;
  $("refreshCount").textContent = `${remaining}s`;
  state.refreshTimer = setInterval(async () => {
    remaining -= 1;
    if (remaining <= 0) {
      await fetchTracks();
      remaining = REFRESH_MS / 1000;
    }
    $("refreshCount").textContent = `${remaining}s`;
  }, 1000);
}

function show(id, message) {
  $(id).textContent = message;
}

function showStatus(message) {
  $("statusLabel").textContent = message;
}

function formatTime(value) {
  if (!Number.isFinite(value) || value <= 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function formatSize(size) {
  if (!size) return "";
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function hashCode(value) {
  return value.split("").reduce((hash, char) => ((hash << 5) - hash) + char.charCodeAt(0), 0);
}

renderUser();
fetchTracks();
startAutoRefresh();
