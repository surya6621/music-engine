const audioA = document.getElementById("audioA");
const audioB = document.getElementById("audioB");
const appShell = document.querySelector(".app-shell");
const filePicker = document.getElementById("filePicker");
const folderPicker = document.getElementById("folderPicker");
const trackList = document.getElementById("trackList");
const emptyState = document.getElementById("emptyState");
const songCount = document.getElementById("songCount");
const queueCount = document.getElementById("queueCount");
const trackTitle = document.getElementById("trackTitle");
const trackArtist = document.getElementById("trackArtist");
const statusLabel = document.getElementById("statusLabel");
const playButton = document.getElementById("playButton");
const previousButton = document.getElementById("previousButton");
const nextButton = document.getElementById("nextButton");
const shuffleButton = document.getElementById("shuffleButton");
const repeatButton = document.getElementById("repeatButton");
const playAllButton = document.getElementById("playAllButton");
const seekSlider = document.getElementById("seekSlider");
const volumeSlider = document.getElementById("volumeSlider");
const currentTime = document.getElementById("currentTime");
const durationTime = document.getElementById("durationTime");
const searchInput = document.getElementById("searchInput");
const crossfadeSlider = document.getElementById("crossfadeSlider");
const crossfadeValue = document.getElementById("crossfadeValue");
const gaplessToggle = document.getElementById("gaplessToggle");
const rememberToggle = document.getElementById("rememberToggle");
const coverArt = document.getElementById("coverArt");
const viewTitle = document.getElementById("viewTitle");
const viewEyebrow = document.getElementById("viewEyebrow");
const viewButtons = document.querySelectorAll("[data-view]");

const STORAGE_KEY = "offlineMusicSettings";
const audioTypes = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/aac",
  "audio/flac",
  "audio/ogg",
]);

let library = [];
let queue = [];
let currentIndex = -1;
let isPlaying = false;
let isShuffle = false;
let repeatMode = "off";
let view = "library";
// ============================
// PROFESSIONAL PLAYBACK ENGINE
// ============================

let activeAudio = audioA;
let standbyAudio = audioB;

let audioContext = null;

const sources = new Map();
const gains = new Map();

let fadeAnimation = null;
let crossfadeRunning = false;
let preloadedIndex = -1;

const MASTER_VOLUME = () => Number(volumeSlider.value);

function getContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioContext;
}

function ensureAudioGraph(audio) {

    const ctx = getContext();

    if (sources.has(audio))
        return gains.get(audio);

    const source = ctx.createMediaElementSource(audio);

    const gain = ctx.createGain();

    gain.gain.value = MASTER_VOLUME();

    source.connect(gain);
    gain.connect(ctx.destination);

    sources.set(audio, source);
    gains.set(audio, gain);

    return gain;
}


function loadSettings() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  crossfadeSlider.value = saved.crossfade ?? 6;
  volumeSlider.value = saved.volume ?? 0.86;
  gaplessToggle.checked = saved.gapless ?? true;
  rememberToggle.checked = saved.remember ?? true;
  isShuffle = saved.shuffle ?? false;
  repeatMode = saved.repeat ?? "off";
  activeAudio.volume = Number(volumeSlider.value);
  standbyAudio.volume = Number(volumeSlider.value);
  updateSettingLabels();
}

function saveSettings() {
  if (!rememberToggle.checked) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    crossfade: Number(crossfadeSlider.value),
    volume: Number(volumeSlider.value),
    gapless: gaplessToggle.checked,
    remember: rememberToggle.checked,
    shuffle: isShuffle,
    repeat: repeatMode,
  }));
}

function isAudioFile(file) {
  return audioTypes.has(file.type) || /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.name);
}

function importFiles(fileList) {
  const incoming = Array.from(fileList)
    .filter(isAudioFile)
    .map((file) => {
      const cleanName = file.name.replace(/\.[^/.]+$/, "");
      const parts = cleanName.split(" - ");
      const title = parts.length > 1 ? parts.slice(1).join(" - ") : cleanName;
      const artist = parts.length > 1 ? parts[0] : "Local file";
      return {
        id: `${file.name}-${file.size}-${file.lastModified}`,
        title,
        artist,
        file,
        url: URL.createObjectURL(file),
        duration: 0,
      };
    });

  const known = new Set(library.map((track) => track.id));
  const unique = incoming.filter((track) => !known.has(track.id));
  library = [...library, ...unique].sort((a, b) => a.title.localeCompare(b.title));
  if (!queue.length) queue = [...library];
  loadDurations(unique);
  render();
}

