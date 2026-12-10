import Button from "./Button";
import ProfileLayout from "./ProfileLayout";
import styles from "./ProfileSkeleton.module.css";

const Block = ({ shape }: { shape: string }) => (
  <span className={`${styles.block} ${shape}`} aria-hidden="true" />
);

export default function ProfileSkeleton() {
  return (
    <ProfileLayout
      busy
      photo={
        <div className={styles.photo}>
          <Block shape={styles.avatar} />
          <Block shape={styles.photoButton} />
        </div>
      }
      name={
        <div className={styles.group}>
          <Block shape={styles.nameLabel} />
          <Block shape={styles.input} />
        </div>
      }
      email={
        <div className={styles.group}>
          <Block shape={styles.emailLabel} />
          <Block shape={styles.emailLine} />
        </div>
      }
      theme={
        <div className={styles.group}>
          <Block shape={styles.themeLabel} />
          <div className={styles.tiles}>
            <Block shape={styles.tile} />
            <Block shape={styles.tile} />
            <Block shape={styles.tile} />
          </div>
        </div>
      }
      actions={
        <Button variant="secondary" disabled>
          Cargando tu perfil…
        </Button>
      }
    />
  );
}
