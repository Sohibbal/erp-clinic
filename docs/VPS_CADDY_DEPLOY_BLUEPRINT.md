# Blueprint Arsitektur Deploy VPS 60k (`Sunrise` + `Finoch`) — Caddy + Docker + GitHub Actions

Dokumen ini adalah panduan dan **kontrak arsitektur bersama** untuk menjalankan **`sunrise`** (ERP Clinic — ~3 user internal) dan **`finoch`** (~100 user terdaftar) di **1 VPS hemat (`1 Core / 2GB RAM / 40GB SSD / Unlimited Bandwidth`)** tanpa Coolify.

> **Prinsip Utama:** **Zero-Build di VPS.**
> Semua proses build (`npm`/`bun install`, `prisma generate`, `next build`, build Docker image) dilakukan di **GitHub Actions**. VPS hanya menjalankan **Caddy native** (reverse proxy + auto HTTPS) dan **pull + run image Docker jadi** dari **GHCR (`ghcr.io`)**.

Dokumen ini dirancang agar bisa langsung diberikan ke tim/repo **`finoch`** supaya konfigurasi kedua aplikasi tidak bentrok (port, nama container, memori, database, path folder, dan Caddyfile).

---

## 1. Diagram Arsitektur

```mermaid
flowchart LR
    U["User / Browser (HTTPS)"] --> C["Caddy (Native di Host VPS, ~15-40 MB RAM)"]
    C -->|"sunrise.domainkamu.com -> 127.0.0.1:3000"| S["Container: sunrise-app (mem_limit 512m)"]
    C -->|"finoch.domainkamu.com -> 127.0.0.1:3001"| F["Container: finoch-app (mem_limit 640m)"]

    S --> DB["PostgreSQL (Rekomendasi: Neon/Supabase)"]
    F --> DB2["Database finoch (Managed DB atau 1 Postgres Bersama)"]

    GH["GitHub Actions (CI Build)"] -->|"Push image linux/amd64"| GHCR["GHCR (ghcr.io)"]
    GHCR -->|"docker compose pull & up -d"| S
    GHCR -->|"docker compose pull & up -d"| F
```

---

## 2. Alokasi Resource VPS 60k (`1 Core / 2GB RAM / 40GB SSD`)

| Komponen | Estimasi RAM Idle | Batas `mem_limit` | Batas `cpus` | Catatan |
| --- | --- | --- | --- | --- |
| OS Linux + Docker Engine | ~250–350 MB | — | — | Ubuntu 22.04/24.04 LTS |
| **Caddy** (native systemd) | ~15–40 MB | — | — | Auto HTTPS Let's Encrypt |
| **`sunrise-app`** | ~150–250 MB | `512m` | `0.75` | `NODE_OPTIONS=--max-old-space-size=384` |
| **`finoch-app`** | ~150–300 MB | `640m` | `0.75` | Sesuaikan heap runtime stack `finoch` |
| **Database** (Opsi A: Managed DB) | **0 MB** di VPS | — | — | **Paling direkomendasikan** (Neon/Supabase) |
| **Database** (Opsi B: 1 Postgres VPS) | ~200–350 MB | `384m` | `0.50` | **1 instance saja**, 2 DB terpisah (`sunrise`, `finoch`) |
| **Swap File** | — | **4 GB** | — | Wajib (`vm.swappiness=10`) sebagai pengaman lonjakan |

> **Target Storage 40GB:**
> - Gunakan image multi-stage (`output: "standalone"` untuk Next.js).
> - Batasi log Docker (`max-size: "10m"`, `max-file: "3"`).
> - Jalankan `docker image prune -f --filter "until=168h"` setiap deploy selesai.

---

## 3. Kontrak Konfigurasi Bersama (`sunrise` vs `finoch`)

Tabel ini **wajib diikuti** agar kedua proyek hidup berdampingan dengan rapi di satu VPS:

| Parameter | `sunrise` (Sudah Dibuat) | `finoch` (Ikuti Kontrak Ini) |
| --- | --- | --- |
| **Folder di VPS** | `/opt/apps/sunrise` | `/opt/apps/finoch` |
| **Domain** | `sunrise.domainkamu.com` | `finoch.domainkamu.com` |
| **Port Loopback VPS** | `127.0.0.1:3000:3000` | `127.0.0.1:3001:3000` *(atau port internal app)* |
| **Nama Container** | `sunrise-app` | `finoch-app` |
| **File Compose** | `docker-compose.prod.yml` | `docker-compose.prod.yml` |
| **File Env Produksi** | `/opt/apps/sunrise/.env.production` | `/opt/apps/finoch/.env.production` |
| **Image Registry** | `ghcr.io/sohibbal/erp-clinic:latest` | `ghcr.io/<owner>/<repo-finoch>:latest` *(huruf kecil)* |
| **Healthcheck Endpoint** | `GET /api/health` → HTTP `200` | `GET /api/health` → HTTP `200` |
| **`mem_limit`** | `512m` | `640m` *(disesuaikan stack)* |
| **`cpus`** | `0.75` | `0.75` |
| **Logging Rotation** | `json-file` (`10m` × `3`) | `json-file` (`10m` × `3`) |
| **Build di VPS?** | **Tidak pernah** (CI GitHub Actions) | **Tidak pernah** (CI GitHub Actions) |

