const $ = id => document.getElementById(id);
const audio = $("audio");
const PLAY = "M7 4l13 8-13 8z", PAUSE = "M6 4h4v16H6zM14 4h4v16h-4z";
const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
let songs = [], current = null, address = "", dragging = false, awake = null;

// --- songs kept on this device ------------------------------------------
const opened = new Promise((resolve, reject) => {
  const request = indexedDB.open("dj-claudio", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("songs", { keyPath: "id", autoIncrement: true });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function store(mode, work) {
  const transaction = (await opened).transaction("songs", mode);
  const request = work(transaction.objectStore("songs"));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

function say(text) { $("message").textContent = text; $("message").hidden = !text; }

function nice(name) {
  const title = name.replace(/\.[^.]+$/, "");
  const spaced = title.includes(" ") ? title : title.replace(/[-_]+/g, " ");
  return spaced === spaced.toLowerCase() ? spaced.replace(/(^|\s)\S/g, c => c.toUpperCase()) : spaced;
}

// What the sphere follows: strength of bass, voices and highs, 30 times a second.
async function study(data) {
  const rate = 22050, fps = 30, hop = rate / fps;
  const sound = await new OfflineAudioContext(1, 1, rate).decodeAudioData(data);
  const bands = { bass: [30, 150], mid: [150, 2500], high: [2500, 10000] }, names = Object.keys(bands);
  const context = new OfflineAudioContext(names.length, sound.length, rate);
  const source = context.createBufferSource(), merger = context.createChannelMerger(names.length);
  source.buffer = sound;
  names.forEach((name, i) => {
    const mono = new GainNode(context, { channelCount: 1, channelCountMode: "explicit" });
    const low = new BiquadFilterNode(context, { type: "highpass", frequency: bands[name][0] });
    const high = new BiquadFilterNode(context, { type: "lowpass", frequency: bands[name][1] });
    source.connect(mono).connect(low).connect(high).connect(merger, 0, i);
  });
  merger.connect(context.destination);
  source.start();
  const filtered = await context.startRendering(), pulse = { fps };
  names.forEach((name, i) => {
    const wave = filtered.getChannelData(i), levels = [];
    for (let at = 0; at < wave.length; at += hop) {
      let sum = 0;
      const end = Math.min(wave.length, at + hop);
      for (let n = Math.floor(at); n < end; n++) sum += wave[n] * wave[n];
      levels.push(Math.sqrt(sum / hop));
    }
    const sorted = [...levels].sort((a, b) => a - b), floor = sorted[Math.floor(sorted.length * 0.1)], top = sorted[Math.floor(sorted.length * 0.97)];
    pulse[name] = levels.map(v => Math.round(99 * Math.min(1, Math.max(0, (v - floor) / (top - floor + 1e-9)))));
  });
  return { pulse, seconds: sound.duration };
}

async function add(files) {
  const failed = [];
  let added = 0;
  for (const file of files) {
    say(`Preparo ${nice(file.name)}…`);
    try {
      const data = await file.arrayBuffer();
      const { pulse, seconds } = await study(data.slice(0));  // decoding empties its copy
      const song = { title: nice(file.name), type: file.type || "audio/mpeg", data, pulse, seconds };
      const old = songs.find(s => s.title === song.title);
      if (old) song.id = old.id;
      await store("readwrite", s => s.put(song));
      added++;
    } catch (error) {
      console.error(error);
      failed.push(error?.name === "QuotaExceededError" ? `${file.name} (spazio esaurito)` : file.name);
    }
  }
  navigator.storage?.persist?.();  // ask the browser not to clean them up
  await refresh();
  say(failed.length ? `Non riesco a leggere: ${failed.join(", ")}` : added ? `${added === 1 ? "Aggiunto" : `Aggiunti ${added}`}. Premi play!` : "");
  if (!failed.length) setTimeout(() => say(""), 4000);
}

async function refresh() {
  songs = await store("readonly", s => s.getAll());
  if (current) current = songs.find(s => s.id === current.id) ?? null;
  if (!current) load(songs[0], false);
  render();
}

// --- playing ------------------------------------------------------------
function load(song, start) {
  current = song ?? null;
  audio.pause();
  if (address) URL.revokeObjectURL(address);
  address = song ? URL.createObjectURL(new Blob([song.data], { type: song.type })) : "";
  if (song) audio.src = address; else audio.removeAttribute("src");
  if (song && "mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, artist: "DJ Claudio",
      artwork: [{ src: "icon-512.png", sizes: "512x512", type: "image/png" }] });
  }
  if (song && start) play();
  render();
}
function play() {
  audio.play().catch(error => { if (error.name !== "AbortError") say("Il telefono non riesce ad aprire questo file."); });
}
function step(by) {
  if (!songs.length) return;
  const at = songs.findIndex(s => s.id === current?.id);
  load(songs[(at + by + songs.length) % songs.length], true);
}
function toggle() {
  if (!current) { openMenu(true); $("files").click(); } else if (audio.paused) play(); else audio.pause();
}
const back = () => { if (audio.currentTime > 4) audio.currentTime = 0; else step(-1); };

async function keepScreenOn() {
  try {
    if (!audio.paused && !document.hidden) awake ??= await navigator.wakeLock?.request("screen");
    else { await awake?.release(); awake = null; }
  } catch { awake = null; }
}

// --- page ---------------------------------------------------------------
function render() {
  $("title").textContent = current?.title ?? "Nessun mashup";
  $("detail").textContent = current ? "Mashup" : "Premi play e scegli i file dal dispositivo";
  $("toggle").innerHTML = `<svg viewBox="0 0 24 24"><path d="${audio.paused ? PLAY : PAUSE}"/></svg>`;
  $("toggle").setAttribute("aria-label", audio.paused ? "Riproduci" : "Pausa");
  $("skip").disabled = $("back").disabled = $("seek").disabled = !current;
  $("songs").replaceChildren(...songs.map(song => {
    const row = document.createElement("li"), open = document.createElement("button"), remove = document.createElement("button");
    const title = document.createElement("strong"), length = document.createElement("span");
    row.className = song.id === current?.id ? "on" : "";
    open.className = "song"; remove.className = "remove";
    title.textContent = song.title; length.textContent = time(song.seconds);
    open.append(title, length);
    open.onclick = () => load(song, true);
    remove.textContent = "✕"; remove.setAttribute("aria-label", `Togli ${song.title}`);
    remove.onclick = async () => {
      if (!confirm(`Togliere "${song.title}" da questo dispositivo?`)) return;
      await store("readwrite", s => s.delete(song.id));
      refresh();
    };
    row.append(open, remove);
    return row;
  }));
}
function openMenu(open) {
  document.body.classList.toggle("open", open);
  $("menu").inert = !open;
  $("menu-open").setAttribute("aria-expanded", open);
}
// A tap on the page above closes the list, like Escape; it rises right above the bar, whatever its height.
document.querySelector("main").addEventListener("pointerdown", () => openMenu(false));
document.addEventListener("keydown", event => { if (event.key === "Escape") openMenu(false); });
new ResizeObserver(([bar]) => document.documentElement.style.setProperty(
  "--bar", `${Math.ceil(bar.target.getBoundingClientRect().height)}px`)).observe(document.querySelector(".bar"));
function progress() {
  const total = current?.seconds ?? 0, now = dragging ? total * $("seek").value / 1000 : audio.currentTime;
  $("elapsed").textContent = time(Math.min(now, total));
  $("total").textContent = time(total);
  if (!dragging) $("seek").value = total ? 1000 * now / total : 0;
  $("seek").style.setProperty("--at", `${$("seek").value / 10}%`);
}
function animate() {
  if (!document.hidden) Ball.draw($("ball"), audio.paused ? null : current?.pulse, 1000 * audio.currentTime);
  requestAnimationFrame(animate);
}

$("toggle").onclick = toggle;
$("skip").onclick = () => step(1);
$("back").onclick = back;
$("menu-open").onclick = () => openMenu(!document.body.classList.contains("open"));
$("files").onchange = async event => { const chosen = [...event.target.files]; event.target.value = ""; await add(chosen); };
$("seek").oninput = () => { dragging = true; progress(); };
$("seek").onchange = () => { if (current) audio.currentTime = current.seconds * $("seek").value / 1000; dragging = false; progress(); };
$("volume").oninput = () => { audio.volume = $("volume").value / 100; $("volume").style.setProperty("--at", `${$("volume").value}%`); };
$("volume").style.setProperty("--at", "100%");
audio.volume = 0.5;
$("volume-row").hidden = audio.volume !== 0.5;  // iPhone only has its own buttons
audio.volume = 1;
audio.onplay = audio.onpause = () => { render(); keepScreenOn(); };
audio.onended = () => step(1);
document.addEventListener("visibilitychange", keepScreenOn);
if ("mediaSession" in navigator) {
  const actions = { play, pause: () => audio.pause(), nexttrack: () => step(1), previoustrack: back };
  for (const [name, action] of Object.entries(actions)) navigator.mediaSession.setActionHandler(name, action);
}

// --- installing ---------------------------------------------------------
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
let prompting = null;
window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); prompting = event; $("install").hidden = false; });
window.addEventListener("appinstalled", () => { $("install").hidden = true; });
if (!installed && /iPhone|iPad/.test(navigator.userAgent)) $("install").hidden = false;
$("install").onclick = () => {
  if (prompting) prompting.prompt();
  else say("Su iPhone: in Safari tocca Condividi, poi \"Aggiungi alla schermata Home\".");
};
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");

setInterval(progress, 250);
refresh().catch(() => say("Questo browser non permette di salvare i brani: prova fuori dalla navigazione privata."));
animate();
