import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  teamPaths,
  getRoute,
  isTeamAuthCallbackUrl,
  normalizePath,
  platformDemoId,
  routes,
  type AppPath,
} from '../routing/routes';
import {
  getRouteCopy,
  translations,
  type Language,
} from '../content/translations';
import { AboutPage } from './AboutPage';
import { FaqPage } from './FaqPage';
import { HomePage } from './HomePage';
import { PrivacyPage } from './PrivacyPage';
import { updatePageMetadata } from './seo';
import { ServicesPage } from './ServicesPage';
import { TeamPortalPage, TeamSignInPage } from '../auth/TeamPages';
import { initialTeamAuthCallback } from '../auth/team-auth-callback';
import { TeamAuthProvider, type TeamAuthService } from '../auth/team-auth';
import { useTeamAuth } from '../auth/team-auth-context';
import './App.css';

const languagePreferenceKey = 'agrijuune:language';

function getInitialLanguage(): Language {
  try {
    return window.sessionStorage.getItem(languagePreferenceKey) === 'af'
      ? 'af'
      : 'en';
  } catch {
    return 'en';
  }
}

function getInitialPathname() {
  return initialTeamAuthCallback || isTeamAuthCallbackUrl(window.location)
    ? teamPaths.signIn
    : normalizePath(window.location.pathname);
}

export function App({
  teamAuthService,
}: { teamAuthService?: TeamAuthService | null } = {}) {
  return (
    <TeamAuthProvider service={teamAuthService}>
      <SiteApp />
    </TeamAuthProvider>
  );
}

