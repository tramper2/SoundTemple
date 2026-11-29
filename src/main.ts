import "./styles.css";
import { SoundEngine } from "./audio/SoundEngine";
import { AVATAR_STYLES, generateDharmaName, PLACES, SOUND_CHANNELS } from "./data/templeData";
import { MultiplayerClient } from "./network/MultiplayerClient";
import { TempleWorld } from "./scene/TempleWorld";
import type {
  AvatarStyleId,
  CameraMode,
  InteractiveSpot,
  PlaceId,
  PlayerSnapshot,
  RitualAction,
  TimePreset,
  WeatherPreset,
} from "./types";

// ==================== APP STATE ====================

let playerName = localStorage.getItem("st_name") || generateDharmaName();
let avatarStyle: AvatarStyleId =
  (localStorage.getItem("st_avatar") as AvatarStyleId) || "short_jeogori";
let merit = Number(localStorage.getItem("st_merit") || "0");
let cairnLayers = 16;
let currentPlace: PlaceId = "iljumun";
let currentTimePreset: TimePreset = "realtime";
let currentWeather: WeatherPreset = "clear";
let currentCameraMode: CameraMode = "third";
let wsConnected = false;

const onlinePlayers = new Map<string, PlayerSnapshot>();
const sound = new SoundEngine();
let world: TempleWorld | null = null;
let toastTimer: number | null = null;

// Focus timer state
let focusDurationSec = 25 * 60;
let focusRemainingSec = focusDurationSec;
let focusRunning = false;
let focusInterval: number | null = null;

// ==================== DOM HELPERS ====================

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const introScreen = $("intro-screen");
const listenScreen = $("listen-only-screen");
const hud = $("hud");
const introOnlineBadge = $("intro-online-badge");
const introSoundBtn = $("intro-sound-btn");
const introProfileBtn = $("intro-profile-btn");
const introProfilePanel = $("intro-profile-panel");
const introDharmaName = $("intro-dharma-name");
const introAvatarPreview = $("intro-avatar-preview");
const avatarGrid = $("avatar-grid");
const nameInputRow = $("name-input-row");
const customNameInput = $<HTMLInputElement>("custom-name-input");

const hudPlayerName = $("hud-player-name");
const hudOnlineCount = $("hud-online-count");
const hudPlaceName = $("hud-place-name");
const meritToast = $("merit-toast");
const contextPrompt = $("hud-context-prompt");
const contextText = $("hud-context-text");
const dockAutowalk = $("dock-autowalk");
const hudRunBtn = $("hud-run-btn");
const hudRunIcon = $("hud-run-icon");
const qtSound = $("qt-sound");
const quickTools = $("quick-tools");

const sheetPlaces = $("sheet-places");
const sheetMenu = $("sheet-menu");
const sheetCompanions = $("sheet-companions");
const focusWidget = $("focus-widget");
const focusClock = $("focus-clock");
const focusToggleBtn = $("focus-toggle");

// ==================== MULTIPLAYER CLIENT ====================

const multiplayer = new MultiplayerClient({
  onStatusChange(connected) {
    wsConnected = connected;
    introOnlineBadge.textContent = connected
      ? `● 산사 연결됨 · 도반 ${Math.max(1, onlinePlayers.size)}명`
      : "○ 오프라인 수행 모드";
    $("ws-status-value").textContent = connected ? "실시간 연결" : "오프라인";
    renderCompanionList();
  },
  onWelcome(_selfId, layers, players) {
    cairnLayers = layers;
    world?.setCairnLayers(layers);
    onlinePlayers.clear();
    for (const p of players) {
      onlinePlayers.set(p.id, p);
      if (p.id !== multiplayer.getSelfId()) {
        world?.upsertRemotePlayer(p);
      }
    }
    updateOnlineBadges();
    renderCompanionList();
  },
  onPlayerJoin(player) {
    onlinePlayers.set(player.id, player);
    world?.upsertRemotePlayer(player);
    updateOnlineBadges();
    renderCompanionList();
    showToast(`${player.name} 도반이 산사에 들었습니다`);
  },
  onPlayerUpdate(player) {
    onlinePlayers.set(player.id, player);
    world?.upsertRemotePlayer(player);
    renderCompanionList();
  },
  onPlayerLeave(id) {
    onlinePlayers.delete(id);
    world?.removeRemotePlayer(id);
    updateOnlineBadges();
    renderCompanionList();
  },
  onCairnUpdate(layers, byName) {
    cairnLayers = layers;
    world?.setCairnLayers(layers);
    $("cairn-layers-value").textContent = `${layers}층`;
    refreshContextPrompt(world?.getNearSpot() ?? null);
    if (byName !== playerName) {
      sound.playStoneStack();
      showToast(`${byName} 도반이 돌탑을 ${layers}층으로 쌓았습니다`);
    }
  },
  onBellRung(byName) {
    world?.triggerBellSwing();
    sound.playTempleBell();
    showToast(`${byName} 도반이 범종을 울렸습니다`);
  },
});

