/** A resistor zigzag closed into a frame: circuit and page in one mark. */
export function BrandMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
      <path d="M0.8 10H4.2L6 5.2L9.2 14.8L11.6 5.2L14 14.8L15.8 10H19.2" strokeLinejoin="bevel" />
      <path d="M4.2 1.4H1.4V4.2M15.8 1.4H18.6V4.2M4.2 18.6H1.4V15.8M15.8 18.6H18.6V15.8" />
    </svg>
  );
}
