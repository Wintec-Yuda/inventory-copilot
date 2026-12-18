# Gudangku Copilot — Rancangan (draft 18 Des 2026, belum dikunci)

Project portfolio #2 dari 3 app live. Asisten AI untuk operasional gudang Gudangku: bisa ditanya soal data stok lewat chat, menyusun Purchase Order, dan membaca invoice supplier, dengan **persetujuan manusia sebelum ada aksi yang mengubah data**. Recruiter harus bisa mencoba alur lengkapnya dalam 2–3 menit.

## Keputusan

| Hal | Keputusan |
|---|---|
| Framework | Next.js 15 (App Router) + TypeScript, repo dan project Vercel terpisah: `gudangku-copilot` |
| Deploy | Vercel region `sin1`. Tanpa worker. Satu giliran chat = satu request yang di-stream (maks. 60 detik). |
| Agent | LangGraph JS (`@langchain/langgraph` 1.x) + LangChain chat model per provider |
| Model | **Utama: Google Gemini** (`@langchain/google-genai`), `gemini-2.5-flash` (env `LLM_PRIMARY_MODEL`). **Cadangan otomatis** lewat `withFallbacks`: `gemini-3.5-flash-lite` (kuota gratis Gemini dihitung per model), lalu OpenRouter (model `:free` yang mendukung tool), lalu Groq bila bisa diakses dari Vercel. Provider dan model diatur lewat env, jadi bisa diganti tanpa coding. |
| State agent | `PostgresSaver` (`@langchain/langgraph-checkpoint-postgres`) di schema `copilot`, sehingga agent bisa berhenti menunggu approval lalu lanjut di request lain |
| Database | Project Supabase yang sama (`gudangku-sg`), **schema terpisah `copilot`**. Tabel Gudangku (`public`) tidak disentuh langsung. |
| Akses data Gudangku | Lewat **API internal Gudangku** (`/api/agent/*`, Bearer `COPILOT_API_TOKEN`). Aturan bisnis Gudangku (stok tidak minus, approval >50 unit, audit log) tetap berlaku untuk agent. |
| Koneksi DB | Transaction pooler (6543), postgres-js dengan `max_pipeline: 1` (pelajaran dari Gudangku) |
| UI | Tailwind + shadcn/ui, gaya visual sama dengan Gudangku. Layout: chat di tengah, panel graph live di kanan. |
| Bahasa | EN/ID seperti Gudangku; agent menjawab sesuai bahasa UI |
| Auth | Demo: pilih satu dari 3 user Gudangku (Staff / Manager / Admin), cookie. Tanpa password. |
| Reset demo | Cron Gudangku yang sudah ada ikut mengosongkan dan mengisi ulang schema `copilot`, supaya data kedua app selalu cocok |

## Fitur versi pertama

1. **Chat tanya-jawab data stok.** Contoh: "Produk apa yang di bawah stok minimum di gudang Kediri?", "Berapa nilai stok per gudang?", "Barang apa yang paling banyak keluar 30 hari terakhir?". Agent memanggil tool baca yang sudah ditentukan (bukan SQL bebas), lalu menjawab dengan teks dan tabel kecil, plus link ke halaman Gudangku terkait.
2. **Draft Purchase Order lewat chat.** Contoh: "Buatkan PO untuk semua produk yang stoknya kurang". Agent menghitung jumlah pesan (sampai 2× stok minimum), mengelompokkan per supplier (supplier terakhir dari riwayat barang masuk), memakai harga terakhir, lalu **berhenti dan menampilkan kartu PO**: Setujui / Ubah jumlah / Tolak. PO yang disetujui tersimpan berstatus `sent`.
3. **Invoice supplier.** User menempel teks invoice (atau memilih contoh invoice yang sudah disediakan). Agent:
   - mengekstrak isinya ke data terstruktur (divalidasi zod);
   - mencocokkan ke PO: produk, jumlah, dan harga;
   - menandai selisih (harga naik, jumlah kurang, item tidak dikenal);
   - **berhenti dan menampilkan kartu penerimaan barang**; setelah disetujui, membuat transaksi **barang masuk** di Gudangku lewat API dan menandai PO `received` / `partially_received`.
