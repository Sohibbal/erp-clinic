# Blueprint Arsitektur Chatbot Hybrid (Gaya FinBot Finoch)

Dokumen ini merangkum pola desain, arsitektur backend-frontend, alur data, keamanan, serta struktur modul fitur chatbot **FinBot** di Finoch agar mudah dipelajari dan diadaptasi ke proyek web lain (untuk domain apa pun: SaaS, e-commerce, akademik, CRM, klinik, dll.).

---

## 1. Filosofi & Fitur Kunci Pola FinBot

Alih-alih sekadar membungkus API ChatGPT/LLM mentah-mentah, chatbot bergaya FinBot menggunakan **6 pilar utama**:

1. **Dual-Engine Hybrid (`Cloud LLM` + `Local Rule-Based Fallback`)**
   - Saat online dan LLM aktif: memakai Cloud LLM dengan *multi-model fallback*.
   - Saat offline, API key kosong, kuota LLM habis, atau server provider error/timeout: otomatis beralih ke mesin rule-based lokal deterministik tanpa menampilkan error ke pengguna.
   - Setiap balasan membawa label sumber transparan (`source: "llm"` vs `source: "facts_fallback"` → ditampilkan sebagai badge **`Bot AI`** vs **`Bot Rule Based`**).
2. **Grounded Zero-Hallucination Context (`Snapshot Builder`)**
   - Sebelum memanggil LLM maupun rule-based engine, sistem membangun **Snapshot Fakta Live** dari database pengguna (plus *fallback snapshot* dari state lokal client jika perlu).
   - System prompt membagi fakta menjadi seksi-seksi bernomor yang tegas dan melarang AI mengarang angka/status di luar data snapshot.
3. **Action-in-Chat Tanpa Round-Trip LLM (`Chat Action Intent`)**
   - Pesan berniat perintah langsung (misalnya *"Catat kopi 25rb"*, *"Buat tiket..."*, *"Tambah item..."*) dideteksi secara lokal di client menggunakan parser deterministik **sebelum** menyentuh API LLM.
   - Hasilnya langsung dirender sebagai **Confirmation Card** interaktif di dalam bubble chat (`Simpan` / `Batal`), menghemat token LLM sekaligus tetap bekerja saat offline.
4. **Pusat Tanya Cepat Dinamis (*Dynamic Quick Prompts*)**
   - Daftar pertanyaan pintas di panel samping (desktop) dan horizontal scroll bar (mobile) dibuat dinamis mengikuti kondisi data live pengguna saat itu (bukan daftar statis yang membosankan).
5. **Client-Side Persistence Terisolasi per Akun**
   - Riwayat percakapan disimpan di `localStorage` dengan key ber-scope user (`<app>_chat::<userScope>`) agar akun yang berbeda di satu browser tidak saling melihat riwayat chat, plus mekanisme event reset saat logout atau tombol **Reset Chat**.
6. **UX Responsif, Aman, & Terkontrol**
   - Efek mengetik (*typewriter*) dengan parser Markdown inline yang membersihkan anomali format (`****` atau kelebihan emoji), tombol **Salin**, dukungan input suara opsional, serta kendali biaya/keamanan server (auth session check, per-user rate limit, sanitasi riwayat percakapan, dan pencatatan penggunaan token).

---

## 2. Alur Kerja End-to-End

```text
[Input User: Ketik / Suara / Klik Tanya Cepat]
        │
        ▼
(1) Cek Intent Aksi Lokal (`parseChatActionIntent`)
    ├─ Cocok & bukan kalimat tanya/simulasi?
    │    └─ Render Bubble + Confirmation Card (`actionStatus: "pending"`)
    │       └─ User klik [Simpan] -> Simpan ke DB/Storage -> status "saved"
    │
    └─ Bukan perintah aksi (pertanyaan / konsultasi / analisis)
            │
            ▼
(2) Cek Koneksi Browser (`navigator.onLine`)
    ├─ Offline ──► Bangun Snapshot Lokal ──► `generateLocalReply()` ──► Tampilkan (Rule Based)
    │
    └─ Online ───► Kirim `POST /api/copilot` (message, history N-turn terakhir, clientFacts)
                        │
                        ▼
               [Backend Route Handler]
                a. Cek sesi aktif (`requireActiveSession`: token valid, bukan SUSPENDED, tokenVersion cocok, cek maintenance)
                b. Cek per-user rate limit (mis. 30 req / menit)
                c. Validasi panjang `message` & sanitasi `history` (slice N-turn terakhir, clamp panjang teks)
                d. Bangun Snapshot Fakta Live dari DB (fallback ke `clientFacts` bila DB kosong)
                e. Cek flag `enable_llm` + susun `System Prompt` terstruktur (+ instruksi admin opsional)
                f. Panggil `requestLlmCompletion()` (multi-model fallback + timeout + log token non-blocking)
                        │
                        ├─ LLM Sukses ──► Return `{ reply, source: "llm", model, provider }`
                        └─ LLM Gagal/Nonaktif ──► `generateLocalReply(message, facts)`
                                                   Return `{ reply, source: "facts_fallback" }`
```