> **Aturan Port Keamanan:**
> Kedua aplikasi **wajib** bind ke **`127.0.0.1:<PORT>`**, bukan `0.0.0.0:<PORT>`. Dengan begitu port `3000`/`3001` tidak terbuka langsung ke internet — semua trafik masuk wajib melewati Caddy (HTTPS).

---

## 4. File yang Sudah Dieksekusi di Project `sunrise`

| File | Fungsi |
| --- | --- |
| [next.config.ts](../next.config.ts) | Mengaktifkan `output: "standalone"` **hanya saat `NEXT_STANDALONE=1`** (lokal `start-sunrise.bat` / `bun run start` tetap berjalan normal tanpa warning) |
| [src/app/api/health/route.ts](../src/app/api/health/route.ts) | Endpoint liveness `GET /api/health` untuk Docker & Caddy healthcheck |
| [.dockerignore](../.dockerignore) | Mengecualikan `node_modules`, `.next`, `.env*`, dan `src/generated/prisma` Windows agar engine Linux di-generate bersih di Docker |
| [Dockerfile](../Dockerfile) | Multi-stage: `oven/bun:1-slim` (`deps` + `builder` dengan `prisma generate` Linux & `next build` standalone) → `node:22-slim` (`runner` non-root, heap limit `384MB`) |
| [docker-compose.prod.yml](../docker-compose.prod.yml) | Compose produksi khusus `pull & run` image dari GHCR, bind `127.0.0.1:3000`, `mem_limit: 512m`, log rotation |
| [.github/workflows/deploy.yml](../.github/workflows/deploy.yml) | CI build & push image ke GHCR (`linux/amd64`, lowercase repo name), plus job auto-deploy SSH (aktif jika variable `ENABLE_AUTO_DEPLOY=true`) |
| [deploy/Caddyfile.example](../deploy/Caddyfile.example) | Contoh `/etc/caddy/Caddyfile` untuk **`sunrise` (`3000`)** dan **`finoch` (`3001`)** lengkap dengan kompresi & security header |

### Daftar Environment Variable `sunrise` (`.env.production`)
Buat file `/opt/apps/sunrise/.env.production` di VPS (jangan commit ke Git):

```env
# Wajib
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/sunrise?sslmode=require"
SESSION_SECRET="ganti-dengan-string-acak-minimal-32-karakter"

# Opsional — Upload gambar karyawan (UploadThing)
UPLOADTHING_TOKEN=""

# Opsional — Chatbot Hybrid AI (LLM)
GROQ_API_KEY=""
OPENAI_API_KEY=""
OPENAI_BASE_URL=""
OPENAI_MODEL=""
OPENAI_FALLBACK_MODELS=""
```

> **Penting soal Cookie Login `sunrise`:**
> Di [src/lib/session.ts](../src/lib/session.ts), saat `NODE_ENV=production`, cookie session memakai flag `secure: true`. Artinya **login hanya tersimpan jika diakses lewat HTTPS** (melalui Caddy).

> **Catatan Migrasi Prisma:**
> `Dockerfile` sengaja **tidak** menjalankan `prisma db push` otomatis saat container restart. Jalankan perubahan skema secara terkontrol saat ada update schema (mis. dari lokal yang mengarah ke DB produksi, atau satu perintah container one-off).

---

## 5. Setup VPS 60k Pertama Kali (Sekali Saja)

### Langkah 1 — Buat Swap 4GB
```bash
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee -a /etc/sysctl.d/99-swappiness.conf
sudo sysctl --system
free -h
```

### Langkah 2 — Install Docker & Batasi Log Global
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER

sudo mkdir -p /etc/docker
sudo tee /etc/docker/daemon.json > /dev/null <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF
sudo systemctl restart docker
```

*(Log out lalu SSH masuk lagi agar grup `docker` aktif.)*

### Langkah 3 — Install Caddy Native (Ringan + Auto HTTPS)
Untuk Ubuntu/Debian:
```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

