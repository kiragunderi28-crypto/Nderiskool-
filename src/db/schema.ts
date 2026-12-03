import { relations } from 'drizzle-orm';
import {
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const cashierLedgerEntries = pgTable('cashier_ledger_entries', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  txRef: text('tx_ref').notNull().unique(),
  channel: text('channel').notNull(),
  action: text('action').notNull(),
  status: text('status').notNull(),
  usdAmount: doublePrecision('usd_amount').notNull(),
  kesAmount: integer('kes_amount').notNull(),
  destination: text('destination'),
  receipt: text('receipt'),
  note: text('note'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  ledgerEntries: many(cashierLedgerEntries),
}));

export const cashierLedgerEntriesRelations = relations(
  cashierLedgerEntries,
  ({ one }) => ({
    owner: one(users, {
      fields: [cashierLedgerEntries.userId],
      references: [users.id],
    }),
  })
);
