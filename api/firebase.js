import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

const DATABASE_URL =
  process.env.FIREBASE_DATABASE_URL ||
  "https://nethraven-ai-default-rtdb.asia-southeast1.firebasedatabase.app";

/** Parse service-account JSON safely, including accidental literal newlines
 * inside private_key caused by pasting a multi-line value into Vercel.
 */
export function parseServiceAccount(rawValue) {
  if (!rawValue || typeof rawValue !== "string") {
    throw new Error("FIREBASE_SERVICE_ACCOUNT belum diatur.");
  }

  let raw = rawValue.trim();
  if ((raw.startsWith("'") && raw.endsWith("'")) ||
      (raw.startsWith('"') && raw.endsWith('"'))) {
    raw = raw.slice(1, -1).trim();
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch (firstError) {
    // Repair only raw line breaks inside the private_key JSON string.
    const repaired = raw.replace(
      /("private_key"\s*:\s*")([\s\S]*?)("\s*,?\s*(?:\r?\n\s*"|\r?\n\s*}))/,
      (_match, prefix, key, suffix) =>
        prefix + key.replace(/\r?\n/g, "\\n") + suffix
    );

    try {
      serviceAccount = JSON.parse(repaired);
    } catch {
      console.error("FIREBASE_SERVICE_ACCOUNT JSON parse failed:", firstError.message);
      throw new Error(
        "FIREBASE_SERVICE_ACCOUNT bukan JSON valid. Salin ulang seluruh file JSON Firebase tanpa mengubah isinya."
      );
    }
  }

  if (
    !serviceAccount ||
    serviceAccount.type !== "service_account" ||
    !serviceAccount.project_id ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT tidak lengkap atau bukan Service Account Firebase.");
  }

  serviceAccount.private_key = String(serviceAccount.private_key).replace(/\\n/g, "\n");
  return serviceAccount;
}

export function getFirebase() {
  const existing = getApps()[0];
  if (existing) {
    return {
      app: existing,
      auth: getAuth(existing),
      db: getDatabase(existing)
    };
  }

  const serviceAccount = parseServiceAccount(
    process.env.FIREBASE_SERVICE_ACCOUNT
  );

  const app = initializeApp({
    credential: cert(serviceAccount),
    databaseURL: DATABASE_URL
  });

  return {
    app,
    auth: getAuth(app),
    db: getDatabase(app)
  };
}