function loadDurations(tracks) {
  tracks.forEach((track) => {
    const probe = new Audio(track.url);
    probe.preload = "metadata";
    probe.addEventListener("loadedmetadata", () => {
      track.duration = Number.isFinite(probe.duration) ? probe.duration : 0;
      render();
    }, { once: true });
  });
}

function ensureAudioGraph(audio) {
  if (!audioContext) audioContext = new AudioContext();
  if (!sources.has(audio)) {
    const source = audioContext.createMediaElementSource(audio);
    const gain = audioContext.createGain();
    source.connect(gain).connect(audioContext.destination);
    sources.set(audio, source);
    gains.set(audio, gain);
  }
  return gains.get(audio);
}

async function playTrack(index, keepPlaying = true) {

    if (!queue.length)
        return;

    if (index < 0 || index >= queue.length)
        return;

    clearFade();

    currentIndex = index;

    const track = queue[currentIndex];

    activeAudio.pause();

    activeAudio.src = track.url;

    activeAudio.currentTime = 0;

    activeAudio.preload = "auto";

    ensureAudioGraph(activeAudio);

    updateNowPlaying();

    preloadNext();

    if (keepPlaying) {

        try {

            await resume();

        } catch (err) {

            statusLabel.textContent = "Unable to play this file";

            next(true);

        }

    }

    render();

}

async function resume() {

    if (!queue.length) {

        queue = [...library];

        if (!queue.length)
            return;

        currentIndex = 0;

        await playTrack(0, false);

    }

    const ctx = getContext();

    if (ctx.state === "suspended")
        await ctx.resume();

    try {

        await activeAudio.play();

        isPlaying = true;

        updatePlayState();

    } catch (err) {

        isPlaying = false;

        updatePlayState();

        throw err;

    }

}
function pause() {

    clearFade();

    activeAudio.pause();

    standbyAudio.pause();

    isPlaying = false;

    updatePlayState();

}

function next(auto = false) {

    if (!queue.length)
        return;

    if (crossfadeRunning)
        return;

    if (repeatMode === "one" && auto) {

        playTrack(currentIndex);

        return;

    }

    const nextIndex = getNextIndex();

    if (nextIndex === -1) {

        pause();

        activeAudio.currentTime = 0;

        return;

    }

    playTrack(nextIndex);

}
function previous() {

    if (!queue.length)
        return;

    if (crossfadeRunning)
        return;

    if (activeAudio.currentTime > 3) {

        activeAudio.currentTime = 0;

        return;

    }

    let target = currentIndex - 1;

    if (target < 0)
        target = queue.length - 1;

    playTrack(target);

}

function getNextIndex() {

    if (!queue.length)
        return -1;

    if (isShuffle && queue.length > 1) {

        let next;

        do {

            next = Math.floor(Math.random() * queue.length);

        } while (next === currentIndex);

        return next;

    }

    if (currentIndex < queue.length - 1)
        return currentIndex + 1;

    if (repeatMode === "all")
        return 0;

    return -1;

}

async function preloadNext() {

    if (!gaplessToggle.checked)
        return;

    const nextIndex = getNextIndex();

    if (nextIndex === -1)
        return;

    if (preloadedIndex === nextIndex)
        return;

    standbyAudio.pause();

    standbyAudio.src = queue[nextIndex].url;

    standbyAudio.preload = "auto";

    standbyAudio.load();

    preloadedIndex = nextIndex;
}