4. **Panel graph live.** Menampilkan node yang sedang berjalan, tool yang dipanggil beserta argumennya, waktu per langkah, dan jumlah token. Riwayat langkah tetap bisa dibuka per pesan.

Di luar versi pertama: laporan harian otomatis, RAG untuk SOP, multi-agent supervisor, halaman observability, upload PDF/foto invoice.

## Alur graph (LangGraph)

```
            ┌──────────────┐
  user ───▶ │    agent     │  LLM + daftar tool, memutuskan langkah berikutnya
            └──────┬───────┘
     tool baca     │     tool aksi              invoice ditempel
   ┌───────────────┼──────────────────┐───────────────────────┐
   ▼               ▼                  ▼                       ▼
 read_tools    draft_po ──▶ approve_po ⏸        extract_invoice ──▶ match_invoice ──▶ approve_receipt ⏸ ──▶ post_receipt
   │               (interrupt: tunggu user)                        (interrupt: tunggu user)      (API Gudangku)
   └──────▶ kembali ke agent ◀───────────────────────────────────────────────────────────────────────┘
```

- ⏸ = `interrupt()`. State disimpan ke checkpointer; request selesai. Klik tombol di kartu mengirim `Command({ resume })` ke thread yang sama.
- Ekstraksi dan pencocokan invoice adalah node deterministik + structured output, bukan percakapan bebas. Selisih dihitung dengan kode, bukan oleh LLM.
- Batas putaran agent per giliran (mis. 8 langkah) supaya tidak berputar terus.

## Tool

**Baca** (langsung dijalankan):

| Tool | Isi |
|---|---|
| `search_products` | cari produk per nama/SKU/kategori |
| `get_stock` | stok per produk/gudang, filter di bawah minimum |
| `get_stock_value` | nilai stok per gudang/kategori |
| `get_movements_summary` | barang masuk/keluar per periode, produk teratas |
| `get_supplier_history` | supplier dan harga terakhir per produk |
| `list_purchase_orders` | PO di schema `copilot` |

**Aksi** (selalu lewat kartu persetujuan):

| Tool | Efek setelah disetujui |
|---|---|
| `draft_purchase_orders` | simpan PO (schema `copilot`) |
| `receive_invoice` | buat transaksi barang masuk di Gudangku via API |

## API internal di Gudangku (pekerjaan tambahan di repo inventory)

- `GET /api/agent/products`, `/stock`, `/stock-value`, `/movements-summary`, `/supplier-history`
- `POST /api/agent/transactions`: membuat barang masuk memakai `createTransaction` yang sudah ada, atas nama user demo yang sedang login di Copilot
- Auth: header `Authorization: Bearer <COPILOT_API_TOKEN>` (dibandingkan dengan `timingSafeEqual`), plus header `X-Acting-User` berisi id user demo
- Kolom baru `transactions.created_via` (`app` / `copilot`) supaya di Gudangku tampil badge "via Copilot"
- Respons API dibatasi (mis. maks. 50 baris) supaya konteks LLM tetap kecil

## Skema `copilot`

| Tabel | Isi |
|---|---|
| `threads` | id, user_id, judul, dibuat |
| `messages` | untuk daftar riwayat chat (isi lengkap tetap ada di checkpoint) |
| `purchase_orders`, `purchase_order_items` | nomor `PO-2026-00001`, supplier, gudang, status `draft/sent/partially_received/received/cancelled`, item, jumlah, harga |
| `invoices`, `invoice_items` | teks asli, hasil ekstraksi, hasil pencocokan, status, id transaksi Gudangku |
| `runs` | per giliran: model, token masuk/keluar, latency, langkah (untuk panel graph) |
| `usage` | hitungan pesan per sesi/IP-hash per jam dan total harian |
| tabel checkpoint | dibuat oleh `PostgresSaver.setup()` |