---

## 3. Pemetaan Struktur Modul (Blueprint untuk Web Baru)

Jika ingin mereplikasi arsitektur ini di proyek Next.js / React lain, cukup susun modul berikut (nama generik dapat disesuaikan dengan domain Anda):

| Modul di Finoch | Peran Generik | Tugas Utama |
| :--- | :--- | :--- |
| `src/app/(app)/copilot/page.tsx` | **Chat UI Page / Widget** | State pesan, quick prompt sidebar/bar, bubble user & bot, action confirmation card, typewriter + markdown, copy, reset chat, input teks/suara. |
| `src/components/copilot/formatted-message.tsx` | **Sanitizer & Markdown Renderer** | Membersihkan markdown rusak (`****`), membatasi jumlah emoji (maks. 2 per pesan), dan merender `**bold**`, `*italic*`, `` `code` ``, serta bullet list aman selama animasi mengetik. |
| `src/app/api/copilot/route.ts` | **API Chat Controller** | Auth guard, rate limiter, validasi JSON & history, orkestrasi snapshot + LLM + fallback lokal. |
| `src/app/api/copilot/prompt-builder.ts` | **System Prompt Builder** | Mengubah snapshot fakta menjadi seksi-seksi tegas, menentukan persona chatbot, dan menanam aturan anti-halusinasi. |
| `src/lib/copilot/context-builder.ts` | **Fact Snapshot Aggregator** | Query fakta user dari database + menyusun teks terstruktur untuk prompt LLM (`formatContextForLLM`). |
| `src/lib/copilot/local-copilot.ts` | **Rule-Based Fallback Engine** | Mesin penjawab offline deterministik berbasis kata kunci/regex/perhitungan fakta dari snapshot. |
| `src/lib/copilot/chat-actions.ts` | **Intent & Quick Prompt Engine** | Parser perintah cepat (`parseChatActionIntent`) + generator saran pertanyaan dinamis (`buildDynamicQuickPrompts`). |
| `src/lib/llm/llm-client.ts` & `llm-completion.ts` | **Provider-Agnostic LLM Client** | Auto-deteksi base URL/provider OpenAI-compatible (OpenAI, Groq, Gemini, OpenRouter), fallback antar model, `AbortSignal.timeout`, dan pencatatan telemetri token. |
| `src/lib/storage/finbot-chat-storage.ts` | **Scoped Chat Storage** | Menyimpan/memuat/menghapus riwayat chat di `localStorage` per `userScope` + broadcast reset event. |

---

## 4. Kontrak Data & Pola Implementasi Tiap Lapisan

### A. Kontrak Pesan Chat (`ChatMessage`)
Gunakan tipe pesan yang mampu menyimpan teks biasa maupun kartu aksi interaktif:

```ts
export interface PendingActionDraft {
  id: string;
  // Sesuaikan field payload aksi domain Anda (mis. title, amount, category, date, dll.)
  label: string;
  payload: Record<string, unknown>;
}

export interface BotChatMessage {
  id: string;
  sender: "user" | "copilot";
  text: string;
  timestamp: string;
  source?: "llm" | "facts_fallback";
  pendingActions?: PendingActionDraft[];
  actionStatus?: "pending" | "saved" | "cancelled";
}
```

### B. Pola System Prompt Anti-Halusinasi (`prompt-builder.ts`)
Struktur prompt yang terbukti paling efektif mencegah LLM mengarang angka/status:
1. **Identitas & Persona:** Nama bot, panggilan akrab user, gaya bahasa (santai/profesional), batas panjang respons (2–4 kalimat / bullet singkat).
2. **Blok Fakta Live Terstruktur (`DATA FAKTA LIVE`):**
   - Bagi menjadi seksi bernomor yang terpisah jelas (misal: `0. STATUS HARI INI`, `1. RINGKASAN PERIODE BERJALAN`, `2. TOTAL AKUMULASI`, `3. REKAP HISTORIS`, `4. BREAKDOWN KATEGORI`, `5. ITEM TERBARU`).
3. **Aturan Pemisahan Konteks:**
   - Tegaskan perbedaan antara metrik periode berjalan vs akumulasi total agar LLM tidak mencampuradukkan keduanya.
   - Tegaskan acuan evaluasi (misal: evaluasi hari ini mengacu pada *target harian*, bukan total saldo keseluruhan).
   - Larang keras memunculkan simbol markdown rusak (`****`) dan batasi emoji.

### C. Sanitasi Riwayat Chat di Backend (`sanitizeHistory`)
Sebelum mengirim riwayat percakapan ke LLM, jangan pernah percaya mentah-mentah payload array `history` dari client:
- Ambil maksimal **`N` turn terakhir** (misal `6` pesan terakhir yang bukan pesan greeting awal dan bukan action card).
- Paksa normalisasi `role` hanya boleh `"user"` atau `"assistant"`.
- Pangkas panjang masing-masing pesan (misal `.slice(0, 1000)`) agar tidak memicu *token overflow* atau *prompt injection* lewat history palsu.

