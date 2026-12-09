export const platformDemoId = 'platform-demo';

export const routes = [
  { path: '/' },
  { path: '/services' },
  { path: '/about' },
  { path: '/faq' },
  { path: '/privacy' },
] as const;

export type RoutePath = (typeof routes)[number]['path'];

export const teamPaths = {
  signIn: '/team/sign-in',
  portal: '/team',
} as const;

export function isTeamAuthCallbackUrl(
  location: Pick<Location, 'hash' | 'search'>,
) {
  const hashType = new URLSearchParams(location.hash.slice(1)).get('type');
  const search = new URLSearchParams(location.search);
  const authType = hashType ?? search.get('type');

  return (
    authType === 'invite' ||
    authType === 'recovery' ||
    search.has('code') ||
    search.has('error')
  );
}

export type AppPath = RoutePath | (typeof teamPaths)[keyof typeof teamPaths];

export function normalizePath(pathname: string) {
  if (pathname === '/') {
    return pathname;
  }

  return pathname.replace(/\/+$/, '') || '/';
}

export function getRoute(pathname: string) {
  const normalizedPath = normalizePath(pathname);
  const path = normalizedPath === '/contact' ? '/about' : normalizedPath;

  return routes.find((route) => route.path === path);
}
