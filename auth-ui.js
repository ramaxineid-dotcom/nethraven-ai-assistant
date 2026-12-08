
import { firebaseConfig } from "./config.js";

import {
  getApps,
  initializeApp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";

import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

/* =====================================
   FIREBASE
===================================== */

const app = getApps().length
  ? getApps()[0]
  : initializeApp(firebaseConfig);

const auth = getAuth(app);

/* =====================================
   ELEMENTS
===================================== */

const $ = selector => document.querySelector(selector);

const authModal = $("#authModal");
const authForm = $("#authForm");
const authEmail = $("#authEmail");
const authPassword = $("#authPassword");
const authTitle = $("#authTitle");
const authDescription = $("#authDescription");
const authSubmit = $("#authSubmit");
const authError = $("#authError");
const closeAuthModal = $("#closeAuthModal");
const togglePassword = $("#togglePassword");

const loginBtn = $("#loginBtn");
const logoutBtn = $("#logoutBtn");

const confirmModal = $("#confirmModal");
const confirmTitle = $("#confirmTitle");
const confirmMessage = $("#confirmMessage");
const confirmAccept = $("#confirmAccept");
const confirmCancel = $("#confirmCancel");

let authMode = "login";
let confirmCallback = null;

/* =====================================
   TOAST
===================================== */

window.showToast = function(message, type = "success") {
  const container = $("#toastContainer");

  if (!container) {
    console.log(message);
    return;
  }

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;

  const icon = document.createElement("span");
  icon.className = "toast-icon";

  icon.textContent =
    type === "success" ? "✓" :
    type === "error" ? "!" : "i";

  const text = document.createElement("span");
  text.textContent = message;

  toast.append(icon, text);
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("removing");

    setTimeout(() => {
      toast.remove();
    }, 220);
  }, 3000);
};

/* =====================================
   AUTH MODAL
===================================== */

function openAuthModal(mode = "login") {
  if (!authModal) return;

  setAuthMode(mode);

  authModal.classList.add("show");
  authModal.setAttribute("aria-hidden", "false");

  if (authError) {
    authError.textContent = "";
  }

  setTimeout(() => authEmail?.focus(), 200);
}

function closeModal() {
  if (!authModal) return;

  authModal.classList.remove("show");
  authModal.setAttribute("aria-hidden", "true");
}

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";

  document.querySelectorAll("[data-auth-mode]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.authMode === authMode
    );
  });

  if (authMode === "register") {
    if (authTitle) {
      authTitle.textContent = "Create your account.";
    }

    if (authDescription) {
      authDescription.textContent =
        "Buat akun untuk mulai menggunakan Nethraven AI.";
    }

    if (authSubmit) {
      authSubmit.textContent = "Create account";
    }

    if (authPassword) {
      authPassword.autocomplete = "new-password";
    }

  } else {
    if (authTitle) {
      authTitle.textContent = "Welcome back.";
    }

    if (authDescription) {
      authDescription.textContent =
        "Masuk untuk melanjutkan ke Nethraven AI.";
    }

    if (authSubmit) {
      authSubmit.textContent = "Sign in";
    }

    if (authPassword) {
      authPassword.autocomplete = "current-password";
    }
  }

  if (authError) {
    authError.textContent = "";
  }
}

document.querySelectorAll("[data-auth-mode]").forEach(button => {
  button.addEventListener("click", () => {
    setAuthMode(button.dataset.authMode);
  });
});

loginBtn?.addEventListener("click", () => {
  openAuthModal("login");
});

closeAuthModal?.addEventListener("click", closeModal);

authModal?.addEventListener("click", event => {
  if (event.target === authModal) {
    closeModal();
  }
});

/* =====================================
   PASSWORD VISIBILITY
===================================== */

togglePassword?.addEventListener("click", () => {
  if (!authPassword) return;

  const visible = authPassword.type === "text";

  authPassword.type = visible ? "password" : "text";

  if (togglePassword) {
    togglePassword.textContent = visible ? "Show" : "Hide";
  }
});

/* =====================================
   FIREBASE ERROR MESSAGES
===================================== */

