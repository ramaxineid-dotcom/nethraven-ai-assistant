
import { firebaseConfig, BRAND, API_BASE_URL } from "./config.js";

import {
  initializeApp,
  getApps
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import {
  getDatabase,
  ref,
  get
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

/* =====================================
   INITIALIZATION
===================================== */

const firebaseApp = getApps().length
  ? getApps()[0]
  : initializeApp(firebaseConfig);

const auth = getAuth(firebaseApp);
const db = getDatabase(firebaseApp);

const $ = selector => document.querySelector(selector);

const API_ROOT = String(API_BASE_URL || "").replace(/\/+$/, "");
const API_CHAT = `${API_ROOT}/api/chat`;
const API_USER = `${API_ROOT}/api/user`;

let currentUser = null;
let conversations = [];
let activeConversationId = null;
let activeConversation = [];

let isSending = false;
let aiOnline = true;
let profileLoading = false;
let historyLoading = false;

let language = localStorage.getItem("nr-language") || "id";

const saveQueues = new Map();

const translations = {
  id: {
    ask: "Tanyakan sesuatu...",
    empty: "Mulai percakapan baru bersama Nethraven AI.",
    historyEmpty: "Belum ada riwayat chat.",
    thinking: "Nethraven sedang berpikir...",
    error: "Terjadi kesalahan.",
    loginRequired: "Silakan login terlebih dahulu untuk menggunakan AI.",
    offline: "AI sedang offline.",
    copied: "Berhasil disalin.",
    loginSuccess: "Berhasil login.",
    logoutSuccess: "Berhasil logout.",
    confirmDelete: "Hapus percakapan ini?",
    newChat: "Percakapan baru",
    historyError: "Gagal memuat riwayat chat.",
    saveError: "Gagal menyimpan percakapan."
  },

  en: {
    ask: "Ask something...",
    empty: "Start a new conversation with Nethraven AI.",
    historyEmpty: "No chat history yet.",
    thinking: "Nethraven is thinking...",
    error: "Something went wrong.",
    loginRequired: "Please sign in to use AI.",
    offline: "AI is currently offline.",
    copied: "Copied successfully.",
    loginSuccess: "Signed in successfully.",
    logoutSuccess: "Signed out successfully.",
    confirmDelete: "Delete this conversation?",
    newChat: "New conversation",
    historyError: "Could not load chat history.",
    saveError: "Could not save conversation."
  }
};

function t(key) {
  return translations[language]?.[key] || key;
}

function notify(message, type = "info") {
  if (typeof window.showToast === "function") {
    window.showToast(message, type);
  } else {
    console.log(message);
  }
}

function confirmAction(title, message, callback, buttonText = "Continue") {
  if (typeof window.nethravenConfirm === "function") {
    window.nethravenConfirm(
      title,
      message,
      callback,
      buttonText
    );
  } else if (window.confirm(message)) {
    callback();
  }
}

function setTokens(tokens) {
  const value = Math.max(0, Number(tokens) || 0);

  window.nethravenUserTokens = value;

  document.dispatchEvent(
    new CustomEvent("nethraven:tokens", {
      detail: { tokens: value }
    })
  );
}

function normalizeConversation(item) {
  if (!item || typeof item !== "object") return null;

  const messages = Array.isArray(item.messages)
    ? item.messages
    : [];

  return {
    id: String(item.id || ""),
    title: String(item.title || t("newChat")),
    updatedAt: Number(item.updatedAt) || Date.now(),
    messages: messages
      .filter(message =>
        message &&
        ["user", "assistant"].includes(message.role) &&
        typeof message.content === "string"
      )
      .map(message => ({
        role: message.role,
        content: message.content
      }))
  };
}

/* =====================================
   AUTHENTICATED API
===================================== */

async function userRequest(action, payload = {}) {
  if (!currentUser) {
    throw new Error(t("loginRequired"));
  }

  const idToken = await currentUser.getIdToken();

  const response = await fetch(API_USER, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${idToken}`
    },
    body: JSON.stringify({
      action,
      ...payload
    })
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || t("error"));
  }

  return data;
}

/* =====================================
   NAVIGATION
===================================== */

function navigate(page) {
  const validPages = [
    "dashboard",
    "code",
    "chat",
    "account"
  ];

  if (!validPages.includes(page)) return;

  document.querySelectorAll(".page").forEach(section => {
    section.classList.toggle(
      "active",
      section.id === `page-${page}`
    );
  });

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    navigate(button.dataset.page);
  });
});

/* =====================================
   BRANDING AND PUBLIC CONFIG
===================================== */

async function loadPublicConfig() {
  try {
    const snapshot = await get(ref(db, "publicConfig"));

    if (!snapshot.exists()) return;

    const config = snapshot.val();

    const logo = config.logo || BRAND.logo;
    const thumbnail = config.thumbnail || BRAND.thumbnail;

    document.querySelectorAll(
      ".brand-logo, .admin-logo, .chat-empty img"
    ).forEach(img => {
      img.src = logo;
    });

    const mainThumbnail = $(".main-thumbnail");

    if (mainThumbnail) {
      mainThumbnail.src = thumbnail;
    }

    aiOnline = config.aiOnline !== false;

    if (
      config.announcement?.title &&
      config.announcement?.message
    ) {
      showAnnouncement(
        config.announcement.title,
        config.announcement.message
      );
    }

    updateAIStatus();

  } catch (error) {
    console.error("Public config error:", error);
  }
}

function showAnnouncement(title, message) {
  let announcement = $("#announcementBox");

  if (!announcement) {
    announcement = document.createElement("div");
    announcement.id = "announcementBox";
    announcement.className = "empty-card";

    $("#page-dashboard")?.prepend(announcement);
  }

  announcement.replaceChildren();

  const heading = document.createElement("strong");
  heading.textContent = title;

  const paragraph = document.createElement("p");
  paragraph.textContent = message;
  paragraph.style.marginTop = "7px";
  paragraph.style.color = "var(--muted)";

  announcement.append(heading, paragraph);
}

function updateAIStatus() {
  const chatInput = $("#chatInput");
  const sendButton = $(".send-button");

  if (chatInput) {
    chatInput.placeholder = aiOnline ? t("ask") : t("offline");
  }

  if (sendButton) {
    sendButton.disabled = !aiOnline || isSending;
  }
}

/* =====================================
   LANGUAGE
===================================== */

function applyLanguage() {
  const languageSelect = $("#languageSelect");

  if (languageSelect) {
    languageSelect.value = language;
  }

  const emptyText = document.querySelector(".chat-empty p");

  if (emptyText) {
    emptyText.textContent = t("empty");
  }

  updateAIStatus();
  renderHistory();
  renderMessages();
}

$("#languageSelect")?.addEventListener("change", event => {
  language = event.target.value === "en" ? "en" : "id";

  // Preferensi bahasa saja yang disimpan secara lokal.
  localStorage.setItem("nr-language", language);

  applyLanguage();
});

/* =====================================
   CODE STUDIO
===================================== */

const defaultCode = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My Website</title>
  <style>
    body {
      font-family: Arial, sans-serif;
      padding: 30px;
    }
  </style>
</head>
<body>
  <h1>Hello Nethraven!</h1>
  <p>Start building something amazing.</p>
</body>
</html>`;

const codeInput = $("#codeInput");
const codePreview = $("#codePreview");

if (codeInput && !codeInput.value.trim()) {
  codeInput.value = defaultCode;
}

function runPreview() {
  if (!codeInput || !codePreview) return;

  codePreview.srcdoc = codeInput.value;
}

$("#runCodeBtn")?.addEventListener("click", runPreview);

$("#clearCodeBtn")?.addEventListener("click", () => {
  if (!codeInput || !codePreview) return;

  confirmAction(
    "Hapus kode?",
    "Semua kode di editor akan dihapus.",
    () => {
      codeInput.value = "";
      codePreview.srcdoc = "";
    },
    "Hapus"
  );
});

$("#fullscreenPreviewBtn")?.addEventListener("click", async () => {
  if (!codePreview) return;

  try {
    if (codePreview.requestFullscreen) {
      await codePreview.requestFullscreen();
    }
  } catch (error) {
    console.error("Fullscreen error:", error);
  }
});

/* =====================================
   FIREBASE CHAT HISTORY
===================================== */

async function loadHistory() {
  if (!currentUser || historyLoading) return;

  historyLoading = true;

  try {
    const data = await userRequest("history");

    if (!currentUser) return;

    const items = Array.isArray(data.conversations)
      ? data.conversations
      : [];

    conversations = items
      .map(normalizeConversation)
      .filter(item => item && item.id)
      .sort((a, b) => b.updatedAt - a.updatedAt);

    const active = conversations.find(
      item => item.id === activeConversationId
    );

    if (active) {
      activeConversation = [...active.messages];
    } else if (activeConversationId) {
      activeConversationId = null;
      activeConversation = [];
    }

    renderHistory();
    renderMessages();

  } catch (error) {
    console.error("Load history error:", error);
    notify(t("historyError"), "error");

  } finally {
    historyLoading = false;
  }
}

function createConversation() {
  const id = crypto.randomUUID();

  const conversation = {
    id,
    title: t("newChat"),
    updatedAt: Date.now(),
    messages: []
  };

  conversations.unshift(conversation);

  activeConversationId = id;
  activeConversation = [];

  renderHistory();
  renderMessages();

  return conversation;
}

function updateConversationInMemory() {
  if (!activeConversationId) return;

  const firstUserMessage = activeConversation.find(
    item => item.role === "user"
  );

  const conversation = {
    id: activeConversationId,
    title: firstUserMessage
      ? firstUserMessage.content.slice(0, 45)
      : t("newChat"),
    updatedAt: Date.now(),
    messages: [...activeConversation]
  };

  const index = conversations.findIndex(
    item => item.id === activeConversationId
  );

  if (index === -1) {
    conversations.unshift(conversation);
  } else {
    conversations[index] = conversation;
  }

  conversations.sort((a, b) => b.updatedAt - a.updatedAt);

  renderHistory();

  return conversation;
}

async function saveActiveConversation() {
  if (!currentUser || !activeConversationId) return;

  const conversation = updateConversationInMemory();

  if (!conversation) return;

  const uid = currentUser.uid;
  const conversationId = conversation.id;

  // Snapshot agar perubahan berikutnya tidak mengubah data yang sedang dikirim.
  const payload = JSON.parse(JSON.stringify(conversation));

  const previous = saveQueues.get(conversationId) || Promise.resolve();

  const next = previous
    .catch(() => {})
    .then(async () => {
      if (!currentUser || currentUser.uid !== uid) return;

      await userRequest("saveConversation", {
        conversation: payload
      });
    });

  saveQueues.set(conversationId, next);

  try {
    await next;
  } catch (error) {
    console.error("Save conversation error:", error);
    notify(t("saveError"), "error");
  } finally {
    if (saveQueues.get(conversationId) === next) {
      saveQueues.delete(conversationId);
    }
  }
}

async function openConversation(id) {
  const conversation = conversations.find(
    item => item.id === id
  );

  if (!conversation) return;

  activeConversationId = id;
  activeConversation = [...conversation.messages];

  renderMessages();
  navigate("chat");
}

async function deleteConversation(id) {
  if (!currentUser) return;

  try {
    await userRequest("deleteConversation", {
      conversationId: id
    });

    conversations = conversations.filter(
      item => item.id !== id
    );

    if (activeConversationId === id) {
      activeConversationId = null;
      activeConversation = [];
      renderMessages();
    }

    renderHistory();
    notify("Percakapan berhasil dihapus.", "success");

  } catch (error) {
    console.error("Delete conversation error:", error);
    notify(error.message || "Gagal menghapus percakapan.", "error");
  }
}

/* =====================================
   HISTORY DISPLAY
===================================== */

function createHistoryButton(conversation) {
  const wrapper = document.createElement("div");
  wrapper.className = "setting-link";

  const openButton = document.createElement("button");

  openButton.type = "button";
  openButton.style.flex = "1";
  openButton.style.textAlign = "left";
  openButton.style.background = "transparent";
  openButton.style.border = "none";
  openButton.style.color = "inherit";

  const title = document.createElement("strong");
  title.textContent = conversation.title || t("newChat");

  const date = document.createElement("small");
  date.textContent = new Date(
    conversation.updatedAt
  ).toLocaleString(language === "id" ? "id-ID" : "en-US");

  const content = document.createElement("span");
  content.style.display = "flex";
  content.style.flexDirection = "column";
  content.style.gap = "5px";

  content.append(title, date);
  openButton.append(content);

  openButton.addEventListener("click", () => {
    openConversation(conversation.id);
  });

  const deleteButton = document.createElement("button");

  deleteButton.type = "button";
  deleteButton.className = "small-button";
  deleteButton.textContent = "Delete";
  deleteButton.setAttribute("aria-label", "Delete conversation");

  deleteButton.addEventListener("click", event => {
    event.stopPropagation();

    confirmAction(
      "Hapus percakapan?",
      t("confirmDelete"),
      () => deleteConversation(conversation.id),
      "Hapus"
    );
  });

  wrapper.append(openButton, deleteButton);

  return wrapper;
}

function renderHistory() {
  const historyContainer = $("#historyList");
  const dashboardContainer = $("#dashboardRecent");

  if (!historyContainer || !dashboardContainer) return;

  historyContainer.replaceChildren();
  dashboardContainer.replaceChildren();

  if (!currentUser) {
    const empty = document.createElement("div");
    empty.className = "empty-card";
    empty.textContent = "Login untuk melihat riwayat percakapan.";

    historyContainer.append(empty);
    dashboardContainer.append(empty.cloneNode(true));
    return;
  }

  if (!conversations.length) {
    const empty = document.createElement("div");
    empty.className = "empty-card";
    empty.textContent = t("historyEmpty");

    historyContainer.append(empty);
    dashboardContainer.append(empty.cloneNode(true));
    return;
  }

  conversations.forEach(conversation => {
    historyContainer.append(createHistoryButton(conversation));
  });

  conversations.slice(0, 3).forEach(conversation => {
    dashboardContainer.append(createHistoryButton(conversation));
  });
}

/* =====================================
   CHAT MESSAGE RENDERING
===================================== */

function createMessageElement(message, index) {
  const wrapper = document.createElement("div");
  wrapper.className = `message ${message.role}`;
  wrapper.setAttribute("role", "group");
  wrapper.setAttribute("aria-label", message.role === "user" ? "Pesan Anda" : "Pesan Nethraven AI");
  wrapper.setAttribute("aria-expanded", "false");
  wrapper.tabIndex = 0;

  const content = document.createElement("div");
  content.className = "message-content";
  content.textContent = message.content;
  wrapper.append(content);

  const actions = document.createElement("div");
  actions.className = "message-actions";
  actions.hidden = true;

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "small-button";
  copyButton.textContent = "Salin";
  copyButton.setAttribute("aria-label", "Salin pesan");

  copyButton.addEventListener("click", async event => {
    event.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message.content);
      } else {
        const temporary = document.createElement("textarea");
        temporary.value = message.content;
        temporary.style.position = "fixed";
        temporary.style.opacity = "0";
        document.body.append(temporary);
        temporary.select();
        const copied = document.execCommand("copy");
        temporary.remove();
        if (!copied) throw new Error("Clipboard tidak tersedia");
      }
      notify(t("copied"), "success");
      closeMessageActions();
    } catch {
      notify("Tidak bisa menyalin teks.", "error");
    }
  });

  actions.append(copyButton);

  if (message.role === "user") {
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "small-button";
    editButton.textContent = "Edit";
    editButton.addEventListener("click", event => {
      event.stopPropagation();
      closeMessageActions();
      editMessage(index);
    });
    actions.append(editButton);
  }

  wrapper.append(actions);

  function toggleActions(force) {
    const shouldOpen = typeof force === "boolean"
      ? force
      : actions.hidden;
    closeMessageActions(wrapper);
    actions.hidden = !shouldOpen;
    wrapper.classList.toggle("actions-open", shouldOpen);
    wrapper.setAttribute("aria-expanded", String(shouldOpen));
  }

  wrapper.addEventListener("click", event => {
    if (event.target.closest("button")) return;
    toggleActions();
  });

  wrapper.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      if (event.target === wrapper) {
        event.preventDefault();
        toggleActions();
      }
    } else if (event.key === "Escape") {
      toggleActions(false);
    }
  });

  return wrapper;
}

