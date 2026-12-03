import { describe, it, expect, vi } from 'vitest';

const speak = vi.fn();
const stop = vi.fn().mockResolvedValue(undefined);
vi.mock('@capacitor-community/text-to-speech', () => ({ TextToSpeech: { speak: (o: any) => speak(o), stop: () => stop() } }));

describe('Android speech polyfill', () => {
  it('queues sentences behind the one being spoken and flushes on cancel', async () => {
    const { installSpeechSynthesisPolyfill } = await import('./native');
    const resolvers: (() => void)[] = [];
    speak.mockImplementation(() => new Promise<void>(r => resolvers.push(r)));
    installSpeechSynthesisPolyfill();
    const U = (window as any).SpeechSynthesisUtterance;
    const ended: string[] = [];
    const a = new U('One.'); a.onend = () => ended.push('a');
    const b = new U('Two.'); b.onend = () => ended.push('b');
    window.speechSynthesis.speak(a);
    window.speechSynthesis.speak(b);
    expect(speak.mock.calls.map(c => c[0].queueStrategy)).toEqual([0, 1]);
    expect(window.speechSynthesis.speaking).toBe(true);
    resolvers[0]();
    resolvers[1]();
    await new Promise(r => setTimeout(r, 0));
    expect(ended).toEqual(['a', 'b']);
    expect(window.speechSynthesis.speaking).toBe(false);
    window.speechSynthesis.speak(new U('Three.'));
    expect(speak.mock.calls[2][0].queueStrategy).toBe(0);
    window.speechSynthesis.cancel();
    expect(stop).toHaveBeenCalled();
  });
});
