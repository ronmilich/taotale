import {
  createDeferred,
  createMemo,
  createSignal,
  onCleanup,
  refresh,
  type Accessor,
} from "solid-js";
import {
  ApiError,
  draftAudioURLs,
  generateDraft,
  generatePreview,
  generateRevision,
  getDraftGeneration,
  getPreview,
  getRevision,
  listVoices,
  previewAudioURLs,
  revisionAudioURLs,
  type Item,
  type PreviewInput,
  type Voice,
  type WorkingRevision,
} from "../../api/client";
import { refreshRequest, requestSignal } from "../../api/reactive";
import { usePreferences } from "../../preferences/Preferences";
import { speechRates, type SpeechRate } from "../../preferences/storage";
import type { DraftFields } from "./draft";

type SavedTarget =
  | { kind: "draft"; itemId: string; version: number }
  | { kind: "revision"; itemId: string; revisionId: string; version: number };
type Target = SavedTarget | { kind: "preview"; inputs: PreviewInput };
type Attempt = { key: string; target: Target };
type Job = Target & { id: string };
type AudioStatus = Item["audioStatus"] | "EXPIRED";
type Observation = {
  job: Job;
  status: AudioStatus;
  assetId?: string | null;
  error?: string | null;
  expiresAt?: string;
  active?: boolean;
};

export const audioStatusLabel: Record<AudioStatus, string> = {
  NOT_GENERATED: "Not generated",
  PENDING: "Pending",
  PROCESSING: "Processing",
  READY: "Ready",
  FAILED: "Failed",
  OUTDATED: "Outdated",
  EXPIRED: "Preview expired or claimed",
};

const pollInterval = 1000;
const pollLimit = 120_000;

function matches(left: PreviewInput | undefined, right: PreviewInput) {
  return (
    left?.languageCode === right.languageCode &&
    left.voiceId === right.voiceId &&
    left.speakingRate === right.speakingRate &&
    left.sourceText === right.sourceText
  );
}

function savedTarget(item: Item | WorkingRevision): SavedTarget {
  return "itemId" in item
    ? { kind: "revision", itemId: item.itemId, revisionId: item.id, version: item.version }
    : { kind: "draft", itemId: item.id, version: item.version };
}

type PollReading = {
  job: Job;
  observation?: Observation;
  message?: string;
};

function waitForPoll(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(finish, delay);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
  });
}

async function* observeJob(
  job: Job,
  disposed: AbortSignal,
  observation?: Observation,
): AsyncGenerator<PollReading> {
  const signal = AbortSignal.any([disposed, AbortSignal.timeout(pollLimit)]);
  while (!signal.aborted) {
    try {
      const result =
        job.kind === "draft"
          ? await getDraftGeneration(job.itemId, job.id, signal)
          : job.kind === "revision"
            ? await getRevision(job.itemId, job.revisionId, signal)
            : await getPreview(job.id, signal);
      if (signal.aborted) break;
      if (
        "audioStatus" in result &&
        (job.kind !== "revision" ||
          result.version !== job.version ||
          result.audioGenerationId !== job.id)
      ) {
        yield { job, observation: { job, status: "OUTDATED" } };
        return;
      }

      const status = "audioStatus" in result ? result.audioStatus : result.status;
      const lifecycle = "jobStatus" in result ? result.jobStatus : status;
      const expiresAt = "expiresAt" in result ? result.expiresAt : undefined;
      const active = lifecycle === "PENDING" || lifecycle === "PROCESSING";
      observation = {
        job,
        status,
        assetId: result.audioAssetId,
        error: result.errorCode,
        expiresAt,
        active,
      };
      yield { job, observation };
      if (!active) {
        if (expiresAt) {
          await waitForPoll(Math.max(0, Date.parse(expiresAt) - Date.now()), disposed);
          if (!disposed.aborted) yield { job, observation: { job, status: "EXPIRED" } };
        }
        return;
      }
    } catch (error) {
      if (signal.aborted) break;
      if (error instanceof ApiError && error.status < 500) {
        yield {
          job,
          observation: { job, status: error.code === "PREVIEW_NOT_FOUND" ? "EXPIRED" : "FAILED" },
        };
        return;
      }
      yield { job, observation, message: "Connection lost. Checking audio status…" };
    }
    await waitForPoll(pollInterval, signal);
  }

  if (!disposed.aborted)
    yield { job, observation, message: "Status checking paused. Check audio status to continue." };
}