// ==================== UI RENDERERS ====================

function updateProfileDisplay(): void {
  localStorage.setItem("st_name", playerName);
  localStorage.setItem("st_avatar", avatarStyle);
  const styleObj = AVATAR_STYLES.find((s) => s.id === avatarStyle) ?? AVATAR_STYLES[0];
  introDharmaName.textContent = playerName;
  introAvatarPreview.textContent = styleObj.icon;
  hudPlayerName.textContent = playerName;
  world?.setLocalProfile(playerName, avatarStyle);
  multiplayer.sendProfile(playerName, avatarStyle);
  renderAvatarGrid();
  renderCompanionList();
}

function updateOnlineBadges(): void {
  const count = Math.max(1, onlinePlayers.size);
  hudOnlineCount.textContent = `도반 ${count}명`;
  if (wsConnected) {
    introOnlineBadge.textContent = `● 산사 연결됨 · 도반 ${count}명`;
  }
}

function addMerit(points: number, customMsg?: string): void {
  merit += points;
  localStorage.setItem("st_merit", String(merit));
  $("merit-total-value").textContent = String(merit);
  showToast(customMsg ?? `공덕 +${points}`);
}

function showToast(message: string): void {
  meritToast.textContent = message;
  meritToast.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    meritToast.classList.add("hidden");
  }, 2400);
}

function renderAvatarGrid(): void {
  avatarGrid.innerHTML = "";
  for (const style of AVATAR_STYLES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `avatar-card${style.id === avatarStyle ? " active" : ""}`;
    btn.innerHTML = `<span style="font-size:20px">${style.icon}</span><span>${style.label}</span>`;
    btn.addEventListener("click", () => {
      avatarStyle = style.id;
      updateProfileDisplay();
    });
    avatarGrid.appendChild(btn);
  }
}

