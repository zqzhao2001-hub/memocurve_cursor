/**
 * TTS Service — Text-to-Speech using Web Speech API.
 * Supports rate control, pause/resume, and Chinese voice selection.
 */

const isBrowser = typeof window !== 'undefined' && 'speechSynthesis' in window;

let currentUtterance: SpeechSynthesisUtterance | null = null;

export const ttsService = {
  isSupported: () => isBrowser,

  speak(text: string, rate: number = 1.0, onEnd?: () => void) {
    if (!isBrowser) return;
    this.stop();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = rate;
    utterance.lang = 'zh-CN';

    // Try to find a Chinese voice
    const voices = window.speechSynthesis.getVoices();
    const zhVoice = voices.find((v) => v.lang.startsWith('zh'));
    if (zhVoice) utterance.voice = zhVoice;

    if (onEnd) utterance.onend = onEnd;
    currentUtterance = utterance;
    window.speechSynthesis.speak(utterance);
  },

  stop() {
    if (!isBrowser) return;
    window.speechSynthesis.cancel();
    currentUtterance = null;
  },

  pause() {
    if (!isBrowser) return;
    window.speechSynthesis.pause();
  },

  resume() {
    if (!isBrowser) return;
    window.speechSynthesis.resume();
  },

  get isSpeaking() {
    if (!isBrowser) return false;
    return window.speechSynthesis.speaking;
  },

  get isPaused() {
    if (!isBrowser) return false;
    return window.speechSynthesis.paused;
  },
};
