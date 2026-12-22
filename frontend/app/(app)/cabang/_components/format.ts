import type { Branch } from "./types";

export const PROVINSI_LABEL = "Jawa Barat";

export function formatNumber(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("id-ID") : "0";
}

// Alamat kartu disusun dari field terstruktur yang dikirim API.
export function alamatLengkap(branch: Branch): string {
  const bagian: string[] = [];
  if (branch.alamat) bagian.push(branch.alamat);
  if (branch.kampung) bagian.push(`Kampung ${branch.kampung}`);
  if (branch.rt || branch.rw) bagian.push(`RT ${branch.rt}/RW ${branch.rw}`);
  if (branch.wilayah) bagian.push(branch.wilayah);
  if (branch.desaKode) bagian.push(PROVINSI_LABEL);
  if (branch.kodePos) bagian.push(branch.kodePos);
  if (branch.patokan) bagian.push(`Patokan: ${branch.patokan}`);
  return bagian.join(", ");
}
