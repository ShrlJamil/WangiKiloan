export const roleLabels: Record<string, string> = {
  PEMILIK: "Pemilik",
  ADMIN_CABANG: "Admin Cabang",
  KASIR: "Kasir",
};

export const loginRoles = ["PEMILIK", "ADMIN_CABANG", "KASIR"] as const;

export function roleLabel(code: string): string {
  return roleLabels[code] ?? code;
}

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}
