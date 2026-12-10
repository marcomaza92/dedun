"use client";

import Image from "next/image";
import { useState } from "react";
import { initials } from "../_lib/profile";
import Button from "./Button";
import ErrorBanner from "./ErrorBanner";
import { CameraIcon } from "./icons";
import styles from "./PhotoPanel.module.css";

type Props = {
  photoUrl: string | null;
  name: string;
  error: { title: string; text: string } | null;
  /** True when the last upload failed. */
  uploadFailed: boolean;
  /** True when changing the photo is the screen's primary action. */
  isPrimary: boolean;
  uploading: boolean;
  actionLabel: string;
  onPick: () => void;
};

export default function PhotoPanel({
  photoUrl,
  name,
  error,
  uploadFailed,
  isPrimary,
  uploading,
  actionLabel,
  onPick,
}: Props) {
  // An expired or blocked photo URL falls back to the initials.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const showImage = photoUrl !== null && photoUrl !== brokenUrl;
  const letters = initials(name);
  const keptOld = uploadFailed && photoUrl !== null;
  // On desktop the "previous photo" note is hidden, which can leave the side empty.
  const narrowOnlySide = keptOld && isPrimary;

  return (
    <div className={styles.panel}>
      <div className={styles.row}>
        <span className={styles.avatar}>
          {showImage ? (
            <Image
              src={photoUrl}
              alt="Tu foto de perfil"
              fill
              unoptimized
              referrerPolicy="no-referrer"
              className={styles.image}
              onError={() => setBrokenUrl(photoUrl)}
            />
          ) : photoUrl && letters ? (
            <span aria-hidden="true">{letters}</span>
          ) : (
            <CameraIcon className={styles.camera} />
          )}
        </span>
        <div className={narrowOnlySide ? `${styles.side} ${styles.narrowOnly}` : styles.side}>
          {photoUrl === null && (
            <div>
              <p className={styles.emptyTitle}>Todavía no tenés foto</p>
              <p className={styles.hint}>Sumá una para reconocer tu cuenta.</p>
            </div>
          )}
          {keptOld && (
            <p className={`${styles.hint} ${styles.narrowOnly}`}>Seguís con tu foto anterior.</p>
          )}
          {!isPrimary && (
            <Button variant="secondary" onClick={onPick} disabled={uploading}>
              {uploading ? "Subiendo foto…" : actionLabel}
            </Button>
          )}
        </div>
      </div>
      {error && <ErrorBanner {...error} className={styles.banner} />}
      {isPrimary && (
        <Button variant="primary" className={styles.wideOnly} onClick={onPick} disabled={uploading}>
          {uploading ? "Subiendo foto…" : actionLabel}
        </Button>
      )}
    </div>
  );
}