function closeMessageActions(except = null) {
  document.querySelectorAll(".message.actions-open").forEach(message => {
    if (message === except) return;
    message.classList.remove("actions-open");
    message.setAttribute("aria-expanded", "false");
    const actions = message.querySelector(".message-actions");
    if (actions) actions.hidden = true;
  });
}

document.addEventListener("click", event => {
  if (!event.target.closest(".message")) {
    closeMessageActions();
  }
});

function renderMessages() {
  const container = $("#chatMessages");

  if (!container) return;

  container.replaceChildren();

  if (!activeConversation.length) {
    const empty = document.createElement("div");
    empty.className = "chat-empty";

    const logo = document.createElement("img");
    logo.src = BRAND.logo;
    logo.alt = "Nethraven AI";

    const heading = document.createElement("h2");
    heading.textContent = "How can I help?";

    const paragraph = document.createElement("p");
    paragraph.textContent = t("empty");

    empty.append(logo, heading, paragraph);
    container.append(empty);

    return;
  }

  activeConversation.forEach((message, index) => {
    container.append(createMessageElement(message, index));
  });

  container.scrollTop = container.scrollHeight;
}

/* =====================================
   EDIT MESSAGE
===================================== */

async function editMessage(index) {
  const message = activeConversation[index];

  if (!message || message.role !== "user") return;

  const edited = prompt("Edit pesan:", message.content);

  if (edited === null) return;

  const content = edited.trim();

  if (!content) return;

  activeConversation = activeConversation.slice(0, index);

  activeConversation.push({
    role: "user",
    content
  });

  renderMessages();

  await saveActiveConversation();
  await requestAI();
}

