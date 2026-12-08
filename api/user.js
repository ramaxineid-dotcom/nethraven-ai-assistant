
import {
  initializeApp,
  getApps,
  cert
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

/* =====================================
   FIREBASE INITIALIZATION
===================================== */

function initFirebase() {
  if (!getApps().length) {
    const serviceAccount = JSON.parse(
      process.env.FIREBASE_SERVICE_ACCOUNT
    );

    initializeApp({
      credential: cert(serviceAccount),
      databaseURL:
        "https://nethraven-ai-default-rtdb.asia-southeast1.firebasedatabase.app"
    });
  }

  return {
    auth: getAuth(),
    db: getDatabase()
  };
}

/* =====================================
   RESPONSE HELPERS
===================================== */

function sendError(res, status, message) {
  return res.status(status).json({
    success: false,
    error: message
  });
}

function cleanText(value, maxLength = 12000) {
  if (typeof value !== "string") return "";

  return value.trim().slice(0, maxLength);
}

/* =====================================
   PROFILE INITIALIZATION
===================================== */

async function ensureUser(db, uid, email) {
  const userRef = db.ref(`users/${uid}`);

  const result = await userRef.transaction(current => {
    if (current === null) {
      return {
        email: email || "",
        tokens: 0,
        createdAt: Date.now()
      };
    }

    return {
      ...current,
      email: email || current.email || "",
      tokens: Math.max(0, Number(current.tokens) || 0)
    };
  });

  return result.snapshot.val() || {};
}

/* =====================================
   GET PROFILE
===================================== */

async function getProfile(userData) {
  return {
    success: true,
    tokens: Number(userData.tokens || 0),
    email: userData.email || "",
    createdAt: Number(userData.createdAt || 0)
  };
}

/* =====================================
   GET CHAT HISTORY
===================================== */

async function getHistory(db, uid) {
  const snapshot = await db
    .ref(`users/${uid}/conversations`)
    .get();

  const raw = snapshot.val() || {};

  const conversations = Object.entries(raw)
    .map(([id, item]) => ({
      id,
      title: cleanText(item?.title || "Percakapan baru", 100),
      updatedAt: Number(item?.updatedAt || 0),
      messages: Array.isArray(item?.messages)
        ? item.messages
        : Object.values(item?.messages || {})
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  return {
    success: true,
    conversations
  };
}

/* =====================================
   SAVE CONVERSATION
===================================== */

async function saveConversation(db, uid, conversation) {
  if (!conversation || typeof conversation !== "object") {
    throw new Error("Data percakapan tidak valid.");
  }

  const id = cleanText(conversation.id, 100);

  if (
    !id ||
    !/^[a-zA-Z0-9_-]+$/.test(id)
  ) {
    throw new Error("ID percakapan tidak valid.");
  }

  if (!Array.isArray(conversation.messages)) {
    throw new Error("Format pesan tidak valid.");
  }

  if (conversation.messages.length > 40) {
    throw new Error("Jumlah pesan melebihi batas.");
  }

  const messages = [];

  for (const message of conversation.messages) {
    if (
      !message ||
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string"
    ) {
      throw new Error("Format pesan tidak valid.");
    }

    const content = cleanText(message.content, 12000);

    if (!content) {
      throw new Error("Pesan tidak boleh kosong.");
    }

    messages.push({
      role: message.role,
      content
    });
  }

  const title = cleanText(
    conversation.title || "Percakapan baru",
    100
  );

  const updatedAt = Date.now();

  const conversationRef = db.ref(
    `users/${uid}/conversations/${id}`
  );

  await conversationRef.set({
    title: title || "Percakapan baru",
    updatedAt,
    messages
  });

  return {
    success: true,
    conversationId: id,
    updatedAt
  };
}

/* =====================================
   DELETE CONVERSATION
===================================== */

async function deleteConversation(db, uid, conversationId) {
  const id = cleanText(conversationId, 100);

  if (
    !id ||
    !/^[a-zA-Z0-9_-]+$/.test(id)
  ) {
    throw new Error("ID percakapan tidak valid.");
  }

  await db
    .ref(`users/${uid}/conversations/${id}`)
    .remove();

  return {
    success: true,
    conversationId: id
  };
}

/* =====================================
   MAIN API HANDLER
===================================== */

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");

    return sendError(
      res,
      405,
      "Method not allowed."
    );
  }

  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    return sendError(
      res,
      500,
      "Firebase Admin belum dikonfigurasi."
    );
  }

  try {
    /* AUTHENTICATION */

    const authorization =
      req.headers.authorization || "";

    const idToken = authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";

    if (!idToken) {
      return sendError(
        res,
        401,
        "Silakan login terlebih dahulu."
      );
    }

    const { auth, db } = initFirebase();

    const decoded = await auth.verifyIdToken(idToken);

    const userRecord = await auth.getUser(decoded.uid);

    const uid = decoded.uid;

    /* ENSURE USER PROFILE */

    const userData = await ensureUser(
      db,
      uid,
      userRecord.email || ""
    );

    /* ACTION */

    const body = req.body || {};
    const action = body.action || "profile";

    switch (action) {
      case "profile": {
        const profile = await getProfile(userData);

        return res.status(200).json(profile);
      }

      case "history": {
        const history = await getHistory(db, uid);

        return res.status(200).json(history);
      }

      case "saveConversation": {
        const result = await saveConversation(
          db,
          uid,
          body.conversation
        );

        return res.status(200).json(result);
      }

      case "deleteConversation": {
        const result = await deleteConversation(
          db,
          uid,
          body.conversationId
        );

        return res.status(200).json(result);
      }

      default:
        return sendError(
          res,
          400,
          "Action tidak dikenal."
        );
    }

  } catch (error) {
    console.error("User API error:", error);

    if (
      error.code === "auth/invalid-id-token" ||
      error.code === "auth/id-token-expired" ||
      error.code === "auth/argument-error"
    ) {
      return sendError(
        res,
        401,
        "Sesi login tidak valid. Silakan login kembali."
      );
    }

    return sendError(
      res,
      500,
      error.message || "Gagal memproses data pengguna."
    );
  }
}
