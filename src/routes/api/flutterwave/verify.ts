import { createFileRoute } from "@tanstack/react-router";

import { storeVerifiedTransaction } from "@/lib/flutterwave-store";
import {
  isSuccessfulFlutterwaveStatus,
  verifyFlutterwaveTransaction,
  verifyFlutterwaveTransactionByReference,
  verifyFlutterwaveTransactionForReference,
} from "@/lib/flutterwave";

export const Route = createFileRoute("/api/flutterwave/verify")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;
        const transactionIdValue = params.get("transaction_id");
        const transactionId =
          transactionIdValue === null ? undefined : parseTransactionId(transactionIdValue);
        if (transactionIdValue !== null && transactionId === null) {
          return invalidTransactionIdResponse();
        }
        return verifyTransaction(transactionId, params.get("tx_ref"));
      },
      POST: async ({ request }) => {
        try {
          const body = (await request.json()) as {
            tx_ref?: string;
            transaction_id?: unknown;
          };
          const transactionId =
            body.transaction_id === undefined ? undefined : parseTransactionId(body.transaction_id);
          if (body.transaction_id !== undefined && transactionId === null) {
            return invalidTransactionIdResponse();
          }
          return verifyTransaction(transactionId, body.tx_ref ?? null);
        } catch {
          return Response.json(
            {
              ok: false,
              error: "Missing or invalid JSON body.",
            },
            { status: 400 },
          );
        }
      },
    },
  },
});

function parseTransactionId(value: unknown): number | null {
  const transactionId =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/.test(value)
        ? Number(value)
        : NaN;
  return Number.isSafeInteger(transactionId) && transactionId > 0 ? transactionId : null;
}

function invalidTransactionIdResponse() {
  return Response.json(
    { ok: false, error: "A valid transaction_id is required." },
    { status: 400 },
  );
}

async function verifyTransaction(transactionId: number | undefined | null, txRef: string | null) {
  if (transactionId === null) return invalidTransactionIdResponse();
  if (transactionId === undefined && !txRef) {
    return Response.json(
      {
        ok: false,
        error: "Missing transaction_id or tx_ref.",
      },
      { status: 400 },
    );
  }

  try {
    let verification: Awaited<ReturnType<typeof verifyFlutterwaveTransaction>>;
    if (transactionId !== undefined) {
      verification = txRef
        ? await verifyFlutterwaveTransactionForReference(transactionId, txRef)
        : await verifyFlutterwaveTransaction(transactionId);
    } else {
      if (!txRef) {
        return Response.json(
          { ok: false, error: "Missing transaction_id or tx_ref." },
          { status: 400 },
        );
      }
      verification = await verifyFlutterwaveTransactionByReference(txRef);
    }

    if (txRef && verification.tx_ref !== txRef) {
      return Response.json(
        { ok: false, error: "The verified transaction reference did not match." },
        { status: 422 },
      );
    }
    const verified = isSuccessfulFlutterwaveStatus(verification.status);

    if (verified) {
      storeVerifiedTransaction({
        tx_ref: verification.tx_ref,
        status: verification.status,
        ...(verification.amount !== undefined ? { amount: verification.amount } : {}),
        ...(verification.currency !== undefined ? { currency: verification.currency } : {}),
        ...(verification.id !== undefined ? { id: verification.id } : {}),
        ...(verification.customer !== undefined ? { customer: verification.customer } : {}),
      });
    }

    return Response.json({
      ok: true,
      verified,
      status: verification.status,
      tx_ref: verification.tx_ref,
      amount: verification.amount,
      currency: verification.currency,
      id: verification.id,
      customer: verification.customer,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Flutterwave verification failed.";

    return Response.json(
      {
        ok: false,
        error: message,
      },
      { status: 502 },
    );
  }
}