### D. Client LLM Fleksibel Multi-Model (`llm-client.ts` + `llm-completion.ts`)
- Gunakan format standar **OpenAI-compatible `/chat/completions`** sehingga cukup ganti env `OPENAI_API_KEY`, `OPENAI_BASE_URL`, dan `OPENAI_MODEL` untuk berpindah antar **OpenAI**, **Groq**, **Gemini OpenAI-compat**, **OpenRouter**, atau server lokal (**Ollama / vLLM**).
- Simpan daftar `fallbackModels`: jika model utama gagal (404 / model deprecated / rate-limit sementara), coba kandidat model berikutnya dengan timeout terukur (misal `15000ms`), lalu **kembalikan `null`** jika semua gagal sehingga route handler langsung jatuh mulus ke `generateLocalReply`.
- Catat pemakaian token (`promptTokens`, `completionTokens`, `totalTokens`, `latencyMs`, `success`) secara **non-blocking** (`try/catch` tanpa menggagalkan chat jika logging bermasalah).

### E. Keamanan Endpoint Chat
Pastikan endpoint `POST /api/...` selalu menerapkan:
1. **Active Session Guard:** Verifikasi JWT + status akun di DB (`ACTIVE`, bukan `SUSPENDED`) + kecocokan `tokenVersion` + flag `maintenance_mode`.
2. **Per-User Rate Limiting:** Batasi misal `30 request / 60 detik` per `userId` dengan key tracking berbatas (`MAX_TRACKED_KEYS`).
3. **Input Validation:** Tolak JSON tidak valid (`400`), pesan kosong, atau panjang melebihi batas (misal `> 2000` karakter).
4. **Error Masking:** Jangan pernah membocorkan pesan error internal provider LLM/API key ke respons JSON client; cukup log di server dan fallback ke respons rule-based.

### F. UI/UX Layout Panel Chat
- **Desktop:** Layout 2 kolom — kiri (`w-72` / `w-80`) berisi **Kartu Ringkasan Status User** (2–3 metrik ringkas) + **Pusat Tanya Cepat** dinamis; kanan berisi panel chat utama (header status online/offline + tombol **Reset Chat**, daftar pesan scrollable, dan form input bawah).
- **Mobile:** Ringkasan + quick prompts diringkas menjadi bar horizontal scrollable tepat di atas input pesan agar area percakapan tetap lega.
- **Animasi & Aksesibilitas:**
  - Pesan bot baru dianimasikan dengan `TypewriterText` dan otomatis ditandai selesai (`completedMsgIds`) agar saat halaman dibuka ulang dari `localStorage`, riwayat lama langsung tampil tanpa mengetik ulang.
  - Tombol **Salin** di setiap bubble bot + loading indicator yang kontekstual (mis. *"Bot lagi ngecek data lo..."*).

---

## 5. Checklist Adaptasi ke Web Lain (4 Langkah Cepat)

Saat memindahkan pola ini ke proyek web lain, Anda hanya perlu menyesuaikan **4 bagian spesifik domain** berikut:
1. **`Snapshot` & `context-builder`:** Ganti entitas transaksi/saldo dengan data domain web baru (misal: daftar order, jadwal booking, progres belajar, stok toko, atau tiket support).
2. **`prompt-builder`:** Sesuaikan persona bahasa (Gen-Z santai, CS ramah, mentor akademik, dll.) dan aturan pembagian seksi fakta domain tersebut.
3. **`local-copilot`:** Tulis 6–10 pola kata kunci/intent pertanyaan paling umum di domain Anda agar chatbot tetap cerdas saat offline/tanpa API key.
4. **`chat-actions` (`parseChatActionIntent` & `buildDynamicQuickPrompts`):** Tentukan perintah cepat apa yang bisa dieksekusi langsung dari chat + saran pertanyaan dinamis yang relevan dengan status user.

---

## 6. Prompt Siap Pakai untuk AI Assistant di Proyek Web Lain

Salin dan berikan teks di bawah ini bersama file `.md` ini ke AI di proyek web Anda yang lain:

> *"Pelajari `CHATBOT_ARCHITECTURE_BLUEPRINT.md` ini. Bangun fitur chatbot untuk proyek ini dengan meniru persis pola arsitektur tersebut: Hybrid Dual-Engine (`LLM API` + `Local Rule-Based Fallback`), Grounded Snapshot Context anti-halusinasi, Action Confirmation Card di dalam chat untuk perintah cepat, Dynamic Quick Prompts sesuai data user saat ini, riwayat chat terisolasi per user di localStorage, serta perlindungan keamanan (active session check, rate limiting, sanitasi history, dan multi-model fallback). Sesuaikan seluruh snapshot data, persona prompt, intent aksi, dan UI dengan stack serta desain web ini."*
