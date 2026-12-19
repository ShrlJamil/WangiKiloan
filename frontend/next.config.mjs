/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  experimental: {
    // Halaman dinamis terautentikasi disimpan di router cache klien
    // 30 detik supaya pindah menu bolak-balik tidak menunggu server
    // lagi. Data halaman tetap diambil segar lewat proxy saat halaman
    // diisi nanti, kerangka menu tetap dari API saat login.
    staleTimes: {
      dynamic: 30,
    },
  },
};

export default nextConfig;