/* =====================================
   CHAT API
===================================== */

async function requestAI() {
  if (isSending) return;

  if (!currentUser) {
    notify(t("loginRequired"), "error");
    navigate("account");
    return;
  }

  if (!aiOnline) {
    notify(t("offline"), "error");
    return;
  }

  if (!activeConversationId) {
    createConversation();
  }

  isSending = true;
  updateAIStatus();

  const loading = document.createElement("div");
  loading.className = "message assistant";
  loading.textContent = t("thinking");

  $("#chatMessages")?.append(loading);

  const requestUid = currentUser.uid;

  try {
    const idToken = await currentUser.getIdToken();

    const response = await fetch(API_CHAT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${idToken}`
      },
      body: JSON.stringify({
        messages: activeConversation
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || t("error"));
    }

    if (!data.reply) {
      throw new Error("AI tidak memberikan jawaban.");
    }

    // Jangan masukkan jawaban ke akun lain jika sesi berubah.
    if (!currentUser || currentUser.uid !== requestUid) return;

    activeConversation.push({
      role: "assistant",
      content: String(data.reply)
    });

    if (data.remainingTokens !== undefined) {
      setTokens(data.remainingTokens);
    }

    await saveActiveConversation();

  } catch (error) {
    console.error("Chat error:", error);

    if (currentUser?.uid === requestUid) {
      notify(error.message || t("error"), "error");
    }

  } finally {
    isSending = false;
    updateAIStatus();
    renderMessages();
  }
}

/* =====================================
   SEND MESSAGE
===================================== */

$("#chatForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (isSending) return;

  const input = $("#chatInput");
  const content = input?.value.trim();

  if (!content) return;

  if (!currentUser) {
    notify(t("loginRequired"), "error");
    navigate("account");
    return;
  }

  if (!aiOnline) {
    notify(t("offline"), "error");
    return;
  }

  if (!activeConversationId) {
    createConversation();
  }

  activeConversation.push({
    role: "user",
    content
  });

  input.value = "";

  renderMessages();

  // Simpan pesan pengguna ke server sebelum meminta AI.
  await saveActiveConversation();
  await requestAI();
});

/* =====================================
   NEW CHAT AND CLEAR CHAT
===================================== */

$("#newChatBtn")?.addEventListener("click", () => {
  activeConversationId = null;
  activeConversation = [];

  renderMessages();
  navigate("chat");
});

$("#clearChatBtn")?.addEventListener("click", () => {
  if (!activeConversationId) {
    activeConversation = [];
    renderMessages();
    return;
  }

  confirmAction(
    "Hapus percakapan?",
    t("confirmDelete"),
    () => deleteConversation(activeConversationId),
    "Hapus"
  );
});

/* =====================================
   PROFILE INITIALIZATION
===================================== */

async function initializeUserProfile(user) {
  const idToken = await user.getIdToken();

  const response = await fetch(API_USER, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${idToken}`
    },
    body: JSON.stringify({
      action: "profile"
    })
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Gagal menyiapkan profil pengguna.");
  }

  return data;
}

