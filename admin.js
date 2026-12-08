
const $ = (selector) => document.querySelector(selector);

const API = "/api/admin";

async function adminRequest(action, payload = {}) {
  const response = await fetch(API, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ action, ...payload })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

function showLogin() {
  $("#adminLogin").classList.remove("hidden");
  $("#adminDashboard").classList.add("hidden");
}

function showDashboard() {
  $("#adminLogin").classList.add("hidden");
  $("#adminDashboard").classList.remove("hidden");
}

function showError(message) {
  $("#loginError").textContent = message;
}

/* CHECK SESSION */

async function checkSession() {
  try {
    await adminRequest("session");
    showDashboard();
    await loadDashboard();
  } catch {
    showLogin();
  }
}

/* LOGIN */

$("#adminLoginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const password = $("#adminPassword").value;

  try {
    showError("");

    await adminRequest("login", { password });

    $("#adminPassword").value = "";

    showDashboard();
    await loadDashboard();
  } catch (error) {
    showError(error.message);
  }
});

/* LOGOUT */

$("#adminLogoutBtn").addEventListener("click", async () => {
  try {
    await adminRequest("logout");
  } finally {
    showLogin();
  }
});

/* DASHBOARD */

async function loadDashboard() {
  try {
    const data = await adminRequest("dashboard");

    $("#totalUsers").textContent = data.totalUsers ?? "0";
    $("#totalTokens").textContent = data.totalTokens ?? "0";
    $("#aiStatusText").textContent = data.aiOnline ? "Online" : "Offline";

    $("#aiStatus").value = data.aiOnline ? "online" : "offline";

    $("#logoUrl").value = data.logo || "";
    $("#thumbnailUrl").value = data.thumbnail || "";

    renderUsers(data.users || []);
  } catch (error) {
    console.error(error);
  }
}

/* AI STATUS */

$("#saveAiStatus").addEventListener("click", async () => {
  try {
    const status = $("#aiStatus").value;

    await adminRequest("set-ai-status", {
      online: status === "online"
    });

    alert("AI status berhasil diperbarui.");
    await loadDashboard();
  } catch (error) {
    alert(error.message);
  }
});

/* BRANDING */

$("#saveBranding").addEventListener("click", async () => {
  try {
    const logo = $("#logoUrl").value.trim();
    const thumbnail = $("#thumbnailUrl").value.trim();

    if (!logo || !thumbnail) {
      alert("Logo dan thumbnail wajib diisi.");
      return;
    }

    await adminRequest("set-branding", {
      logo,
      thumbnail
    });

    alert("Branding berhasil diperbarui.");
  } catch (error) {
    alert(error.message);
  }
});

/* USERS */

function renderUsers(users) {
  const container = $("#userList");
  container.replaceChildren();

  if (!users.length) {
    const empty = document.createElement("p");
    empty.className = "muted-text";
    empty.textContent = "Belum ada pengguna.";
    container.append(empty);
    return;
  }

  users.forEach(user => {
    const card = document.createElement("div");
    card.className = "admin-user-card";

    const info = document.createElement("div");

    const email = document.createElement("strong");
    email.textContent = user.email || user.uid;

    const balance = document.createElement("small");
    balance.textContent = `Token: ${user.tokens || 0}`;

    info.append(email, balance);

    const controls = document.createElement("div");
    controls.className = "admin-user-controls";

    const amount = document.createElement("input");
    amount.type = "number";
    amount.min = "1";
    amount.placeholder = "Token";
    amount.setAttribute("aria-label", "Token amount");

    const add = document.createElement("button");
    add.className = "small-button primary-button";
    add.textContent = "Add";

    add.addEventListener("click", async () => {
      const value = Number(amount.value);

      if (!Number.isSafeInteger(value) || value <= 0) {
        alert("Masukkan jumlah token yang valid.");
        return;
      }

      try {
        await adminRequest("add-tokens", {
          uid: user.uid,
          amount: value
        });

        await loadDashboard();
      } catch (error) {
        alert(error.message);
      }
    });

    controls.append(amount, add);
    card.append(info, controls);
    container.append(card);
  });
}

$("#userSearch").addEventListener("input", async event => {
  const query = event.target.value.trim().toLowerCase();

  try {
    const data = await adminRequest("dashboard");
    const filtered = (data.users || []).filter(user =>
      `${user.email || ""} ${user.uid || ""}`
        .toLowerCase()
        .includes(query)
    );

    renderUsers(filtered);
  } catch (error) {
    console.error(error);
  }
});

/* ANNOUNCEMENT */

$("#sendAnnouncement").addEventListener("click", async () => {
  const title = $("#announcementTitle").value.trim();
  const message = $("#announcementMessage").value.trim();

  if (!title || !message) {
    alert("Isi judul dan pesan terlebih dahulu.");
    return;
  }

  try {
    await adminRequest("announcement", { title, message });

    $("#announcementTitle").value = "";
    $("#announcementMessage").value = "";

    alert("Pengumuman berhasil dipublikasikan.");
  } catch (error) {
    alert(error.message);
  }
});

checkSession();
