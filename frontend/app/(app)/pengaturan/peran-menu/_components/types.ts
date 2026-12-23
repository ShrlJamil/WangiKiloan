export type PermissionKey = "bisaBuat" | "bisaBaca" | "bisaUbah" | "bisaHapus";

export type MenuPermission = {
  kode: string;
  label: string;
  urutan: number;
  bisaBuat: boolean;
  bisaBaca: boolean;
  bisaUbah: boolean;
  bisaHapus: boolean;
};

export type RoleMenu = {
  kode: string;
  nama: string;
  terkunci: boolean;
  menu: MenuPermission[];
};

export type RoleMenuResponse = {
  data?: RoleMenu[];
  pesan?: string;
};

export type PageStatus = "loading" | "ready" | "denied" | "error";
