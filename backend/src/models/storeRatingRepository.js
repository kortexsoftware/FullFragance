const { query } = require("../data/pgDatabase");

const AGGREGATE = `
  SELECT store_id,
    ROUND(AVG(score)::numeric, 1)::float8 AS average,
    COUNT(*)::int AS count
  FROM store_ratings
`;

function toRating(row) {
  return {
    storeId: row.store_id,
    average: Number(row.average),
    count: Number(row.count),
  };
}

async function listRatings() {
  const result = await query(`${AGGREGATE} GROUP BY store_id ORDER BY store_id`);
  return (result.rows || []).map(toRating);
}

async function ratingFor(storeId) {
  const result = await query(`${AGGREGATE} WHERE store_id = $1 GROUP BY store_id`, [storeId]);
  return result.rows?.[0] ? toRating(result.rows[0]) : { storeId, average: null, count: 0 };
}

async function upsertRating({ storeId, voterKey, score }) {
  await query(
    `INSERT INTO store_ratings (store_id, voter_key, score) VALUES ($1, $2, $3)
     ON CONFLICT (store_id, voter_key) DO UPDATE SET
       score = EXCLUDED.score,
       updated_at = CURRENT_TIMESTAMP`,
    [storeId, voterKey, score]
  );
  return ratingFor(storeId);
}

async function removeRating({ storeId, voterKey }) {
  await query("DELETE FROM store_ratings WHERE store_id = $1 AND voter_key = $2", [storeId, voterKey]);
  return ratingFor(storeId);
}

module.exports = { listRatings, ratingFor, upsertRating, removeRating };
