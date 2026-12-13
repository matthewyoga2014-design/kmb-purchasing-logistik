# Monitoring Tools & Consumable (pribadi)

Monitoring pemenuhan tools (plan vs ada di site) dan stok consumable (WS & Gudang) per jobsite.

Alamat: https://matthewyoga2014-design.github.io/kmb-purchasing-logistik/monitoring-tools/

## Cara kerja
- **Login**: akun Portal Monitoring (Supabase `kmb-manpower-system`), app id `tools`.
- **Akses**: web pribadi. Kartunya hanya muncul di Beranda untuk Pemilik dan email yang diberi akses lewat *Hak akses pengguna*.
- **Link per jobsite**: Pemilik membuat link tanpa login di menu *Pengaturan*. Link memakai tabel `monitoring_guest_links` dengan `scope` = kode jobsite, jadi PIC hanya bisa melihat/mengisi jobsite-nya.
  - Link Editor: update jumlah tools yang sudah ada, status, ETA, remarks; tambah/ubah consumable; stock opname.
  - Hapus data, ubah plan tools, dan kelola jobsite hanya lewat akun Pemilik/Editor.
- **Penyimpanan**: tabel `tc_sites`, `tc_tools`, `tc_cons`, `tc_log` di Supabase. Tabel tidak bisa diakses langsung dari browser; semua lewat fungsi `tc_*` (lihat `supabase/tools-schema.sql`).
  Data disimpan per baris, jadi beberapa orang bisa mengisi bersamaan tanpa saling menimpa. Setiap perubahan tercatat di `tc_log` (menu Riwayat).
- **Status tools** otomatis `Close` bila qty ada ≥ qty plan. % pemenuhan = Σ min(ada, plan) ÷ Σ plan.
- **Consumable**: status Habis / Di bawah min / Aman dihitung dari stok minimum yang diisi per item.
- Data awal (daftar tools dan stok consumable) dimasukkan langsung ke database, tidak disimpan di repo karena repo publik.
