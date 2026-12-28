let audio: AudioContext | undefined;
// Los navegadores dejan sonar recién después de que la persona toca algo.
addEventListener('pointerdown', () => {
  audio ??= new AudioContext();
  void audio.resume();
});

export function sonar() {
  navigator.vibrate?.([200, 100, 200]);
  if (!audio) return;
  for (const k of [0, 0.3]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.2;
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + k);
    o.stop(audio.currentTime + k + 0.18);
  }
}
