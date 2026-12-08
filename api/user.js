import { getFirebase } from "./firebase.js";

function sendError(res, status, message) {
  return res.status(status).json({ success: false, error: message });
}

function cleanText(value, maxLength = 12000) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function normalizeMessages(value) {
  if (!Array.isArray(value) || value.length > 40) {
    throw new Error("Format pesan tidak valid atau jumlah pesan melebihi batas.");
  }

  return value.map(message => {
    if (!message || !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string") {
      throw new Error("Format pesan tidak valid.");
    }

    const content = cleanText(message.content, 12000);
    if (!content) throw new Error("Pesan tidak boleh kosong.");
    return { role: message.role, content };
  });
}

async function ensureUser(db, uid, email) {
  const userRef = db.ref(`users/${uid}`);
  const result = await userRef.transaction(current => {
    if (current === null) {
      return { email: email || "", tokens: 0, createdAt: Date.now() };
    }
    return {
      ...current,
      email: email || current.email || "",
      tokens: Math.max(0, Number(current.tokens) || 0)
    };
  });
  return result.snapshot.val() || {};
}

async function getHistory(db, uid) {
  const snapshot = await db.ref(`users/${uid}/conversations`).get();
  const raw = snapshot.val() || {};
  const conversations = Object.entries(raw).map(([id, item]) => ({
    id,
    title: cleanText(item?.title || "Percakapan baru", 100),
    updatedAt: Number(item?.updatedAt || 0),
    messages: Array.isArray(item?.messages)
      ? item.messages
      : Object.values(item?.messages || {})
  })).sort((a, b) => b.updatedAt - a.updatedAt);

  return { success: true, conversations };
}

async function saveConversation(db, uid, conversation) {
  if (!conversation || typeof conversation !== "object") {
    throw new Error("Data percakapan tidak valid.");
  }

  const id = cleanText(conversation.id, 100);
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error("ID percakapan tidak valid.");
  }

  const messages = normalizeMessages(conversation.messages);
  const title = cleanText(conversation.title || "Percakapan baru", 100) || "Percakapan baru";
  const updatedAt = Date.now();

  await db.ref(`users/${uid}/conversations/${id}`).set({
    title,
    updatedAt,
    messages
  });

  return { success: true, conversationId: id, updatedAt };
}

async function deleteConversation(db, uid, conversationId) {
  const id = cleanText(conversationId, 100);
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error("ID percakapan tidak valid.");
  }

  await db.ref(`users/${uid}/conversations/${id}`).remove();
  return { success: true, conversationId: id };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendError(res, 405, "Method not allowed.");
  }

  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    return sendError(res, 503, "Firebase Admin belum dikonfigurasi di Vercel.");
  }

  try {
    const authorization = req.headers.authorization || "";
    const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!idToken) return sendError(res, 401, "Silakan login terlebih dahulu.");

    const { auth, db } = getFirebase();
    const decoded = await auth.verifyIdToken(idToken);
    const userRecord = await auth.getUser(decoded.uid);
    const uid = decoded.uid;

    const userData = await ensureUser(db, uid, userRecord.email || "");
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const action = body.action || "profile";

    switch (action) {
      case "profile":
        return res.status(200).json({
          success: true,
          tokens: Number(userData.tokens || 0),
          email: userData.email || "",
          createdAt: Number(userData.createdAt || 0)
        });
      case "history":
        return res.status(200).json(await getHistory(db, uid));
      case "saveConversation":
        return res.status(200).json(await saveConversation(db, uid, body.conversation));
      case "deleteConversation":
        return res.status(200).json(await deleteConversation(db, uid, body.conversationId));
      default:
        return sendError(res, 400, "Action tidak dikenal.");
    }
  } catch (error) {
    console.error("User API error:", error);
    if (["auth/invalid-id-token", "auth/id-token-expired", "auth/argument-error"].includes(error.code)) {
      return sendError(res, 401, "Sesi login tidak valid. Silakan login kembali.");
    }
    if (error.message?.includes("FIREBASE_SERVICE_ACCOUNT")) {
      return sendError(res, 500, error.message);
    }
    return sendError(res, 500, "Gagal memproses data pengguna. Periksa Function Logs Vercel.");
  }
}
