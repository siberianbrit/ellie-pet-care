import { createHash } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import { logger } from "firebase-functions";
import { onSchedule } from "firebase-functions/v2/scheduler";

initializeApp();

const db = getFirestore();
const messaging = getMessaging();

const TIME_ZONE = "Europe/Prague";
const REMINDER_WINDOW_MINUTES = 30;
const PROCESSING_LOCK_MINUTES = 20;
const MEDICATION_REMINDER_HOURS = [8, 10, 12, 14, 16, 18];
const DENTAL_REMINDER_HOURS = [14, 16, 18, 20];

type DoseEntry = { id?: string; date: string; estimated?: boolean };
type Medication = {
  id: string;
  name: string;
  intervalDays?: number;
  lastGiven?: string;
  doseHistory?: DoseEntry[];
};
type CareEvent = {
  id: string;
  title: string;
  date: string;
  time?: string;
  kind?: string;
  note?: string;
  done?: boolean;
};
type EllieData = {
  meds?: Medication[];
  events?: CareEvent[];
  teethHistory?: string[];
  teethDone?: string;
};
type LocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  date: string;
};
type Reminder = {
  key: string;
  title: string;
  body: string;
  category: string;
  scheduledDate: string;
  scheduledTime: string;
};

const dateParts = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return { year, month, day };
};

