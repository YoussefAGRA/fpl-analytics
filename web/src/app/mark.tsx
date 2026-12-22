/** App mark: a white "E" on the black stage, lit from above. Rendered to PNG by next/og. */
export function Mark({ size }: { size: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        background: "radial-gradient(circle at 50% 0%, #55555f 0%, #000000 70%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#ffffff",
        fontSize: Math.round(size * 0.72),
        fontWeight: 900,
        letterSpacing: -2,
      }}
    >
      E
    </div>
  );
}
