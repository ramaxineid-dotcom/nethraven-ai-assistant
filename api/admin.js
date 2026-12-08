
import crypto from "node:crypto";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { getAuth } from "firebase-admin/auth";

function getFirebase() {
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
    db: getDatabase(),
    auth: getAuth()
  };
}

function sign(value) {
  return crypto
    .createHmac("sha256", process.env.ADMIN_SESSION_SECRET)
    .update(value)
    .digest("hex");
}

function createSession() {
  const payload = Buffer.from(
    JSON.stringify({
      admin: true,
      expires: Date.now() + 8 * 60 * 60 * 1000
    })
  ).toString("base64url");

  return `${payload}.${sign(payload)}`;
}

function verifySession(req) {
  const cookie = req.headers.cookie || "";

  const sessionCookie = cookie
    .split(";")
    .map(item => item.trim())
    .find(item => item.startsWith("nr_admin="));

  if (!sessionCookie) return false;

  const token = sessionCookie.slice("nr_admin=".length);
  const [payload, signature] = token.split(".");

  if (!payload || !signature) return false;

  const expected = sign(payload);

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);

  if (a.length !== b.length) return false;
  if (!crypto.timingSafeEqual(a, b)) return false;

  try {
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString()
    );

    return data.admin === true && data.expires > Date.now();
  } catch {
    return false;
  }
}

function setCookie(res, value) {
  res.setHeader(
    "Set-Cookie",
    `nr_admin=${value}; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=28800`
  );
}

function clearCookie(res) {
  res.setHeader(
    "Set-Cookie",
    "nr_admin=; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=0"
  );
}

function send(res, status, data) {
  res.status(status).json(data);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return send(res, 405, { error: "Method not allowed" });
  }

  if (!process.env.ADMIN_PASSWORD ||
      !process.env.ADMIN_SESSION_SECRET ||
      !process.env.FIREBASE_SERVICE_ACCOUNT) {
    return send(res, 500, { error: "Server configuration incomplete" });
  }

  const body = req.body || {};
  const action = body.action;

  try {
    if (action === "login") {
      const supplied = String(body.password || "");
      const expected = String(process.env.ADMIN_PASSWORD);

      const a = Buffer.from(supplied);
      const b = Buffer.from(expected);

      if (
        a.length !== b.length ||
        !crypto.timingSafeEqual(a, b)
      ) {
        return send(res, 401, { error: "Password salah." });
      }

      setCookie(res, createSession());
      return send(res, 200, { success: true });
    }

    if (action === "logout") {
      clearCookie(res);
      return send(res, 200, { success: true });
    }

    if (!verifySession(req)) {
      return send(res, 401, { error: "Admin session expired." });
    }

    if (action === "session") {
      return send(res, 200, { authenticated: true });
    }

    const { db, auth } = getFirebase();
    const root = db.ref();

    if (action === "dashboard") {
      const [usersSnapshot, configSnapshot] = await Promise.all([
        root.child("users").get(),
        root.child("publicConfig").get()
      ]);

      const usersData = usersSnapshot.val() || {};
      const config = configSnapshot.val() || {};

      const users = Object.entries(usersData).map(([uid, user]) => ({
        uid,
        email: user.email || "",
        tokens: Number(user.tokens || 0)
      }));

      const totalTokens = users.reduce(
        (sum, user) => sum + user.tokens,
        0
      );

      return send(res, 200, {
        totalUsers: users.length,
        totalTokens,
        aiOnline: config.aiOnline !== false,
        logo: config.logo || "",
        thumbnail: config.thumbnail || "",
        users
      });
    }

    if (action === "set-ai-status") {
      await root.child("publicConfig/aiOnline").set(
        body.online === true
      );

      return send(res, 200, { success: true });
    }

    if (action === "set-branding") {
      const validUrl = value => {
        try {
          const url = new URL(value);
          return url.protocol === "https:";
        } catch {
          return false;
        }
      };

      if (!validUrl(body.logo) || !validUrl(body.thumbnail)) {
        return send(res, 400, {
          error: "Gunakan URL HTTPS yang valid."
        });
      }

      await root.child("publicConfig").update({
        logo: body.logo,
        thumbnail: body.thumbnail
      });

      return send(res, 200, { success: true });
    }

    if (action === "add-tokens") {
      const uid = String(body.uid || "");
      const amount = Number(body.amount);

      if (
        !uid ||
        !Number.isSafeInteger(amount) ||
        amount < 1 ||
        amount > 1000000
      ) {
        return send(res, 400, { error: "Invalid token amount." });
      }

      const userRef = root.child(`users/${uid}/tokens`);

      await userRef.transaction(current =>
        Number(current || 0) + amount
      );

      return send(res, 200, { success: true });
    }

    if (action === "announcement") {
      const title = String(body.title || "").trim();
      const message = String(body.message || "").trim();

      if (!title || !message || title.length > 120 ||
          message.length > 2000) {
        return send(res, 400, { error: "Invalid announcement." });
      }

      await root.child("publicConfig/announcement").set({
        title,
        message,
        updatedAt: Date.now()
      });

      return send(res, 200, { success: true });
    }

    return send(res, 400, { error: "Unknown admin action." });

  } catch (error) {
    console.error("Admin API error:", error);
    return send(res, 500, { error: "Internal server error." });
  }
}