async function startCrossfade() {

    if (crossfadeRunning)
        return;

    const seconds = Number(crossfadeSlider.value);

    if (seconds <= 0)
        return;

    const nextIndex = getNextIndex();

    if (nextIndex === -1)
        return;

    crossfadeRunning = true;

    const ctx = getContext();

    if (ctx.state === "suspended")
        await ctx.resume();

    const fromAudio = activeAudio;

    const toAudio = standbyAudio;

    if (preloadedIndex !== nextIndex) {

        toAudio.src = queue[nextIndex].url;

        toAudio.load();

    }

    toAudio.currentTime = 0;

    const fromGain = ensureAudioGraph(fromAudio);

    const toGain = ensureAudioGraph(toAudio);

    const volume = MASTER_VOLUME();

    fromGain.gain.value = volume;

    toGain.gain.value = 0;

    try {

        await toAudio.play();

    } catch (e) {

        crossfadeRunning = false;

        next(true);

        return;

    }

    const start = performance.now();

    function animate(now) {

        const elapsed = (now - start) / 1000;

        let progress = elapsed / seconds;

        if (progress > 1)
            progress = 1;

        // Equal-power fade
        const fadeOut = Math.cos(progress * 0.5 * Math.PI);

        const fadeIn = Math.cos((1 - progress) * 0.5 * Math.PI);

        fromGain.gain.value = volume * fadeOut;

        toGain.gain.value = volume * fadeIn;

        if (progress < 1) {

            fadeAnimation = requestAnimationFrame(animate);

            return;

        }

        fromAudio.pause();

        fromAudio.currentTime = 0;

        fromGain.gain.value = volume;

        toGain.gain.value = volume;

        swapPlayers();

        currentIndex = nextIndex;

        preloadedIndex = -1;

        preloadNext();

        updateNowPlaying();

        render();

        crossfadeRunning = false;

    }

    fadeAnimation = requestAnimationFrame(animate);

}

function clearFade() {

    if (fadeAnimation)
        cancelAnimationFrame(fadeAnimation);

    fadeAnimation = null;

    crossfadeRunning = false;

    const volume = MASTER_VOLUME();

    gains.forEach(gain => {

        gain.gain.cancelScheduledValues(0);

        gain.gain.value = volume;

    });

}
function setGain(audio, value) {

    const gain = ensureAudioGraph(audio);

    gain.gain.value = value;

}

function swapPlayers() {

    const temp = activeAudio;

    activeAudio = standbyAudio;

    standbyAudio = temp;

}

function formatTime(value) {
  if (!Number.isFinite(value) || value <= 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function filteredTracks() {
  const query = searchInput.value.trim().toLowerCase();
  const source = view === "queue" ? queue : library;
  if (!query) return source;
  return source.filter((track) => `${track.title} ${track.artist}`.toLowerCase().includes(query));
}

function render() {
  songCount.textContent = library.length;
  queueCount.textContent = queue.length;
  shuffleButton.classList.toggle("active", isShuffle);
  repeatButton.classList.toggle("active", repeatMode !== "off");
  repeatButton.textContent = repeatMode === "one" ? "R1" : "R";
  viewTitle.textContent = view === "queue" ? "Up next" : "Library";
  viewEyebrow.textContent = view === "queue" ? "Playback order" : "Local files";

  const tracks = filteredTracks();
  emptyState.hidden = tracks.length > 0;
 const html = tracks.map((track)=>{

    const queueIndex =
        queue.findIndex(q=>q.id===track.id);

    const active =
        queue[currentIndex]?.id===track.id;

    return `
    <button
        class="track-row ${active?"active":""}"
        data-id="${track.id}">

        <span class="mini-cover">♪</span>

        <span class="track-meta">

            <strong>${escapeHtml(track.title)}</strong>

            <span>${escapeHtml(track.artist)}</span>

        </span>

        <span>${formatTime(track.duration)}</span>

    </button>
    `;

}).join("");

trackList.innerHTML = html;
}

function updateNowPlaying() {

    const track = queue[currentIndex];

    if (!track)
        return;

    trackTitle.textContent = track.title;

    trackArtist.textContent = track.artist;

    statusLabel.textContent = isPlaying
        ? "Now Playing"
        : "Paused";

    const hue = Math.abs(hashCode(track.id)) % 360;

    coverArt.style.background =
        `linear-gradient(
            145deg,
            hsl(${hue} 82% 58%),
            hsl(${(hue+70)%360} 72% 42%),
            hsl(${(hue+140)%360} 82% 58%)
        )`;

}

function updatePlayState() {

    playButton.innerHTML = isPlaying
        ? "❚❚"
        : "▶";

    appShell.classList.toggle("playing", isPlaying);

}

function updateSettingLabels() {
  crossfadeValue.textContent = `${crossfadeSlider.value}s`;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]);
}

