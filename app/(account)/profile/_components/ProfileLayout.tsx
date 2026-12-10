import ProfileHeader from "./ProfileHeader";
import SignOutButton from "./SignOutButton";
import styles from "./ProfileLayout.module.css";

type Props = {
  photo: React.ReactNode;
  name: React.ReactNode;
  email: React.ReactNode;
  theme: React.ReactNode;
  actions: React.ReactNode;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
  busy?: boolean;
};

/**
 * One column with a pinned action bar on phones, one card on tablets, two cards
 * on desktop. The email and sign-out move between cards, so each is rendered in
 * both places and CSS shows exactly one.
 */
export default function ProfileLayout({
  photo,
  name,
  email,
  theme,
  actions,
  onSubmit,
  busy,
}: Props) {
  return (
    <div className={styles.page}>
      <ProfileHeader />
      <main className={styles.body} aria-busy={busy}>
        <div className={styles.cards}>
          <div className={styles.identity}>
            {photo}
            <div className={styles.wideOnly}>
              {email}
              <hr className={styles.divider} />
              <SignOutButton />
            </div>
          </div>
          <form className={styles.details} onSubmit={onSubmit} noValidate>
            <h2 className={styles.heading}>Tus datos</h2>
            {name}
            <div className={styles.narrowOnly}>{email}</div>
            {theme}
            <div className={styles.actions}>{actions}</div>
          </form>
        </div>
        <div className={styles.signOut}>
          <SignOutButton />
        </div>
      </main>
    </div>
  );
}