Data contoh: beberapa PO berstatus `sent` dan 3 contoh invoice (satu cocok sempurna, satu harga naik, satu jumlah kurang + item tak dikenal).

## Batas pemakaian dan keamanan

- API key (`GOOGLE_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`) hanya di server (Vercel env dan `.env.local` yang di-gitignore). Tidak ada "bawa API key sendiri".
- Kalau provider utama kena limit (429) atau error, request pindah ke cadangan. Model yang menjawab dicatat di tabel `runs` dan ditampilkan di panel graph.
- Batas: mis. 20 pesan per sesi per jam dan kuota harian global (env). Kalau habis: pesan jelas + tombol "lihat contoh percakapan" (transkrip yang tersimpan), bukan error.
- Teks invoice dan isi data diperlakukan sebagai data, bukan instruksi. Instruksi di dalam invoice tidak bisa memicu aksi karena setiap aksi butuh klik persetujuan dan nilainya dihitung ulang oleh kode.
- Agent hanya bisa memanggil tool yang terdaftar; tidak ada SQL dari LLM.
- Error provider (429, timeout) ditangani: retry singkat, pindah ke cadangan, lalu pesan yang ramah kalau semua gagal.

## Pengujian

- Unit test: perhitungan jumlah PO, pencocokan invoice vs PO, validasi input tool.
- Test graph dengan model palsu (jawaban LLM ditentukan): routing, `interrupt` lalu resume, batas langkah.
- Integration test API Gudangku terhadap Postgres lokal.
- Uji manual end-to-end di Vercel sebelum dianggap selesai.

## Risiko yang harus dicek paling awal

1. **Limit gratis Gemini** berlaku per project Google dan bisa berubah. Cek angkanya di AI Studio; batas pemakaian per pengunjung disetel di bawah limit itu.
2. **Tool calling model cadangan.** Model gratis OpenRouter sering berganti. Uji 10–20 pertanyaan contoh ke tiap provider sebelum membangun UI penuh.
3. **Akses ke Groq.** `console.groq.com` menolak akses dari jaringan lokal. Groq hanya dipakai kalau terbukti bisa dipanggil dari Vercel `sin1`.
4. **Data tier gratis** Gemini boleh dipakai Google untuk melatih model. Aman karena semua data demo adalah data dummy.

## Hasil spike (18 Des 2026, dari lokal)

| Model | Tool calling | Ekstraksi invoice | Waktu |
|---|---|---|---|
| `gemini-2.5-flash` | ✅ benar, jawab dalam bahasa Indonesia | ✅ akurat | graph 2,4–4 dtk, ekstraksi ±1,1 dtk |
| `gemini-3.5-flash-lite` | ✅ | ✅ akurat | graph ±5,5 dtk, ekstraksi ±1 dtk |
| `gemini-flash-latest` | ✅ | – | graph ±88 dtk, terlalu lambat |
| `gemini-3.5-flash`, `gemini-3.8-flash` | tidak menjawab dalam 60 dtk | – | tidak dipakai |

Catatan teknis:
- Key Gemini format baru diawali `AQ.` dan dikirim lewat header `x-goog-api-key`.
- Skema structured output **tidak boleh memakai `.nullable()`** (Gemini menolak `type` berbentuk list). Pakai `.optional()`.
- Isi jawaban Gemini bisa berupa array bagian (bukan string), jadi UI harus menggabungkan bagian teksnya.
- Belum dites: panggilan dari Vercel `sin1`, dan limit harian per model (cek di AI Studio).

## Urutan pengerjaan

1. Spike: panggil Gemini (dan OpenRouter sebagai cadangan) dari Vercel `sin1` dengan satu tool sederhana dan uji fallback.
2. API internal di Gudangku + kolom `created_via`.
3. Repo Copilot: schema `copilot`, demo login, chat streaming dengan tool baca.
4. Draft PO + interrupt/resume.
5. Invoice: ekstraksi, pencocokan, penerimaan barang.
6. Panel graph live, EN/ID, batas pemakaian, reset demo.
7. Test, deploy, tambahkan ke portfolio dan CV.
