// Line icons from the D-06 screens. Decorative: the text beside them says it all.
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

export const Chart = (p: Props) => (
  <Icon {...p}>
    <path d="M3 3v16a2 2 0 0 0 2 2h16M8 17v-3M13 17V5M18 17V9" />
  </Icon>
);
export const Receipt = (p: Props) => (
  <Icon {...p}>
    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1ZM16 8h-6a2 2 0 0 0 0 4h4a2 2 0 0 1 0 4H8M12 17.5v-11" />
  </Icon>
);
export const PiggyBank = (p: Props) => (
  <Icon {...p}>
    <path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5ZM2 9v1c0 1.1.9 2 2 2h1M16 11h.01" />
  </Icon>
);
export const ThumbsUp = (p: Props) => (
  <Icon {...p}>
    <path d="M7 10v12M15 5.9 14 10h5.8a2 2 0 0 1 2 2.6l-2.4 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z" />
  </Icon>
);
export const ArrowUp = (p: Props) => (
  <Icon {...p}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </Icon>
);
export const ArrowDown = (p: Props) => (
  <Icon {...p}>
    <path d="M12 5v14M19 12l-7 7-7-7" />
  </Icon>
);
export const Split = (p: Props) => (
  <Icon {...p}>
    <path d="M16 3h5v5M8 3H3v5M12 22v-8.3a4 4 0 0 0-1.2-2.9L3 3M15 9l6-6" />
  </Icon>
);
export const Tag = (p: Props) => (
  <Icon {...p}>
    <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4ZM7.5 7.5h.01" />
  </Icon>
);
export const Package = (p: Props) => (
  <Icon {...p}>
    <path d="M11 21.7a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7ZM12 22V12M3.3 7l8.7 5 8.7-5M7.5 4.3l9 5.1" />
  </Icon>
);
