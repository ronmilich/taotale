import { ArrowLeft, BookOpen, Clock3, Plus } from "@lucide/solid";
import { Title } from "@solidjs/meta";
import {
  For,
  Show,
  action,
  createDeferred,
  createEffect,
  createMemo,
  createOptimistic,
  createSignal,
  createUniqueId,
  flush,
  isPending,
  onCleanup,
  onSettled,
  refresh,
} from "solid-js";
import {
  draftAudioURLs,
  getItem,
  getItemVocabulary,
  patchVocabulary,
  type Item,
  type ItemVocabulary,
  type VocabularyAnnotation,
  type VocabularyDetail,
  type VocabularyStatus,
} from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import { usePreferences } from "../../preferences/Preferences";
import type { Language, ToolbarPatch } from "../../preferences/storage";
import ReadingStatusControl from "../library/ReadingStatusControl";
import { useLibraryReturn } from "../library/return";
import { useReadingStatus } from "../library/useReadingStatus";
import TopicChip from "../topics/TopicChip";
import { useTopics } from "../topics/TopicsProvider";
import { annotateRuns, sameAnnotations, verifiedAnnotations } from "./annotations";
import styles from "./ReaderArticle.module.css";
import ReaderActions from "./ReaderActions";
import ReaderToolbar from "./ReaderToolbar";
import ReaderPlayer, { type Recording, type Seek } from "./ReaderPlayer";
import ReaderVocabulary from "./ReaderVocabulary";
import { createSelectionLookup } from "../selectionLookup";
import { SeriesHeader, SeriesFooter } from "./SeriesNavigation";
import { formatTime, playbackResumeKey } from "./playback";
import { readTranscriptSelection, selectionError, type TranscriptSelection } from "./selection";
import { transcriptRuns } from "./transcript";

type VocabularyStatusChange = { id: string; status: VocabularyStatus };

function withVocabularyStatus(view: ItemVocabulary, change: VocabularyStatusChange) {
  return {
    ...view,
    items: view.items.map((entry) =>
      entry.id === change.id ? { ...entry, status: change.status } : entry,
    ),
  };
}