export function useDraftAudio(options: {
  enabled: Accessor<boolean>;
  item: Accessor<Item | WorkingRevision | null>;
  values: Accessor<Pick<DraftFields, "languageCode" | "sourceText" | "speakingRate" | "voiceId">>;
  synthesisChanged: Accessor<boolean>;
  editingBlocked: Accessor<boolean>;
  setSpeech: (voiceId: string | null, speakingRate: SpeechRate | null) => void;
  review?: () => void;
}) {
  const preferences = usePreferences();
  const language = () => (options.enabled() ? options.values().languageCode : "");
  const catalog = createDeferred<
    { code: PreviewInput["languageCode"]; items?: Voice[]; error?: string } | undefined
  >(
    () => {
      const code = language();
      if (!code) return;
      return listVoices(code, requestSignal()).then(
        ({ items }) => ({ code, items: items.filter((voice) => voice.languageCode === code) }),
        (error: unknown) => ({
          code,
          error:
            error instanceof ApiError && error.code === "TTS_UNAVAILABLE"
              ? "Speech synthesis is unavailable. Check the provider configuration and try again."
              : "Could not load speech voices.",
        }),
      );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const voices = createMemo(() => {
    const available = catalog();
    return available?.code === language() ? available?.items : undefined;
  });
  const selection = createMemo(() => {
    const values = options.values();
    const available = voices();
    if (!values.languageCode || !available?.length) return;
    const preferred = options.item() ? undefined : preferences.speech(values.languageCode);
    const voice = values.voiceId
      ? available.find((entry) => entry.voiceId === values.voiceId)
      : (available.find((entry) => entry.voiceId === preferred?.voiceId) ?? available[0]);
    if (!voice) return;
    const rates = speechRates.filter((rate) => voice.speakingRates.includes(rate));
    const desired = values.speakingRate ?? preferred?.speakingRate ?? 1;
    const rate = rates.includes(desired) ? desired : rates.includes(1) ? 1 : rates[0];
    return { voice, rate, rates };
  });
  const inputs = createMemo<PreviewInput | undefined>(() => {
    const chosen = selection();
    const code = language();
    if (!chosen || !code || chosen.rate === undefined) return;
    return {
      languageCode: code,
      sourceText: options.values().sourceText,
      voiceId: chosen.voice.voiceId,
      speakingRate: chosen.rate,
    };
  });

  function changeSpeech(voiceId: string, rate: SpeechRate) {
    const code = language();
    const voice = voices()?.find((entry) => entry.voiceId === voiceId);
    if (!code || !voice) return;
    const speakingRate = voice.speakingRates.includes(rate)
      ? rate
      : speechRates.find((entry) => voice.speakingRates.includes(entry));
    if (speakingRate === undefined) return;
    const item = options.item();
    options.setSpeech(
      item?.voiceId === null && voiceId === voices()?.[0]?.voiceId ? null : voiceId,
      item?.speakingRate === null && speakingRate === 1 ? null : speakingRate,
    );
    preferences.changeSpeech(code, { voiceId, speakingRate });
  }

  const [accepted, setAccepted] = createSignal<Job>();
  const [attempt, setAttempt] = createSignal<Attempt>();
  const [submitting, setSubmitting] = createSignal(false);
  const [actionError, setActionError] = createSignal("");
  const [released, setReleased] = createSignal<Job>();
  let request: AbortController | undefined;

  const job = createMemo<Job | undefined>(() => {
    if (!options.enabled()) return;
    const item = options.item();
    const local = accepted();
    if (!item) return local?.kind === "preview" ? local : undefined;
    const target = savedTarget(item);
    if (
      local?.kind !== "preview" &&
      local?.itemId === target.itemId &&
      local.version === target.version &&
      (target.kind === "draft"
        ? local.kind === "draft"
        : local.kind === "revision" && local.revisionId === target.revisionId)
    )
      return local;
    return item.audioGenerationId ? { ...target, id: item.audioGenerationId } : undefined;
  });
  const poll = createDeferred<PollReading | undefined>(
    (previous) => {
      const current = job();
      if (current)
        return observeJob(
          current,
          requestSignal(),
          previous?.job === current ? previous.observation : undefined,
        );
    },
    { loadingValue: undefined, ssrSource: "client" },
  );
  const observed = createMemo(() => {
    const current = job();
    if (current && released() === current)
      return { job: current, status: "EXPIRED" } as Observation;
    const reading = poll();
    return reading?.job === current ? reading?.observation : undefined;
  });
  const fallbackStatus = createMemo(() => {
    const item = options.item();
    const current = job();
    if (item && item.audioGenerationId === current?.id) return item.audioStatus;
    return current ? "PENDING" : "NOT_GENERATED";
  });
  const status = createMemo<AudioStatus>(() => {
    const latest = observed()?.status ?? fallbackStatus();
    const current = job();
    if (
      latest === "READY" &&
      (current?.kind === "preview"
        ? !matches(inputs(), current.inputs)
        : options.synthesisChanged())
    )
      return "OUTDATED";
    return latest;
  });
  const active = createMemo(() => {
    const latest = observed();
    return latest
      ? Boolean(latest.active)
      : fallbackStatus() === "PENDING" || fallbackStatus() === "PROCESSING";
  });
  const assetId = createMemo(() => {
    if (status() !== "READY") return;
    const current = job();
    const item = options.item();
    return (
      observed()?.assetId ?? (current?.id === item?.audioGenerationId ? item?.audioAssetId : null)
    );
  });
  const media = createMemo(() => {
    const asset = assetId();
    const current = job();
    if (!asset || !current) return;
    switch (current.kind) {
      case "preview":
        return previewAudioURLs(current.id);
      case "revision":
        return revisionAudioURLs(current.itemId, current.revisionId, asset);
      case "draft":
        return draftAudioURLs(current.itemId, asset);
    }
  });

  const canGenerate = createMemo(() => {
    const source = options.values().sourceText;
    return (
      Boolean(inputs()) &&
      /[\p{L}\p{N}]/u.test(source) &&
      source.length <= 1500 &&
      source.isWellFormed() &&
      !(options.item() && options.synthesisChanged()) &&
      !options.editingBlocked() &&
      !submitting() &&
      !active() &&
      !attempt()
    );
  });

  async function submit(intent: Attempt) {
    if (request) return;
    const controller = new AbortController();
    request = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    setAttempt(intent);
    setSubmitting(true);
    setActionError("");
    try {
      const target = intent.target;
      const receipt =
        target.kind === "draft"
          ? await generateDraft(target.itemId, target.version, intent.key, signal)
          : target.kind === "revision"
            ? await generateRevision(
                target.itemId,
                target.revisionId,
                target.version,
                intent.key,
                signal,
              )
            : await generatePreview(target.inputs, intent.key, signal);
      if (controller.signal.aborted) return;
      setAccepted({ ...target, id: receipt.generationId });
      setAttempt(undefined);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status < 500 || error.code === "TTS_UNAVAILABLE")) {
        setAttempt(undefined);
        if (error.code === "VERSION_CONFLICT") options.review?.();
        setActionError(
          error.code === "VERSION_CONFLICT" && intent.target.kind === "draft"
            ? "The saved draft changed. Reopen it before generating audio."
            : error.message,
        );
      } else {
        setActionError(
          "Could not confirm the generation request. Recover it to check the original outcome.",
        );
      }
    } finally {
      if (request === controller) {
        request = undefined;
        setSubmitting(false);
      }
    }
  }

  function generate() {
    const currentInputs = inputs();
    if (!canGenerate() || !currentInputs) return;
    const item = options.item();
    const target: Target = item ? savedTarget(item) : { kind: "preview", inputs: currentInputs };
    void submit({ target, key: crypto.randomUUID() });
  }

  function recover() {
    const previous = attempt();
    if (previous && !options.editingBlocked()) void submit(previous);
  }

  function reset() {
    request?.abort();
    request = undefined;
    setAttempt(undefined);
    setAccepted(undefined);
    setSubmitting(false);
    setActionError("");
  }
  onCleanup(() => {
    request?.abort();
    request = undefined;
  });

  function claimablePreview() {
    const current = job();
    const view = observed();
    return current?.kind === "preview" &&
      status() === "READY" &&
      view?.assetId &&
      view.expiresAt &&
      Date.parse(view.expiresAt) > Date.now()
      ? current.id
      : undefined;
  }

  function releasePreview() {
    const current = job();
    if (current?.kind === "preview") setReleased(current);
  }

  return {
    voices,
    voiceError: () => {
      const available = catalog();
      return available?.code === language() ? available?.error : undefined;
    },
    selection,
    inputs,
    retryVoices: () => refreshRequest(catalog),
    changeSpeech,
    status,
    assetId,
    media,
    submitting,
    actionError,
    pollError: () => {
      const reading = poll();
      return reading?.job === job() ? reading?.message : undefined;
    },
    active,
    errorCode: () => observed()?.error,
    checkStatus: () => {
      void refresh(poll).catch(() => {});
    },
    needsRecovery: () => Boolean(attempt()),
    canGenerate,
    generate,
    recover,
    reset,
    claimablePreview,
    releasePreview,
  };
}
