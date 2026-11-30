
import { pgDb } from '../../utils/postgresDatabase.js';

export const GAMING_CHANNEL_ID = '1500934706118524982';
export const LIVE_HANGOUT_ID = '1485382495821365358';
export const MAIN_ROLE_ID = '1225514969270059061';

export const GAMING_TIMEZONE = 'Europe/Amsterdam';
export const GAMING_COLOR = 0xc27080;

let schemaPool;
let schemaPromise;

export async function gamingPool() {
  const pool = pgDb.pool;

  if (!pool) {
    throw new Error('Mainly Gaming requires PostgreSQL');
  }

  if (schemaPool !== pool) {
    schemaPool = pool;
    schemaPromise = undefined;
  }

  if (!schemaPromise) {
    schemaPromise = initializeGaming(pool).catch(error => {
      schemaPromise = undefined;
      throw error;
    });
  }

  await schemaPromise;
  return pool;
}

async function initializeGaming(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mainly_gaming_events (
      id BIGSERIAL PRIMARY KEY,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT,
      host_id TEXT NOT NULL,

      game TEXT NOT NULL,
      scheduled_at TIMESTAMPTZ NOT NULL,
      description TEXT,
      stream_url TEXT,

      is_streaming BOOLEAN NOT NULL DEFAULT FALSE,
      looking_for_players BOOLEAN NOT NULL DEFAULT FALSE,
      max_players INTEGER NOT NULL DEFAULT 0,

      allow_reserves BOOLEAN NOT NULL DEFAULT FALSE,
      max_reserves INTEGER NOT NULL DEFAULT 0,

      allow_costream BOOLEAN NOT NULL DEFAULT FALSE,
      max_costreamers INTEGER NOT NULL DEFAULT 0,

      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN (
          'active',
          'started',
          'cancelled',
          'completed'
        )),

      reminder_sent BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS mainly_gaming_members (
      event_id BIGINT NOT NULL
        REFERENCES mainly_gaming_events(id)
        ON DELETE CASCADE,

      user_id TEXT NOT NULL,

      member_type TEXT NOT NULL
        CHECK (member_type IN (
          'player',
          'reserve',
          'costream'
        )),

      joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

      PRIMARY KEY (event_id, user_id, member_type)
    );

    CREATE INDEX IF NOT EXISTS mainly_gaming_events_schedule
      ON mainly_gaming_events(status, scheduled_at);

    CREATE INDEX IF NOT EXISTS mainly_gaming_members_event
      ON mainly_gaming_members(event_id);
  `);
}

export async function createGamingEvent(data) {
  const pool = await gamingPool();

  const { rows } = await pool.query(`
    INSERT INTO mainly_gaming_events (
      guild_id,
      channel_id,
      host_id,
      game,
      scheduled_at,
      description,
      stream_url,
      is_streaming,
      looking_for_players,
      max_players,
      allow_reserves,
      max_reserves,
      allow_costream,
      max_costreamers
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11, $12, $13, $14
    )
    RETURNING *
  `, [
    data.guildId,
    GAMING_CHANNEL_ID,
    data.hostId,
    data.game,
    data.scheduledAt,
    data.description || null,
    data.streamUrl || null,
    data.isStreaming || false,
    data.lookingForPlayers || false,
    data.maxPlayers || 0,
    data.allowReserves || false,
    data.maxReserves || 0,
    data.allowCostream || false,
    data.maxCostreamers || 0
  ]);

  return rows[0];
}

export async function getGamingEvent(eventId) {
  const pool = await gamingPool();

  const { rows } = await pool.query(`
    SELECT *
    FROM mainly_gaming_events
    WHERE id = $1
  `, [eventId]);

  return rows[0] || null;
}

export async function getGamingMembers(eventId) {
  const pool = await gamingPool();

  const { rows } = await pool.query(`
    SELECT *
    FROM mainly_gaming_members
    WHERE event_id = $1
    ORDER BY joined_at ASC, user_id ASC
  `, [eventId]);

  return rows;
}

export async function setGamingMessage(eventId, messageId) {
  const pool = await gamingPool();

  await pool.query(`
    UPDATE mainly_gaming_events
    SET message_id = $2,
        updated_at = NOW()
    WHERE id = $1
  `, [eventId, messageId]);
}