export default function ReaderArticle(props: {
  title: string;
  description?: string | null;
  language: Language;
  source: string;
  item?: Item;
}) {
  const [mediaFailed, setMediaFailed] = createSignal(false);
  const [retrying, setRetrying] = createSignal(false);
  const [recovered, setRecovered] = createSignal<Item["transcript"]>();
  const [recordingChanged, setRecordingChanged] = createSignal(false);
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  // A retry may repair timing data. Never mix a new revision with the mounted
  // text or replace the navigation snapshot, Notes or manual status override.
  async function retryMedia() {
    const item = props.item;
    if (!item || retrying()) return;
    setRetrying(true);
    try {
      const latest = await getItem(
        item.id,
        AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      );
      if (lifetime.signal.aborted) return;
      if (
        latest.id !== item.id ||
        latest.status !== "published" ||
        latest.sourceText !== item.sourceText ||
        latest.audioAssetId !== item.audioAssetId
      ) {
        setRecordingChanged(true);
        return;
      }
      if (latest.audioStatus === "READY" && latest.transcript) {
        setRecovered(latest.transcript);
        setMediaFailed(false);
      }
    } catch {
      // Keep reading and allow another retry.
    } finally {
      if (!lifetime.signal.aborted) setRetrying(false);
    }
  }
  const reading = useReadingStatus(() => props.item);
  const libraryReturn = useLibraryReturn();
  const library = () => libraryReturn(`/library?languageCode=${props.language}`);
  const [active, setActive] = createSignal(-1);
  const activeSegments = createSelectionLookup(() => (active() < 0 ? [] : [active()]));
  const [seek, setSeek] = createSignal<Seek>();
  const [selection, setSelection] = createSignal<TranscriptSelection>();
  const [selectionPosition, setSelectionPosition] = createSignal<{
    left: number;
    top: number;
    above: boolean;
  }>();
  const [collection, setCollection] = createSignal<TranscriptSelection>();
  const [vocabularyOpen, setVocabularyOpen] = createSignal(false);
  const panelId = createUniqueId();
  let vocabularyButton!: HTMLButtonElement;
  const preferences = usePreferences();
  const topics = useTopics();
  const articleTopics = createMemo(() =>
    topics.items()?.filter((topic) => props.item?.topicIds.includes(topic.id)),
  );
  const invalidSelection = () => {
    const current = selection();
    return current ? selectionError(current.text, props.language) : "";
  };
  const [hasSelection, setHasSelection] = createSignal(false);
  const [selecting, setSelecting] = createSignal(false);
  const [hoveredWord, setHoveredWord] = createSignal<{
    id: string;
    left: number;
    top: number;
    above: boolean;
  }>();
  const vocabulary = createDeferred<
    | {
        view?: ItemVocabulary;
        failed?: boolean;
      }
    | undefined
  >(
    (previous) => {
      const item = props.item;
      if (!item || (!item.automaticVocabularyMatching && !vocabularyOpen())) return previous;
      return getItemVocabulary(item.id, requestSignal(15_000)).then(
        (view) => ({ view }),
        () => ({ view: previous?.view, failed: true }),
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const [projection, setProjection] = createSignal<ReturnType<typeof vocabulary>>((previous) => {
    const result = vocabulary();
    return result?.failed && previous?.view ? { ...result, view: previous.view } : result;
  });
  const [statusChange, setStatusChange] = createOptimistic<VocabularyStatusChange>();
  const updateStatus = action(function* (id: string, status: VocabularyStatus) {
    setStatusChange({ id, status });
    const saved: VocabularyDetail = yield patchVocabulary(id, { status });
    setProjection((current) =>
      current?.view
        ? { ...current, view: withVocabularyStatus(current.view, { id, status: saved.status }) }
        : current,
    );
    yield refresh(vocabulary);
  });
  const reloadVocabulary = () => refreshRequest(vocabulary);
  const display = createMemo(() => preferences.reader.vocabularyDisplay);
  const toolbar = () => preferences.reader.toolbar;
  let transcript!: HTMLDivElement;
  let paper!: HTMLDivElement;
  let dock: HTMLElement | undefined;
  const timing = () => recovered() ?? props.item?.transcript;
  const runs = createMemo(() => transcriptRuns(props.source, timing()));
  const textRuns = createMemo(() => runs() ?? [{ text: props.source }]);
  const view = createMemo(() => {
    const confirmed = projection()?.view;
    const change = statusChange();
    return confirmed && change ? withVocabularyStatus(confirmed, change) : confirmed;
  });
  const proposed = createMemo(() => verifiedAnnotations(props.source, view()));
  const [annotations, setAnnotations] = createSignal<VocabularyAnnotation[]>([], {
    equals: sameAnnotations,
  });
  const parts = createMemo(() => annotateRuns(textRuns(), annotations()));
  const decorated = createMemo(() => {
    const current = view();
    const filter = display();
    const words = new Map<string, ItemVocabulary["items"][number]>();
    if (current?.sourceText === props.source) {
      for (const word of current.items) {
        if (filter === "both" || word.status.toLowerCase() === filter) {
          words.set(word.id, word);
        }
      }
    }
    return words;
  });
  const tooltipWord = createMemo(
    () => toolbar().showVocabulary && decorated().get(hoveredWord()?.id ?? ""),
  );
  const clearTooltip = () => setHoveredWord(undefined);

  function visibleAnchor() {
    if (runs()) {
      return Array.from(transcript.querySelectorAll("[data-segment-index]")).find(
        (node) => node.getBoundingClientRect().bottom > 0,
      );
    }
    // Paragraphs can cross annotation boundaries. Measure them without splitting any words.
    const walker = document.createTreeWalker(transcript, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    range.setStart(transcript, 0);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent!;
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== "\n") continue;
        range.setEnd(node, i + 1);
        if (range.getBoundingClientRect().bottom > 0) return range;
        range.collapse(false);
      }
    }
    range.setEnd(transcript, transcript.childNodes.length);
    return range;
  }

  function changeToolbar(patch: ToolbarPatch) {
    clearTooltip();
    if (patch.showVocabulary !== undefined || transcript.getBoundingClientRect().top >= 0) {
      preferences.changeReader({ toolbar: patch });
      return;
    }
    // Measure both sides of the reflow in this event, before another scroll or navigation.
    const anchor = visibleAnchor();
    const top = anchor?.getBoundingClientRect().top;
    preferences.changeReader({ toolbar: patch });
    if (anchor && top !== undefined && top < window.innerHeight) {
      flush();
      if (transcript.isConnected)
        window.scrollBy({ top: anchor.getBoundingClientRect().top - top, behavior: "instant" });
    }
  }

  function transcriptSelection(selection: Selection | null) {
    return Boolean(
      transcript &&
      selection &&
      !selection.isCollapsed &&
      selection.rangeCount &&
      selection.getRangeAt(0).intersectsNode(transcript),
    );
  }
  createEffect(
    () => [proposed(), hasSelection() || selecting()] as const,
    ([next, held]) => {
      if (!held && !transcriptSelection(window.getSelection())) setAnnotations(next);
    },
  );
  const recording = createMemo<Recording | undefined>(() => {
    const item = props.item;
    const data = timing();
    if (!item?.audioAssetId || (item.audioStatus !== "READY" && !recovered()) || !data || !runs())
      return;
    return {
      ...draftAudioURLs(item.id, item.audioAssetId),
      assetId: item.audioAssetId,
      transcript: data,
      resumeKey: playbackResumeKey(item.id, item.audioAssetId),
    };
  });
  let origin: { x: number; y: number } | undefined;
  let pointerSegment: HTMLElement | undefined;
  let dragged = false;
  let pendingClick: number | undefined;
  function cancelClick() {
    window.clearTimeout(pendingClick);
    pendingClick = undefined;
  }
  function releasePointer() {
    if (pointerSegment && seek()) pointerSegment.tabIndex = 0;
    pointerSegment = undefined;
    origin = undefined;
    setSelecting(false);
  }
  function updateSelection() {
    const native = window.getSelection();
    const current = readTranscriptSelection(transcript, props.source, native);
    setSelection(current);
    setHasSelection(transcriptSelection(native));
    setSelectionPosition(undefined);
    if (!current || !native) return;
    clearTooltip();
    const range = native.getRangeAt(0);
    const rects = Array.from(range.getClientRects()).filter(({ width, height }) => width && height);
    const backwards =
      native.focusNode === range.startContainer && native.focusOffset === range.startOffset;
    const rect = backwards ? rects[0] : rects.at(-1);
    if (!rect) return;
    const bounds = paper.getBoundingClientRect();
    const above = rect.top >= 104;
    const x = (rect.left + rect.right) / 2;
    const edge = selectionError(current.text, props.language)
      ? Math.min(144, window.innerWidth * 0.45)
      : 60;
    setSelectionPosition({
      left: Math.max(edge, Math.min(x, window.innerWidth - edge)) - bounds.left - paper.clientLeft,
      top: (above ? rect.top : rect.bottom) - bounds.top - paper.clientTop,
      above,
    });
  }
  function collect() {
    const current = selection();
    if (!current || invalidSelection()) return;
    setCollection(current);
    window.getSelection()?.removeAllRanges();
    updateSelection();
  }
  function closeVocabulary() {
    setVocabularyOpen(false);
    vocabularyButton.focus();
  }
  function toggleVocabulary() {
    if (vocabularyOpen()) {
      closeVocabulary();
      return;
    }
    setVocabularyOpen(true);
    flush();
    const panel = document.getElementById(panelId);
    if (!panel || panel.hidden) return;
    panel.focus({ preventScroll: true });
    if (getComputedStyle(panel).position === "static") {
      panel.scrollIntoView({ block: "nearest" });
    }
  }
  onSettled(() => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    function cancel() {
      cancelClick();
      dragged = true;
      releasePointer();
    }
    window.addEventListener("pointerup", releasePointer, options);
    window.addEventListener("pointercancel", cancel, options);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("resize", clearTooltip, options);
    transcript.addEventListener("pointerover", showWordTooltip, options);
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          if (selection()) {
            window.getSelection()?.removeAllRanges();
            updateSelection();
          }
          clearTooltip();
        }
      },
      options,
    );
    if (props.item) {
      setVocabularyOpen(preferences.reader.showVocabularyDetails);
      document.addEventListener("selectionchange", updateSelection, options);
      const layout = new ResizeObserver(() => {
        if (selection()) updateSelection();
      });
      layout.observe(transcript);
      listeners.signal.addEventListener("abort", () => layout.disconnect());
    }
    return () => {
      cancelClick();
      listeners.abort();
    };
  });
  function showWordTooltip(event: PointerEvent) {
    if (!toolbar().showVocabulary) return;
    const word = (event.target as Element).closest<HTMLElement>("[data-vocabulary-status]");
    const id = word?.dataset.vocabularyId;
    if (
      !word ||
      !id ||
      event.pointerType === "touch" ||
      event.buttons ||
      transcriptSelection(window.getSelection())
    ) {
      clearTooltip();
      return;
    }
    const line =
      Array.from(word.getClientRects()).find(
        (rect) => event.clientY >= rect.top && event.clientY <= rect.bottom,
      ) ?? word.getBoundingClientRect();
    const above = line.top >= 144;
    const bounds = paper.getBoundingClientRect();
    const halfWidth = Math.min(window.innerWidth * 0.4, 144);
    const center = Math.max(halfWidth, Math.min(event.clientX, window.innerWidth - halfWidth));
    setHoveredWord({
      id,
      left: center - bounds.left - paper.clientLeft,
      top: (above ? line.top : line.bottom) - bounds.top - paper.clientTop,
      above,
    });
  }
  function seekSegment(index: number) {
    const segment = recording()?.transcript.segments[index];
    if (segment && !mediaFailed() && !window.getSelection()?.toString()) seek()?.(segment.startMs);
  }

  return (
    <article
      class={[styles.shell, { [styles.withPlayer]: Boolean(props.item) }]}
      data-vocabulary-open={vocabularyOpen() ? "true" : undefined}
    >
      <Title>{props.title} · TaoTale</Title>
      <a class={styles.back} href={library()}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to Library
      </a>
      <div class={styles.workspace}>
        <div class={styles.paper} ref={paper}>
          <Show when={props.item?.seriesContext}>
            {(context) => <SeriesHeader context={context()} library={library()} />}
          </Show>
          <header class={styles.intro}>
            <div class={styles.titleBlock}>
              <h1>{props.title}</h1>
              <Show when={props.item}>
                <div class={styles.metadata}>
                  <span>{props.language === "zh-CN" ? "Mandarin" : "Korean"}</span>
                  <ReadingStatusControl control={reading} />
                  <Show when={props.item?.difficulty}>
                    {(level) => <span class={styles.difficulty}>{level()}</span>}
                  </Show>
                  <For each={articleTopics()}>
                    {(topic) => <TopicChip name={topic.name} colors={topic.colors} />}
                  </For>
                  <Show when={recording()}>
                    {(asset) => (
                      <span class={styles.duration}>
                        <Clock3 size={14} aria-hidden="true" />
                        {formatTime(asset().transcript.durationMs)}
                      </span>
                    )}
                  </Show>
                </div>
              </Show>
              <Show when={props.description}>
                <p>{props.description}</p>
              </Show>
            </div>
            <Show when={props.item}>
              {(item) => (
                <>
                  <ReaderActions item={item()} download={seek() && recording()?.download} />
                  <button
                    ref={vocabularyButton}
                    type="button"
                    class={[
                      "ui-button ui-button--quiet ui-button--toggle ui-button--icon",
                      styles.icon,
                    ]}
                    aria-label="Article vocabulary"
                    title="Article vocabulary"
                    aria-expanded={vocabularyOpen() ? "true" : "false"}
                    aria-controls={panelId}
                    onClick={toggleVocabulary}
                  >
                    <BookOpen size={19} aria-hidden="true" />
                  </button>
                </>
              )}
            </Show>
            <ReaderToolbar
              change={changeToolbar}
              dockTop={() => dock?.getBoundingClientRect().top ?? window.innerHeight}
            />
          </header>
          <div
            ref={transcript}
            class={styles.transcript}
            lang={props.language}
            data-face={toolbar().fontFamily}
            data-vocabulary={toolbar().showVocabulary ? "shown" : "hidden"}
            style={{
              "--reader-size": toolbar().fontSize + "px",
              "--reader-weight": String(toolbar().fontWeight),
              "--reader-leading": String(toolbar().lineHeight),
            }}
            role="region"
            aria-label="Transcript"
            onPointerDown={(event) => {
              clearTooltip();
              cancelClick();
              releasePointer();
              setSelecting(true);
              origin = { x: event.clientX, y: event.clientY };
              // Chromium starts a focus gesture on tabbable spans, suppressing native text selection.
              pointerSegment =
                (event.target as Element).closest<HTMLElement>("[data-segment-index][tabindex]") ??
                undefined;
              pointerSegment?.removeAttribute("tabindex");
              dragged =
                !event.isPrimary ||
                event.button !== 0 ||
                event.shiftKey ||
                Boolean(window.getSelection()?.toString());
            }}
            onPointerMove={(event) => {
              if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4)
                dragged = true;
            }}
            onPointerLeave={() => {
              clearTooltip();
              if (origin) dragged = true;
            }}
          >
            <For each={textRuns()}>
              {(run, i) => {
                const text = (
                  <For each={parts()[i()]}>
                    {(part) =>
                      part.vocabularyId ? (
                        <span
                          data-vocabulary-id={part.vocabularyId}
                          data-vocabulary-status={decorated().get(part.vocabularyId)?.status}
                        >
                          {part.text}
                        </span>
                      ) : (
                        part.text
                      )
                    }
                  </For>
                );
                return run.segmentIndex === undefined ? (
                  text
                ) : (
                  <span
                    data-segment-index={run.segmentIndex}
                    data-active={activeSegments[run.segmentIndex] ? "true" : undefined}
                    role={seek() ? "button" : undefined}
                    tabindex={seek() ? 0 : undefined}
                    onClick={(event) => {
                      if (event.shiftKey || event.detail > 1) return;
                      if (event.detail === 0) seekSegment(run.segmentIndex!);
                      else if (!dragged) {
                        // Give a second press time to begin word selection within the seek budget.
                        pendingClick = window.setTimeout(() => seekSegment(run.segmentIndex!), 90);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (seek() && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        seekSegment(run.segmentIndex!);
                      }
                    }}
                  >
                    {text}
                  </span>
                );
              }}
            </For>
          </div>
          <Show when={props.item?.seriesContext}>
            {(context) => <SeriesFooter context={context()} library={library()} />}
          </Show>
          <Show when={!selecting() && !collection() && selectionPosition()}>
            {(position) => (
              <div
                class={styles.selectionPopup}
                data-above={position().above ? "true" : undefined}
                style={{
                  "--tooltip-x": `${position().left}px`,
                  "--tooltip-y": `${position().top}px`,
                }}
              >
                <Show
                  when={!invalidSelection()}
                  fallback={<p role="status">{invalidSelection()}</p>}
                >
                  <button
                    type="button"
                    class={["ui-button ui-button--compact", styles.selectionAction]}
                    aria-label="Add word to vocabulary"
                    onPointerDown={(event) => {
                      if (event.button === 0) event.preventDefault();
                    }}
                    onClick={collect}
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add word
                  </button>
                </Show>
              </div>
            )}
          </Show>
          <Show when={tooltipWord()}>
            {(word) => (
              <div
                role="tooltip"
                class={styles.wordTooltip}
                data-above={hoveredWord()?.above ? "true" : undefined}
                style={{
                  "--tooltip-x": `${hoveredWord()?.left}px`,
                  "--tooltip-y": `${hoveredWord()?.top}px`,
                }}
              >
                <div class={styles.wordTooltipHeading}>
                  <strong lang={props.language}>{word().word}</strong>
                  <Show when={word().reading}>
                    <span>{word().reading}</span>
                  </Show>
                </div>
                <Show when={word().meaning}>
                  <span>{word().meaning}</span>
                </Show>
              </div>
            )}
          </Show>
        </div>
        <Show when={props.item}>
          {(item) => (
            <ReaderVocabulary
              item={item()}
              id={panelId}
              open={vocabularyOpen()}
              close={closeVocabulary}
              collection={collection()}
              closeCollection={() => setCollection(undefined)}
              topics={topics}
              view={view()}
              loading={vocabulary() === undefined || isPending(vocabulary)}
              failed={projection()?.failed === true}
              reload={reloadVocabulary}
              pendingId={statusChange()?.id}
              updateStatus={updateStatus}
            />
          )}
        </Show>
      </div>
      <Show when={props.item}>
        <section ref={dock} class={styles.dock} aria-label="Article audio">
          <div class={styles.player}>
            <Show
              when={!mediaFailed() && recording()}
              keyed
              fallback={
                <>
                  <p role="status">
                    {recordingChanged()
                      ? "The recording changed. Reload to read the latest version."
                      : "Audio unavailable. You can keep reading."}
                  </p>
                  <Show when={!recordingChanged()}>
                    <button
                      type="button"
                      class="ui-button"
                      disabled={retrying()}
                      onClick={() => void retryMedia()}
                    >
                      {retrying() ? "Retrying…" : "Retry"}
                    </button>
                  </Show>
                </>
              }
            >
              {(asset) => (
                <ReaderPlayer
                  recording={asset}
                  onAdvanced={() => reading.automatic("in_progress", asset.assetId)}
                  onEnded={() => reading.automatic("completed", asset.assetId)}
                  onSegment={setActive}
                  onSeekable={(action) => setSeek(() => action)}
                  onError={() => setMediaFailed(true)}
                />
              )}
            </Show>
          </div>
        </section>
      </Show>
    </article>
  );
}
