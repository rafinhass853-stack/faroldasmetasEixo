import { createHmac, timingSafeEqual } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";

initializeApp();
const db = getFirestore();
const cobliWebhookSecret = defineSecret("COBLI_WEBHOOK_SECRET");
const SPEED_EVENT_TYPES = new Set([
  "alert_driven_over_speed",
  "end_alert_driven_over_speed"
]);

function validSignature(rawBody, receivedSignature, secret) {
  if (typeof receivedSignature !== "string" || !/^[a-f0-9]{64}$/i.test(receivedSignature)) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(receivedSignature, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

export const cobliSpeedWebhook = onRequest(
  { region: "southamerica-east1", secrets: [cobliWebhookSecret], cors: false, timeoutSeconds: 10, memory: "256MiB" },
  async (req, res) => {
    if (req.method !== "POST") return res.status(405).send("method_not_allowed");

    const rawBody = req.rawBody;
    const signature = req.get("X-Cobli-Signature");
    const secret = cobliWebhookSecret.value();
    if (!rawBody || !secret || !validSignature(rawBody, signature, secret)) {
      return res.status(400).send("invalid_signature");
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return res.status(400).send("invalid_json");
    }

    if (typeof event?.eventId !== "string" || !/^[a-f0-9-]{36}$/i.test(event.eventId) || !event?.eventTime || !event?.eventType || !event?.eventData || typeof event.eventData !== "object") {
      return res.status(400).send("invalid_event_envelope");
    }

    // A assinatura Cobli "speed" entrega o início e o fim do mesmo alerta.
    // Outros tipos não fazem parte deste endpoint e são confirmados sem gravação.
    if (!SPEED_EVENT_TYPES.has(event.eventType)) {
      return res.status(200).json({ received: true, ignored: true });
    }

    const data = event.eventData;
    if (typeof data.speedInKmh !== "number" || typeof data.speedLimitInKmh !== "number") {
      return res.status(400).send("invalid_speed_payload");
    }
    if (event.eventType === "end_alert_driven_over_speed" &&
        (typeof data.durationAboveInMillis !== "number" || !data.startTime)) {
      return res.status(400).send("invalid_speed_end_payload");
    }

    try {
      const ref = db.collection("cobli_speed_events").doc(String(event.eventId));
      await ref.create({
        eventId: String(event.eventId),
        eventType: event.eventType,
        eventTime: String(event.eventTime),
        receivedAt: FieldValue.serverTimestamp(),
        licensePlate: String(data.licensePlate || "").toUpperCase(),
        vehicleId: data.vehicleId || null,
        deviceId: data.deviceId || null,
        driverId: data.driverId || null,
        speedInKmh: data.speedInKmh,
        speedLimitInKmh: data.speedLimitInKmh,
        excessInKmh: Math.max(0, data.speedInKmh - data.speedLimitInKmh),
        severity: data.severity || null,
        startTime: data.startTime || null,
        durationAboveInMillis: data.durationAboveInMillis ?? null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        payload: event
      });
      return res.status(200).json({ received: true, duplicate: false });
    } catch (error) {
      if (error?.code === 6 || error?.code === "already-exists" || error?.code === "ALREADY_EXISTS") {
        return res.status(200).json({ received: true, duplicate: true });
      }
      console.error("Cobli webhook persistence error", error);
      return res.status(500).send("persistence_error");
    }
  }
);
