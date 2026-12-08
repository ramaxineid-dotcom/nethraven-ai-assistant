
import {
  initializeApp,
  getApps,
  cert
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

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

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const {
    AI_API_KEY,
    AI_API_BASE_URL,
    AI_MODEL,
    FIREBASE_SERVICE_ACCOUNT
  } = process.env;

  if (
    !AI_API_KEY ||
    !AI_API_BASE_URL ||
    !AI_MODEL ||
    !FIREBASE_SERVICE_ACCOUNT
  ) {
    return res.status(503).json({
      error: "Konfigurasi server belum lengkap."
    });
  }

  let tokenRef = null;
  let tokenReserved = false;

  async function refundToken() {
    if (!tokenRef || !tokenReserved) return;

    try {
      await tokenRef.transaction(current =>
        Number(current || 0) + 1
      );

      tokenReserved = false;
    } catch (error) {
      console.error("Token refund failed:", error);
    }
  }

  try {
    const { auth, db } = initFirebase();

    const authorization =
      req.headers.authorization || "";

    const idToken = authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";

    if (!idToken) {
      return res.status(401).json({
        error: "Silakan login terlebih dahulu."
      });
    }

    const decoded = await auth.verifyIdToken(idToken);
    const uid = decoded.uid;

    const onlineSnapshot =
      await db.ref("publicConfig/aiOnline").get();

    if (onlineSnapshot.val() === false) {
      return res.status(503).json({
        error: "AI sedang offline."
      });
    }

    const messages = req.body?.messages;

    if (
      !Array.isArray(messages) ||
      messages.length === 0 ||
      messages.length > 40
    ) {
      return res.status(400).json({
        error: "Format pesan tidak valid."
      });
    }

    const safeMessages = messages.map(message => {
      const role = message?.role;
      const content = String(message?.content || "");

      if (!["user", "assistant"].includes(role)) {
        throw new Error("Role pesan tidak valid.");
      }

      if (!content.trim() || content.length > 12000) {
        throw new Error("Panjang pesan tidak valid.");
      }

      return { role, content };
    });

    tokenRef = db.ref(`users/${uid}/tokens`);

    // Cadangkan satu token secara atomik
    const reservation = await tokenRef.transaction(current => {
      const balance = Number(current || 0);

      if (!Number.isFinite(balance) || balance < 1) {
        return;
      }

      return balance - 1;
    });

    if (!reservation.committed) {
      return res.status(402).json({
        error: "Token tidak mencukupi."
      });
    }

    tokenReserved = true;

    const baseUrl = AI_API_BASE_URL.replace(/\/+$/, "");

    const response = await fetch(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${AI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: safeMessages,
          temperature: 0.7
        }),
        signal: AbortSignal.timeout(25000)
      }
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error("AI provider error:", result);

      await refundToken();

      return res.status(502).json({
        error: "Provider AI gagal memproses permintaan."
      });
    }

    const reply = result.choices?.[0]?.message?.content;

    if (typeof reply !== "string" || !reply.trim()) {
      await refundToken();

      return res.status(502).json({
        error: "AI tidak memberikan jawaban."
      });
    }

    tokenReserved = false;

    return res.status(200).json({
      reply,
      remainingTokens: reservation.snapshot.val()
    });

  } catch (error) {
    console.error("Chat API error:", error);

    await refundToken();

    return res.status(500).json({
      error: "Terjadi kesalahan pada server."
    });
  }
}
