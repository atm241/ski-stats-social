import { AVATAR_COLORS, initials } from "@/lib/avatars";
import { avatarUrlFor } from "@/lib/avatarUrl";

export interface AvatarUser {
  color: string;
  displayName: string;
  username?: string;
  avatarUpdatedAt?: Date | string | null;
  avatarUrl?: string | null;
}

/** Profile photo when the user has one, otherwise a monogram: initials on a disc tinted with the user's colour. */
export function Avatar({ user, size = 40 }: { user: AvatarUser; size?: number }) {
  const c = AVATAR_COLORS[user.color] ?? AVATAR_COLORS.sky;
  const src = avatarUrlFor(user);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- tiny, versioned, immutable-cached avatar; next/image adds nothing here
      <img
        src={src}
        alt={user.displayName}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className="inline-block shrink-0 rounded-full object-cover"
        style={{ width: size, height: size, background: `${c}1f`, boxShadow: `inset 0 0 0 1px ${c}55, 0 0 0 1px ${c}55` }}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={user.displayName}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight text-ink"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `${c}40`, boxShadow: `inset 0 0 0 1px ${c}80` }}
    >
      {initials(user.displayName)}
    </span>
  );
}
