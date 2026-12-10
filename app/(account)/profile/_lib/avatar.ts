/** Same limits as the `avatars` bucket. */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

export type AvatarProblem = "too-big" | "wrong-type" | "failed";

export const AVATAR_PROBLEM_COPY: Record<AvatarProblem, string> = {
  "too-big": "Pesa más de 2 MB. Elegí una JPG, PNG o WebP más liviana.",
  "wrong-type": "Ese archivo no sirve como foto. Elegí una JPG, PNG o WebP.",
  failed: "Revisá tu conexión y probá de nuevo.",
};

export const AVATAR_EXTENSIONS: Record<AvatarType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Checks what the browser says about a file, before anything is uploaded. */
export function checkAvatarFile(file: { size: number; type: string }): AvatarProblem | null {
  if (!AVATAR_TYPES.some((type) => type === file.type)) return "wrong-type";
  if (file.size > AVATAR_MAX_BYTES) return "too-big";
  return null;
}

/** Reads the real type from the first bytes: the declared one can be anything. */
export function sniffAvatarType(bytes: Uint8Array): AvatarType | null {
  const matches = (signature: number[], offset = 0) =>
    signature.every((byte, i) => bytes[offset + i] === byte);

  if (matches([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (matches([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" ···· "WEBP"
  if (matches([0x52, 0x49, 0x46, 0x46]) && matches([0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  return null;
}
