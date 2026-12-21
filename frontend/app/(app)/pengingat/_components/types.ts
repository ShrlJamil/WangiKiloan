export type MenuPermissions = {
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type MenuItem = {
  kode: string;
  label: string;
  ikon: string;
  path: string;
  urutan?: number;
  induk?: boolean;
  indukKode?: string | null;
  izin?: MenuPermissions;
};

export type AppConfig = {
  product: string;
  totalFitur: number;
  fiturOpsional?: Record<string, unknown>;
};

export type ReminderItem = {
  idTransaksi: number;
  nomorNota: string;
  idPelanggan: number;
  namaPelanggan: string;
  nomorTelepon: string;
  namaCabang?: string;
  namaLayanan?: string;
  tanggalMasuk?: string;
  estimasiSelesai?: string;
  siapDiambilPada?: string;
  waktuSiapDiambil?: string;
  hariMenunggu: number;
  batasHari: number;
  statusTransaksi: string;
  statusPembayaran: string;
  subtotal?: number;
  nilaiDiskon?: number;
  potonganPoin?: number;
  ongkosAntarJemput?: number;
  totalHarga?: number;
  totalTagihan?: number;
  totalTerbayar?: number;
  sisaTagihan?: number;
  sudahDiingatkanHariIni: boolean;
  jumlahPengingat?: number;
  pengingatTerakhirPada?: string | null;
  cabangId?: number | null;
};

export type ReminderSummary = {
  totalPengingat: number;
  totalTagihan: number;
  totalSisaTagihan: number;
  belumLunas: number;
  sudahLunas: number;
  sudahDiingatkanHariIni: number;
  belumDiingatkanHariIni: number;
  hariMenungguTerlama: number;
  rataRataHariMenunggu: number;
};

export type RemindersResponse = {
  batasHari: number;
  data: ReminderItem[];
  ringkasan?: ReminderSummary;
};

export type WhatsAppMessage = {
  idPesan: number;
  namaPelanggan: string;
  nomorTelepon: string;
  nomorNota: string;
  statusTransaksi?: string;
  statusPembayaran?: string;
  jenis: string;
  nomorTujuan: string;
  isi: string;
  pesan: string;
  status: string;
  namaPegawai: string;
  dibuatOleh?: string;
  dibuatPada: string;
  terkirimPada?: string | null;
  waktuKirim?: string | null;
};

export type WhatsAppHistoryResponse = {
  data: WhatsAppMessage[];
  ringkasan?: {
    totalPesan: number;
    draf: number;
    terkirim: number;
    perJenis: Record<string, number>;
  };
};

export type PrepareResponse = {
  idPesan: number;
  idTransaksi: number;
  namaPelanggan: string;
  nomorTelepon: string;
  nomorNota: string;
  pesan: string;
  isi: string;
  tautanKirim: string;
  tautanPelacakan?: string;
  sisaTagihan?: number;
};
