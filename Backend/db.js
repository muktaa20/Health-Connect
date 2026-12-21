import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MongoClient } from "mongodb";

const dir = path.dirname(fileURLToPath(import.meta.url));
// DB_FILE can point elsewhere, e.g. so automated tests never touch the real data.
const DB_FILE = process.env.DB_FILE || path.join(dir, "data", "db.json");
const SEED_FILE = path.join(dir, "data", "seed.json");
// With MONGODB_URI set, data lives in MongoDB (e.g. Atlas). Without it, in db.json.
const MONGODB_URI = process.env.MONGODB_URI;

// Lists that are saved. Departments always come from seed.json; doctors start from
// seed.json and are saved from the first time anything is saved.
const SAVED_LISTS = [
  "users", "appointments", "messages", "doctors", "reviews", "records", "leaves",
  "notifications", "audit", "waitlist", "applications",
];

const seed = JSON.parse(fs.readFileSync(SEED_FILE, "utf8"));
const readFile = () => (fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, "utf8")) : {});

function build(saved) {
  const data = { departments: seed.departments };
  for (const key of SAVED_LISTS) data[key] = saved[key]?.length ? saved[key] : key === "doctors" ? seed.doctors : [];
  // Saved doctors made before a field existed get it from the matching seed doctor;
  // values already saved (e.g. admin edits) are kept.
  for (const d of data.doctors) {
    const fromSeed = seed.doctors.find((s) => s.id === d.id);
    if (fromSeed) for (const [k, v] of Object.entries(fromSeed)) if (!(k in d)) d[k] = v;
  }
  return data;
}

// ---------- MongoDB ----------
// The app keeps working on in-memory lists. Each list is a collection; save() writes
// only the documents that were added, changed or removed since the last save.
let mongo = null;
const snapshots = {}; // list -> Map(id -> JSON of the last saved version)

async function loadFromMongo() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  mongo = client.db(process.env.MONGODB_DB || "health_connect");
  const saved = {};
  for (const key of SAVED_LISTS) {
    await mongo.collection(key).createIndex({ id: 1 }, { unique: true });
    saved[key] = await mongo.collection(key).find({}, { projection: { _id: 0 } }).toArray();
  }
  // First run against an empty database: bring over what's in db.json.
  if (SAVED_LISTS.every((k) => saved[k].length === 0) && fs.existsSync(DB_FILE)) {
    console.log("[db] MongoDB is empty, importing data/db.json");
    Object.assign(saved, readFile());
  }
  console.log("[db] using MongoDB");
  return saved;
}

let writing = Promise.resolve();
async function writeChanges(data) {
  for (const key of SAVED_LISTS) {
    const before = snapshots[key] || new Map();
    const now = new Map(data[key].map((doc) => [doc.id, JSON.stringify(doc)]));
    const ops = [];
    for (const [id, json] of now)
      if (before.get(id) !== json) ops.push({ replaceOne: { filter: { id }, replacement: JSON.parse(json), upsert: true } });
    for (const id of before.keys()) if (!now.has(id)) ops.push({ deleteOne: { filter: { id } } });
    if (ops.length) await mongo.collection(key).bulkWrite(ops, { ordered: false });
    snapshots[key] = now;
  }
}

// ---------- start-up ----------
export const db = build(MONGODB_URI ? await loadFromMongo() : readFile());
if (mongo) await writeChanges(db); // stores the import / seed doctors, and fills the snapshots

// Windows refuses to replace a file while another program (a virus scanner, a backup) has it open.
// That passes in a moment, so try again for up to half a second before giving up.
function replaceFile(from, to) {
  for (let tries = 1; ; tries++) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (tries >= 50 || !["EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

export function save() {
  if (mongo) {
    // Writes run one after another, in the order save() was called.
    writing = writing.then(() => writeChanges(db)).catch((err) => console.error("[db] save failed:", err.message));
    return;
  }
  const out = Object.fromEntries(SAVED_LISTS.map((key) => [key, db[key]]));
  // Write to a temporary file, then swap it in, so a crash mid-write can't leave db.json half-written.
  const tmp = `${DB_FILE}.tmp`;
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
  replaceFile(tmp, DB_FILE);
}

// Waits for pending MongoDB writes (used on shutdown).
export const flush = () => writing;

// The MongoDB database when MONGODB_URI is set (used for file storage), else null.
export const mongoDb = () => mongo;
