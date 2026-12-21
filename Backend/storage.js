// Where uploaded files live. With MongoDB (MONGODB_URI) they go into GridFS in the same
// database, so they survive restarts and redeploys on hosts with throwaway disks
// (Render, Railway, Heroku). Without it they're saved under UPLOAD_DIR on local disk.
//
// Files are addressed by a key like "records/<uuid>.pdf" or "doctors/<uuid>.jpg".
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GridFSBucket } from "mongodb";
import { mongoDb } from "./db.js";

export function createStorage(uploadDir) {
  const mdb = mongoDb();
  if (mdb) {
    const bucket = new GridFSBucket(mdb, { bucketName: "uploads" });
    const find = async (key) => (await bucket.find({ filename: key }).limit(1).toArray())[0];
    return {
      kind: "mongodb",
      async put(key, buffer, contentType) {
        await pipeline(Readable.from(buffer), bucket.openUploadStream(key, { metadata: { contentType } }));
      },
      // Returns a readable stream, or null if the file isn't there.
      async get(key) {
        const file = await find(key);
        return file ? bucket.openDownloadStream(file._id) : null;
      },
      async remove(key) {
        const file = await find(key);
        if (file) await bucket.delete(file._id).catch(() => {});
      },
    };
  }

  const full = (key) => {
    const p = path.resolve(uploadDir, key);
    if (!p.startsWith(path.resolve(uploadDir) + path.sep)) throw new Error("Bad file key"); // no ../ escapes
    return p;
  };
  return {
    kind: "disk",
    async put(key, buffer) {
      fs.mkdirSync(path.dirname(full(key)), { recursive: true });
      await fs.promises.writeFile(full(key), buffer);
    },
    async get(key) {
      const p = full(key);
      return fs.existsSync(p) ? fs.createReadStream(p) : null;
    },
    async remove(key) {
      await fs.promises.rm(full(key), { force: true });
    },
  };
}
