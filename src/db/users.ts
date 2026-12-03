import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { cashierLedgerEntries, users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName || null,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed:', error);
    throw new Error('Failed to synchronize user account.', { cause: error });
  }
}

export async function listUserLedgerEntries(uid: string) {
  try {
    const rows = await db
      .select({
        id: cashierLedgerEntries.id,
        txRef: cashierLedgerEntries.txRef,
        channel: cashierLedgerEntries.channel,
        action: cashierLedgerEntries.action,
        status: cashierLedgerEntries.status,
        usdAmount: cashierLedgerEntries.usdAmount,
        kesAmount: cashierLedgerEntries.kesAmount,
        destination: cashierLedgerEntries.destination,
        receipt: cashierLedgerEntries.receipt,
        note: cashierLedgerEntries.note,
        createdAt: cashierLedgerEntries.createdAt,
        updatedAt: cashierLedgerEntries.updatedAt,
      })
      .from(cashierLedgerEntries)
      .innerJoin(users, eq(cashierLedgerEntries.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(cashierLedgerEntries.createdAt))
      .limit(100);

    return rows;
  } catch (error) {
    console.error('Database query failed:', error);
    throw new Error('Failed to load ledger entries.', { cause: error });
  }
}

export interface UpsertLedgerEntryInput {
  txRef: string;
  channel: string;
  action: string;
  status: string;
  usdAmount: number;
  kesAmount: number;
  destination?: string;
  receipt?: string;
  note?: string;
}

export async function upsertUserLedgerEntry(
  uid: string,
  email: string,
  input: UpsertLedgerEntryInput
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const existing = await db
      .select({
        id: cashierLedgerEntries.id,
        userId: cashierLedgerEntries.userId,
      })
      .from(cashierLedgerEntries)
      .where(eq(cashierLedgerEntries.txRef, input.txRef))
      .limit(1);

    if (existing[0] && existing[0].userId !== user.id) {
      throw new Error('Forbidden: Ledger reference belongs to another user.');
    }

    const result = await db
      .insert(cashierLedgerEntries)
      .values({
        userId: user.id,
        txRef: input.txRef,
        channel: input.channel,
        action: input.action,
        status: input.status,
        usdAmount: input.usdAmount,
        kesAmount: input.kesAmount,
        destination: input.destination || null,
        receipt: input.receipt || null,
        note: input.note || null,
      })
      .onConflictDoUpdate({
        target: cashierLedgerEntries.txRef,
        set: {
          status: input.status,
          receipt: input.receipt || null,
          note: input.note || null,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error: any) {
    if (error?.message?.startsWith('Forbidden:')) {
      throw error;
    }
    console.error('Database query failed:', error);
    throw new Error('Failed to persist ledger entry.', { cause: error });
  }
}
