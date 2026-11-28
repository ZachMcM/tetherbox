import { useCallback, useEffect, useRef, useState } from "react";
import { MicIcon } from "lucide-react";
import { InputGroupButton } from "@tetherbox/ui/components/input-group";

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionEventMap {
  result: SpeechRecognitionEventLike;
  error: SpeechRecognitionErrorEventLike;
  end: Event;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  addEventListener<K extends keyof SpeechRecognitionEventMap>(
    type: K,
    listener: (event: SpeechRecognitionEventMap[K]) => void,
  ): void;
  removeEventListener<K extends keyof SpeechRecognitionEventMap>(
    type: K,
    listener: (event: SpeechRecognitionEventMap[K]) => void,
  ): void;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type DictationState =
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "listening" }
  | { kind: "error"; message: string };

function isSpeechRecognitionConstructor(value: unknown): value is SpeechRecognitionConstructor {
  return typeof value === "function";
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }

  const candidate: unknown =
    Reflect.get(window, "SpeechRecognition") ?? Reflect.get(window, "webkitSpeechRecognition");

  return isSpeechRecognitionConstructor(candidate) ? candidate : null;
}

function appendSegment(current: string, segment: string): string {
  const trimmed = segment.trim();

  if (trimmed === "") {
    return current;
  }

  return current === "" ? trimmed : `${current} ${trimmed}`;
}

function collectTranscript(results: SpeechRecognitionResultListLike): string {
  let finalText = "";
  let interimText = "";

  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    const transcript = result?.[0]?.transcript;

    if (result === undefined || transcript === undefined) {
      continue;
    }

    if (result.isFinal) {
      finalText = appendSegment(finalText, transcript);
    } else {
      interimText = appendSegment(interimText, transcript);
    }
  }

  return appendSegment(finalText, interimText);
}

function joinTranscript(base: string, spoken: string): string {
  if (spoken === "") {
    return base;
  }

  if (base === "") {
    return spoken;
  }

  return /\s$/.test(base) ? `${base}${spoken}` : `${base} ${spoken}`;
}

function describeRecognitionError(error: string): string {
  switch (error) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access was denied. Allow microphone permissions in your browser to dictate.";
    case "audio-capture":
      return "No microphone was found. Check your audio input device and try again.";
    case "no-speech":
      return "No speech was detected. Try speaking again.";
    case "network":
      return "Dictation failed because of a network error. Check your connection and try again.";
    case "language-not-supported":
      return "Dictation is not supported for your browser language.";
    default:
      return "Dictation failed. Try again.";
  }
}

export function useComposerDictation({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
}) {
  const [state, setState] = useState<DictationState>(() =>
    getSpeechRecognitionConstructor() === null ? { kind: "unsupported" } : { kind: "idle" },
  );
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  const baseTextRef = useRef("");
  const latestValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const hadErrorRef = useRef(false);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const detach = useCallback(() => {
    detachRef.current?.();
    detachRef.current = null;
  }, []);

  const abort = useCallback(() => {
    const recognition = recognitionRef.current;

    if (recognition !== null) {
      recognitionRef.current = null;
      detach();

      try {
        recognition.abort();
      } catch {
        // Ignore already-ended recognition sessions.
      }
    }

    setState((current) => (current.kind === "listening" ? { kind: "idle" } : current));
  }, [detach]);

  const stop = useCallback(() => {
    const recognition = recognitionRef.current;

    if (recognition !== null) {
      try {
        recognition.stop();
      } catch {
        recognitionRef.current = null;
        detach();
      }
    }

    setState((current) => (current.kind === "listening" ? { kind: "idle" } : current));
  }, [detach]);

  const start = useCallback(() => {
    if (disabled) {
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();

    if (RecognitionCtor === null) {
      setState({ kind: "unsupported" });

      return;
    }

    abort();

    const recognition = new RecognitionCtor();

    recognition.continuous = true;
    recognition.interimResults = true;

    if (typeof navigator !== "undefined" && navigator.language !== "") {
      recognition.lang = navigator.language;
    }

    baseTextRef.current = latestValueRef.current;
    hadErrorRef.current = false;
    recognitionRef.current = recognition;

    const onResult = (event: SpeechRecognitionEventLike) => {
      if (recognitionRef.current !== recognition) {
        return;
      }

      const spoken = collectTranscript(event.results);
      const nextValue = joinTranscript(baseTextRef.current, spoken);

      latestValueRef.current = nextValue;
      onChangeRef.current(nextValue);
    };

    const onError = (event: SpeechRecognitionErrorEventLike) => {
      if (recognitionRef.current !== recognition || event.error === "aborted") {
        return;
      }

      hadErrorRef.current = true;
      recognitionRef.current = null;
      detach();
      setState({ kind: "error", message: describeRecognitionError(event.error) });
    };

    const onEnd = () => {
      if (recognitionRef.current !== recognition) {
        return;
      }

      recognitionRef.current = null;
      detach();

      if (!hadErrorRef.current) {
        setState((current) => (current.kind === "listening" ? { kind: "idle" } : current));
      }
    };

    recognition.addEventListener("result", onResult);
    recognition.addEventListener("error", onError);
    recognition.addEventListener("end", onEnd);
    detachRef.current = () => {
      recognition.removeEventListener("result", onResult);
      recognition.removeEventListener("error", onError);
      recognition.removeEventListener("end", onEnd);
    };

    try {
      recognition.start();
      setState({ kind: "listening" });
    } catch {
      recognitionRef.current = null;
      detach();
      setState({ kind: "error", message: "Could not start dictation. Try again." });
    }
  }, [abort, detach, disabled]);

  const toggle = useCallback(() => {
    if (state.kind === "unsupported") {
      return;
    }

    if (state.kind === "listening") {
      stop();

      return;
    }

    start();
  }, [start, state.kind, stop]);

  useEffect(() => {
    if (disabled) {
      abort();
    }
  }, [abort, disabled]);

  useEffect(() => () => abort(), [abort]);

  return {
    supported: state.kind !== "unsupported",
    listening: state.kind === "listening",
    error: state.kind === "error" ? state.message : null,
    toggle,
    stop,
    abort,
  };
}

export function DictationButton({
  supported,
  listening,
  disabled = false,
  onToggle,
}: {
  supported: boolean;
  listening: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  if (!supported) {
    return null;
  }

  return (
    <InputGroupButton
      variant="ghost"
      size="icon-sm"
      aria-label={listening ? "Stop dictation" : "Start dictation"}
      aria-pressed={listening}
      title={listening ? "Stop dictation" : "Dictate"}
      disabled={disabled}
      className={
        listening
          ? "bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive"
          : undefined
      }
      onClick={onToggle}
    >
      <MicIcon className={listening ? "animate-pulse" : undefined} />
    </InputGroupButton>
  );
}
