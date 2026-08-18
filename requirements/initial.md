# 🔍 Object Storage & MySQL Reconciler

Tool **Object Storage Audit & MySQL Reconciliation** berbasis **Bun, TypeScript, dan Elysia** untuk melakukan audit penggunaan Object Storage serta mencocokkan file yang tersimpan di Object Storage dengan referensi file yang terdapat di MySQL Database.

Tool ini dirancang untuk berjalan **secara lokal** dan mendukung berbagai provider Object Storage yang menggunakan **S3-compatible API**, seperti:

* AWS S3
* DigitalOcean Spaces
* Wasabi
* Provider S3-compatible lainnya

Seluruh hasil audit dapat dibuat menjadi laporan **Excel (`.xlsx`)**.

---

## 🎯 Tujuan

Tool ini dibuat untuk membantu melakukan audit terhadap file dan penggunaan storage dengan dua fungsi utama:

### 1. Object Storage Analyzer

Menganalisis isi dan penggunaan Object Storage berdasarkan credential:

* Access Key
* Secret Key

Tool dapat mengambil daftar bucket yang dapat diakses oleh credential tersebut dan menghitung penggunaan storage.

### 2. Object Storage ↔ MySQL Reconciliation

Membandingkan file yang terdapat di Object Storage dengan referensi file yang tersimpan di MySQL.

Tool dapat menemukan:

* File yang masih terdaftar di database dan tersedia di Object Storage.
* File yang terdaftar di database tetapi sudah tidak tersedia di Object Storage.
* File yang masih berada di Object Storage tetapi tidak memiliki referensi di database.

---

# ✨ Features

## ☁️ 1. Object Storage Analyzer

Fitur untuk melakukan audit penggunaan Object Storage.

Dengan Access Key dan Secret Key yang memiliki permission yang sesuai, tool dapat mengambil:

* Daftar bucket
* Jumlah bucket
* Daftar object/file
* Jumlah object/file
* Ukuran setiap object
* Total ukuran setiap bucket
* Total penggunaan storage

### Contoh

```text
Access Key
    +
Secret Key
    ↓
Connect to Object Storage
    ↓
List Buckets
    ↓
List Objects
    ↓
Calculate Object Count
    ↓
Calculate Total Size
    ↓
Generate Excel Report
```

### Contoh hasil

| Bucket         | Object Count | Total Size |
| -------------- | -----------: | ---------: |
| `scola-prod`   |      125,430 |  248.70 GB |
| `scola-assets` |       85,231 |  157.80 GB |
| `scola-backup` |       42,812 |   91.30 GB |

### Perhitungan Storage

Ukuran bucket dihitung dari ukuran seluruh object yang terdapat di dalam bucket.

Contoh:

```text
Bucket: scola-prod

images/user-001.jpg       2 MB
images/user-002.jpg       5 MB
documents/report.pdf     10 MB
videos/video.mp4        100 MB
──────────────────────────────
Total                   117 MB
```

> Catatan: S3-compatible API pada umumnya tidak memberikan total ukuran bucket secara langsung. Tool menghitungnya berdasarkan ukuran object yang ditemukan saat proses listing.

---

# 🔄 2. Object Storage ↔ MySQL Reconciliation

Fitur untuk mencocokkan object/file di Object Storage dengan data file yang tersimpan di MySQL.

### Proses

```text
┌──────────────────────┐
│   Object Storage     │
│                      │
│ AWS S3               │
│ DigitalOcean Spaces  │
│ Wasabi               │
└──────────┬───────────┘
           │
           │ List Objects
           ▼
┌──────────────────────┐
│ Object Storage Files │
└──────────┬───────────┘
           │
           │ Matching
           │
           ▼
┌──────────────────────┐
│      MySQL           │
│                      │
│ Table / Column       │
│ File References      │
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│   Reconciliation     │
│                      │
│ Matched              │
│ Missing              │
│ Orphan               │
└──────────┬───────────┘
           │
           ▼
┌──────────────────────┐
│    Excel Report      │
└──────────────────────┘
```

---

# 📊 Reconciliation Status

## ✅ Matched

File terdapat di Object Storage dan memiliki referensi di database.

```text
Object Storage ✅
Database       ✅
```

Contoh:

```text
Object Storage:
images/student-001.jpg

Database:
students.photo = images/student-001.jpg
```

---

## ❌ Missing

Database memiliki referensi file tetapi file tidak ditemukan di Object Storage.

```text
Object Storage ❌
Database       ✅
```

Contoh:

```text
Database:
students.photo = images/student-002.jpg

Object Storage:
images/student-002.jpg → NOT FOUND
```

Kemungkinan penyebab:

* File terhapus dari Object Storage.
* File berpindah lokasi.
* Database masih menyimpan path lama.
* Migrasi storage tidak lengkap.

---

## ⚠️ Orphan

File terdapat di Object Storage tetapi tidak memiliki referensi di database.

```text
Object Storage ✅
Database       ❌
```

Contoh:

```text
Object Storage:
images/old-student.jpg

Database:
Reference tidak ditemukan.
```

File orphan dapat digunakan sebagai bahan audit untuk mencari file yang kemungkinan sudah tidak digunakan.

Hal ini juga dapat membantu mengidentifikasi file yang berpotensi dihapus untuk mengurangi penggunaan storage dan biaya.

> Tool tidak menghapus file secara otomatis.

---

# 🗄️ Multi-Table Database Audit

Reconciliation dapat dilakukan terhadap beberapa tabel dan kolom MySQL.

Contoh:

```text
users.avatar
students.photo
documents.file_url
assignments.attachment
submissions.file
```

Tool akan mengambil nilai dari kolom tersebut dan mencocokkannya dengan object key/path yang terdapat di Object Storage.

Contoh:

```text
Database

students.photo
    ↓
images/students/001.jpg

Object Storage

images/students/001.jpg
    ↓
MATCHED
```

---

# 📑 Excel Report

Output utama dari tool adalah file Excel (`.xlsx`).

Contoh:

```text
reports/
├── storage-report.xlsx
└── reconciliation-report.xlsx
```

## Storage Report

Berisi informasi penggunaan Object Storage:

| Bucket         | Object Count | Total Size |
| -------------- | -----------: | ---------: |
| `scola-prod`   |      125,430 |  248.70 GB |
| `scola-assets` |       85,231 |  157.80 GB |

---

## Reconciliation Report

File reconciliation memiliki beberapa sheet.

### `Matched`

File yang:

```text
Object Storage ✅
Database       ✅
```

### `Missing`

File yang:

```text
Object Storage ❌
Database       ✅
```

### `Orphan`

File yang:

```text
Object Storage ✅
Database       ❌
```

Contoh struktur:

```text
reconciliation-report.xlsx

├── Matched
├── Missing
└── Orphan
```

---

# ☁️ Supported Object Storage

Tool menggunakan S3-compatible API sehingga dapat digunakan dengan:

| Provider              | Support |
| --------------------- | ------- |
| AWS S3                | ✅       |
| DigitalOcean Spaces   | ✅       |
| Wasabi                | ✅       |
| S3-Compatible Storage | ✅       |

Provider dapat menggunakan endpoint yang berbeda, tetapi interface API tetap menggunakan konsep S3.

---

# 🔐 Authentication

Tool menggunakan credential Object Storage:

```text
Access Key
Secret Key
```

Credential tersebut digunakan untuk melakukan koneksi ke provider.

Jika permission credential memungkinkan, tool dapat melakukan:

```text
List Buckets
List Objects
Read Object Metadata
```

### Read-Only

Tool dirancang untuk kebutuhan **audit**, sehingga sebaiknya credential yang digunakan hanya memiliki permission read/list.

Tool tidak membutuhkan:

```text
Delete Object
Put Object
Update Object
```

Dengan demikian tool tidak melakukan perubahan terhadap file yang ada di Object Storage.

---

# 🛠️ Tech Stack

## Runtime

**Bun**

Digunakan sebagai JavaScript/TypeScript runtime sekaligus package manager.

## Language

**TypeScript**

Digunakan untuk menjaga type safety pada proses Object Storage, Database, dan Excel generation.

## Web Framework

**Elysia**

Digunakan sebagai HTTP API framework yang berjalan di atas Bun.

## Database

**MySQL**

Digunakan sebagai sumber data referensi file.

## Object Storage

**S3-Compatible API**

Mendukung:

