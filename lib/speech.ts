// Voice for the mock interview: browser speech synthesis reads the question,
// browser speech recognition transcribes the answer. Both are free and built in,
// so no provider is billed and no audio leaves the browser except through the
// browser's own recognition service.
export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export type SpeakHandlers = {
  onStart?: () => void;
  onBoundary?: () => void;
};

export function speak(text: string, onEnd?: () => void, handlers?: SpeakHandlers): void {
  if (!canSpeak()) {
    onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.onstart = () => handlers?.onStart?.();
    // Word boundaries fire on Chrome, Edge and Safari. The interview portrait
    // uses them only to pace its drawn mouth cue, never to score anything.
    utterance.onboundary = (event: SpeechSynthesisEvent) => {
      if (!event.name || event.name === "word") handlers?.onBoundary?.();
    };
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    onEnd?.();
  }
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}

type RecognitionHandlers = {
  onFinal: (text: string) => void;
  onInterim?: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
};

type Recognizer = {
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
};

export function recognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function createRecognizer(handlers: RecognitionHandlers): Recognizer | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = "en-IN";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event: any) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const transcript = result[0]?.transcript ?? "";
      if (result.isFinal) handlers.onFinal(transcript.trim());
      else interim += transcript;
    }
    if (interim) handlers.onInterim?.(interim.trim());
  };
  recognition.onerror = (event: any) => {
    const code = String(event?.error ?? "unknown");
    const messages: Record<string, string> = {
      "not-allowed": "Microphone access is blocked. Allow it in the browser, or type your answer.",
      "service-not-allowed": "Speech recognition is blocked in this browser. Type your answer instead.",
      "no-speech": "I did not catch anything. Try again, a little closer to the mic.",
      network: "Speech recognition needs a connection and it dropped. Type your answer instead.",
      aborted: "",
    };
    const message = messages[code] ?? `Speech recognition stopped (${code}). Type your answer instead.`;
    if (message) handlers.onError?.(message);
  };
  recognition.onend = () => handlers.onEnd?.();
  return {
    start: () => {
      try {
        recognition.start();
      } catch {
        /* already running */
      }
    },
    stop: () => {
      try {
        recognition.stop();
      } catch {
        /* not running */
      }
    },
    abort: () => {
      try {
        recognition.abort();
      } catch {
        /* not running */
      }
    },
  };
}
