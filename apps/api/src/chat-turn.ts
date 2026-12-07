// Per-chat ordering across concurrent webhooks: a message waits while an earlier one from the
// same chat is still being handled. The wait is bounded, so ordering can never block a reply.
const ABANDONED_AFTER_MS = 30_000;
const POLL_MS = 100;

export async function withChatTurn<T>(
  db: D1Database,
  input: { chatHash: string; eventHash: string; sentAt: number; waitMs: number },
  work: () => Promise<T>,
): Promise<T> {
  try {
    await db.prepare("INSERT OR IGNORE INTO whatsapp_chat_turns(event_hash,chat_hash,sent_at,claimed_at) VALUES(?,?,?,?)")
      .bind(input.eventHash, input.chatHash, input.sentAt, new Date().toISOString()).run();
  } catch (error) {
    if (!/no such table/i.test(error instanceof Error ? error.message : String(error))) throw error;
    return work();
  }
  try {
    const started = Date.now();
    while (Date.now() - started < input.waitMs) {
      const earlier = await db.prepare(`SELECT 1 AS yes FROM whatsapp_chat_turns t JOIN whatsapp_chat_turns mine ON mine.event_hash=?
        WHERE t.chat_hash=mine.chat_hash AND t.event_hash<>mine.event_hash AND t.claimed_at>?
          AND (t.sent_at<mine.sent_at OR (t.sent_at=mine.sent_at AND t.rowid<mine.rowid)) LIMIT 1`)
        .bind(input.eventHash, new Date(Date.now() - ABANDONED_AFTER_MS).toISOString()).first();
      if (!earlier) break;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    return await work();
  } finally {
    await db.prepare("DELETE FROM whatsapp_chat_turns WHERE event_hash=?").bind(input.eventHash).run();
  }
}
