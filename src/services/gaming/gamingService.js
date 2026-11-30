
import { pgDb } from '../../utils/postgresDatabase.js';

export const GAMING_CHANNEL_ID = '1500934706118524982';
export const LIVE_HANGOUT_ID = '1485382495821365358';
export const MAIN_ROLE_ID = '1225514969270059061';

export const GAMING_TIMEZONE = 'Europe/Amsterdam';
export const GAMING_COLOR = 0xc27080;

let schemaPool;
let schemaPromise;

// ========================================
// DATABASE
// ========================================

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

// ========================================
// CREATE EVENT
// ========================================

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

// ========================================
// GET EVENT
// ========================================

export async function getGamingEvent(eventId) {
  const pool = await gamingPool();

  const { rows } = await pool.query(`
    SELECT *
    FROM mainly_gaming_events
    WHERE id = $1
  `, [eventId]);

  return rows[0] || null;
}

// ========================================
// GET MEMBERS
// ========================================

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

// ========================================
// SAVE DISCORD MESSAGE
// ========================================

export async function setGamingMessage(eventId, messageId) {
  const pool = await gamingPool();

  await pool.query(`
    UPDATE mainly_gaming_events
    SET message_id = $2,
        updated_at = NOW()
    WHERE id = $1
  `, [eventId, messageId]);
}

// ========================================
// MEMBERSHIP MANAGEMENT
// ========================================

export async function updateGamingMembership(
  eventId,
  userId,
  action
) {
  const pool = await gamingPool();
  const db = await pool.connect();

  try {
    await db.query('BEGIN');

    const { rows: [event] } = await db.query(`
      SELECT *
      FROM mainly_gaming_events
      WHERE id = $1
      FOR UPDATE
    `, [eventId]);

    if (!event) {
      throw new Error(
        'Deze activiteit bestaat niet meer.'
      );
    }

    if (
      event.status !== 'active' ||
      new Date(event.scheduled_at).getTime() <= Date.now()
    ) {
      throw new Error(
        'De aanmeldingen zijn gesloten.'
      );
    }

    if (event.host_id === userId) {
      throw new Error(
        'Je bent zelf de organisator!'
      );
    }

    const { rows: members } = await db.query(`
      SELECT *
      FROM mainly_gaming_members
      WHERE event_id = $1
      ORDER BY joined_at ASC, user_id ASC
    `, [eventId]);

    const players = members.filter(
      m => m.member_type === 'player'
    );

    const reserves = members.filter(
      m => m.member_type === 'reserve'
    );

    const costreamers = members.filter(
      m => m.member_type === 'costream'
    );

    const isPlayer = players.some(
      m => m.user_id === userId
    );

    const isReserve = reserves.some(
      m => m.user_id === userId
    );

    const isCostreamer = costreamers.some(
      m => m.user_id === userId
    );

    let message;
    let promotedUserId = null;

    // ========================================
    // JOIN SQUAD
    // ========================================

    if (action === 'join') {
      if (!event.looking_for_players) {
        throw new Error(
          'Er worden geen spelers gezocht.'
        );
      }

      if (isPlayer) {
        throw new Error(
          'Je zit al in deze squad!'
        );
      }

      if (players.length >= event.max_players) {
        throw new Error(
          'Deze squad zit helaas vol.'
        );
      }

      await db.query(`
        DELETE FROM mainly_gaming_members
        WHERE event_id = $1
          AND user_id = $2
          AND member_type = 'reserve'
      `, [eventId, userId]);

      await db.query(`
        INSERT INTO mainly_gaming_members
          (event_id, user_id, member_type)
        VALUES ($1, $2, 'player')
      `, [eventId, userId]);

      message = '🎮 Je zit in de squad!';
    }

    // ========================================
    // JOIN RESERVES
    // ========================================

    else if (action === 'reserve') {
      if (!event.allow_reserves) {
        throw new Error(
          'Reserves zijn niet toegestaan.'
        );
      }

      if (isPlayer) {
        throw new Error(
          'Je zit al in de squad.'
        );
      }

      if (isReserve) {
        throw new Error(
          'Je staat al op de reservelijst.'
        );
      }

      if (reserves.length >= event.max_reserves) {
        throw new Error(
          'De reservelijst zit vol.'
        );
      }

      await db.query(`
        INSERT INTO mainly_gaming_members
          (event_id, user_id, member_type)
        VALUES ($1, $2, 'reserve')
      `, [eventId, userId]);

      message = '🙋 Je staat op de reservelijst!';
    }

    // ========================================
    // JOIN CO-STREAM
    // ========================================

    else if (action === 'costream') {
      if (!event.allow_costream) {
        throw new Error(
          'Co-streaming is niet beschikbaar.'
        );
      }

      if (isCostreamer) {
        throw new Error(
          'Je bent al aangemeld als co-streamer.'
        );
      }

      if (costreamers.length >= event.max_costreamers) {
        throw new Error(
          'Alle co-streamplekken zijn bezet.'
        );
      }

      await db.query(`
        INSERT INTO mainly_gaming_members
          (event_id, user_id, member_type)
        VALUES ($1, $2, 'costream')
      `, [eventId, userId]);

      message = '🎥 Je bent aangemeld als co-streamer!';
    }

    // ========================================
    // LEAVE EVENT
    // ========================================

    else if (action === 'leave') {
      if (!isPlayer && !isReserve && !isCostreamer) {
        throw new Error(
          'Je bent nog niet aangemeld.'
        );
      }

      await db.query(`
        DELETE FROM mainly_gaming_members
        WHERE event_id = $1
          AND user_id = $2
      `, [eventId, userId]);

      // Promote the first reserve automatically.

      if (isPlayer && reserves.length > 0) {
        const nextReserve = reserves[0];

        await db.query(`
          UPDATE mainly_gaming_members
          SET member_type = 'player',
              joined_at = NOW()
          WHERE event_id = $1
            AND user_id = $2
            AND member_type = 'reserve'
        `, [eventId, nextReserve.user_id]);

        promotedUserId = nextReserve.user_id;
      }

      message = '👋 Je bent afgemeld voor deze activiteit.';
    }

    else {
      throw new Error('Onbekende actie.');
    }

    // ========================================
    // SAVE CHANGES
    // ========================================

    await db.query(`
      UPDATE mainly_gaming_events
      SET updated_at = NOW()
      WHERE id = $1
    `, [eventId]);

    await db.query('COMMIT');

    return {
      message,
      promotedUserId
    };

  } catch (error) {
    await db.query('ROLLBACK');
    throw error;

  } finally {
    db.release();
  }
}
