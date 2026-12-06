"use client";

import { useFormStatus } from "react-dom";
import { signInWithGoogle } from "@/lib/auth/actions";
import styles from "./LoginCard.module.css";

type Props = {
  /** Where to go after sign-in (already sanitised on the server). */
  next: string;
  /** True when the last attempt was cancelled or failed. */
  failed: boolean;
};

function BasketIcon() {
  return (
    <svg
      className={styles.basket}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m15 11-1 9" />
      <path d="m19 11-4-7" />
      <path d="M2 11h20" />
      <path d="m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4" />
      <path d="M4.5 15.5h15" />
      <path d="m5 11 4-7" />
      <path d="m9 11 1 9" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg
      className={styles.alertIcon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </svg>
  );
}

function SubmitButton({ failed }: { failed: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={styles.button}
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? (
        <>
          <span className={styles.spinner} aria-hidden="true" />
          Abriendo Google…
        </>
      ) : failed ? (
        "Intentar de nuevo"
      ) : (
        "Continuar con Google"
      )}
    </button>
  );
}

export default function LoginCard({ next, failed }: Props) {
  return (
    <div className={styles.page}>
      <main className={styles.layout}>
        <section className={styles.hero}>
          <span className={styles.logo}>
            <BasketIcon />
          </span>
          <p className={styles.brand}>Dedun</p>
          <div className={styles.pitch}>
            <h1 className={styles.headline}>Armá tu lista de compras</h1>
            <p className={styles.sub}>
              Compará precios entre Dino y Carrefour y elegí lo más barato.
            </p>
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="login-title">
          <h2 id="login-title" className={styles.title}>
            Ingresá a Dedun
          </h2>
          <form action={signInWithGoogle} className={styles.form}>
            <input type="hidden" name="next" value={next} />
            {failed && (
              <div role="alert" className={styles.error}>
                <AlertIcon />
                <div>
                  <p className={styles.errorTitle}>No pudimos ingresar con Google</p>
                  <p className={styles.errorText}>
                    Cancelaste el ingreso o algo falló. Probá de nuevo.
                  </p>
                </div>
              </div>
            )}
            <SubmitButton failed={failed} />
            <p className={styles.note}>
              Usamos tu nombre y tu foto de Google solo para crear tu perfil. Tus
              listas son privadas.
            </p>
          </form>
        </section>
      </main>
    </div>
  );
}
