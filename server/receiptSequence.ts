import type { Pool, RowDataPacket } from 'mysql2/promise';

interface SequenceRow extends RowDataPacket {
  next_number: number;
}

export class ReceiptSequenceService {
  constructor(private readonly pool: Pool) {}

  async initialize(): Promise<void> {
    await this.pool.execute(`
      CREATE TABLE IF NOT EXISTS lapista_receipt_sequences (
        receipt_year SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
        next_number INT UNSIGNED NOT NULL DEFAULT 0,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
  }

  async reserve(year: number, count: number): Promise<string[]> {
    if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new Error('invalid_year');
    if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error('invalid_count');

    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute('INSERT IGNORE INTO lapista_receipt_sequences (receipt_year, next_number) VALUES (?, 0)', [year]);
      const [rows] = await connection.execute<SequenceRow[]>(
        'SELECT next_number FROM lapista_receipt_sequences WHERE receipt_year = ? FOR UPDATE',
        [year],
      );
      const first = Number(rows[0]?.next_number ?? 0) + 1;
      const last = first + count - 1;
      if (!Number.isSafeInteger(last) || last > 2_147_483_647) throw new Error('sequence_exhausted');
      await connection.execute('UPDATE lapista_receipt_sequences SET next_number = ? WHERE receipt_year = ?', [last, year]);
      await connection.commit();
      return Array.from({ length: count }, (_, index) => `LP-${year}-${String(first + index).padStart(4, '0')}`);
    } catch (error) {
      await connection.rollback().catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  }
}
