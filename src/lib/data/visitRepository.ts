import type { ConfirmedVisit, Visit, VisitRepository } from "../../shared/contracts";
import { createRepository } from "../../repository";

export type { VisitRepository };
export type VisitSubmission = ConfirmedVisit;

export function createVisitRepository(): VisitRepository {
  return createRepository();
}

export type { ConfirmedVisit, Visit };
