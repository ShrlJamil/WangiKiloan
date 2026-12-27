"use client";

import { useRef } from "react";
import { primeDataCache } from "../lib/data-cache";

// Menanam data awal hasil render server ke cache data klien sebelum
// efek halaman berjalan, supaya fetch pertama tabel tidak lagi
// membayar perjalanan browser ke proxy ke backend.
export default function InitialDataCache({
  entries,
}: {
  entries: [string, unknown][];
}) {
  const primedRef = useRef(false);
  if (!primedRef.current) {
    primedRef.current = true;
    for (const [url, data] of entries) primeDataCache(url, data);
  }
  return null;
}