function readableError(error) {
  const errors = {
    "auth/invalid-email": "Format email tidak valid.",
    "auth/user-not-found": "Akun tidak ditemukan.",
    "auth/wrong-password": "Password yang dimasukkan salah.",
    "auth/invalid-credential": "Email atau password salah.",
    "auth/email-already-in-use": "Email sudah terdaftar.",
    "auth/weak-password": "Password minimal 6 karakter.",
    "auth/too-many-requests": "Terlalu banyak percobaan. Coba lagi nanti.",
    "auth/network-request-failed": "Koneksi internet bermasalah.",
    "auth/operation-not-allowed": "Metode login belum diaktifkan di Firebase.",
    "auth/invalid-api-key": "Konfigurasi Firebase tidak valid."
  };

  return errors[error.code] || error.message || "Terjadi kesalahan.";
}

/* =====================================
   LOGIN & REGISTER
===================================== */

authForm?.addEventListener("submit", async event => {
  event.preventDefault();

  const email = authEmail?.value.trim();
  const password = authPassword?.value || "";

  if (authError) {
    authError.textContent = "";
  }

  if (!email || !password) {
    if (authError) {
      authError.textContent = "Email dan password wajib diisi.";
    }
    return;
  }

  if (password.length < 6) {
    if (authError) {
      authError.textContent = "Password minimal 6 karakter.";
    }
    return;
  }

  if (authSubmit) {
    authSubmit.disabled = true;
    authSubmit.textContent = "Please wait...";
  }

  try {
    if (authMode === "register") {
      await createUserWithEmailAndPassword(
        auth,
        email,
        password
      );

      window.showToast("Akun berhasil dibuat!", "success");

    } else {
      await signInWithEmailAndPassword(
        auth,
        email,
        password
      );

      window.showToast("Berhasil masuk ke Nethraven AI!", "success");
    }

    authForm.reset();
    closeModal();

  } catch (error) {
    if (authError) {
      authError.textContent = readableError(error);
    }

  } finally {
    if (authSubmit) {
      authSubmit.disabled = false;
      authSubmit.textContent =
        authMode === "register" ? "Create account" : "Sign in";
    }
  }
});

/* =====================================
   CONFIRM DIALOG
===================================== */

function openConfirm(
  title,
  message,
  callback,
  buttonText = "Continue"
) {
  if (!confirmModal) {
    if (window.confirm(message)) {
      callback?.();
    }
    return;
  }

  if (confirmTitle) confirmTitle.textContent = title;
  if (confirmMessage) confirmMessage.textContent = message;
  if (confirmAccept) confirmAccept.textContent = buttonText;

  confirmCallback = callback;

  confirmModal.classList.add("show");
  confirmModal.setAttribute("aria-hidden", "false");
}

function closeConfirm() {
  if (!confirmModal) return;

  confirmModal.classList.remove("show");
  confirmModal.setAttribute("aria-hidden", "true");

  confirmCallback = null;
}

confirmCancel?.addEventListener("click", closeConfirm);

confirmModal?.addEventListener("click", event => {
  if (event.target === confirmModal) {
    closeConfirm();
  }
});

confirmAccept?.addEventListener("click", async () => {
  if (!confirmCallback) return;

  const callback = confirmCallback;

  confirmAccept.disabled = true;

  try {
    await callback();
    closeConfirm();

  } catch (error) {
    window.showToast(
      error.message || "Tindakan gagal dilakukan.",
      "error"
    );

  } finally {
    confirmAccept.disabled = false;
  }
});

/* =====================================
   LOGOUT
===================================== */

logoutBtn?.addEventListener("click", () => {
  openConfirm(
    "Sign out?",
    "Yakin ingin keluar dari akun Nethraven AI?",
    async () => {
      await signOut(auth);

      window.showToast("Berhasil keluar.", "success");
    },
    "Sign out"
  );
});

/* =====================================
   KEYBOARD
===================================== */

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeModal();
    closeConfirm();
  }
});

/* =====================================
   GLOBAL HELPERS
===================================== */

window.nethravenConfirm = openConfirm;
window.nethravenAuth = auth;