function renderPlaceList(): void {
  const list = $("place-list");
  list.innerHTML = "";
  for (const place of PLACES) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `place-item${place.id === currentPlace ? " active" : ""}`;
    btn.innerHTML = `
      <span class="place-item-name">
        <span>${place.name}</span>
        ${place.id === currentPlace ? '<span class="place-item-here">지금 여기</span>' : ""}
      </span>
      <span class="place-item-desc">${place.description}</span>
    `;
    btn.addEventListener("click", () => {
      world?.teleportTo(place.id);
      closeAllSheets();
      showToast(`${place.name}(으)로 걸음을 옮겼습니다`);
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
}

function renderControlCenterTiles(): void {
  const timeWrap = $("time-tiles");
  const timeOptions: Array<{ id: TimePreset; label: string }> = [
    { id: "realtime", label: "실시간" },
    { id: "dawn", label: "새벽 05시" },
    { id: "noon", label: "한낮 13시" },
    { id: "sunset", label: "노을 18시" },
    { id: "night", label: "밤 22시" },
  ];
  timeWrap.innerHTML = "";
  for (const opt of timeOptions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `tile-btn${currentTimePreset === opt.id ? " active" : ""}`;
    b.textContent = opt.label;
    b.addEventListener("click", () => {
      currentTimePreset = opt.id;
      world?.setTimePreset(opt.id);
      renderControlCenterTiles();
    });
    timeWrap.appendChild(b);
  }

  const weatherWrap = $("weather-tiles");
  const weatherOptions: Array<{ id: WeatherPreset; label: string }> = [
    { id: "clear", label: "맑음" },
    { id: "rain", label: "봄비" },
    { id: "snow", label: "설경" },
  ];
  weatherWrap.innerHTML = "";
  for (const opt of weatherOptions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `tile-btn${currentWeather === opt.id ? " active" : ""}`;
    b.textContent = opt.label;
    b.addEventListener("click", () => {
      currentWeather = opt.id;
      world?.setWeatherPreset(opt.id);
      sound.syncWeather(opt.id);
      renderControlCenterTiles();
      renderMixer($("hud-mixer-mount"));
    });
    weatherWrap.appendChild(b);
  }

  const camWrap = $("camera-tiles");
  const camOptions: Array<{ id: CameraMode; label: string }> = [
    { id: "third", label: "3인칭" },
    { id: "first", label: "1인칭" },
  ];
  camWrap.innerHTML = "";
  for (const opt of camOptions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `tile-btn${currentCameraMode === opt.id ? " active" : ""}`;
    b.textContent = opt.label;
    b.addEventListener("click", () => {
      currentCameraMode = opt.id;
      world?.setCameraMode(opt.id);
      renderControlCenterTiles();
    });
    camWrap.appendChild(b);
  }
}

function renderMixer(mount: HTMLElement): void {
  mount.innerHTML = "";
  for (const ch of SOUND_CHANNELS) {
    const row = document.createElement("div");
    row.className = "mixer-row";
    const label = document.createElement("span");
    label.className = "mixer-label";
    label.textContent = `${ch.icon} ${ch.label}`;

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.value = String(Math.round(sound.getVolume(ch.id) * 100));
    slider.addEventListener("input", () => {
      sound.start();
      sound.setChannelVolume(ch.id, Number(slider.value) / 100);
    });

    row.append(label, slider);
    mount.appendChild(row);
  }
}

function renderCompanionList(): void {
  const list = $("companion-list");
  list.innerHTML = "";

  const selfItem = document.createElement("li");
  selfItem.className = "companion-item";
  const selfPlaceName = PLACES.find((p) => p.id === currentPlace)?.name ?? "일주문 숲길";
  selfItem.innerHTML = `
    <span class="companion-left"><span class="green-dot"></span><strong>${playerName}</strong> (나)</span>
    <span class="companion-place">${selfPlaceName}</span>
  `;
  list.appendChild(selfItem);

  for (const p of onlinePlayers.values()) {
    if (p.id === multiplayer.getSelfId()) continue;
    const li = document.createElement("li");
    li.className = "companion-item";
    const pName = PLACES.find((pl) => pl.id === p.place)?.name ?? "산사";
    li.innerHTML = `
      <span class="companion-left"><span class="green-dot"></span><span>${p.name}</span></span>
      <span class="companion-place">${pName}</span>
    `;
    list.appendChild(li);
  }
}

function refreshContextPrompt(spot: InteractiveSpot | null): void {
  if (!spot) {
    contextPrompt.classList.add("hidden");
    return;
  }
  contextPrompt.classList.remove("hidden");
  if (spot.id === "cairn") {
    contextText.textContent = `돌 얹기 · ${cairnLayers}층`;
  } else {
    contextText.textContent = spot.label;
  }
}

function closeAllSheets(): void {
  sheetPlaces.classList.add("hidden");
  sheetMenu.classList.add("hidden");
  sheetCompanions.classList.add("hidden");
}

function toggleSheet(target: HTMLElement): void {
  const wasHidden = target.classList.contains("hidden");
  closeAllSheets();
  if (wasHidden) target.classList.remove("hidden");
}

// ==================== ACTIONS & RITUALS ====================

function handleRitual(action: string): void {
  if (!world) return;
  if (action === "autowalk") {
    const active = world.toggleAutoWalk();
    dockAutowalk.classList.toggle("active", active);
    showToast(active ? "자동 산책을 시작합니다" : "산책을 멈췄습니다");
    return;
  }

  dockAutowalk.classList.remove("active");

  if (action === "stone") {
    world.performRitual("stone");
    sound.playStoneStack();
    if (wsConnected) {
      multiplayer.sendStackStone();
    } else {
      cairnLayers = cairnLayers >= 36 ? 12 : cairnLayers + 1;
      world.setCairnLayers(cairnLayers);
      $("cairn-layers-value").textContent = `${cairnLayers}층`;
      refreshContextPrompt(world.getNearSpot());
    }
    addMerit(2, `소원 돌탑 ${cairnLayers + (wsConnected ? 1 : 0)}층 · 공덕 +2`);
  } else if (action === "bow") {
    world.performRitual("bow");
    sound.playSoftChime();
    addMerit(1, "합장 반배 · 공덕 +1");
  } else if (action === "prostrate") {
    world.performRitual("prostrate");
    sound.playSoftChime();
    addMerit(3, "큰절 · 공덕 +3");
  } else if (action === "meditate") {
    world.performRitual("meditate");
    sound.playSoftChime();
    addMerit(2, "참선 · 잠시 숨을 고릅니다");
  } else if (action === "incense") {
    world.performRitual("incense");
    sound.playSoftChime();
    addMerit(2, "헌향 · 맑은 향이 피어오릅니다");
  } else if (action === "moktak") {
    world.performRitual("moktak");
    sound.playMoktak();
    addMerit(1);
  } else if (action === "beads") {
    world.performRitual("beads");
    sound.playBeads();
    addMerit(1);
  }
}

function triggerContextSpot(): void {
  const spot = world?.getNearSpot();
  if (!spot) return;
  if (spot.id === "cairn") {
    handleRitual("stone");
  } else if (spot.id === "bell") {
    if (wsConnected) {
      multiplayer.sendRingBell();
    } else {
      world?.triggerBellSwing();
      sound.playTempleBell();
    }
    addMerit(3, "범종 소리가 산사에 울려 퍼집니다 · 공덕 +3");
  } else if (spot.id === "incense") {
    handleRitual("incense");
  } else if (spot.id === "cushion") {
    handleRitual("meditate");
  }
}

// ==================== FOCUS TIMER ====================

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function updateFocusUI(): void {
  focusClock.textContent = formatClock(focusRemainingSec);
  focusToggleBtn.textContent = focusRunning ? "잠시 멈춤" : "정진 시작";
}

function startOrPauseFocus(): void {
  focusRunning = !focusRunning;
  if (focusRunning) {
    if (focusInterval) clearInterval(focusInterval);
    focusInterval = window.setInterval(() => {
      if (focusRemainingSec > 0) {
        focusRemainingSec -= 1;
        updateFocusUI();
      } else {
        focusRunning = false;
        if (focusInterval) clearInterval(focusInterval);
        sound.playTempleBell();
        addMerit(10, "집중 정진 완료! · 공덕 +10");
        updateFocusUI();
      }
    }, 1000);
  } else if (focusInterval) {
    clearInterval(focusInterval);
  }
  updateFocusUI();
}

// ==================== BOOT 3D WORLD ====================

function enterTempleWorld(): void {
  sound.start();
  introScreen.classList.add("entering");
  listenScreen.classList.add("hidden");

  if (!world) {
    world = new TempleWorld($("canvas-root"), playerName, avatarStyle, {
      onPlaceChange(place) {
        currentPlace = place;
        const info = PLACES.find((p) => p.id === place);
        if (info) hudPlaceName.textContent = info.name;
        renderPlaceList();
        renderCompanionList();
      },
      onNearSpotChange(spot) {
        refreshContextPrompt(spot);
      },
      onLocalStateTick(state) {
        multiplayer.sendState({ ...state, merit });
      },
    });
    world.setCairnLayers(cairnLayers);

    // Sync any already-connected remote players
    for (const p of onlinePlayers.values()) {
      if (p.id !== multiplayer.getSelfId()) {
        world.upsertRemotePlayer(p);
      }
    }
  }

  window.setTimeout(() => {
    introScreen.classList.add("hidden");
    hud.classList.remove("hidden");
    addMerit(2, "산사에 들어섰습니다 · 공덕 +2");
  }, 650);
}

// ==================== EVENT WIRING ====================

introSoundBtn.addEventListener("click", () => {
  const muted = sound.toggleMute();
  introSoundBtn.textContent = muted ? "🔇" : "🔊";
  qtSound.textContent = muted ? "🔇" : "🔊";
});

introProfileBtn.addEventListener("click", () => {
  introProfilePanel.classList.toggle("hidden");
});

$("btn-random-name").addEventListener("click", () => {
  playerName = generateDharmaName();
  updateProfileDisplay();
});

$("btn-edit-name").addEventListener("click", () => {
  nameInputRow.classList.toggle("hidden");
  customNameInput.value = playerName;
  customNameInput.focus();
});

$("btn-save-name").addEventListener("click", () => {
  const v = customNameInput.value.trim();
  if (v) {
    playerName = v;
    updateProfileDisplay();
  }
  nameInputRow.classList.add("hidden");
});

$("btn-enter-temple").addEventListener("click", enterTempleWorld);

$("btn-listen-only").addEventListener("click", () => {
  sound.start();
  introScreen.classList.add("hidden");
  listenScreen.classList.remove("hidden");
  renderMixer($("listen-mixer-mount"));
});

$("btn-listen-bell").addEventListener("click", () => sound.playTempleBell());
$("btn-listen-moktak").addEventListener("click", () => sound.playMoktak());
$("btn-enter-from-listen").addEventListener("click", enterTempleWorld);

// HUD Buttons
$("hud-plaque").addEventListener("click", () => toggleSheet(sheetCompanions));
$("hud-place-btn").addEventListener("click", () => toggleSheet(sheetPlaces));
$("hud-menu-btn").addEventListener("click", () => toggleSheet(sheetMenu));
$("qt-merit").addEventListener("click", () => toggleSheet(sheetCompanions));
$("qt-focus").addEventListener("click", () => focusWidget.classList.toggle("hidden"));
$("focus-close").addEventListener("click", () => focusWidget.classList.add("hidden"));
focusToggleBtn.addEventListener("click", startOrPauseFocus);
$("focus-reset").addEventListener("click", () => {
  focusRunning = false;
  if (focusInterval) clearInterval(focusInterval);
  focusRemainingSec = focusDurationSec;
  updateFocusUI();
});

document.querySelectorAll<HTMLButtonElement>(".focus-presets button").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mins = Number(btn.dataset.mins || 25);
    focusDurationSec = mins * 60;
    focusRemainingSec = focusDurationSec;
    focusRunning = false;
    if (focusInterval) clearInterval(focusInterval);
    document.querySelectorAll(".focus-presets button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    updateFocusUI();
  });
});

