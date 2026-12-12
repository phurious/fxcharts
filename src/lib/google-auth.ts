export function authReturnPath(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/.test(value)) return '/';
  try {
    const url = new URL(value, 'https://workspace.invalid');
    if (url.origin !== 'https://workspace.invalid' || !/^(?:\/|\/chart|\/scripts(?:\/[^/]*)*|\/u\/[a-z0-9_]{3,32}\/scripts|\/account\/reset)$/.test(url.pathname)) return '/';
    url.searchParams.delete('auth_error');
    return url.pathname + url.search;
  } catch { return '/'; }
}

export function googleAuthError(value: string | null) {
  if (value === 'cancelled') return 'Google sign-in was cancelled. You can try again.';
  if (value === 'verification_failed') return 'We could not finish Google sign-in. Please try again.';
  return null;
}

export function googleProfileName(metadata: Record<string, unknown> | undefined) {
  const value = metadata?.full_name ?? metadata?.name;
  if (typeof value !== 'string') return null;
  const name = Array.from(value.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 60).join('');
  return name || null;
}
