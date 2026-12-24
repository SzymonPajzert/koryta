import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectStorageEmulator,
  deleteObject,
  getBytes,
  getStorage,
  listAll,
  ref,
  uploadString,
  type FirebaseStorage,
} from "firebase/storage";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** What storage.rules lets a browser do with the default bucket: nothing, as
 * nothing in the app reads or writes there. Storage rules deploy on their own,
 * like Firestore's.
 *
 *   devns npm run test:rules
 */
const BUCKET = "demo-koryta-rules.firebasestorage.app";
const [HOST, PORT] = (
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? "127.0.0.1:9198"
).split(":");
const FILE = "people/picture";

const apps: FirebaseApp[] = [];

/** A browser's Storage; "owner" is the emulator's own, past the rules. */
function storageAs(who: string, claims?: Record<string, unknown>) {
  const app = initializeApp(
    { projectId: "demo-koryta-rules", storageBucket: BUCKET },
    `storage-${who}`,
  );
  apps.push(app);
  const storage = getStorage(app);
  connectStorageEmulator(
    storage,
    HOST!,
    Number(PORT),
    who === "owner"
      ? { mockUserToken: "owner" }
      : claims
        ? { mockUserToken: { sub: who, user_id: who, ...claims } }
        : {},
  );
  return storage;
}

let browsers: [string, FirebaseStorage][];

beforeAll(async () => {
  await uploadString(ref(storageAs("owner"), FILE), "a picture");
  browsers = [
    ["anybody signed out", storageAs("anonymous")],
    ["a reader", storageAs("reader", {})],
    [
      "the owner",
      storageAs("admin", { admin: true, datascience: true, owner: true }),
    ],
  ];
});

afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)));
});

const refused = { code: "storage/unauthorized" };

describe("the default bucket", () => {
  it("hands out nothing, and says to nobody what is there", async () => {
    for (const [who, storage] of browsers) {
      await expect(getBytes(ref(storage, FILE)), who).rejects.toMatchObject(
        refused,
      );
      for (const folder of ["", "people"]) {
        await expect(listAll(ref(storage, folder)), who).rejects.toMatchObject(
          refused,
        );
      }
    }
  });

  it("takes nothing from a browser, and lets it remove nothing", async () => {
    for (const [who, storage] of browsers) {
      for (const path of [FILE, "new.txt"]) {
        await expect(
          uploadString(ref(storage, path), "mine"),
          `${who}: ${path}`,
        ).rejects.toMatchObject(refused);
      }
      await expect(deleteObject(ref(storage, FILE)), who).rejects.toMatchObject(
        refused,
      );
    }
  });
});
