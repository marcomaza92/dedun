import type { Metadata } from "next";
import ProfileLoadError from "./_components/ProfileLoadError";
import ProfileView from "./_components/ProfileView";
import { loadProfile } from "./_lib/load-profile";

export const metadata: Metadata = {
  title: "Tu perfil | Dedun",
  description: "Cambiá tu nombre, tu foto y el tema de Dedun",
};

export default async function ProfilePage() {
  const profile = await loadProfile();
  return profile ? <ProfileView profile={profile} /> : <ProfileLoadError />;
}
