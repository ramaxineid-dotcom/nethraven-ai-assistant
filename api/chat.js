import { getFirebase } from "./firebase.js";

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

function getProviderErrorMessage(data, fallback) {
  return data?.error?.message || data?.message || fallback;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendError(res, 405, "Method not allowed.");
  }

  const { AI_API_KEY, AI_API_BASE_URL, AI_MODEL } = process.env;
  if (!AI_API_KEY || !AI_API_BASE_URL || !AI_MODEL || !process.env.FIREBASE_SERVICE_ACCOUNT) {
    return sendError(res, 503, "Konfigurasi AI atau Firebase belum lengkap di Vercel.");
  }

  let tokenRef = null;
  let tokenReserved = false;

  async function refundToken() {
    if (!tokenRef || !tokenReserved) return;
    try {
      await tokenRef.transaction(current => Number(current || 0) + 1);
      tokenReserved = false;
    } catch (error) {
      console.error("Token refund failed:", error);
    }
  }

  try {
    const authorization = req.headers.authorization || "";
    const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!idToken) return sendError(res, 401, "Silakan login terlebih dahulu.");

    const { auth, db } = getFirebase();
    const decoded = await auth.verifyIdToken(idToken);
    const uid = decoded.uid;

    const onlineSnapshot = await db.ref("publicConfig/aiOnline").get();
    if (onlineSnapshot.val() === false) return sendError(res, 503, "AI sedang offline.");

    const messages = req.body?.messages;
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 40) {
      return sendError(res, 400, "Format pesan tidak valid.");
    }

    const safeMessages = messages.map(message => {
      if (!message || !["user", "assistant"].includes(message.role) ||
          typeof message.content !== "string" || !message.content.trim() ||
          message.content.length > 12000) {
        throw new Error("Format pesan tidak valid atau panjang pesan melebihi batas.");
      }
      return { role: message.role, content: message.content.trim() };
    });

    tokenRef = db.ref(`users/${uid}/tokens`);
    const reservation = await tokenRef.transaction(current => {
      const balance = Number(current || 0);
      if (!Number.isFinite(balance) || balance < 1) return;
      return balance - 1;
    });

    if (!reservation.committed) return sendError(res, 402, "Token tidak mencukupi.");
    tokenReserved = true;

    const baseUrl = AI_API_BASE_URL.trim().replace(/\/+$/, "");
    let providerResponse;
    try {
      providerResponse = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${AI_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ model: AI_MODEL, messages: safeMessages, temperature: 0.7 }),
        signal: AbortSignal.timeout(55000)
      });
    } catch (error) {
      await refundToken();
      console.error("AI provider connection error:", error);
      return sendError(res, 502, "Tidak dapat terhubung ke provider AI. Periksa Base URL dan koneksi provider.");
    }

    const responseText = await providerResponse.text();
    let result = {};
    try {
      result = responseText ? JSON.parse(responseText) : {};
    } catch {
      console.error("AI provider returned non-JSON response:", responseText.slice(0, 500));
      await refundToken();
      return sendError(res, 502, "Provider AI mengirim respons yang tidak valid.");
    }

    if (!providerResponse.ok) {
      console.error("AI provider HTTP error:", providerResponse.status, result);
      await refundToken();
      return sendError(res, 502, getProviderErrorMessage(result, `Provider AI gagal (HTTP ${providerResponse.status}).`));
    }

    const reply = result.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) {
      await refundToken();
      return sendError(res, 502, "AI tidak memberikan jawaban yang valid.");
    }

    tokenReserved = false;
    return res.status(200).json({
      reply: reply.trim(),
      remainingTokens: Number(reservation.snapshot.val() || 0)
    });
  } catch (error) {
    console.error("Chat API error:", error);
    await refundToken();
    if (["auth/invalid-id-token", "auth/id-token-expired", "auth/argument-error"].includes(error.code)) {
      return sendError(res, 401, "Sesi login tidak valid. Silakan login kembali.");
    }
    if (error.message?.includes("FIREBASE_SERVICE_ACCOUNT")) {
      return sendError(res, 500, error.message);
    }
    return sendError(res, 500, "Terjadi kesalahan pada server saat memproses chat.");
  }
}
