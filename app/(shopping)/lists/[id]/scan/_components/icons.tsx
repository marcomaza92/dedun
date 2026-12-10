// Line icons from the D-08 screens. Decorative: the control carries the label.
const Icon = ({ size = 24, children }: { size?: number; children: React.ReactNode }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

type Props = { size?: number };

export const StoreFront = (p: Props) => (
  <Icon {...p}>
    <path d="m3 9 2-5h14l2 5M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M5 12v8h14v-8M10 20v-4h4v4" />
  </Icon>
);
export const ChevronDown = (p: Props) => (
  <Icon {...p}>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);
export const Check = (p: Props) => (
  <Icon {...p}>
    <path d="M20 6 9 17l-5-5" />
  </Icon>
);
export const Circle = (p: Props) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="10" />
  </Icon>
);
export const Pencil = (p: Props) => (
  <Icon {...p}>
    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
  </Icon>
);
export const ListChecks = (p: Props) => (
  <Icon {...p}>
    <path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8" />
  </Icon>
);
export const Info = (p: Props) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4M12 8h.01" />
  </Icon>
);
export const Scale = (p: Props) => (
  <Icon {...p}>
    <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1ZM7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
  </Icon>
);
export const SearchX = (p: Props) => (
  <Icon {...p}>
    <circle cx="11" cy="11" r="8" />
    <path d="m13.5 8.5-5 5M8.5 8.5l5 5M21 21l-4.3-4.3" />
  </Icon>
);
export const CameraOff = (p: Props) => (
  <Icon {...p}>
    <path d="m2 2 20 20M7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16M9.5 4h5L17 7h3a2 2 0 0 1 2 2v7.5M14.1 15.1a3 3 0 1 1-4.2-4.2" />
  </Icon>
);
export const VideoOff = (p: Props) => (
  <Icon {...p}>
    <path d="M10.7 6H14a2 2 0 0 1 2 2v2.5l1 1L22 8v10M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2M2 2l20 20" />
  </Icon>
);
