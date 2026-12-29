import crypto from "node:crypto";
import { dbQuery, isDatabaseConfigured } from "../db/pool.js";
import { NotFoundError } from "../utils/errors.js";

export interface NotificationRecord {
  id: string;
  wallet_address: string;
  severity: "info" | "warning" | "critical" | "success";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

const memoryNotifications: NotificationRecord[] = [];

export function resetNotificationMemoryStore(): void {
  memoryNotifications.length = 0;
}

export async function createNotification(input: {
  walletAddress: string;
  severity?: NotificationRecord["severity"];
  title: string;
  body: string;
  link?: string | null;
}): Promise<NotificationRecord> {
  const record: NotificationRecord = {
    id: crypto.randomUUID(),
    wallet_address: input.walletAddress,
    severity: input.severity ?? "info",
    title: input.title,
    body: input.body,
    link: input.link ?? null,
    read_at: null,
    created_at: new Date().toISOString(),
  };

  if (isDatabaseConfigured()) {
    const res = await dbQuery<NotificationRecord>(
      `INSERT INTO notifications (id, wallet_address, severity, title, body, link, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [
        record.id,
        record.wallet_address,
        record.severity,
        record.title,
        record.body,
        record.link,
        record.created_at,
      ],
    );
    return res.rows[0] ?? record;
  }

  memoryNotifications.unshift(record);
  return record;
}

export async function listNotifications(
  walletAddress: string,
  limit = 20,
): Promise<{ items: NotificationRecord[]; unreadCount: number }> {
  if (isDatabaseConfigured()) {
    const [rows, count] = await Promise.all([
      dbQuery<NotificationRecord>(
        `SELECT id, wallet_address, severity, title, body, link, read_at, created_at
         FROM notifications
         WHERE wallet_address = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [walletAddress, limit],
      ),
      dbQuery<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM notifications
         WHERE wallet_address = $1 AND read_at IS NULL`,
        [walletAddress],
      ),
    ]);
    return {
      items: rows.rows,
      unreadCount: Number(count.rows[0]?.count ?? 0),
    };
  }

  const items = memoryNotifications
    .filter((item) => item.wallet_address === walletAddress)
    .slice(0, limit);
  return {
    items,
    unreadCount: memoryNotifications.filter(
      (item) => item.wallet_address === walletAddress && item.read_at === null,
    ).length,
  };
}

export async function markNotificationRead(
  notificationId: string,
  walletAddress: string,
): Promise<NotificationRecord> {
  const now = new Date().toISOString();
  if (isDatabaseConfigured()) {
    const res = await dbQuery<NotificationRecord>(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, $3)
       WHERE id = $1 AND wallet_address = $2
       RETURNING id, wallet_address, severity, title, body, link, read_at, created_at`,
      [notificationId, walletAddress, now],
    );
    if (!res.rows[0]) {
      throw new NotFoundError("Notification not found.");
    }
    return res.rows[0];
  }

  const notification = memoryNotifications.find(
    (item) => item.id === notificationId && item.wallet_address === walletAddress,
  );
  if (!notification) {
    throw new NotFoundError("Notification not found.");
  }
  notification.read_at = notification.read_at ?? now;
  return { ...notification };
}