/* =====================================
   AUTH STATE
===================================== */

onAuthStateChanged(auth, async user => {
  currentUser = user;

  // Reset data saat sesi berubah.
  conversations = [];
  activeConversationId = null;
  activeConversation = [];

  setTokens(0);
  renderHistory();
  renderMessages();

  const accountName = $("#accountName");
  const accountEmail = $("#accountEmail");
  const loginButton = $("#loginBtn");
  const logoutButton = $("#logoutBtn");

  if (!user) {
    profileLoading = false;

    if (accountName) accountName.textContent = "Guest User";
    if (accountEmail) accountEmail.textContent = "Belum login";

    loginButton?.classList.remove("hidden");
    logoutButton?.classList.add("hidden");

    renderHistory();
    return;
  }

  if (accountName) {
    accountName.textContent =
      user.displayName ||
      user.email?.split("@")[0] ||
      "User";
  }

  if (accountEmail) {
    accountEmail.textContent = user.email || "";
  }

  loginButton?.classList.add("hidden");
  logoutButton?.classList.remove("hidden");

  profileLoading = true;

  try {
    const profile = await initializeUserProfile(user);

    if (!currentUser || currentUser.uid !== user.uid) return;

    setTokens(profile.tokens);

    await loadHistory();

  } catch (error) {
    console.error("Profile initialization error:", error);
    notify(error.message || "Gagal memuat profil.", "error");

  } finally {
    profileLoading = false;
  }
});

