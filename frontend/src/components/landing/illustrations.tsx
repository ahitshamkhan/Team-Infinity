/** Drawn in code: the design rules forbid external imagery. */
export function CarIllustration() {
  return (
    <svg
      role="img"
      aria-labelledby="car-title"
      viewBox="0 0 560 300"
      className="relative mx-auto block w-full max-w-[560px]"
    >
      <title id="car-title">
        Illustration of Team Infinity’s battery-electric three-wheeler, side
        view
      </title>
      <path
        d="M150 150c0-40 40-70 85-70 60 0 90 140 150 140 45 0 85-30 85-70s-40-70-85-70c-60 0-90 140-150 140-45 0-85-30-85-70z"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.16"
        strokeWidth="22"
        strokeLinecap="round"
      />
      <ellipse
        cx="290"
        cy="254"
        rx="220"
        ry="10"
        fill="#0A5C33"
        fillOpacity="0.55"
      />
      <path
        d="M58 214c0-30 30-58 92-74 70-18 160-30 238-18 60 9 104 36 120 64 7 12 2 26-12 28l-414 6c-14 0-24-2-24-6z"
        fill="#FFFFFF"
      />
      <path
        d="M228 132c22-34 70-52 118-46 28 4 50 16 64 32-58-6-118-2-182 14z"
        fill="#0A5C33"
      />
      <path
        d="M240 128c18-24 52-36 88-34"
        fill="none"
        stroke="#3E9C6C"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M66 212l436-8"
        stroke="#16B364"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M120 186h190"
        stroke="#E3F6EC"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <text
        x="330"
        y="192"
        fontFamily="var(--font-manrope), sans-serif"
        fontWeight="800"
        fontSize="24"
        fill="#0C7F45"
      >
        ∞
      </text>
      <circle cx="140" cy="226" r="27" fill="#0B3D24" />
      <circle
        cx="140"
        cy="226"
        r="11"
        fill="none"
        stroke="#E3F6EC"
        strokeWidth="4"
      />
      <circle cx="442" cy="224" r="27" fill="#0B3D24" />
      <circle
        cx="442"
        cy="224"
        r="11"
        fill="none"
        stroke="#E3F6EC"
        strokeWidth="4"
      />
      <path
        d="M20 170h40M8 190h44M26 150h30"
        stroke="#FFFFFF"
        strokeOpacity="0.45"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ChassisIllustration() {
  return (
    <svg
      role="img"
      aria-labelledby="chassis-title"
      viewBox="0 0 420 220"
      className="block w-full"
    >
      <title id="chassis-title">
        Line drawing of a simple tube-frame chassis
      </title>
      <g
        fill="none"
        stroke="#0C7F45"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M40 160 L150 120 L300 118 L380 150 L300 176 L150 178 Z" />
        <path d="M150 120 L150 178 M300 118 L300 176 M150 120 L220 70 L300 118 M220 70 L240 176" />
        <path d="M40 160 L150 178" />
      </g>
      <g fill="#0B3D24">
        <circle cx="70" cy="186" r="20" />
        <circle cx="356" cy="184" r="20" />
      </g>
      <g fill="none" stroke="#E3F6EC" strokeWidth="3">
        <circle cx="70" cy="186" r="8" />
        <circle cx="356" cy="184" r="8" />
      </g>
    </svg>
  );
}