Salin isi `deploy/Caddyfile.example` ke `/etc/caddy/Caddyfile`, ganti `sunrise.domainkamu.com` dan `finoch.domainkamu.com` dengan domain asli (pastikan DNS **A record** kedua subdomain sudah mengarah ke IP VPS):
```bash
sudo nano /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

### Langkah 4 — Firewall (UFW)
Hanya buka SSH, HTTP (untuk challenge SSL), dan HTTPS:
```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### Langkah 5 — Siapkan Folder Aplikasi
```bash
sudo mkdir -p /opt/apps/sunrise /opt/apps/finoch
sudo chown -R $USER:$USER /opt/apps
```

Salin `docker-compose.prod.yml` milik `sunrise` ke `/opt/apps/sunrise/docker-compose.prod.yml` dan buat `/opt/apps/sunrise/.env.production`.

### Langkah 6 — (Opsional) Jika Memakai 1 PostgreSQL Bersama di VPS
*Lewati langkah ini jika memakai Neon / Supabase.*

Buat `/opt/apps/postgres/docker-compose.yml`:
```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: shared-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: appadmin
      POSTGRES_PASSWORD: GANTI_PASSWORD_KUAT
      POSTGRES_DB: postgres
    command:
      - "postgres"
      - "-c"
      - "shared_buffers=128MB"
      - "-c"
      - "max_connections=30"
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    mem_limit: 384m
    cpus: "0.50"

volumes:
  pgdata:
```
Lalu buat 2 database terpisah (`sunrise` dan `finoch`) di dalamnya, dan isi `DATABASE_URL` container aplikasi dengan host `host.docker.internal:5432` (sudah disiapkan di `extra_hosts` pada `docker-compose.prod.yml`).

> **Catatan:** Jika `postgres` hanya bind `127.0.0.1:5432`, container Docker tidak bisa mengakses loopback host secara langsung kecuali memakai Docker network bersama (`db_net`) atau bind ke interface bridge Docker. Untuk kemudahan maksimal di VPS 60k, gunakan **Neon/Supabase** (0 MB RAM) atau sambungkan `shared-postgres`, `sunrise-app`, dan `finoch-app` ke 1 Docker network external `shared_db`.

---

## 6. Aktivasi CI/CD GitHub Actions (`sunrise`)

1. Pastikan file `.github/workflows/deploy.yml` sudah ter-push ke `main`.
   - Job **`build-and-push`** akan otomatis build & push image ke `ghcr.io/sohibbal/erp-clinic:latest` dan tag `:<short-sha>`.
2. Jika repo **private**, buat GitHub Personal Access Token (classic) dengan scope `read:packages` agar VPS bisa `docker login ghcr.io`.
3. Di GitHub Repo → **Settings → Secrets and variables → Actions**:
   - **Secrets:**
     - `VPS_HOST` — IP publik VPS
     - `VPS_USER` — user SSH (mis. `ubuntu` atau `deploy`)
     - `VPS_SSH_KEY` — private key SSH
     - `VPS_PORT` — *(opsional, default `22`)*
     - `GHCR_READ_TOKEN` — *(opsional jika repo private)*
   - **Variables:**
     - `ENABLE_AUTO_DEPLOY` = `true` *(selama belum diisi `true`, job deploy SSH dilewati agar push tidak gagal sebelum VPS siap)*

### Deploy Manual Pertama Kali di VPS
```bash
cd /opt/apps/sunrise
# Jika repo private:
# echo "GHCR_TOKEN" | docker login ghcr.io -u sohibbal --password-stdin
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker ps
curl -i http://127.0.0.1:3000/api/health
```

---

## 7. Kontrak & Checklist Integrasi untuk Project `finoch`

> **Cara pakai:** Berikan file `.md` ini ke project/agent `finoch`, lalu minta mereka mengikuti checklist di bawah ini persis agar siap dipasang berdampingan dengan `sunrise` di VPS 60k yang sama.

Checklist yang harus dibuat di repo **`finoch`**:

1. **Endpoint Healthcheck**
   - Buat `GET /api/health` yang mengembalikan HTTP `200` dengan JSON ringan (mis. `{ "status": "ok", "service": "finoch" }`).
2. **Dockerfile Multi-stage**
   - Gunakan multi-stage build untuk memperkecil ukuran image.
   - Jika `finoch` memakai **Next.js**: aktifkan `output: "standalone"` (kondisional via env `NEXT_STANDALONE=1` bila dev lokal memakai `next start`), copy `public`, `.next/standalone`, `.next/static`, dan engine ORM (jika ada, mis. Prisma Linux client).
   - Batasi memori runtime sesuai stack (mis. Node.js: `NODE_OPTIONS=--max-old-space-size=512`).
   - Jalankan sebagai user non-root bila memungkinkan.