$("qt-fullscreen").addEventListener("click", () => {
  if (!document.fullscreenElement) {
    void document.documentElement.requestFullscreen();
  } else {
    void document.exitFullscreen();
  }
});

qtSound.addEventListener("click", () => {
  const muted = sound.toggleMute();
  qtSound.textContent = muted ? "🔇" : "🔊";
  introSoundBtn.textContent = muted ? "🔇" : "🔊";
});

$("qt-photo").addEventListener("click", () => {
  if (!world) return;
  const url = world.getCanvas().toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `sound-temple-${Date.now()}.png`;
  a.click();
  showToast("산사의 풍경을 사진으로 담았습니다");
});

$("qt-fold").addEventListener("click", () => {
  quickTools.classList.toggle("folded");
  $("qt-fold").textContent = quickTools.classList.contains("folded") ? "⌄" : "⌃";
});

hudRunBtn.addEventListener("click", () => {
  if (!world) return;
  const running = world.toggleRun();
  hudRunBtn.classList.toggle("active", running);
  hudRunIcon.textContent = running ? "🏃" : "🚶";
});

contextPrompt.addEventListener("click", triggerContextSpot);

document.querySelectorAll<HTMLButtonElement>(".dock-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const action = btn.dataset.action;
    if (action) handleRitual(action);
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-close-sheet]").forEach((btn) => {
  btn.addEventListener("click", closeAllSheets);
});

