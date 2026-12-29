"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, RotateCcw, Send, VideoOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createRecognizer, recognitionSupported, speak, stopSpeaking } from "@/lib/speech";

type CameraState = "idle" | "requesting" | "granted" | "denied" | "unavailable";

// Where the mouth frames sit on the 1365x1024 portrait, as percentages of the
// frame, so they stay aligned at every panel width.
const MOUTH_FRAME: React.CSSProperties = {
  left: "45.0183%",
  top: "50%",
  width: "10.6959%",
  height: "6.4453%",
};

export function VoiceMode({
  question,
  counter,
  answerText,
  interimText,
  onTranscript,
  onInterim,
  onExit,
  onSubmit,
  canSubmit,
  busy,
  submitLabel,
}: {
  question: string;
  counter: string;
  answerText: string;
  interimText: string;
  onTranscript: (text: string) => void;
  onInterim: (text: string) => void;
  onExit: () => void;
  onSubmit: () => void;
  canSubmit: boolean;
  busy: boolean;
  submitLabel: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognizerRef = useRef<ReturnType<typeof createRecognizer>>(null);
  const [camera, setCamera] = useState<CameraState>("idle");
  const [cameraNote, setCameraNote] = useState("");
  const [listening, setListening] = useState(false);
  const [speechNote, setSpeechNote] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [mouth, setMouth] = useState(0);
  const [wordPulse, setWordPulse] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [micSupported, setMicSupported] = useState(true);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const requestMedia = useCallback(async () => {
    setCamera("requesting");
    setCameraNote("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCamera("unavailable");
      setCameraNote("This browser does not expose a camera. You can still answer by voice or by typing.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCamera("granted");
    } catch (err) {
      const name = (err as DOMException)?.name ?? "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setCamera("denied");
        setCameraNote("Camera and microphone are blocked. Allow them in the browser's site settings, then reload. You can still type your answers.");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setCamera("unavailable");
        setCameraNote("No camera or microphone was found. You can still answer by voice or by typing.");
      } else {
        setCamera("denied");
        setCameraNote("The browser could not start the camera. You can still answer by voice or by typing.");
      }
    }
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  // The portrait's mouth: two frames traced from the same lip line as the
  // still, cycled only while the question is being read aloud. Word
  // boundaries from the speech engine push the cycle open, so it moves with
  // the words instead of on a fixed beat. It is a drawn cue, not lip-sync or
  // face analysis, and it stays still under prefers-reduced-motion.
  useEffect(() => {
    if (!speaking || reduceMotion) {
      setMouth(0);
      return;
    }
    // Each word boundary restarts this cycle from open, so the mouth opens on
    // the word and closes before the next one. Without boundary events the
    // interval keeps cycling on its own.
    const sequence = [2, 1, 0];
    let step = 0;
    setMouth(sequence[0]);
    const timer = window.setInterval(() => {
      step = (step + 1) % sequence.length;
      setMouth(sequence[step]);
    }, 90);
    return () => {
      window.clearInterval(timer);
      setMouth(0);
    };
  }, [speaking, reduceMotion, wordPulse]);

  useEffect(() => {
    setMicSupported(recognitionSupported());
    requestMedia();
    return () => {
      stopStream();
      stopSpeaking();
      recognizerRef.current?.abort();
    };
  }, [requestMedia, stopStream]);

  // The interviewer reads the question aloud whenever a new one arrives.
  useEffect(() => {
    if (!question) return;
    setSpeaking(true);
    speak(question, () => setSpeaking(false), { onBoundary: () => setWordPulse((n) => n + 1) });
    return () => stopSpeaking();
  }, [question]);

  const startListening = useCallback(() => {
    setSpeechNote("");
    if (!recognitionSupported()) {
      setMicSupported(false);
      setSpeechNote("This browser cannot transcribe speech. Type your answer instead, or use Chrome or Edge.");
      return;
    }
    const recognizer =
      recognizerRef.current ??
      createRecognizer({
        onFinal: (text) => {
          if (text) onTranscript(text);
          onInterim("");
        },
        onInterim,
        onError: (message) => {
          setSpeechNote(message);
          setListening(false);
        },
        onEnd: () => setListening(false),
      });
    recognizerRef.current = recognizer;
    recognizer?.start();
    setListening(true);
  }, [onTranscript, onInterim]);

  const stopListening = useCallback(() => {
    recognizerRef.current?.stop();
    setListening(false);
    onInterim("");
  }, [onInterim]);

  const replay = useCallback(() => {
    setSpeaking(true);
    speak(question, () => setSpeaking(false), { onBoundary: () => setWordPulse((n) => n + 1) });
  }, [question]);

  return (
    <div className="surface-card p-4 md:p-6">
      {/* Counter top-left, session controls top-right. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-medium">{counter}</span>
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              speaking ? "animate-pulse bg-primary" : listening ? "animate-pulse bg-[var(--status-risk-text)]" : "bg-muted-foreground/50",
            )}
          />
          <span className="text-[11.5px] text-muted-foreground">
            {speaking ? "Interviewer is speaking" : listening ? "Recording your answer" : "Waiting for your answer"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={replay}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-border px-2.5 py-1 text-[12px] text-muted-foreground hover:text-foreground"
          >
            <RotateCcw size={12} strokeWidth={1.5} />
            Repeat question
          </button>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-border px-2.5 py-1 text-[12px] text-muted-foreground hover:text-foreground"
          >
            Switch to typing
          </button>
        </div>
      </div>

      {/* Two equal panels inside one card: interviewer left, camera right. */}
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[0.85fr_1fr]">
        <div className="relative overflow-hidden rounded-[10px] border border-border bg-[var(--muted)]">
          {/* Interviewer portrait. Her own illustrated avatar, with a drawn mouth cue
              while the question is read. No lip-sync, no face analysis. */}
          <div className="relative aspect-[4/3] h-full w-full overflow-hidden bg-[var(--muted)]">
            <div
              data-mouth={mouth}
              className={cn(
                "absolute inset-0 transition-transform duration-500",
                speaking && !reduceMotion && "scale-[1.02]",
              )}
            >
              <img
                src="/interviewer-avatar.jpg"
                alt="PrepPath AI interviewer"
                width={1365}
                height={1024}
                className="h-full w-full object-cover object-center"
              />
              {/* Mouth frames sit on the lip line of the 1365x1024 portrait
                  (source box 444,512 146x66). Decorative: hidden from assistive tech. */}
              <img
                src="/interviewer-mouth-half.png"
                alt=""
                aria-hidden="true"
                style={MOUTH_FRAME}
                className={cn("pointer-events-none absolute select-none", mouth >= 1 ? "opacity-100" : "opacity-0")}
              />
              <img
                src="/interviewer-mouth-open.png"
                alt=""
                aria-hidden="true"
                style={MOUTH_FRAME}
                className={cn("pointer-events-none absolute select-none", mouth >= 2 ? "opacity-100" : "opacity-0")}
              />
            </div>
            {speaking && (
              <div className="absolute bottom-2 right-2 flex items-end gap-[3px] rounded-[6px] bg-background/95 px-2 py-1.5 shadow-sm">
                {[7, 12, 16, 10, 6].map((h, i) => (
                  <span
                    key={i}
                    className="w-[3px] animate-pulse rounded-full bg-primary"
                    style={{ height: `${h}px`, animationDelay: `${i * 90}ms` }}
                  />
                ))}
              </div>
            )}
          </div>
          <span className="absolute right-2 top-2 flex items-center gap-1.5 rounded-[6px] bg-background/95 px-2 py-0.5 text-[11px] font-medium shadow-sm">
            <span className={cn("h-1.5 w-1.5 rounded-full", speaking ? "animate-pulse bg-primary" : "bg-muted-foreground/50")} />
            {speaking ? "Speaking" : "Ready"}
          </span>
          <span className="absolute bottom-2 left-2 rounded-[6px] bg-background/95 px-2.5 py-1 text-[11.5px] font-medium shadow-sm">
            AI interviewer
          </span>
        </div>

        <div className="relative overflow-hidden rounded-[10px] border border-border bg-muted/40">
          <video
            ref={videoRef}
            muted
            playsInline
            className={cn("aspect-[4/3] h-full w-full object-cover", camera !== "granted" && "opacity-0")}
          />
          {camera !== "granted" && (
            <div className="absolute inset-0 flex aspect-[4/3] flex-col items-center justify-center gap-1.5 px-5 text-center">
              {camera === "requesting" ? (
                <span className="text-[12px] text-muted-foreground">Starting camera...</span>
              ) : (
                <>
                  <VideoOff size={18} strokeWidth={1.5} className="text-muted-foreground" />
                  <span className="text-[11.5px] leading-snug text-muted-foreground">
                    {camera === "denied" ? "Camera blocked" : camera === "unavailable" ? "No camera found" : "Camera off"}
                  </span>
                  <button type="button" onClick={requestMedia} className="text-[11.5px] text-[var(--accent)] hover:underline">
                    Try again
                  </button>
                </>
              )}
            </div>
          )}
          <span className="absolute bottom-2 left-2 rounded-[6px] bg-background/95 px-2.5 py-1 text-[11.5px] font-medium shadow-sm">
            Interviewee
          </span>
          {listening && (
            <span className="absolute right-2 top-2 flex items-center gap-1.5 rounded-[6px] bg-[var(--status-risk-bg)] px-2 py-0.5 text-[11px] text-[var(--status-risk-text)]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--status-risk-text)]" />
              Recording
            </span>
          )}
        </div>
      </div>

      {/* Wide caption bar with the action at its right edge. */}
      <div className="mt-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
        <div className="flex min-h-[46px] flex-1 items-center justify-center rounded-full border border-border bg-card px-5 py-2.5 text-center text-[13.5px] leading-relaxed">
          <span>{question}</span>
        </div>
        <Button onClick={onSubmit} disabled={busy || !canSubmit} className="shrink-0 rounded-full px-5">
          <Send size={14} strokeWidth={1.5} />
          {busy ? "Scoring..." : submitLabel}
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {listening ? (
          <Button size="sm" variant="secondary" onClick={stopListening}>
            <MicOff size={13} strokeWidth={1.5} />
            Stop recording
          </Button>
        ) : (
          <Button size="sm" onClick={startListening} disabled={!micSupported}>
            <Mic size={13} strokeWidth={1.5} />
            Answer with my voice
          </Button>
        )}
        <span className="text-[11.5px] text-muted-foreground">
          {micSupported ? "Speak naturally. Your words are transcribed below and scored the same way." : "Speech recognition is unavailable in this browser."}
        </span>
      </div>

      {(speechNote || cameraNote) && (
        <p className="mt-2 rounded-[8px] border border-border bg-[var(--status-risk-bg)] px-3 py-2 text-[12px] text-[var(--status-risk-text)]">
          {speechNote || cameraNote}
        </p>
      )}

      <div className="mt-3 rounded-[10px] border border-dashed border-border px-3 py-2 text-[13px] leading-relaxed">
        {answerText ? <span>{answerText}</span> : <span className="text-muted-foreground">Your transcript appears here as you speak. You can edit it before submitting.</span>}
        {interimText && <span className="text-muted-foreground"> {interimText}</span>}
      </div>

      <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
        Camera preview is here so it feels like a real interview. Nothing is recorded or uploaded, and there is no eye-contact or emotion
        scoring. Only the transcript is scored.
      </p>
    </div>
  );
}