3. **`.dockerignore`**
   - Kecualikan `node_modules`, build output lokal, `.env*`, `.git`, `.github`, `docs`, dan file generated spesifik Windows/OS lokal.
4. **`docker-compose.prod.yml`** (tanpa `build:` — hanya `pull` image dari GHCR):
   - Folder target di VPS: `/opt/apps/finoch/docker-compose.prod.yml`
   - `container_name`: **`finoch-app`**
   - `image`: `ghcr.io/<owner-lowercase>/<repo-finoch-lowercase>:latest`
   - `ports`: **`"127.0.0.1:3001:<INTERNAL_PORT>"`** *(WAJIB port host `3001` agar tidak bentrok dengan `sunrise` di `3000`)*
   - `env_file`: `.env.production`
   - `mem_limit`: **`640m`** *(disarankan untuk ~100 user; pantau dengan `docker stats`)*
   - `cpus`: **`"0.75"`**
   - `restart`: `unless-stopped`
   - `extra_hosts`: `["host.docker.internal:host-gateway"]`
   - `healthcheck`: cek `/api/health` di port internal container
   - `logging`: `json-file`, `max-size: "10m"`, `max-file: "3"`
5. **`.github/workflows/deploy.yml`**
   - Build image `linux/amd64` di `ubuntu-latest`, **lowercase** nama image GHCR.
   - Push tag `:latest` dan `:<short-sha>`.
   - Job `deploy` SSH ke `/opt/apps/finoch`, dibungkus `if: ${{ vars.ENABLE_AUTO_DEPLOY == 'true' }}`, jalankan `pull` → `up -d --remove-orphans` → `docker image prune -f --filter "until=168h"`.
6. **Integrasi ke Caddy**
   - Pastikan blok `finoch.domainkamu.com` di `/etc/caddy/Caddyfile` sudah mengarah ke `127.0.0.1:3001`, lalu jalankan `sudo systemctl reload caddy`.
7. **Database**
   - Gunakan managed DB terpisah (mis. Neon/Supabase) **atau** database bernama `finoch` di instance PostgreSQL bersama yang sama (jangan jalankan container Postgres kedua untuk menghemat ~250–350 MB RAM).

---

## 8. Operasional Harian, Monitoring, & Rollback

```bash
# Cek pemakaian RAM & swap
free -h

# Cek RAM/CPU per container (pastikan jauh di bawah batas)
docker stats --no-stream

# Cek log aplikasi
docker logs -f --tail 100 sunrise-app
docker logs -f --tail 100 finoch-app

# Cek pemakaian disk (target aman <75% dari 40GB)
df -h
docker system df

# Bersihkan image lama tidak terpakai
docker image prune -af --filter "until=168h"

# Rollback cepat ke SHA tertentu
cd /opt/apps/sunrise
export SUNRISE_IMAGE="ghcr.io/sohibbal/erp-clinic:<short-sha-lama>"
docker compose -f docker-compose.prod.yml pull sunrise
docker compose -f docker-compose.prod.yml up -d sunrise
```

### Indikator Kapan Harus Upgrade ke Paket 120k (`2 Core / 4GB / 80GB`)
- `free -h` menunjukkan **swap terpakai terus-menerus >500 MB** saat trafik normal.
- Salah satu container sering restart (`docker ps` / `OOMKilled: true`).
- `finoch` bertumbuh jauh di atas 100 user atau kedua aplikasi mulai terasa lambat bersamaan saat jam sibuk.
- Disk 40GB mulai konsisten >80% terpakai.

---

## 9. Troubleshooting Cepat

| Masalah | Penyebab Umum & Solusi |
| --- | --- |
| `ghcr.io` push gagal: `repository name must be lowercase` | Username/repo GitHub mengandung huruf besar (mis. `Sohibbal`). Workflow sudah mengonversi ke lowercase dengan `tr '[:upper:]' '[:lower:]'`. |
| Login berhasil tapi langsung logout lagi | `NODE_ENV=production` mengaktifkan cookie `secure: true`. Pastikan diakses via **`https://`** (lewat Caddy), bukan `http://IP:3000`. |
| Error Prisma `query_engine-windows.dll.node` atau `libssl` | Pastikan `.dockerignore` mengecualikan `src/generated/prisma`, `openssl` terinstall di `builder` & `runner`, dan `prisma generate` dijalankan di stage Linux `builder`. |
| Caddy SSL gagal terbit | Cek DNS **A record** subdomain sudah mengarah ke IP VPS, port `80` & `443` terbuka di UFW/firewall provider, lalu cek `sudo journalctl -u caddy -n 50`. |
| Disk cepat penuh | Jalankan `docker system df` dan `docker image prune -af --filter "until=168h"`. Pastikan rotasi log di `/etc/docker/daemon.json` aktif. |
