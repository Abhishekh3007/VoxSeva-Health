/** Shared half-duplex gate. All adapters in this module use this one coordinator. */
export interface AudioCoordinator {
  readonly speaking: boolean;
  registerMicrophone(stop: () => Promise<void>): () => void;
  acquireSpeech(): Promise<() => void>;
}

export function createAudioCoordinator(): AudioCoordinator {
  let speechLocks = 0;
  const microphones = new Set<() => Promise<void>>();
  return {
    get speaking() { return speechLocks > 0; },
    registerMicrophone(stop) {
      microphones.add(stop);
      return () => { microphones.delete(stop); };
    },
    async acquireSpeech() {
      speechLocks++;
      let released = false;
      const release = () => { if (!released) { released = true; speechLocks--; } };
      try {
        // Recognition must emit onend before synthesis starts. A failed stop
        // blocks speech instead of allowing synthesized audio into recognition.
        await Promise.all([...microphones].map(stop => stop()));
        return release;
      } catch (error) { release(); throw error; }
    },
  };
}

export const audioCoordinator = createAudioCoordinator();
