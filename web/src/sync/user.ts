import { cloud, type CloudUser } from '../api/cloud';

let me: CloudUser | undefined;
let meRequest: Promise<CloudUser | null> | undefined;
/** The request under way was made ahead of the screen that needs it. */
let ahead = false;

/** The session user, once openCloudDoc (or loadCloudUser) asked for it. */
export const cloudUser = (): CloudUser | undefined => me;

function request(): Promise<CloudUser | null> {
  if (meRequest) return meRequest;
  const asked = cloud.me().then(
    (user) => {
      if (meRequest === asked) me = user ?? undefined;
      return user;
    },
    (err: unknown) => {
      if (meRequest === asked) meRequest = undefined;
      throw err;
    },
  );
  meRequest = asked;
  return asked;
}

/** GET /api/cloud/me once and keep it; undefined without a session. */
export const loadCloudUser = (): Promise<CloudUser | undefined> =>
  request().then(
    (user) => user ?? undefined,
    () => undefined,
  );

/** Asks for the user before the screen that needs it is there: the next freshCloudUser takes this answer. */
export function askUserAhead(): void {
  forgetCloudUser();
  ahead = true;
  void loadCloudUser();
}

/** Asks who the user is now (null: no session), and keeps the answer for loadCloudUser. */
export function freshCloudUser(): Promise<CloudUser | null> {
  if (!ahead) forgetCloudUser();
  ahead = false;
  return request();
}

/** Drops the cached user (after a login or a logout). */
export function forgetCloudUser(): void {
  me = undefined;
  meRequest = undefined;
  ahead = false;
}
