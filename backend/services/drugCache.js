// openFDA search cache in DynamoDB (owner: Ahmed Yasser). Used on the Floci/AWS deployment.
//
// Same idea as Lab 7: the table name comes from an environment variable and the Lambda's IAM role
// gives the permission, so there are no keys in the code. When DRUG_CACHE_TABLE is not set
// (on your PC or on Vercel) the cache is simply switched off and every search goes to openFDA.
//
//   table   FamilyDoseDrugCache     key: term (String)
//   item    { term, results, savedAt, expiresAt }   expiresAt = now + 24 hours (epoch seconds)
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, PutCommand } = require('@aws-sdk/lib-dynamodb');

const TABLE = process.env.DRUG_CACHE_TABLE;
const ONE_DAY = 24 * 60 * 60;

const db = TABLE ? DynamoDBDocumentClient.from(new DynamoDBClient({})) : null;

function isOn() {
  return Boolean(db);
}

// Returns the saved results for this search term, or null (not saved, too old, or cache off).
async function get(term) {
  if (!db) return null;
  try {
    const result = await db.send(new GetCommand({ TableName: TABLE, Key: { term } }));
    const item = result.Item;
    if (!item || item.expiresAt < Math.floor(Date.now() / 1000)) return null;
    return item.results;
  } catch (error) {
    // A cache problem must never break the search: log it and ask openFDA instead.
    console.error(JSON.stringify({ drugCache: 'read failed', reason: error.message }));
    return null;
  }
}

async function put(term, results) {
  if (!db) return;
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.send(new PutCommand({
      TableName: TABLE,
      Item: { term, results, savedAt: new Date().toISOString(), expiresAt: now + ONE_DAY }
    }));
  } catch (error) {
    console.error(JSON.stringify({ drugCache: 'write failed', reason: error.message }));
  }
}

module.exports = { isOn, get, put };