$("btn-exit-gate").addEventListener("click", () => {
  closeAllSheets();
  hud.classList.add("hidden");
  introScreen.classList.remove("hidden", "entering");
});

// Keyboard shortcuts
window.addEventListener("keydown", (e) => {
  if (document.activeElement?.tagName === "INPUT" || hud.classList.contains("hidden")) return;
  const map: Record<string, RitualAction> = {
    Digit1: "bow",
    Digit2: "prostrate",
    Digit3: "meditate",
    Digit4: "incense",
    Digit5: "moktak",
    Digit6: "beads",
  };
  if (map[e.code]) {
    handleRitual(map[e.code]);
  } else if (e.code === "KeyQ" && world) {
    const running = world.toggleRun();
    hudRunBtn.classList.toggle("active", running);
    hudRunIcon.textContent = running ? "🏃" : "🚶";
  } else if (e.code === "KeyE") {
    triggerContextSpot();
  } else if (e.code === "Escape") {
    closeAllSheets();
  }
});

// ==================== INITIALIZE ====================

$("merit-total-value").textContent = String(merit);
$("cairn-layers-value").textContent = `${cairnLayers}층`;
updateProfileDisplay();
renderPlaceList();
renderControlCenterTiles();
renderMixer($("hud-mixer-mount"));
updateFocusUI();

// Connect WebSocket immediately so online count appears on intro gate too
multiplayer.connect({
  type: "join",
  name: playerName,
  avatarStyle,
  x: 0,
  y: 0,
  z: 26,
  yaw: Math.PI,
  place: "iljumun",
});
