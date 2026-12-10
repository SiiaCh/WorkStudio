import { randomUUID } from "node:crypto";

export function simulatePayment(scenario: "success" | "failure") {
  return {
    providerReference: randomUUID(),
    status:
      scenario === "success" ? ("SUCCEEDED" as const) : ("FAILED" as const),
  };
}