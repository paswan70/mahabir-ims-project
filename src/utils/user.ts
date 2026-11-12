export function getUserInitials(
  name?: string | null,
  email?: string | null
): string {
  if (name && name.trim()) {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
  if (email && email.trim()) {
    const clean = email.split("@")[0].replace(/[^a-zA-Z]/g, "");
    if (clean.length >= 2) {
      return clean.slice(0, 2).toUpperCase();
    }
    return (email[0] || "U").toUpperCase();
  }
  return "U";
}

export function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 12) {
    return "Good Morning";
  } else if (hour >= 12 && hour < 17) {
    return "Good Afternoon";
  } else {
    return "Good Evening";
  }
}

