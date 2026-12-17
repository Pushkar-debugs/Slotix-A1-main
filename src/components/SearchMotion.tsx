import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';

interface SpeechRecognitionResultLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionResultLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/** Copper highlight for the part of a suggestion that matches the query. */
export function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const tokens = Array.from(new Set(q.toLowerCase().split(/\s+/).filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );
  if (tokens.length === 0) return <>{text}</>;
  const escaped = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = text.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  const tokenSet = new Set(tokens);
  return (
    <>
      {parts.map((part, index) =>
        tokenSet.has(part.toLowerCase()) ? (
          <mark
            key={index}
            className="rounded bg-[#e07a5f]/25 px-0.5 text-[#f28c6b] [text-shadow:none]"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

interface VoiceSearchButtonProps {
  onResult: (text: string) => void;
  className?: string;
}

/**
 * Mic trigger with a copper pulse ring and live audio bars while listening.
 * Uses the browser SpeechRecognition API when present and falls back to a
 * disabled button with a clear tooltip elsewhere.
 */
export function VoiceSearchButton({ onResult, className = '' }: VoiceSearchButtonProps) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    setSupported(Boolean(getSpeechRecognitionCtor()));
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // already stopped
      }
      recognitionRef.current = null;
    };
  }, []);

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // already stopped
    }
    recognitionRef.current = null;
    setListening(false);
  }, []);

  const start = useCallback(() => {
    if (listening) {
      stop();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const recognition = new Ctor();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const alternative = event.results[i]?.[0];
          if (alternative?.transcript) transcript += alternative.transcript;
        }
        const clean = transcript.trim();
        if (clean) onResultRef.current(clean);
      };
      recognition.onerror = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      recognitionRef.current = null;
    }
  }, [listening, stop]);

  if (!supported) {
    return (
      <button
        type="button"
        disabled
        aria-label="Voice search is not supported in this browser"
        title="Voice search is not supported in this browser"
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#2e323c] text-[#64748b] opacity-50 ${className}`}
      >
        <Mic className="h-3.5 w-3.5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      aria-pressed={listening}
      aria-label={listening ? 'Stop voice search' : 'Search by voice'}
      title={listening ? 'Listening… click to stop' : 'Search by voice'}
      className={`relative inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-lg border px-1.5 slotix-transition cursor-pointer ${
        listening
          ? 'border-[#e07a5f]/70 bg-[#e07a5f]/15 text-[#f28c6b]'
          : 'border-[#2e323c] bg-[#090a0d] text-[#94a3b8] hover:border-[#e07a5f]/50 hover:text-[#f8fafc]'
      } ${className}`}
    >
      {listening && (
        <>
          <span
            aria-hidden="true"
            className="slotix-voice-ring pointer-events-none absolute inset-0 rounded-lg border border-[#e07a5f]/60"
          />
          <span className="flex h-3.5 items-center gap-0.5" aria-hidden="true">
            <span className="slotix-voice-bar h-3 w-0.5 rounded-full bg-[#f28c6b]" />
            <span
              className="slotix-voice-bar h-3 w-0.5 rounded-full bg-[#f28c6b]"
              style={{ animationDelay: '120ms' }}
            />
            <span
              className="slotix-voice-bar h-3 w-0.5 rounded-full bg-[#f28c6b]"
              style={{ animationDelay: '240ms' }}
            />
          </span>
        </>
      )}
      {!listening && <Mic className="h-3.5 w-3.5" />}
    </button>
  );
}