/* =====================================
   TOKEN REFRESH
===================================== */

document.addEventListener("nethraven:refresh-profile", async () => {
  if (!currentUser || profileLoading) return;

  try {
    const profile = await userRequest("profile");
    setTokens(profile.tokens);
  } catch (error) {
    console.error("Token refresh error:", error);
  }
});

/* =====================================
   ACCOUNT HISTORY BUTTON
===================================== */

$("#historyBtn")?.addEventListener("click", () => {
  $("#historyList")?.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
});

/* =====================================
   INITIALIZATION
===================================== */

function initializeAppUI() {
  language = language === "en" ? "en" : "id";

  applyLanguage();
  renderHistory();
  renderMessages();
  runPreview();
  loadPublicConfig();
}

initializeAppUI();

/* =====================================
   ANDROID KEYBOARD DETECTION
===================================== */

(() => {
  const viewport = window.visualViewport;

  if (!viewport) return;

  let initialHeight = viewport.height;
  let keyboardOpen = false;

  function checkKeyboard() {
    const active = document.activeElement;

    const isTyping =
      active &&
      (
        active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.isContentEditable
      );

    const heightDifference = initialHeight - viewport.height;

    const isOpen = isTyping && heightDifference > 150;

    if (isOpen !== keyboardOpen) {
      keyboardOpen = isOpen;

      document.body.classList.toggle(
        "keyboard-open",
        isOpen
      );
    }

    if (!isOpen && !isTyping) {
      initialHeight = viewport.height;
    }
  }

  viewport.addEventListener("resize", checkKeyboard);
  window.addEventListener("resize", checkKeyboard);
  document.addEventListener("focusin", checkKeyboard);

  document.addEventListener("focusout", () => {
    setTimeout(checkKeyboard, 250);
  });

  checkKeyboard();
})();
