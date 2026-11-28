import { timingSafeEqual } from "node:crypto";

const FLUTTERWAVE_BASE_URL = "https://api.flutterwave.com/v3";

function getFlutterwaveSecretKey() {
  return process.env["FLUTTERWAVE_SECRET_KEY"] || "";
}

function getFlutterwaveWebhookSecret() {
  return process.env["FLUTTERWAVE_WEBHOOK_SECRET"] || "";
}

export function isSuccessfulFlutterwaveStatus(status: string) {
  return ["successful", "completed", "succeeded"].includes(status.toLowerCase());
}

export function isFlutterwaveWebhookHashValid(
  configuredHash: string,
  receivedHash: string | undefined,
) {
  if (!configuredHash || !receivedHash) {
    return false;
  }

  const expected = Buffer.from(configuredHash);
  const received = Buffer.from(receivedHash);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function isPristinumDynPaymentReference(reference: unknown): reference is string {
  return typeof reference === "string" && reference.startsWith("PRISTINUM-");
}

export function getFlutterwaveSignatureHeader(headers: Headers): string {
  const candidates = ["verif-hash", "x-flutterwave-signature", "flutterwave-signature"];

  for (const key of candidates) {
    const value = headers.get(key);
    if (value) {
      return value;
    }
  }

  return "";
}

type FlutterwaveTransactionVerification = {
  status?: string;
  message?: string;
  data?: {
    id?: number;
    tx_ref?: string;
    status?: string;
    amount?: number;
    currency?: string;
    customer?: { email?: string; phone_number?: string; name?: string };
  };
};

async function fetchFlutterwaveTransaction(path: string) {
  const secretKey = getFlutterwaveSecretKey();
  if (!secretKey) {
    throw new Error("FLUTTERWAVE_SECRET_KEY is not configured.");
  }

  const response = await fetch(`${FLUTTERWAVE_BASE_URL}${path}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
  });

  const payload = (await response.json()) as FlutterwaveTransactionVerification;

  if (!response.ok) {
    throw new Error(payload.message || "Flutterwave verification failed.");
  }

  const transaction = payload.data;
  if (!transaction?.tx_ref) {
    throw new Error("Flutterwave verification returned a missing transaction reference.");
  }

  return {
    status: transaction.status || payload.status || "pending",
    tx_ref: transaction.tx_ref,
    amount: transaction.amount,
    currency: transaction.currency,
    id: transaction.id,
    customer: transaction.customer,
    payload,
  };
}

export async function verifyFlutterwaveTransaction(transactionId: number) {
  if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
    throw new Error("A valid Flutterwave transaction ID is required.");
  }

  const transaction = await fetchFlutterwaveTransaction(`/transactions/${transactionId}/verify`);
  if (transaction.id !== transactionId) {
    throw new Error("Flutterwave verification returned a different transaction ID.");
  }

  return transaction;
}

export async function verifyFlutterwaveTransactionByReference(txRef: string) {
  const transaction = await fetchFlutterwaveTransaction(
    `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`,
  );
  if (transaction.tx_ref !== txRef) {
    throw new Error("Flutterwave verification returned a different transaction reference.");
  }

  return transaction;
}

export async function verifyFlutterwaveTransactionForReference(
  transactionId: number | undefined,
  txRef: string,
) {
  if (transactionId !== undefined) {
    try {
      const transaction = await verifyFlutterwaveTransaction(transactionId);
      if (transaction.tx_ref === txRef) {
        return transaction;
      }

      console.warn(
        "Flutterwave transaction ID verification returned a different reference; retrying by reference.",
      );
    } catch (error) {
      console.warn(
        "Flutterwave transaction ID verification failed; retrying by reference.",
        error instanceof Error ? error.message : "Unknown verification error.",
      );
    }
  }

  return verifyFlutterwaveTransactionByReference(txRef);
}

export function verifyFlutterwaveWebhookSignature(signature: string) {
  return isFlutterwaveWebhookHashValid(getFlutterwaveWebhookSecret(), signature);
}
