import { Plus } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import { For, Show, type ParentProps } from "solid-js";
import { usePreferences } from "../preferences/Preferences";
import { validatePreference } from "../preferences/storage";
import controls from "./Controls.module.css";
import styles from "./Shell.module.css";

const navigation = [
  { label: "Library", href: "/library" },
  { label: "Vocabulary", href: "/vocabulary" },
  { label: "Settings", href: "/settings" },
];
const flags = { "zh-CN": "/assets/flags/cn.png", "ko-KR": "/assets/flags/kr.png" };

export default function Shell(props: ParentProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const preferences = usePreferences();
  const reader = () => /^\/items\/[^/]+\/?$/i.test(location.pathname);
  const current = (href: string) =>
    location.pathname === href ||
    (href === "/library" &&
      (/^\/items(?:\/|$)/.test(location.pathname) || ["/", "/create"].includes(location.pathname)));

  return (
    <>
      <a class={styles.skip} href="#main">
        Skip to content
      </a>
      <Show when={!reader()}>
        <header class={styles.header}>
          <div class={styles.bar}>
            <a href="/library" class={styles.brand}>
              <span class={styles.mark} aria-hidden="true">
                ✿
              </span>
              TaoTale
            </a>
            <nav class={styles.nav} aria-label="Main navigation">
              <For each={navigation}>
                {(item) => (
                  <a href={item.href} aria-current={current(item.href) ? "page" : undefined}>
                    {item.label}
                  </a>
                )}
              </For>
            </nav>
            <div class={styles.language}>
              <img class={styles.flag} src={flags[preferences.language()]} alt="" />
              <select
                aria-label="Reading language"
                disabled={!preferences.languages()?.length}
                value={preferences.language()}
                onChange={(event) => {
                  const language = validatePreference("language", event.currentTarget.value);
                  preferences.changeLanguage(language);
                  if (location.pathname === "/library" || location.pathname === "/vocabulary")
                    navigate(`${location.pathname}?languageCode=${language}&page=1`);
                }}
              >
                <Show
                  when={preferences.languages()?.length}
                  fallback={
                    <option value={preferences.language()}>{preferences.language()}</option>
                  }
                >
                  <For each={preferences.languages()}>
                    {(language) => (
                      <option
                        value={language.code}
                        selected={language.code === preferences.language()}
                      >
                        {language.code}
                      </option>
                    )}
                  </For>
                </Show>
              </select>
              <Show when={preferences.languageError() || preferences.languages()?.length === 0}>
                <small role="status">
                  {preferences.languageError() ? "Languages unavailable" : "No enabled languages"}
                </small>
              </Show>
            </div>
            <Show when={location.pathname === "/library"}>
              <a class={[controls.primary, styles.newArticle]} href="/create">
                <Plus size={18} aria-hidden="true" /> New article
              </a>
            </Show>
          </div>
        </header>
      </Show>
      <main id="main" class={[styles.main, { [styles.readerMain]: reader() }]} tabindex={-1}>
        {props.children}
      </main>
    </>
  );
}
