import styles from "./Banner.module.css";

type Props = {
  tone: "success" | "info" | "warning" | "error";
  /** The shape says it too, so colour is never the only signal. */
  icon: React.ReactNode;
  children: React.ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
};

export default function Banner({ tone, icon, children, action }: Props) {
  return (
    <div
      className={`${styles.banner} ${styles[tone]}`}
      role={tone === "error" ? "alert" : "status"}
    >
      {icon}
      <p>{children}</p>
      {action && (
        <button type="button" onClick={action.onClick} disabled={action.disabled}>
          {action.label}
        </button>
      )}
    </div>
  );
}