* AWS S3
* DigitalOcean Spaces
* Wasabi

## Report

**Excel (`.xlsx`)**

Digunakan sebagai output hasil audit dan reconciliation.

---

# 📋 Requirements

Pastikan sudah terinstall:

* Bun
* MySQL
* Access Key Object Storage
* Secret Key Object Storage

Cek Bun:

```bash
bun --version
```

---

# 📦 Installation

Clone repository:

```bash
git clone <repository-url>
```

Masuk ke directory project:

```bash
cd object-storage-reconciler
```

Install dependencies:

```bash
bun install
```

---

# ⚙️ Environment Configuration

Buat file:

```text
.env
```

Contoh konfigurasi:

```env
# ====================================
# OBJECT STORAGE
# ====================================

S3_ACCESS_KEY=
S3_SECRET_KEY=

# Optional depending on provider
S3_REGION=
S3_ENDPOINT=

# ====================================
# MYSQL
# ====================================

DB_HOST=
DB_PORT=3306
DB_USER=
DB_PASSWORD=
DB_DATABASE=
```

---

# ☁️ Object Storage Configuration

## AWS S3

Contoh:

```env
S3_ACCESS_KEY=your-access-key
S3_SECRET_KEY=your-secret-key
S3_REGION=ap-southeast-1
S3_ENDPOINT=
```

---

## DigitalOcean Spaces

Contoh:

```env
S3_ACCESS_KEY=your-access-key
S3_SECRET_KEY=your-secret-key
S3_REGION=sgp1
S3_ENDPOINT=https://sgp1.digitaloceanspaces.com
```

---

## Wasabi

Contoh:

```env
S3_ACCESS_KEY=your-access-key
S3_SECRET_KEY=your-secret-key
S3_REGION=ap-southeast-1
S3_ENDPOINT=https://s3.ap-southeast-1.wasabisys.com
```

> Endpoint dan region harus disesuaikan dengan lokasi storage yang digunakan.

---

# 🗄️ MySQL Configuration

Contoh:

```env
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password
DB_DATABASE=scola
```

Database hanya digunakan untuk **membaca data** selama proses reconciliation.

---

# ▶️ Development

Jalankan development server:

```bash
bun run dev
```

Contoh:

```text
Server running at http://localhost:3000
```

---

# ▶️ Production

Jalankan aplikasi:

```bash
bun run start
```

---

# 🔌 API

API digunakan untuk menjalankan proses audit dan reconciliation.

## Storage

### Get Buckets

```http
GET /storage/buckets
```

Mengambil daftar bucket yang dapat diakses oleh credential.

---

### Get Storage Summary

```http
GET /storage/summary
```

Mengambil:

* Bucket
* Object count
* Total size

---

### Get Bucket Objects

```http
GET /storage/:bucket/objects
```

Mengambil daftar object dalam bucket.

---

# 🔄 Reconciliation

### Start Reconciliation

```http
POST /reconciliation
```

Menjalankan proses pencocokan Object Storage dengan MySQL.

---

### Get Report

```http
GET /reports/:filename
```

Mengambil file Excel hasil reconciliation.

---

# 📁 Recommended Project Structure

```text
object-storage-reconciler/
│
├── src/
│   │
│   ├── index.ts
│   │
│   ├── routes/
│   │   ├── storage.ts
│   │   └── reconciliation.ts
│   │
│   ├── services/
│   │   ├── storage.service.ts
│   │   ├── mysql.service.ts
│   │   ├── reconciliation.service.ts
│   │   └── excel.service.ts
│   │
│   ├── providers/
│   │   └── s3.provider.ts
│   │
│   ├── config/
│   │   └── env.ts
│   │
│   ├── database/
│   │   └── mysql.ts
│   │
│   └── types/
│       └── index.ts
│
├── reports/
│
├── .env
├── .env.example
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

---

# ⚡ Performance

Object Storage dapat memiliki jumlah object yang sangat besar, sehingga proses listing dan reconciliation harus memperhatikan penggunaan memory dan waktu.

Tool dapat menggunakan beberapa strategi optimasi:

### Pagination

Object Storage biasanya mengembalikan object secara bertahap.

```text
Request 1
   ↓
1000 objects

Request 2
   ↓
1000 objects

Request 3
   ↓
