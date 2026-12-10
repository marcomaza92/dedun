"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { THEME_COOKIE, THEME_COOKIE_MAX_AGE, themeAttribute, type Theme } from "@/lib/theme";
import { saveProfile, uploadAvatar } from "../_lib/actions";
import { AVATAR_PROBLEM_COPY, checkAvatarFile, type AvatarProblem } from "../_lib/avatar";
import type { Profile } from "../_lib/load-profile";
import { normalizeName } from "../_lib/profile";
import Button from "./Button";
import EmailInfo from "./EmailInfo";
import { PencilIcon } from "./icons";
import NameField from "./NameField";
import PhotoPanel from "./PhotoPanel";
import ProfileLayout from "./ProfileLayout";
import ThemePicker from "./ThemePicker";
import styles from "./ProfileView.module.css";

type Problem = { kind: "photo"; reason: AvatarProblem } | { kind: "save" };

function applyTheme(theme: Theme) {
  const value = themeAttribute(theme);
  if (value) document.documentElement.dataset.theme = value;
  else delete document.documentElement.dataset.theme;
}

export default function ProfileView({ profile }: { profile: Profile }) {
  const [saved, setSaved] = useState({ name: profile.name, theme: profile.theme });
  const [name, setName] = useState(profile.name);
  const [theme, setTheme] = useState(profile.theme);
  const [photoUrl, setPhotoUrl] = useState(profile.photoUrl);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState("");
  const [saving, startSaving] = useTransition();
  const [uploading, startUploading] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);
  const savedTheme = useRef(saved.theme);
  const previewUrl = useRef<string | null>(null);

  const dirty = normalizeName(name) !== normalizeName(saved.name) || theme !== saved.theme;
  const photoFailed = problem?.kind === "photo";
  // One primary action: the photo, unless there is something to save.
  const photoIsPrimary = !dirty && problem?.kind !== "save" && (photoFailed || !photoUrl);
  const photoLabel = photoFailed
    ? "Elegir otra foto"
    : photoUrl
      ? "Cambiar foto"
      : "Subir una foto";

  // Picking a theme previews it right away.
  useEffect(() => applyTheme(theme), [theme]);

  // Keep the cookie in step with the database (it may have changed elsewhere).
  useEffect(() => {
    savedTheme.current = saved.theme;
    document.cookie = `${THEME_COOKIE}=${saved.theme}; path=/; max-age=${THEME_COOKIE_MAX_AGE}; samesite=lax`;
  }, [saved.theme]);

  // Leaving without saving drops the preview. Signing out also unmounts this
  // page, after deleting the theme cookie: then the device decides again.
  useEffect(
    () => () => {
      const signedOut = !document.cookie
        .split("; ")
        .some((cookie) => cookie.startsWith(`${THEME_COOKIE}=`));
      applyTheme(signedOut ? "system" : savedTheme.current);
    },
    [],
  );

  useEffect(
    () => () => {
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );

  const pickPhoto = () => fileInput.current?.click();

  function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset so picking the same file again fires another change.
    event.target.value = "";
    if (!file) return;

    setNotice("");
    const rejected = checkAvatarFile(file);
    if (rejected) {
      setProblem({ kind: "photo", reason: rejected });
      return;
    }

    setProblem(null);
    startUploading(async () => {
      const form = new FormData();
      form.set("avatar", file);
      // A dropped connection rejects instead of returning a result.
      const result = await uploadAvatar(form).catch(
        () => ({ ok: false, reason: "failed" }) as const,
      );
      if (!result.ok) {
        setProblem({ kind: "photo", reason: result.reason });
        return;
      }
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = URL.createObjectURL(file);
      setPhotoUrl(previewUrl.current);
      setNotice("Actualizamos tu foto.");
    });
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setNotice("");
    setProblem(null);
    startSaving(async () => {
      const result = await saveProfile({ name, theme }).catch(() => ({ ok: false }) as const);
      if (!result.ok) {
        setProblem({ kind: "save" });
        return;
      }
      setSaved({ name: result.name, theme: result.theme });
      // Do not overwrite anything typed while the request was running.
      setName((current) => (current === name ? result.name : current));
      setNotice("Guardamos tus cambios.");
    });
  }

  const error =
    problem?.kind === "photo"
      ? { title: "No pudimos subir tu foto", text: AVATAR_PROBLEM_COPY[problem.reason] }
      : problem?.kind === "save"
        ? {
            title: "No pudimos guardar los cambios",
            text: "Revisá tu conexión y probá de nuevo.",
          }
        : null;

  const saveLabel = saving
    ? "Guardando…"
    : problem?.kind === "save"
      ? "Intentar de nuevo"
      : "Guardar cambios";

  return (
    <>
      <ProfileLayout
        onSubmit={handleSubmit}
        photo={
          <PhotoPanel
            photoUrl={photoUrl}
            name={saved.name}
            error={error}
            uploadFailed={photoFailed}
            isPrimary={photoIsPrimary}
            uploading={uploading}
            actionLabel={photoLabel}
            onPick={pickPhoto}
          />
        }
        name={<NameField value={name} onChange={setName} />}
        email={<EmailInfo email={profile.email} />}
        theme={<ThemePicker value={theme} onChange={setTheme} />}
        actions={
          <>
            {/* Always mounted, so screen readers hear the text when it changes. */}
            <p role="status" className={dirty || notice ? styles.status : styles.quiet}>
              {dirty ? (
                <>
                  <PencilIcon />
                  Tenés cambios sin guardar.
                </>
              ) : (
                notice
              )}
            </p>
            {photoIsPrimary && (
              <Button
                variant="primary"
                className={styles.narrowOnly}
                onClick={pickPhoto}
                disabled={uploading}
              >
                {uploading ? "Subiendo foto…" : photoLabel}
              </Button>
            )}
            <Button
              type="submit"
              variant={photoIsPrimary ? "secondary" : "primary"}
              className={photoIsPrimary ? styles.wideOnly : undefined}
              disabled={saving}
            >
              {saveLabel}
            </Button>
          </>
        }
      />
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Elegir una foto de perfil"
        data-testid="avatar-input"
        onChange={handleFile}
        hidden
      />
    </>
  );
}
