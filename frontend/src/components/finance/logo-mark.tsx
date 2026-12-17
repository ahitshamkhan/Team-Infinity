/** Official Team Infinity mark, in the portal colours. */
export function LogoMark({
  size = 42,
  title,
}: {
  size?: number;
  title?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className="block shrink-0"
    >
      <circle cx="24" cy="24" r="24" fill="#111814" />
      <path
        d="M23 24C20.2 19.2 16.6 17 13.6 17 9.8 17 7.5 20.2 7.5 24s2.3 7 6.1 7c3 0 6.6-2.2 9.4-7z"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M23 24C26.4 18.4 30.6 16.4 34.6 18.6 36.6 19.8 37.8 21.8 38.2 24 37.8 26.2 36.6 28.2 34.6 29.4 30.6 31.6 26.4 29.6 23 24z"
        fill="none"
        stroke="#16B364"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M40.4 21.2h3.4M41.2 24h3.6M40.4 26.8h3.4"
        stroke="#F08A24"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
