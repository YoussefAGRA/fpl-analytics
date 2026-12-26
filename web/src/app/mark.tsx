/** A fast E and a ball. Keep the silhouette inside the maskable icon's 80% safe circle. */
export function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <rect width="100" height="100" fill="#050708" />
      <path fill="#f8fbfc" d="M35 36 66 30 63 40 29 45Z M30 48 67 45 60 54 39 55 35 60 72 59 65 68 17 70Z" />
      <circle cx="75" cy="36" r="9" fill="#27e0be" />
      <path fill="#050708" d="M75 32 79 35 77.5 39.5H72.5L71 35Z" />
      {size > 32 && (
        <path fill="#050708" d="M71.5 28.8Q75 27.2 78.5 28.8L75 30.6Z M67 36.8Q67 33 69.5 30.4L69.7 34.5Z M83 36.8Q83 33 80.5 30.4L80.3 34.5Z M68.2 40Q70 43 73.6 43.9L72 40.6Z M81.8 40Q80 43 76.4 43.9L78 40.6Z" />
      )}
    </svg>
  );
}
