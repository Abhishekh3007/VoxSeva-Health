import { createLocalVisitRepository } from "../lib/data/localRepository";

export function createDemoRepository(factory: IDBFactory = indexedDB) {
  return createLocalVisitRepository(factory);
}