function hashCode(value) {
  return value.split("").reduce((hash, char) => ((hash << 5) - hash) + char.charCodeAt(0), 0);
}

filePicker.addEventListener("change", (event) => importFiles(event.target.files));
folderPicker.addEventListener("change", (event) => importFiles(event.target.files));

playButton.addEventListener("click", () => {
  if (isPlaying) pause();
  else resume().catch(() => {
    statusLabel.textContent = "This browser could not play that file";
  });
});

nextButton.addEventListener("click", () => next(false));
previousButton.addEventListener("click", previous);
playAllButton.addEventListener("click", () => {

    queue = [...filteredTracks()];

    if (!queue.length)
        return;

    playTrack(0);

});

shuffleButton.addEventListener("click", () => {
  isShuffle = !isShuffle;
  saveSettings();
  render();
});

repeatButton.addEventListener("click", () => {
  repeatMode = repeatMode === "off" ? "all" : repeatMode === "all" ? "one" : "off";
  saveSettings();
  render();
});

volumeSlider.addEventListener("input", () => {

    const volume = MASTER_VOLUME();

    gains.forEach(gain => {

        gain.gain.value = volume;

    });

    saveSettings();

});

crossfadeSlider.addEventListener("input", () => {
  updateSettingLabels();
  saveSettings();
});

gaplessToggle.addEventListener("change", () => {
  preloadedIndex = -1;
  preloadNext();
  saveSettings();
});

rememberToggle.addEventListener("change", saveSettings);
searchInput.addEventListener("input", render);

seekSlider.addEventListener("input", () => {

    if (!activeAudio.duration)
        return;

    activeAudio.currentTime =
        (seekSlider.value / 1000) * activeAudio.duration;

});

trackList.addEventListener("click",(event)=>{

    const row =
        event.target.closest(".track-row");

    if(!row)
        return;

    const id = row.dataset.id;

    const track =
        library.find(t=>t.id===id);

    if(!track)
        return;

    const index =
        queue.findIndex(t=>t.id===id);

    if(index!==-1){

        playTrack(index);

        return;

    }

    queue.push(track);

    playTrack(queue.length-1);

});
viewButtons.forEach((button) => {
  button.addEventListener("click", () => {
    view = button.dataset.view;
    viewButtons.forEach((item) => item.classList.toggle("active", item === button));
    render();
  });
});

[audioA, audioB].forEach((audio) => {
  audio.volume = Number(volumeSlider.value);
  audio.addEventListener("timeupdate", () => {

    if (audio !== activeAudio)
        return;

    if (!audio.duration)
        return;

    currentTime.textContent =
        formatTime(audio.currentTime);

    durationTime.textContent =
        formatTime(audio.duration);

    seekSlider.value =
        (audio.currentTime / audio.duration) * 1000;

    const remaining =
        audio.duration - audio.currentTime;

    if (
        isPlaying &&
        !crossfadeRunning &&
        repeatMode !== "one" &&
        Number(crossfadeSlider.value) > 0 &&
        remaining <= Number(crossfadeSlider.value)+1.5
    ){

        startCrossfade();

    }

  });
  audio.addEventListener("ended", () => {

    if (audio !== activeAudio)
        return;

    if (crossfadeRunning)
        return;

    next(true);

  });
  audio.addEventListener("error", () => {

    console.warn("Skipped:", activeAudio.src);

    next(true);

  });
});
window.addEventListener("beforeunload",()=>{

    library.forEach(track=>{

        URL.revokeObjectURL(track.url);

    });

});
document.addEventListener("visibilitychange",async()=>{

    if(document.hidden)
        return;

    if(audioContext?.state==="suspended"){

        await audioContext.resume();

    }

});

loadSettings();

updatePlayState();

updateSettingLabels();

render();
