import {
  BookText,
  FileInput,
  Layers,
  LibraryBig,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
} from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import { For, Show, createEffect, createSignal, onSettled, type ParentProps } from "solid-js";
import { usePreferences } from "../preferences/Preferences";
import { validatePreference } from "../preferences/storage";
import styles from "./Shell.module.css";

const languages = {
  "zh-CN": { name: "Mandarin Chinese", flag: "/assets/flags/cn.png" },
  "ko-KR": { name: "Korean", flag: "/assets/flags/kr.png" },
};
const compactMedia = "(max-width: 1000px)";

export default function Shell(props: ParentProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const [compact, setCompact] = createSignal(
    typeof window !== "undefined" && (window.matchMedia?.(compactMedia).matches ?? false),
  );
  const [sidebarOverride, setSidebarOverride] = createSignal<boolean>();
  const collapsed = () => sidebarOverride() ?? compact();
  let sidebarToggle!: HTMLButtonElement;

  onSettled(() => {
    const media = window.matchMedia?.(compactMedia);
    if (!media) return;
    const sync = () => setCompact(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  });

  createEffect(
    () => location.pathname,
    (path, previous) => {
      if (previous && path !== previous && compact()) setSidebarOverride(undefined);
    },
  );
  const focused = () => /^\/(items|practice)\/[^/]+\/?$/i.test(location.pathname);
  const libraryCurrent = () =>
    ["/", "/library", "/create"].includes(location.pathname) ||
    location.pathname.startsWith("/series/") ||
    location.pathname.startsWith("/items/");
  const nextTheme = () => (preferences.resolvedTheme() === "dark" ? "light" : "dark");
  const themeLabel = () => (nextTheme() === "light" ? "Light mode" : "Dark mode");

  return (
    <div
      class={[styles.shell, { [styles.readerShell]: focused() }]}
      data-compact={compact() ? "true" : undefined}
      data-collapsed={collapsed() ? "true" : "false"}
    >
      <a class={styles.skip} href="#main">
        Skip to content
      </a>
      <Show when={!focused()}>
        <aside
          id="site-sidebar"
          class={styles.sidebar}
          aria-label="TaoTale sidebar"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.defaultPrevented && compact() && !collapsed()) {
              setSidebarOverride(undefined);
              sidebarToggle.focus();
            }
          }}
        >
          <div class={styles.brandRow}>
            <a href="/library" class={styles.brand} aria-label="TaoTale" title="TaoTale">
              <span class={styles.mark} aria-hidden="true">
                <BookText size={20} />
              </span>
              <span class={styles.label}>TaoTale</span>
            </a>
            <button
              type="button"
              ref={sidebarToggle}
              class={["ui-button ui-button--quiet ui-button--icon", styles.collapse]}
              aria-controls="site-sidebar"
              aria-expanded={collapsed() ? "false" : "true"}
              aria-label={collapsed() ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed() ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setSidebarOverride(!collapsed())}
            >
              <Show when={collapsed()} fallback={<PanelLeftClose size={18} aria-hidden="true" />}>
                <PanelLeftOpen size={18} aria-hidden="true" />
              </Show>
            </button>
          </div>
          <div class={styles.language}>
            <label class={["ui-label--section", styles.languageLabel]} for="shell-language">
              Reading language
            </label>
            <div class={styles.languageControl}>
              <span class={styles.languageIcon} aria-hidden="true">
                <img src={languages[preferences.language()].flag} alt="" />
              </span>
              <select
                class="ui-select ui-select--full"
                id="shell-language"
                aria-label="Reading language"
                title={languages[preferences.language()].name}
                disabled={!preferences.languages()?.length || location.pathname === "/import"}
                value={preferences.language()}
                onChange={(event) => {
                  const language = validatePreference("language", event.currentTarget.value);
                  if (location.pathname === "/vocabulary") {
                    event.currentTarget.value = preferences.language();
                    navigate(`/vocabulary?languageCode=${language}&page=1`);
                    return;
                  }
                  preferences.changeLanguage(language);
                  if (location.pathname === "/library")
                    navigate(`${location.pathname}?languageCode=${language}&page=1`);
                }}
              >
                <Show
                  when={preferences.languages()?.length}
                  fallback={
                    <option value={preferences.language()}>
                      {languages[preferences.language()].name}
                    </option>
                  }
                >
                  <For each={preferences.languages()}>
                    {(language) => (
                      <option
                        value={language.code}
                        selected={language.code === preferences.language()}
                      >
                        {language.displayName}
                      </option>
                    )}
                  </For>
                </Show>
              </select>
            </div>
            <Show when={preferences.languageError() || preferences.languages()?.length === 0}>
              <small class={styles.languageStatus} role="status">
                {preferences.languageError() ? "Languages unavailable" : "No enabled languages"}
              </small>
            </Show>
          </div>
          <nav class={styles.nav} aria-label="Main navigation">
            <a
              class="ui-button ui-button--quiet ui-button--toggle"
              href="/library"
              aria-current={libraryCurrent() ? "page" : undefined}
              aria-label="Library"
              title="Library"
            >
              <LibraryBig size={19} aria-hidden="true" />
              <span class={styles.label}>Library</span>
            </a>
            <a
              class="ui-button ui-button--quiet ui-button--toggle"
              href="/vocabulary"
              aria-current={location.pathname === "/vocabulary" ? "page" : undefined}
              aria-label="Vocabulary"
              title="Vocabulary"
            >
              <BookText size={19} aria-hidden="true" />
              <span class={styles.label}>Vocabulary</span>
            </a>
            <a
              class="ui-button ui-button--quiet ui-button--toggle"
              href="/practice"
              aria-current={/^\/practice\/?$/.test(location.pathname) ? "page" : undefined}
              aria-label="Practice"
              title="Practice"
            >
              <Layers size={19} aria-hidden="true" />
              <span class={styles.label}>Practice</span>
            </a>
            <a
              class="ui-button ui-button--quiet ui-button--toggle"
              href="/import"
              aria-current={location.pathname === "/import" ? "page" : undefined}
              aria-label="Import"
              title="Import"
            >
              <FileInput size={19} aria-hidden="true" />
              <span class={styles.label}>Import</span>
            </a>
            <a
              class={["ui-button ui-button--quiet ui-button--toggle", styles.settings]}
              href="/settings"
              aria-current={location.pathname === "/settings" ? "page" : undefined}
              aria-label="Settings"
              title="Settings"
            >
              <Settings size={19} aria-hidden="true" />
              <span class={styles.label}>Settings</span>
            </a>
          </nav>
          <div class={styles.theme}>
            <button
              type="button"
              class="ui-button ui-button--quiet"
              aria-label={themeLabel()}
              title={themeLabel()}
              onClick={() => preferences.changeTheme(nextTheme())}
            >
              <Show when={nextTheme() === "light"} fallback={<Moon size={19} aria-hidden="true" />}>
                <Sun size={19} aria-hidden="true" />
              </Show>
              <span class={styles.label}>{themeLabel()}</span>
            </button>
          </div>
        </aside>
      </Show>
      <main id="main" class={[styles.main, { [styles.readerMain]: focused() }]} tabindex={-1}>
        {props.children}
      </main>
    </div>
  );
}
