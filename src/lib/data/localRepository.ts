import patientSeed from "../../data/patients.json";
import type { Patient, Visit, VisitRepository } from "../../shared/contracts";
import { validateVisit } from "../../shared/validateVisit";
import { normalizeName } from "../../shared/identity";
import { parsePatientId } from "../../voice/parser";

const DATABASE = "voxseva-demo";
const STORE = "visits";
const patients: Patient[] = patientSeed;
const fold = (text: string) => text.normalize("NFC").toLowerCase();

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, 3);
    request.onupgradeneeded = () => {
      const database = request.result;
      const store = database.objectStoreNames.contains(STORE)
        ? request.transaction!.objectStore(STORE)
        : database.createObjectStore(STORE, { keyPath: "id" });
      if (!store.indexNames.contains("patientId")) store.createIndex("patientId", "patientId");
      if (!store.indexNames.contains("submissionId")) store.createIndex("submissionId", "submissionId", { unique: true });
      if (!store.indexNames.contains("id")) store.createIndex("id", "id", { unique: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local visit storage"));
  });
}

function transact<T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => void,
  result: () => T,
): Promise<T> {
  return open(factory).then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode);
        work(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          database.close();
          resolve(result());
        };
        transaction.onabort = () => {
          const error = transaction.error ?? new Error("Local visit storage transaction failed");
          database.close();
          reject(error);
        };
        transaction.onerror = () => {
          database.close();
          reject(transaction.error ?? new Error("Local visit storage transaction failed"));
        };
      }),
    (error: unknown) => Promise.reject(error),
  );
}

export function createLocalVisitRepository(factory: IDBFactory = indexedDB): VisitRepository {
  const verifications = new Map<string, { patientId: string; submissionId: string }>();
  return {
    mode: "demo",
    async checkAccess() {},
    async resolvePatientId(raw) {
      const id = parsePatientId(raw).id;
      return patients.filter(p => p.id === id).length === 1;
    },
    async verifyPatient(raw, name, submissionId) {
      const matches = patients.filter(p => p.id === parsePatientId(raw).id);
      const patient = matches.length === 1 ? matches[0] : undefined;
      if (!patient?.nameVariants?.some(v => normalizeName(v) === normalizeName(name))) return null;
      const verificationId = crypto.randomUUID();
      verifications.set(verificationId, { patientId: patient.id, submissionId });
      return { patient: { ...patient }, verificationId };
    },

    async listPatients() {
      return [...patients];
    },

    async searchPatients(query) {
      const q = fold(query.trim());
      return patients.filter((patient) => fold(patient.name).includes(q) || fold(patient.nameEn).includes(q));
    },

    async getPatient(id) {
      return patients.find((patient) => patient.id === id) ?? null;
    },

    async saveVisit(input) {
      const visit = validateVisit(input);
      if (!patients.some((patient) => patient.id === visit.patientId)) throw new Error("Unknown patient");
      const proof = verifications.get(visit.verificationId ?? "");
      if (proof?.patientId !== visit.patientId || proof.submissionId !== visit.submissionId) throw new Error("Patient verification required");
      if (visit.correctionOf) {
        const original = await this.getVisit(visit.correctionOf);
        if (!original || original.patientId !== visit.patientId) throw new Error("Correction must link to a visit for the same patient");
      }
      const record: Visit = {
        ...visit,
        id: crypto.randomUUID(),
        savedAt: new Date().toISOString(),
      };
      let saved: Visit | undefined;
      let conflict = false;
      await transact(
        factory,
        "readwrite",
        (store) => {
          const existing = store.index("submissionId").get(visit.submissionId);
          existing.onsuccess = () => {
            if (existing.result) {
              saved = existing.result as Visit;
              const { id: _id, savedAt: _savedAt, ...previous } = saved;
              conflict = JSON.stringify(previous) !== JSON.stringify(visit);
            } else {
              store.add(record);
              saved = record;
            }
          };
        },
        () => undefined,
      );
      if (conflict) throw new Error("Submission ID already used with a different payload");
      if (!saved) throw new Error("Visit transaction completed without a saved record");
      return saved;
    },

    async listVisits(patientId) {
      let result: Visit[] = [];
      await transact(
        factory,
        "readonly",
        (store) => {
          const request = patientId ? store.index("patientId").getAll(patientId) : store.getAll();
          request.onsuccess = () => {
            result = request.result as Visit[];
          };
        },
        () => undefined,
      );
      return result.sort((a, b) => b.visitDate.localeCompare(a.visitDate) || b.savedAt.localeCompare(a.savedAt));
    },

    async getVisit(id) {
      let visit: Visit | null = null;
      await transact(
        factory,
        "readonly",
        (store) => {
          const request = store.index("id").get(id);
          request.onsuccess = () => {
            visit = (request.result as Visit | undefined) ?? null;
          };
        },
        () => undefined,
      );
      return visit;
    },
  };
}
