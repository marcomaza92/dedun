import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import ProfileHeader from "./ProfileHeader";
import SignOutButton from "./SignOutButton";
import styles from "./ProfileLoadError.module.css";

/** The profile could not be read. Sign-out stays available. */
export default function ProfileLoadError() {
  return (
    <div>
      <ProfileHeader />
      <main className={styles.body}>
        <ErrorBanner title="No pudimos cargar tu perfil" text="Revisá tu conexión y probá de nuevo." />
        {/* A plain GET to this page: works even if scripts did not load. */}
        <form action="/profile" className={styles.retry}>
          <Button type="submit" variant="primary">
            Intentar de nuevo
          </Button>
        </form>
        <SignOutButton />
      </main>
    </div>
  );
}
