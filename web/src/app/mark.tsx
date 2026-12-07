/** App mark: the amber score-bug slab with an "E" on the night sky. Rendered to PNG by next/og. */
export function Mark({ size }: { size: number }) {
  const pad = Math.round(size * 0.16);
  return (
    <div style={{ width: size, height: size, background: "#0b1626", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div
        style={{
          width: size - pad * 2,
          height: size - pad * 2,
          background: "#ffb81c",
          clipPath: "polygon(0 0, 100% 0, 78% 100%, 0 100%)",
          display: "flex",
          alignItems: "center",
          paddingLeft: Math.round(size * 0.1),
          color: "#0b1626",
          fontSize: Math.round(size * 0.52),
          fontWeight: 900,
          letterSpacing: -2,
        }}
      >
        E
      </div>
    </div>
  );
}
