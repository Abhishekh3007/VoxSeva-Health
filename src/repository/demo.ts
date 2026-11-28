// No-key demo storage: fictional patients, with visits kept in this browser's IndexedDB.
import patientSeed from "../data/patients.json";
import type { Patient, Visit, VisitRepository } from "../shared/contracts";
import { validateVisit } from "../shared/validateVisit";

const DATABASE = "voxseva-demo";
const STORE = "visits";
const patients: Patient[] = patientSeed;

// NFC so composed and decomposed Kannada vowel signs match each other.
const fold = (text: string) => text.normalize("NFC").toLowerCase();

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      // submissionId as the key makes a second copy of a submission impossible.
      const store = request.result.createObjectStore(STORE, { keyPath: "submissionId" });
      store.createIndex("patientId", "patientId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Runs one transaction and resolves after it commits. */
async function transact<T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => () => T,
): Promise<T> {
  const database = await open(factory);
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const result = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export function createDemoRepository(factory: IDBFactory = indexedDB): VisitRepository {
  return {
    mode: "demo",

    async searchPatients(query) {
      const q = fold(query.trim());
      return patients.filter((p) => fold(p.name).includes(q) || fold(p.nameEn).includes(q));
    },

    async getPatient(id) {
      return patients.find((p) => p.id === id) ?? null;
    },

    async saveVisit(input) {
      const visit = validateVisit(input);
      if (!patients.some((p) => p.id === visit.patientId)) throw new Error("Unknown patient");
      const record: Visit = { ...visit, id: crypto.randomUUID(), savedAt: new Date().toISOString() };
      return transact(factory, "readwrite", (store) => {
        let saved = record;
        const existing = store.get(visit.submissionId);
        existing.onsuccess = () => {
          if (existing.result) saved = existing.result as Visit;
          else store.add(record);
        };
        return () => saved;
      });
    },

    async listVisits(patientId) {
      const visits = await transact(factory, "readonly", (store) => {
        const request = store.index("patientId").getAll(patientId);
        return () => request.result as Visit[];
      });
      return visits.sort(
        (a, b) => b.visitDate.localeCompare(a.visitDate) || b.savedAt.localeCompare(a.savedAt),
      );
    },
  };
}
