/** Only raised for an authoritative RPC rejection before any insert (never a timeout). */
export class VerificationRequiredError extends Error {}
