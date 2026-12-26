/**
 * Reads donations aloud with the robot voice of the player's own computer, as a loudspeaker on the bridge would.
 * Only voices that live on the computer: some browsers also offer ones that send the words to a server.
 */
export class Speaker {
  on = true;
  private voice: SpeechSynthesisVoice | null = null;
  private get mouth(): SpeechSynthesis | null { return typeof speechSynthesis === 'undefined' ? null : speechSynthesis; }

  constructor() {
    const find = () => { this.voice = this.mouth!.getVoices().find((v) => v.localService && /^en/i.test(v.lang)) ?? null; };
    if (this.mouth) { find(); this.mouth.addEventListener?.('voiceschanged', find); }
  }

  /** Nothing is said over somebody who is still talking. */
  say(text: string): void {
    const m = this.mouth;
    if (!this.on || !m || !this.voice || m.speaking) return;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = this.voice; u.lang = this.voice.lang; u.rate = 1.1; u.pitch = 0.9; u.volume = 0.85;
    m.speak(u);
  }
  hush(): void { this.mouth?.cancel(); }
}
