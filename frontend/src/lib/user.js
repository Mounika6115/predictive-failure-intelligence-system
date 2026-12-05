export function userInitials(user) {
  const source = (user?.display_name || user?.email || "PF").trim();
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

export function roleLabel(role) {
  if (!role) return "Signed in";
  return role.charAt(0).toUpperCase() + role.slice(1);
}
