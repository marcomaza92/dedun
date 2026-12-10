import styles from "./Button.module.css";

type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant: "primary" | "secondary";
};

/** DESIGN.md button: pill, 52 px, one primary per screen and state. */
export default function Button({ variant, className, type = "button", ...props }: Props) {
  return (
    <button
      {...props}
      type={type}
      className={[styles.button, styles[variant], className].filter(Boolean).join(" ")}
    />
  );
}