function addDays(date: string, days: number): string {
  const { year, month, day } = dateParts(date);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return [
    value.getUTCFullYear(),
    String(value.getUTCMonth() + 1).padStart(2, "0"),
    String(value.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function addMonths(date: string, months: number): string {
  const { year, month, day } = dateParts(date);
  const firstOfTarget = new Date(Date.UTC(year, month - 1 + months, 1));
  const targetYear = firstOfTarget.getUTCFullYear();
  const targetMonth = firstOfTarget.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return [
    targetYear,
    String(targetMonth + 1).padStart(2, "0"),
    String(Math.min(day, lastDay)).padStart(2, "0"),
  ].join("-");
}

function getLocalParts(now: Date): LocalParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  return {
    year,
    month,
    day,
    hour: Number(values.hour),
    minute: Number(values.minute),
    date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

function isWithinReminderWindow(
  targetDate: string,
  targetTime: string,
  localNow: LocalParts,
): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(targetTime);
  if (!match) return false;
  const [year, month, day] = targetDate.split("-").map(Number);
  const targetHour = Number(match[1]);
  const targetMinute = Number(match[2]);
  if (
    !year || !month || !day ||
    targetHour > 23 || targetMinute > 59
  ) return false;

  // Compare local wall-clock values. The scheduler runs every 15 minutes;
  // a 30-minute window also tolerates a delayed invocation or one retry.
  const target = Date.UTC(year, month - 1, day, targetHour, targetMinute);
  const current = Date.UTC(
    localNow.year,
    localNow.month - 1,
    localNow.day,
    localNow.hour,
    localNow.minute,
  );
  const elapsedMinutes = (current - target) / 60_000;
  return elapsedMinutes >= 0 && elapsedMinutes < REMINDER_WINDOW_MINUTES;
}

function nextMedicationDate(medication: Medication): string | null {
  const history = [...(medication.doseHistory ?? [])]
    .filter((dose) => typeof dose.date === "string" && dose.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const lastDate = history[history.length - 1]?.date || medication.lastGiven;
  if (!lastDate) return null;

  if (medication.id === "simparica") {
    const doseCount = Math.max(history.length, medication.lastGiven ? 1 : 0);
    return addMonths(lastDate, doseCount % 2 === 1 ? 1 : 2);
  }
  if (medication.id === "guard-m" || medication.id === "drontal") {
    return addMonths(lastDate, 3);
  }
  const interval = Number(medication.intervalDays);
  return Number.isInteger(interval) && interval > 0
    ? addDays(lastDate, interval)
    : null;
}

function buildReminders(data: EllieData, localNow: LocalParts): Reminder[] {
  const reminders: Reminder[] = [];

  for (const medication of data.meds ?? []) {
    const dueDate = nextMedicationDate(medication);
    if (!dueDate) continue;

    for (const daysBefore of [7, 3, 1]) {
      const reminderDate = addDays(dueDate, -daysBefore);
      if (isWithinReminderWindow(reminderDate, "09:00", localNow)) {
        reminders.push({
          key: `med-${medication.id}-${dueDate}-minus-${daysBefore}`,
          title: `Ellie: ${medication.name}`,
          body: `${medication.name} is due in ${daysBefore} ${daysBefore === 1 ? "day" : "days"}.`,
          category: "medication",
          scheduledDate: reminderDate,
          scheduledTime: "09:00",
        });
      }
    }

    // The due-day cycle repeats daily while the dose remains unrecorded.
    // Once a dose is marked Given, nextMedicationDate moves forward and
    // the remaining reminders for the old due date stop automatically.
    if (dueDate <= localNow.date) {
      for (const hour of MEDICATION_REMINDER_HOURS) {
        const time = `${String(hour).padStart(2, "0")}:00`;
        if (isWithinReminderWindow(localNow.date, time, localNow)) {
          reminders.push({
            key: `med-${medication.id}-${dueDate}-due-${localNow.date}-${time}`,
            title: `Ellie: ${medication.name}`,
            body: `Please give Ellie ${medication.name} and mark it as Given in the app.`,
            category: "medication",
            scheduledDate: localNow.date,
            scheduledTime: time,
          });
        }
      }
    }
  }

  const teethHistory = [...(data.teethHistory ?? [])].filter(Boolean).sort();
  const lastDentalDate = teethHistory[teethHistory.length - 1] || data.teethDone || "";
  const dentalDueDate = lastDentalDate ? addDays(lastDentalDate, 2) : localNow.date;
  if (dentalDueDate <= localNow.date && !teethHistory.includes(localNow.date)) {
    for (const hour of DENTAL_REMINDER_HOURS) {
      const time = `${String(hour).padStart(2, "0")}:00`;
      if (isWithinReminderWindow(localNow.date, time, localNow)) {
        reminders.push({
          key: `dental-${dentalDueDate}-due-${localNow.date}-${time}`,
          title: "Ellie: teeth cleaning",
          body: "It's time for Ellie's teeth cleaning. Mark it as Done when finished.",
          category: "dental",
          scheduledDate: localNow.date,
          scheduledTime: time,
        });
      }
    }
  }

  for (const event of data.events ?? []) {
    if (!event.id || !event.date || !event.title || event.done) continue;
    if (event.date < localNow.date) continue;
    const eventTime = event.time || "09:00";

    for (const daysBefore of [3, 1]) {
      const reminderDate = addDays(event.date, -daysBefore);
      if (isWithinReminderWindow(reminderDate, "09:00", localNow)) {
        reminders.push({
          key: `event-${event.id}-${event.date}-minus-${daysBefore}`,
          title: `Ellie: ${event.title}`,
          body: `${event.title} is scheduled in ${daysBefore} ${daysBefore === 1 ? "day" : "3 days"}.`,
          category: event.kind || "event",
          scheduledDate: reminderDate,
          scheduledTime: "09:00",
        });
      }
    }

    if (isWithinReminderWindow(event.date, eventTime, localNow)) {
      reminders.push({
        key: `event-${event.id}-${event.date}-at-${eventTime}`,
        title: `Ellie: ${event.title}`,
        body: event.note
          ? `${event.title} is scheduled now. ${event.note}`
          : `${event.title} is scheduled now.`,
        category: event.kind || "event",
        scheduledDate: event.date,
        scheduledTime: eventTime,
      });
    }
  }

  return reminders;
}

function reminderDocumentId(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

async function sendReminder(
  userId: string,
  reminder: Reminder,
  tokens: string[],
  deviceRefs: FirebaseFirestore.DocumentReference[],
): Promise<boolean> {
  const logRef = db.doc(
    `users/${userId}/notificationLogs/${reminderDocumentId(reminder.key)}`,
  );
  const now = Date.now();

  const claimed = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(logRef);
    if (snapshot.exists) {
      const status = snapshot.get("status");
      const startedAt = snapshot.get("startedAt") as Timestamp | undefined;
      const lockExpired = !startedAt ||
        now - startedAt.toMillis() > PROCESSING_LOCK_MINUTES * 60_000;
      if (status === "sent" || (status === "sending" && !lockExpired)) {
        return false;
      }
    }
    transaction.set(logRef, {
      status: "sending",
      reminderKey: reminder.key,
      category: reminder.category,
      scheduledDate: reminder.scheduledDate,
      scheduledTime: reminder.scheduledTime,
      startedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }, { merge: true });
    return true;
  });

  if (!claimed) return false;

  let sentAny = false;
  let successCount = 0;
  let failureCount = 0;

  try {
    for (let offset = 0; offset < tokens.length; offset += 500) {
      const tokenChunk = tokens.slice(offset, offset + 500);
      const refChunk = deviceRefs.slice(offset, offset + 500);
      const message: MulticastMessage = {
        tokens: tokenChunk,
        data: {
          title: reminder.title,
          body: reminder.body,
          category: reminder.category,
          reminderKey: reminder.key,
        },
        webpush: {
          headers: { Urgency: "high", TTL: "3600" },
        },
      };
      const response = await messaging.sendEachForMulticast(message);
      successCount += response.successCount;
      failureCount += response.failureCount;
      if (response.successCount > 0) sentAny = true;

      const invalidTokens: FirebaseFirestore.DocumentReference[] = [];
      response.responses.forEach((result, index) => {
        const code = result.error?.code || "";
        if (
          !result.success &&
          (code.includes("registration-token-not-registered") ||
            code.includes("invalid-registration-token"))
        ) {
          invalidTokens.push(refChunk[index]);
        }
      });
      if (invalidTokens.length) {
        const batch = db.batch();
        invalidTokens.forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
    }

    await logRef.set({
      status: sentAny ? "sent" : "failed",
      successCount,
      failureCount,
      completedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    }, { merge: true });

    return sentAny;
  } catch (error) {
    await logRef.set({
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      updatedAt: Timestamp.now(),
    }, { merge: true });
    logger.error("Failed to send Ellie reminder", { userId, key: reminder.key, error });
    return false;
  }
}

export const sendEllieCareReminders = onSchedule(
  {
    schedule: "every 15 minutes",
    timeZone: TIME_ZONE,
    region: "europe-west3",
    timeoutSeconds: 120,
    memory: "256MiB",
    maxInstances: 1,
  },
  async () => {
    const localNow = getLocalParts(new Date());
    const appDataSnapshots = await db.collectionGroup("appData").get();
    let usersChecked = 0;
    let notificationsSent = 0;

    for (const appDataSnapshot of appDataSnapshots.docs) {
      if (appDataSnapshot.id !== "main") continue;
      const userRef = appDataSnapshot.ref.parent.parent;
      if (!userRef) continue;
      usersChecked += 1;

      const data = (appDataSnapshot.get("data") || {}) as EllieData;
      const reminders = buildReminders(data, localNow);
      if (!reminders.length) continue;

      const devicesSnapshot = await userRef.collection("devices")
        .where("notificationsEnabled", "==", true)
        .get();
      const activeDevices = devicesSnapshot.docs.filter(
        (device) => typeof device.get("token") === "string" && device.get("token"),
      );
      if (!activeDevices.length) continue;

      const tokens = activeDevices.map((device) => device.get("token") as string);
      const deviceRefs = activeDevices.map((device) => device.ref);

      for (const reminder of reminders) {
        const sent = await sendReminder(
          userRef.id,
          reminder,
          tokens,
          deviceRefs,
        );
        if (sent) notificationsSent += 1;
      }
    }

    logger.info("Ellie reminder check completed", {
      localDate: localNow.date,
      localTime: `${String(localNow.hour).padStart(2, "0")}:${String(localNow.minute).padStart(2, "0")}`,
      usersChecked,
      notificationsSent,
    });
  },
);