1000 objects
```

Proses dilanjutkan sampai seluruh object selesai dibaca.

### Concurrent Processing

Beberapa proses I/O dapat dijalankan secara concurrent untuk meningkatkan throughput.

### Batch Processing

Data dapat diproses secara batch sehingga tidak perlu menyimpan seluruh dataset di memory.

### Set-Based Matching

File path dari database dan Object Storage dapat diubah menjadi `Set` untuk mempercepat proses pencocokan.

Contoh:

```text
Database Files
      ↓
    Set()

Object Storage Files
      ↓
    Set()

      ↓

Fast Matching
```

---

# 🔒 Security

Jangan pernah menyimpan credential secara langsung di source code.

❌ Jangan:

```typescript
const accessKey = "AKIAxxxxxxxx";
const secretKey = "xxxxxxxx";
```

✅ Gunakan environment variable:

```typescript
const accessKey = process.env.S3_ACCESS_KEY;
const secretKey = process.env.S3_SECRET_KEY;
```

Tambahkan `.env` ke `.gitignore`:

```gitignore
.env
.env.*
reports/
```

Jangan upload file Excel hasil audit ke repository jika laporan tersebut mengandung informasi sensitif.

---

# ⚠️ Important Notes

### Credential Permission

Access Key dan Secret Key hanya dapat mengakses resource yang diizinkan oleh permission credential tersebut.

Credential yang tidak memiliki permission untuk melihat bucket tertentu tidak akan dapat mengambil informasi bucket tersebut.

### Bucket Size

Total size bucket dihitung dengan menjumlahkan ukuran object yang ditemukan.

Untuk bucket dengan jutaan object, proses ini dapat membutuhkan waktu cukup lama.

### Read Only

Tool ini dibuat untuk **audit dan reconciliation**.

Tool tidak:

* Menghapus file
* Mengubah file
* Upload file
* Mengubah data database

---

# 🎯 Use Cases

Tool ini dapat digunakan untuk:

* Audit Object Storage
* Mengecek penggunaan storage
* Mengetahui bucket terbesar
* Mengetahui jumlah file
* Menemukan orphan file
* Menemukan missing file
* Membandingkan Object Storage dengan MySQL
* Audit sebelum cleanup storage
* Mengidentifikasi file yang berpotensi tidak digunakan
* Membantu optimasi biaya Object Storage
* Membuat laporan storage dalam Excel

---

# 🔄 Overall Workflow

```text
                 START
                   │
                   ▼
        ┌─────────────────────┐
        │ Access Key + Secret │
        └──────────┬──────────┘
                   │
                   ▼
        ┌─────────────────────┐
        │ Connect to Storage  │
        └──────────┬──────────┘
                   │
                   ▼
        ┌─────────────────────┐
        │    List Buckets     │
        └──────────┬──────────┘
                   │
                   ▼
        ┌─────────────────────┐
        │   Analyze Storage   │
        │                     │
        │ Object Count        │
        │ Total Size          │
        └──────────┬──────────┘
                   │
                   │
                   ▼
        ┌─────────────────────┐
        │    Connect MySQL    │
        └──────────┬──────────┘
                   │
                   ▼
        ┌─────────────────────┐
        │    File Matching    │
        │                     │
        │ Matched             │
        │ Missing             │
        │ Orphan              │
        └──────────┬──────────┘
                   │
                   ▼
        ┌─────────────────────┐
        │   Generate Excel    │
        └──────────┬──────────┘
                   │
                   ▼
                  END
```

---

# 📌 Future Improvements

Beberapa fitur yang dapat ditambahkan:

* [ ] Progress bar untuk proses scanning
* [ ] Estimasi waktu proses
* [ ] Filter berdasarkan bucket
* [ ] Filter berdasarkan folder/prefix
* [ ] Filter berdasarkan ukuran file
* [ ] Filter berdasarkan extension
* [ ] Export CSV
* [ ] Export JSON
* [ ] Dashboard penggunaan storage
* [ ] History hasil reconciliation
* [ ] Scheduled audit
* [ ] Duplicate file detection
* [ ] File age analysis
* [ ] Cost estimation
* [ ] Storage cleanup recommendation

---

# 📄 License

Tentukan license project sesuai kebutuhan repository.
