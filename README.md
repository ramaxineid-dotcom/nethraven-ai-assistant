# Nethraven AI

Project frontend statis + Vercel Serverless Functions (`/api`).

## Struktur
- `index.html`, `style.css`, `app.js`, `auth-ui.js`: frontend
- `api/chat.js`: proxy provider AI, verifikasi Firebase ID token, dan pemotongan token
- `api/user.js`: profil dan riwayat percakapan
- `api/admin.js`: endpoint admin
- `config.js`: konfigurasi Firebase Web (apiKey di sini adalah identifier publik Firebase, bukan service-account secret)

## Persiapan sebelum deploy

1. Buat project Firebase dan aktifkan **Authentication > Sign-in method > Email/Password**.
2. Pastikan Realtime Database berada di region yang sesuai. URL database saat ini disetel di file API ke database `nethraven-ai-default-rtdb.asia-southeast1.firebasedatabase.app`; ubah URL tersebut di ketiga file API jika memakai database lain.
3. Buat Firebase Admin service account dari Firebase Console / Google Cloud. Simpan JSON lengkap sebagai satu baris pada environment variable `FIREBASE_SERVICE_ACCOUNT`.
4. Siapkan kredensial provider AI:
   - `AI_API_KEY`
   - `AI_API_BASE_URL` (base URL OpenAI-compatible, tanpa `/chat/completions`)
   - `AI_MODEL`
5. Siapkan admin:
   - `ADMIN_PASSWORD`: password admin yang kuat
   - `ADMIN_SESSION_SECRET`: string acak panjang, minimal 32 karakter
6. Masukkan semua environment variable di **Vercel > Project > Settings > Environment Variables** untuk Production, Preview, dan Development sesuai kebutuhan. Jangan pernah commit `.env` atau service-account JSON ke GitHub.
7. Push folder project ini ke repository GitHub, lalu import repository tersebut di Vercel. Framework preset dapat menggunakan **Other**; Root Directory harus folder yang berisi `package.json`, `vercel.json`, dan `index.html`.
8. Deploy. Uji login, profil, chat, simpan riwayat, dan dashboard admin setelah deploy.

## Pengembangan lokal
```bash
npm install
npx vercel dev
```

## Catatan keamanan
- Firebase Web API key di `config.js` memang dipakai browser. Keamanan data harus ditegakkan melalui Firebase Realtime Database Rules dan verifikasi ID token di API.
- Jangan memberikan hak akses tulis langsung ke data privat pengguna dari client. Endpoint Admin SDK berjalan di server dan melewati Firebase Rules; karena itu hanya endpoint yang memverifikasi sesi admin yang boleh melakukan operasi administratif.
- Atur Realtime Database Rules agar user hanya dapat membaca/menulis data miliknya sendiri sesuai kebutuhan aplikasi. Jangan gunakan rules publik.
- Endpoint admin menggunakan cookie HttpOnly, Secure, dan SameSite=Strict. Tambahkan rate limiting/WAF di depan endpoint login admin untuk perlindungan brute-force sebelum penggunaan publik.
- Endpoint chat membatasi jumlah pesan dan panjang konten, serta mengembalikan token ketika provider AI gagal.
- Riwayat percakapan saat ini disimpan di Firebase Realtime Database; belum ada fitur streaming jawaban.
