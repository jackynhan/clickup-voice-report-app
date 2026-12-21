'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((event: Event) => void) | null;
  onend: ((event: Event) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export interface UseVoiceDictationOptions {
  initialLang?: string;
  onFinalTranscript?: (segment: string) => void;
}

export interface UseVoiceDictationReturn {
  isSupported: boolean;
  isListening: boolean;
  lang: string;
  setLang: (lang: string) => void;
  interimTranscript: string;
  lastTranscript: string;
  error: string | null;
  elapsedSeconds: number;
  startListening: () => void;
  stopListening: () => void;
  toggleListening: () => void;
  clearError: () => void;
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

export function useVoiceDictation(
  options: UseVoiceDictationOptions = {}
): UseVoiceDictationReturn {
  const defaultLang =
    options.initialLang ||
    process.env.NEXT_PUBLIC_SPEECH_LANG ||
    'zh-HK';

  const [isSupported, setIsSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [lang, setLangState] = useState(defaultLang);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastTranscript, setLastTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const onFinalRef = useRef(options.onFinalTranscript);
  const langRef = useRef(lang);

  useEffect(() => {
    onFinalRef.current = options.onFinalTranscript;
  }, [options.onFinalTranscript]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    setIsSupported(Boolean(getSpeechRecognitionCtor()));
  }, []);

  useEffect(() => {
    if (!isListening) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isListening]);

  const cleanupRecognition = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      rec.onstart = null;
      rec.onend = null;
      rec.onerror = null;
      rec.onresult = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      recognitionRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    cleanupRecognition();
    setIsListening(false);
    setInterimTranscript('');
  }, [cleanupRecognition]);

  const startRecognitionSession = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError(
        'Voice dictation is not supported in this browser. You can still type or paste notes directly and use AI Structure.'
      );
      return;
    }

    cleanupRecognition();

    const recognition = new Ctor();
    recognition.lang = langRef.current;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
      setError(null);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      let finalChunk = '';

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcriptText = result?.[0]?.transcript ?? '';
        if (result?.isFinal) {
          finalChunk += transcriptText;
        } else {
          interim += transcriptText;
        }
      }

      setInterimTranscript(interim.trim());

      if (finalChunk.trim()) {
        const cleanSegment = finalChunk.trim();
        setLastTranscript((prev) =>
          prev ? `${prev} ${cleanSegment}` : cleanSegment
        );
        onFinalRef.current?.(cleanSegment);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      const code = event.error;
      if (code === 'no-speech') {
        // Silence timeout on mobile; let onend decide whether to keep listening
        return;
      }
      if (code === 'aborted') {
        return;
      }
      shouldKeepListeningRef.current = false;
      setIsListening(false);
      setInterimTranscript('');

      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setError(
          'Microphone permission denied. Please allow microphone access in your browser settings.'
        );
      } else if (code === 'network') {
        setError(
          'Network error during speech recognition. Check your mobile signal and try again.'
        );
      } else {
        setError(`Speech recognition error: ${code}`);
      }
    };

    recognition.onend = () => {
      setInterimTranscript('');
      if (shouldKeepListeningRef.current) {
        try {
          recognition.start();
          return;
        } catch {
          // Fall through to stop cleanly
        }
      }
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (err) {
      shouldKeepListeningRef.current = false;
      setIsListening(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start speech recognition.'
      );
    }
  }, [cleanupRecognition]);

  const startListening = useCallback(() => {
    setError(null);
    setElapsedSeconds(0);
    setLastTranscript('');
    shouldKeepListeningRef.current = true;
    startRecognitionSession();
  }, [startRecognitionSession]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  }, [isListening, startListening, stopListening]);

  const setLang = useCallback(
    (nextLang: string) => {
      setLangState(nextLang);
      langRef.current = nextLang;
      if (shouldKeepListeningRef.current) {
        startRecognitionSession();
      }
    },
    [startRecognitionSession]
  );

  useEffect(() => {
    return () => {
      shouldKeepListeningRef.current = false;
      cleanupRecognition();
    };
  }, [cleanupRecognition]);

  return {
    isSupported,
    isListening,
    lang,
    setLang,
    interimTranscript,
    lastTranscript,
    error,
    elapsedSeconds,
    startListening,
    stopListening,
    toggleListening,
    clearError: () => setError(null),
  };
}