function SiteApp() {
  const [pathname, setPathname] = useState(getInitialPathname);
  const [language, setLanguage] = useState(getInitialLanguage);
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const {
    signOut,
    signingOut: sessionSigningOut,
    state: authState,
  } = useTeamAuth();
  const [headerSigningOut, setHeaderSigningOut] = useState(false);
  const pendingSignOut = headerSigningOut || sessionSigningOut;
  const headerSignOutInFlight = useRef(false);
  const headerSignOutFocusOrigin = useRef<HTMLHeadingElement | null>(null);
  const signOutRetryRef = useRef<HTMLButtonElement>(null);
  const signOutFailed =
    authState.status === 'error' && authState.message === 'sign-out';
  const isTeamAuthenticated = authState.status === 'authenticated';
  const activeRoute = getRoute(pathname);
  const isHomePage = activeRoute?.path === '/';
  const isServicesPage = activeRoute?.path === '/services';
  const isAboutPage = activeRoute?.path === '/about';
  const isFaqPage = activeRoute?.path === '/faq';
  const isPrivacyPage = activeRoute?.path === '/privacy';
  const isTeamSignIn = pathname === teamPaths.signIn;
  const isTeamPortal = pathname === teamPaths.portal;
  const isFullPage = isHomePage || isServicesPage;
  const languageContent = translations[language];
  const page = activeRoute
    ? getRouteCopy(language, activeRoute.path)
    : isTeamSignIn
      ? {
          title: languageContent.team.signInTitle,
          description: languageContent.team.signInDescription,
        }
      : isTeamPortal
        ? {
            title: languageContent.team.portalTitle,
            description: languageContent.team.portalDescription,
          }
        : languageContent.notFound;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const previousPathRef = useRef<string | null>(null);
  const headerTeamLinkRef = useRef<HTMLAnchorElement>(null);
  const restoreTeamLinkFocus = useRef(false);

  const captureSignOutFocus = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button) return;
      return () => {
        // This control can disappear during a background session update.
        restoreTeamLinkFocus.current = document.activeElement === button;
      };
    },
    [],
  );

  useLayoutEffect(() => {
    if (!restoreTeamLinkFocus.current) return;
    restoreTeamLinkFocus.current = false;
    if (document.activeElement !== document.body) return;
    const isCompact =
      window.matchMedia?.('(min-width: 60rem)').matches === false;
    const destination =
      isCompact && !isNavigationOpen
        ? menuButtonRef.current
        : headerTeamLinkRef.current;
    destination?.focus({ preventScroll: true });
  }, [isTeamAuthenticated, isNavigationOpen]);

  useEffect(() => {
    // Match the navigation breakpoint in App.css, not the header height.
    const desktop = window.matchMedia?.('(min-width: 60rem)');
    if (!desktop) return;

    let wasDesktop = desktop.matches;
    let blurredDuringResize: 'toggle' | 'navigation' | null = null;

    function headerFocus(target: EventTarget | null) {
      if (target === menuButtonRef.current) return 'toggle';
      if (target instanceof Node && navigationRef.current?.contains(target)) {
        return 'navigation';
      }
      return null;
    }

    // A browser can blur a newly hidden control before delivering the media
    // query change. Remember only focus lost during this breakpoint change.
    function handleFocusOut(event: FocusEvent) {
      if (
        desktop &&
        desktop.matches !== wasDesktop &&
        (!event.relatedTarget || event.relatedTarget === document.body)
      ) {
        blurredDuringResize = headerFocus(event.target);
      }
    }

    function handleBreakpointChange(event: MediaQueryListEvent) {
      const active = document.activeElement;
      const focus =
        headerFocus(active) ??
        (active === document.body ? blurredDuringResize : null);
      wasDesktop = event.matches;
      blurredDuringResize = null;
      setIsNavigationOpen(false);

      if (event.matches && focus === 'toggle') {
        navigationRef.current
          ?.querySelector('a')
          ?.focus({ preventScroll: true });
      } else if (!event.matches && focus === 'navigation') {
        menuButtonRef.current?.focus({ preventScroll: true });
      }
    }

    document.addEventListener('focusout', handleFocusOut);
    desktop.addEventListener('change', handleBreakpointChange);

    return () => {
      document.removeEventListener('focusout', handleFocusOut);
      desktop.removeEventListener('change', handleBreakpointChange);
    };
  }, []);

  useLayoutEffect(() => {
    if (!pendingSignOut && headerSignOutFocusOrigin.current) {
      const origin = headerSignOutFocusOrigin.current;
      headerSignOutFocusOrigin.current = null;
      // A visitor may keep browsing or enter the demo while sign-out runs.
      // Restore focus only if it still belongs to the original operation.
      if (
        document.activeElement === origin ||
        document.activeElement === document.body
      ) {
        (signOutRetryRef.current ?? headingRef.current)?.focus();
      }
    }
  }, [pendingSignOut, authState.status]);

  async function handleHeaderSignOut() {
    if (headerSignOutInFlight.current || pendingSignOut) return;

    headerSignOutInFlight.current = true;
    headerSignOutFocusOrigin.current = headingRef.current;
    headingRef.current?.focus({ preventScroll: true });
    setIsNavigationOpen(false);
    setHeaderSigningOut(true);

    try {
      await signOut();
    } finally {
      headerSignOutInFlight.current = false;
      setHeaderSigningOut(false);
    }
  }

  const navigateToPath = useCallback(
    (path: AppPath, section?: typeof platformDemoId) => {
      setIsNavigationOpen(false);

      const nextPath = normalizePath(path);
      const hash = section ? `#${section}` : '';
      if (nextPath === pathname) {
        if (window.location.hash !== hash) {
          window.history.pushState(null, '', `${nextPath}${hash}`);
        }
        (section
          ? document.getElementById(section)
          : headingRef.current
        )?.focus();
        return;
      }

      window.history.pushState(null, '', `${nextPath}${hash}`);
      setPathname(nextPath);
    },
    [pathname],
  );

  useEffect(() => {
    const handlePopState = () => {
      const nextPath = normalizePath(window.location.pathname);
      const menuButton = menuButtonRef.current;

      // A fragment-only history traversal does not run the route focus effect.
      // Keep focus out of the menu that is about to become hidden.
      if (
        isNavigationOpen &&
        nextPath === pathname &&
        menuButton &&
        window.getComputedStyle(menuButton).display !== 'none' &&
        navigationRef.current?.contains(document.activeElement)
      ) {
        const fragment = window.location.hash.slice(1);
        const target = document.getElementById(fragment);
        const focusTarget = target?.matches('main[tabindex], main [tabindex]')
          ? target
          : headingRef.current;
        focusTarget?.focus({ preventScroll: true });
      }

      setPathname(nextPath);
      setIsNavigationOpen(false);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isNavigationOpen, pathname]);

  useEffect(() => {
    updatePageMetadata({
      language: languageContent.htmlLang,
      path: activeRoute?.path ?? null,
      title: page.title,
      description: page.description,
    });

    if (previousPathRef.current !== pathname) {
      const isDemoLink =
        pathname === '/' && window.location.hash === `#${platformDemoId}`;
      if (isDemoLink) {
        document.getElementById(platformDemoId)?.focus();
      } else if (previousPathRef.current !== null) {
        headingRef.current?.focus();
      }
    }

    previousPathRef.current = pathname;
  }, [
    activeRoute?.path,
    language,
    languageContent.htmlLang,
    page.description,
    page.title,
    pathname,
  ]);

  function navigate(
    event: MouseEvent<HTMLAnchorElement>,
    path: AppPath,
    section?: typeof platformDemoId,
  ) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    navigateToPath(path, section);
  }

  function handleNavigationKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && isNavigationOpen) {
      setIsNavigationOpen(false);
      menuButtonRef.current?.focus();
    }
  }

  function handleLanguageChange(value: string) {
    if (value === 'en' || value === 'af') {
      setLanguage(value);
      try {
        window.sessionStorage.setItem(languagePreferenceKey, value);
      } catch {
        // The current page still switches when browser storage is unavailable.
      }
    }
  }

  return (
    <div className="site-shell">
      <a className="skip-link" href="#main-content">
        {languageContent.shared.skipLink}
      </a>

      <header className="site-header" onKeyDown={handleNavigationKeyDown}>
        <div className="container site-header__inner">
          <a
            className="site-brand"
            href="/"
            aria-label={languageContent.shared.homeLinkLabel}
            onClick={(event) => navigate(event, '/')}
          >
            <img src="/agrijuune-logo.svg" alt="" />
          </a>

          <button
            ref={menuButtonRef}
            className="button button--secondary navigation-toggle"
            type="button"
            aria-controls="primary-navigation"
            aria-expanded={isNavigationOpen}
            onClick={() => setIsNavigationOpen((isOpen) => !isOpen)}
          >
            {isNavigationOpen
              ? languageContent.shared.closeMenu
              : languageContent.shared.menu}
          </button>

          <nav
            ref={navigationRef}
            id="primary-navigation"
            className={`primary-navigation${isNavigationOpen ? ' primary-navigation--open' : ''}`}
            aria-label={languageContent.shared.primaryNavigationLabel}
          >
            {routes
              .filter((route) => route.path !== '/privacy')
              .map((route) => {
                const routeCopy = getRouteCopy(language, route.path);

                return (
                  <a
                    key={route.path}
                    href={route.path}
                    aria-current={
                      activeRoute?.path === route.path ? 'page' : undefined
                    }
                    onClick={(event) => navigate(event, route.path)}
                  >
                    {routeCopy.label}
                  </a>
                );
              })}
            <a
              ref={headerTeamLinkRef}
              href={isTeamAuthenticated ? teamPaths.portal : teamPaths.signIn}
              aria-current={
                (isTeamAuthenticated ? isTeamPortal : isTeamSignIn)
                  ? 'page'
                  : undefined
              }
              onClick={(event) =>
                navigate(
                  event,
                  isTeamAuthenticated ? teamPaths.portal : teamPaths.signIn,
                )
              }
            >
              {isTeamAuthenticated
                ? languageContent.shared.teamPortal
                : languageContent.shared.teamSignIn}
            </a>
            {isTeamAuthenticated && (
              <button
                ref={captureSignOutFocus}
                className="primary-navigation__sign-out"
                type="button"
                disabled={pendingSignOut}
                onClick={() => void handleHeaderSignOut()}
              >
                {pendingSignOut
                  ? languageContent.team.signingOut
                  : languageContent.shared.signOut}
              </button>
            )}
            <div className="language-switch">
              <select
                aria-label={languageContent.shared.languageSwitcherLabel}
                value={language}
                onChange={(event) =>
                  handleLanguageChange(event.currentTarget.value)
                }
              >
                <option value="en" lang="en-ZA">
                  English
                </option>
                <option value="af" lang="af-ZA">
                  Afrikaans
                </option>
              </select>
            </div>
          </nav>
        </div>
        {!isTeamSignIn &&
          !isTeamPortal &&
          (signOutFailed || pendingSignOut) && (
            <div className="container header-session-status">
              {signOutFailed ? (
                <>
                  <p role="alert" className="team-message--error">
                    {languageContent.team.signOutError}
                  </p>
                  <button
                    ref={signOutRetryRef}
                    type="button"
                    className="button button--secondary"
                    disabled={pendingSignOut}
                    onClick={() => void handleHeaderSignOut()}
                  >
                    {pendingSignOut
                      ? languageContent.team.signingOut
                      : languageContent.team.signOutButton}
                  </button>
                </>
              ) : (
                <p role="status">{languageContent.team.signingOut}</p>
              )}
            </div>
          )}
      </header>

      <main
        id="main-content"
        className={`main-content${isFullPage ? ' main-content--full-page' : ''}`}
        tabIndex={-1}
      >
        {isTeamSignIn ? (
          <TeamSignInPage
            copy={languageContent.team}
            headingRef={headingRef}
            onAuthenticated={() => navigateToPath(teamPaths.portal)}
          />
        ) : isTeamPortal ? (
          <TeamPortalPage
            copy={languageContent.team}
            headingRef={headingRef}
            onSignIn={() => navigateToPath(teamPaths.signIn)}
          />
        ) : isHomePage ? (
          <HomePage
            copy={languageContent.home}
            headingRef={headingRef}
            language={language}
          />
        ) : isServicesPage ? (
          <ServicesPage
            copy={languageContent.services}
            divisions={languageContent.home.divisions}
            headingRef={headingRef}
            onNavigate={navigate}
          />
        ) : isAboutPage ? (
          <AboutPage
            copy={languageContent.about}
            divisions={languageContent.home.divisions}
            headingRef={headingRef}
            onNavigate={navigate}
          />
        ) : isFaqPage ? (
          <FaqPage
            copy={languageContent.faq}
            title={page.title}
            headingRef={headingRef}
            onExploreDemo={(event) => navigate(event, '/', platformDemoId)}
          />
        ) : isPrivacyPage ? (
          <PrivacyPage copy={languageContent.privacy} headingRef={headingRef} />
        ) : (
          <div className="page-content card">
            <p className="page-eyebrow">Agrijuune</p>
            <h1 ref={headingRef} tabIndex={-1}>
              {page.title}
            </h1>
            <p className="page-description">{page.description}</p>
            <a
              className="button button--primary not-found-home-link"
              href="/"
              onClick={(event) => navigate(event, '/')}
            >
              {languageContent.notFound.homeLinkLabel}
            </a>
          </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <a
            className="footer-brand"
            href="/"
            onClick={(event) => navigate(event, '/')}
          >
            Agrijuune
          </a>
          <p>{languageContent.shared.footerDescription}</p>
          <nav
            className="footer-navigation"
            aria-label={languageContent.shared.footerNavigationLabel}
          >
            {routes.map((route) => (
              <a
                key={route.path}
                href={route.path}
                onClick={(event) => navigate(event, route.path)}
              >
                {getRouteCopy(language, route.path).label}
              </a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
