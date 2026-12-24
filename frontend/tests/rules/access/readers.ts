import { getAuth } from "firebase-admin/auth";

/** Who reads the site, each trusted with all that the one before is. */
export const READERS = [
  "logged out",
  "free account",
  "data group",
  "trial admin",
  "admin",
  "owner",
] as const;
export type Reader = (typeof READERS)[number];

/** The claims of each, as data/pipelines/src/set_auth_claims.py gives them. */
export const CLAIMS: Record<Reader, Record<string, true> | null> = {
  "logged out": null,
  "free account": {},
  "data group": { datascience: true },
  "trial admin": { admin: true, datascience: true, newAdmin: true },
  admin: { admin: true, datascience: true },
  owner: { admin: true, datascience: true, owner: true },
};

/** Whether `reader` is `first` or anybody trusted with more. */
export const from = (first: Reader, reader: Reader) =>
  READERS.indexOf(reader) >= READERS.indexOf(first);

export const uidOf = (reader: Reader) => `uid-${reader.replace(" ", "-")}`;

/** Whose work is all over the planted database, and none of the readers. */
export const CONTRIBUTOR = {
  uid: "uidWspolpracownika0000000001",
  email: "wspolpracownik@example.com",
  displayName: "Pola Wpisujaca",
};

/** What a browser without an account reads the declarations under. */
export const ANONYMOUS_READER_ID = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";

/** The header each reader's browser sends with a request. */
export type ReaderHeaders = Record<Reader, Record<string, string>>;

/** Makes the accounts in the Auth emulator and signs each reader in. */
export async function signEverybodyIn(): Promise<ReaderHeaders> {
  const auth = getAuth();
  // Whoever an earlier run in the same emulator left behind.
  const { users } = await auth.listUsers();
  await auth.deleteUsers(users.map(({ uid }) => uid));
  await auth.createUser({ ...CONTRIBUTOR, emailVerified: true });

  const headers: Partial<ReaderHeaders> = {
    "logged out": { "X-Reader-Id": ANONYMOUS_READER_ID },
  };
  for (const reader of READERS.slice(1)) {
    const uid = uidOf(reader);
    await auth.createUser({
      uid,
      email: `${uid}@example.org`,
      emailVerified: true,
    });
    await auth.setCustomUserClaims(uid, CLAIMS[reader]);
    const response = await fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=any`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: await auth.createCustomToken(uid),
          returnSecureToken: true,
        }),
      },
    );
    const { idToken } = (await response.json()) as { idToken: string };
    headers[reader] = { Authorization: `Bearer ${idToken}` };
  }
  return headers as ReaderHeaders;
}
