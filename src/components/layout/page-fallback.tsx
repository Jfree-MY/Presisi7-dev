export function PageFallback() {
  return (
    <div className="page-fallback" aria-busy="true" aria-live="polite">
      <div className="loader" aria-label="Memuat halaman" />
      <span>Memuat halaman...</span>
    </div>
  );
}
