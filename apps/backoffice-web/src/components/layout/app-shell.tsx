"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { LanguageSwitcher } from "@/components/language/language-switcher";
import { ItSupportPushControl } from "@/components/it-admin/support-push-control";
import type { Language } from "@/lib/i18n";
import styles from "./app-shell.module.css";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "cpipos-it-sidebar-collapsed";

export type ItAccessRole = "it_admin" | "it_support";
const ItAccessContext = createContext<{ role: ItAccessRole; canDelete: boolean }>({
  role: "it_admin",
  canDelete: false
});

export function useItAccess() {
  return useContext(ItAccessContext);
}

export type AppShellNavIcon =
  | "dashboard"
  | "store"
  | "provision"
  | "branch"
  | "users"
  | "ai"
  | "device"
  | "android"
  | "printer"
  | "package"
  | "entitlement"
  | "monitoring"
  | "server"
  | "incident"
  | "audit"
  | "broadcast"
  | "chat"
  | "code"
  | "settings";

export type AppShellNavChild = {
  href: string;
  label: string;
};

export type AppShellNavItem = {
  href?: string;
  label: string;
  group: string;
  icon: AppShellNavIcon;
  disabled?: boolean;
  children?: AppShellNavChild[];
};

function NavIcon({ name }: { name: AppShellNavIcon }) {
  const common = {
    width: 21,
    height: 21,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true
  };

  if (name === "dashboard") {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }

  if (name === "store") {
    return (
      <svg {...common}>
        <path d="M4 10v10h16V10" />
        <path d="M3 10l2-6h14l2 6" />
        <path d="M8 20v-6h8v6" />
      </svg>
    );
  }

  if (name === "provision") {
    return (
      <svg {...common}>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M12 8v8M8 12h8" />
      </svg>
    );
  }

  if (name === "branch") {
    return (
      <svg {...common}>
        <circle cx="6" cy="6" r="2" />
        <circle cx="18" cy="6" r="2" />
        <circle cx="12" cy="18" r="2" />
        <path d="M8 7.2l3 8M16 7.2l-3 8M8 6h8" />
      </svg>
    );
  }

  if (name === "users") {
    return (
      <svg {...common}>
        <circle cx="9" cy="8" r="3" />
        <path d="M4 20c.4-4 2.2-6 5-6s4.6 2 5 6" />
        <path d="M16 5.5a3 3 0 010 5M16 14c2.3.4 3.6 2.4 4 5" />
      </svg>
    );
  }

  if (name === "ai") {
    return (
      <svg {...common}>
        <path d="M12 3l1.3 3.4L17 7.8l-3.7 1.4L12 13l-1.3-3.8L7 7.8l3.7-1.4L12 3z" />
        <path d="M5 13l.8 2.2L8 16l-2.2.8L5 19l-.8-2.2L2 16l2.2-.8L5 13z" />
        <path d="M18 12l.9 2.4 2.1.9-2.1.9L18 19l-.9-2.8-2.1-.9 2.1-.9L18 12z" />
      </svg>
    );
  }

  if (name === "device" || name === "android") {
    return (
      <svg {...common}>
        <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
        <path d="M10 5h4M11 18.5h2" />
      </svg>
    );
  }

  if (name === "printer") {
    return (
      <svg {...common}>
        <path d="M7 8V3h10v5" />
        <rect x="4" y="8" width="16" height="9" rx="2" />
        <path d="M7 14h10v7H7zM17 11h.01" />
      </svg>
    );
  }

  if (name === "package") {
    return (
      <svg {...common}>
        <path d="M4 7l8-4 8 4-8 4-8-4z" />
        <path d="M4 7v10l8 4 8-4V7M12 11v10" />
      </svg>
    );
  }

  if (name === "entitlement") {
    return (
      <svg {...common}>
        <path d="M12 3l7 3v5c0 4.8-2.7 8.1-7 10-4.3-1.9-7-5.2-7-10V6l7-3z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    );
  }

  if (name === "server") {
    return <svg {...common}><rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/><path d="M7 7h.01M7 17h.01M11 7h6M11 17h6"/></svg>;
  }

  if (name === "monitoring") {
    return (
      <svg {...common}>
        <path d="M3 12h4l2-5 4 10 2-5h6" />
        <path d="M4 4h16v16H4z" opacity=".35" />
      </svg>
    );
  }

  if (name === "incident") {
    return (
      <svg {...common}>
        <path d="M12 3l9 17H3L12 3z" />
        <path d="M12 9v4M12 17h.01" />
      </svg>
    );
  }

  if (name === "broadcast") {
    return (
      <svg {...common}>
        <path d="M4 13h3l8 4V7l-8 4H4z" />
        <path d="M7 13v5h3l1-3" />
        <path d="M18 9a4 4 0 010 6M20 6a8 8 0 010 12" />
      </svg>
    );
  }

  if (name === "chat") {
    return (
      <svg {...common}>
        <path d="M21 15a4 4 0 01-4 4H8l-5 3 1.7-5A8 8 0 1121 15z" />
        <path d="M8 10h8M8 14h5" />
      </svg>
    );
  }

  if (name === "audit") {
    return (
      <svg {...common}>
        <path d="M8 4h8M9 2h6v4H9z" />
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M8 10h8M8 14h8M8 18h5" />
      </svg>
    );
  }

  if (name === "code") {
    return (
      <svg {...common}>
        <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 4l-4 16" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19 12a7 7 0 01-.1 1.2l2 1.6-2 3.4-2.5-1a8 8 0 01-2.1 1.2L14 21h-4l-.3-2.6a8 8 0 01-2.1-1.2l-2.5 1-2-3.4 2-1.6A7 7 0 015 12c0-.4 0-.8.1-1.2l-2-1.6 2-3.4 2.5 1a8 8 0 012.1-1.2L10 3h4l.3 2.6a8 8 0 012.1 1.2l2.5-1 2 3.4-2 1.6c.1.4.1.8.1 1.2z" />
    </svg>
  );
}

function SidebarToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={collapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
    </svg>
  );
}

function matchesPath(pathname: string, href: string) {
  if (href === "/it-admin") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({
  title,
  subtitle,
  nav,
  language,
  languageLabel,
  thaiLabel,
  englishLabel,
  roleLabel,
  unavailableLabel,
  accessRole,
  restrictToNavigation = false,
  children
}: {
  title: string;
  subtitle: string;
  nav: AppShellNavItem[];
  language: Language;
  languageLabel: string;
  thaiLabel: string;
  englishLabel: string;
  roleLabel: string;
  unavailableLabel: string;
  accessRole: ItAccessRole;
  restrictToNavigation?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isSupportChatWorkspace = pathname === "/it-admin/support-chat" || pathname === "/it-admin/support-chat/history";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [expandedTrees, setExpandedTrees] = useState<Record<string, boolean>>({});
  const [loggingOut, setLoggingOut] = useState(false);
  const [supportUnread, setSupportUnread] = useState(0);
  const [requestUnread, setRequestUnread] = useState(0);
  const [registrationUnread, setRegistrationUnread] = useState(0);

  // Browser back/forward and deep-link navigation must close the mobile drawer.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1");
    } catch {
      // Storage can be unavailable in hardened/private browser contexts.
    }
  }, []);

  useEffect(() => {
    const onUnread = (event: Event) => {
      const custom = event as CustomEvent<{ total?: number }>;
      setSupportUnread(Math.max(0, Number(custom.detail?.total ?? 0)));
    };
    const onRequestUnread = (event: Event) => {
      const custom = event as CustomEvent<{ total?: number }>;
      setRequestUnread(Math.max(0, Number(custom.detail?.total ?? 0)));
    };
    const onRegistrationUnread = (event: Event) => {
      const custom = event as CustomEvent<{ total?: number }>;
      setRegistrationUnread(Math.max(0, Number(custom.detail?.total ?? 0)));
    };
    window.addEventListener("cpipos-support-chat-unread", onUnread);
    window.addEventListener("cpipos-support-request-unread", onRequestUnread);
    window.addEventListener("cpipos-store-registration-unread", onRegistrationUnread);
    return () => {
      window.removeEventListener("cpipos-support-chat-unread", onUnread);
      window.removeEventListener("cpipos-support-request-unread", onRequestUnread);
      window.removeEventListener("cpipos-store-registration-unread", onRegistrationUnread);
    };
  }, []);

  const groups = useMemo(() => {
    const ordered = new Map<string, AppShellNavItem[]>();
    for (const item of nav) {
      const items = ordered.get(item.group) ?? [];
      items.push(item);
      ordered.set(item.group, items);
    }
    return Array.from(ordered.entries());
  }, [nav]);

  const activeItem = useMemo(() => {
    const candidates = nav.flatMap((item) => {
      const entries: Array<{ href: string; label: string; parentLabel?: string }> = [];
      if (item.href && !item.disabled && !(item.children?.length)) entries.push({ href: item.href, label: item.label });
      for (const child of item.children ?? []) {
        entries.push({ href: child.href, label: child.label, parentLabel: item.label });
      }
      return entries;
    });
    return candidates
      .filter((item) => matchesPath(pathname, item.href))
      .sort((left, right) => right.href.length - left.href.length)[0] ?? null;
  }, [nav, pathname]);

  const dashboardItem = nav.find((item) => item.href === "/it-admin") ?? null;

  useEffect(() => {
    setExpandedTrees((current) => {
      let changed = false;
      const next = { ...current };
      for (const item of nav) {
        if (item.children?.some((child) => matchesPath(pathname, child.href)) && current[item.label] === undefined) {
          next[item.label] = true;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [nav, pathname]);

  const navigationRestricted = restrictToNavigation && pathname !== "/it-admin" && !activeItem;

  const toggleSidebar = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Keep the in-memory preference when storage is unavailable.
      }
      return next;
    });
  };

  const logout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/it-admin/auth/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store"
      });
    } finally {
      window.location.assign("/it-admin/login");
    }
  };

  return (
    <ItAccessContext.Provider value={{ role: accessRole, canDelete: accessRole === "it_support" }}>
      <div className={`${styles.shell} ${sidebarCollapsed ? styles.shellCollapsed : ""}`}>
      <button
        type="button"
        className={`${styles.backdrop} ${mobileOpen ? styles.backdropVisible : ""}`}
        aria-label="Close navigation"
        aria-hidden={!mobileOpen}
        tabIndex={mobileOpen ? 0 : -1}
        onClick={() => setMobileOpen(false)}
      />

      <aside
        className={`${styles.sidebar} ${sidebarCollapsed ? styles.sidebarCollapsed : ""} ${mobileOpen ? styles.sidebarOpen : ""}`}
        aria-label="IT Admin navigation"
        id="it-app-sidebar"
      >
        <div className={styles.brandBlock}>
          <Link
            href="/it-admin"
            className={styles.brandLink}
            aria-label="CpIPOS IT Control Plane"
            onClick={() => setMobileOpen(false)}
          >
            <Image
              src="/brand/cpipos-symbol-sidebar.png"
              alt=""
              width={78}
              height={78}
              className={`${styles.brandLogo} ${styles.brandLogoFull}`}
              style={{ width: 78, height: 78, objectFit: "contain", objectPosition: "center" }}
              priority
            />
            <Image
              src="/brand/cpipos-symbol-sidebar.png"
              alt=""
              width={52}
              height={52}
              className={`${styles.brandLogo} ${styles.brandLogoCompact}`}
              priority
            />
          </Link>
          <div className={styles.brandCopy}>
            <strong>IT Control Plane</strong>
            <span>{subtitle}</span>
          </div>
          <button
            type="button"
            className={styles.sidebarToggle}
            aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? "ขยายเมนู" : "หุบเมนู"}
            onClick={toggleSidebar}
          >
            <SidebarToggleIcon collapsed={sidebarCollapsed} />
          </button>
        </div>

        <nav className={styles.navigation}>
          {groups.map(([group, items]) => (
            <div key={group} className={styles.navGroup}>
              <div className={styles.navGroupLabel}>{group}</div>
              <div className={styles.navGroupItems}>
                {items.map((item) => {
                  const childActive = (item.children ?? []).some((child) => matchesPath(pathname, child.href));
                  const active = Boolean(item.href && !item.disabled && matchesPath(pathname, item.href)) || childActive;
                  const targetHref = item.href ?? item.children?.[0]?.href;

                  if ((!targetHref && !item.children?.length) || item.disabled) {
                    return (
                      <div
                        key={`${group}-${item.label}`}
                        className={`${styles.navItem} ${styles.navItemDisabled}`}
                        aria-disabled="true"
                        aria-label={sidebarCollapsed ? item.label : undefined}
                        title={sidebarCollapsed ? item.label : undefined}
                      >
                        <span className={styles.navIcon}><NavIcon name={item.icon} /></span>
                        <span className={styles.navLabel}>{item.label}</span>
                        <span className={styles.soonBadge}>{unavailableLabel}</span>
                      </div>
                    );
                  }

                  const hasChildren = Boolean(item.children?.length);
                  const treeOpen = hasChildren ? (expandedTrees[item.label] ?? childActive) : false;

                  return (
                    <div key={`${group}-${item.label}`} className={styles.navTree}>
                      {hasChildren ? (
                        <button
                          type="button"
                          onClick={() => setExpandedTrees((current) => ({ ...current, [item.label]: !treeOpen }))}
                          className={`${styles.navItem} ${styles.navTreeToggle} ${active ? styles.navItemActive : ""}`}
                          aria-expanded={treeOpen}
                          aria-label={sidebarCollapsed ? item.label : undefined}
                          title={sidebarCollapsed ? item.label : undefined}
                        >
                          <span className={styles.navIcon}><NavIcon name={item.icon} /></span>
                          <span className={styles.navLabel}>{item.label}</span>
                          {targetHref === "/it-admin/support-chat" && supportUnread > 0 ? (
                            <span className={styles.supportBadge}>{supportUnread > 99 ? "99+" : supportUnread}</span>
                          ) : null}
                          {targetHref === "/it-admin/subscription-payments" && requestUnread > 0 ? (
                            <span className={styles.supportBadge}>{requestUnread > 99 ? "99+" : requestUnread}</span>
                          ) : null}
                          {targetHref === "/it-admin/store-registrations" && registrationUnread > 0 ? (
                            <span className={styles.supportBadge} aria-label={registrationUnread + " คำขอเปิดร้านรอดำเนินการ"}>
                              {registrationUnread > 99 ? "99+" : registrationUnread}
                            </span>
                          ) : null}
                          <span className={`${styles.navCaret} ${treeOpen ? styles.navCaretOpen : ""}`} aria-hidden="true">⌄</span>
                        </button>
                      ) : (
                        <Link
                          href={targetHref!}
                          onClick={() => setMobileOpen(false)}
                          className={`${styles.navItem} ${active ? styles.navItemActive : ""}`}
                          aria-current={active ? "page" : undefined}
                          aria-label={sidebarCollapsed ? item.label : undefined}
                          title={sidebarCollapsed ? item.label : undefined}
                        >
                          <span className={styles.navIcon}><NavIcon name={item.icon} /></span>
                          <span className={styles.navLabel}>{item.label}</span>
                          {targetHref === "/it-admin/support-chat" && supportUnread > 0 ? (
                            <span className={styles.supportBadge}>{supportUnread > 99 ? "99+" : supportUnread}</span>
                          ) : null}
                          {targetHref === "/it-admin/subscription-payments" && requestUnread > 0 ? (
                            <span className={styles.supportBadge}>{requestUnread > 99 ? "99+" : requestUnread}</span>
                          ) : null}
                          {targetHref === "/it-admin/store-registrations" && registrationUnread > 0 ? (
                            <span className={styles.supportBadge} aria-label={registrationUnread + " คำขอเปิดร้านรอดำเนินการ"}>
                              {registrationUnread > 99 ? "99+" : registrationUnread}
                            </span>
                          ) : null}
                        </Link>
                      )}
                      {hasChildren && treeOpen ? (
                        <div className={styles.subNav} aria-label={`${item.label} submenu`}>
                          {item.children!.map((child) => {
                            const subActive = matchesPath(pathname, child.href);
                            return (
                              <Link
                                key={child.href}
                                href={child.href}
                                onClick={() => setMobileOpen(false)}
                                className={`${styles.subNavItem} ${subActive ? styles.subNavItemActive : ""}`}
                                aria-current={subActive ? "page" : undefined}
                              >
                                <span className={styles.subNavDot} />
                                <span>{child.label}</span>
                              </Link>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className={styles.sidebarUtility}>
          <button
            type="button"
            className={styles.logoutButton}
            onClick={() => void logout()}
            disabled={loggingOut}
            title={language === "th" ? "ออกจากระบบ" : "Log out"}
          >
            <span className={styles.logoutIcon} aria-hidden="true">↪</span>
            <span className={styles.logoutLabel}>{loggingOut ? (language === "th" ? "กำลังออก..." : "Signing out...") : (language === "th" ? "ออกจากระบบ" : "Log out")}</span>
          </button>
        </div>

        <div className={styles.sidebarFooter}>
          <div className={styles.internalBadge}>
            <span className={styles.internalDot} />
            CpIPOS Internal Operations
          </div>
          <div className={styles.sidebarMeta}>CpiPOS-001 · CpiPOS-Communications</div>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header className={styles.topbar + (isSupportChatWorkspace ? ` ${styles.topbarChatMobile}` : "")}>
          <div className={styles.topbarLeft}>
            <button
              type="button"
              className={styles.menuButton}
              aria-label={language === "th" ? "เปิดเมนูนำทาง" : "Open navigation"}
              aria-controls="it-app-sidebar"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>

            <div className={styles.headingBlock}>
              <div className={styles.breadcrumbs} aria-label="Breadcrumb">
                {dashboardItem?.href ? (
                  <Link href={dashboardItem.href}>{dashboardItem.label}</Link>
                ) : (
                  <span>{dashboardItem?.label ?? "Dashboard"}</span>
                )}
                {activeItem && activeItem.href !== dashboardItem?.href ? (
                  <>
                    <span className={styles.breadcrumbSeparator}>/</span>
                    {activeItem.parentLabel ? (
                      <>
                        <span>{activeItem.parentLabel}</span>
                        <span className={styles.breadcrumbSeparator}>/</span>
                      </>
                    ) : null}
                    <span aria-current="page">{activeItem.label}</span>
                  </>
                ) : null}
              </div>
              <h1>{activeItem?.label ?? title}</h1>
            </div>
          </div>

          <div className={styles.topbarActions}>
            <ItSupportPushControl />
            <LanguageSwitcher
              currentLanguage={language}
              label={languageLabel}
              thaiLabel={thaiLabel}
              englishLabel={englishLabel}
              compact
            />
            <div className={styles.roleChip} title={roleLabel}>
              <span className={styles.avatar}>IT</span>
              <span className={styles.roleCopy}>
                <strong>{roleLabel}</strong>
                <small>Control Plane</small>
              </span>
            </div>
          </div>
        </header>

        <main className={styles.content + (isSupportChatWorkspace ? ` ${styles.contentChatMobile}` : "")} data-it-content>
          {navigationRestricted ? (
            <section className={styles.accessDenied}>
              <span>ACCESS RESTRICTED</span>
              <h2>เมนูนี้ไม่อยู่ในสิทธิ์ของ IT Admin</h2>
              <p>IT Admin เห็นเฉพาะเมนูงานหลักที่ได้รับอนุญาต หากต้องดำเนินการส่วนนี้ให้ใช้บัญชี IT Support</p>
              <Link href="/it-admin/tenants">กลับไป Tenants / Stores</Link>
            </section>
          ) : children}
        </main>
      </div>
    </div>
    </ItAccessContext.Provider>
  );
}
