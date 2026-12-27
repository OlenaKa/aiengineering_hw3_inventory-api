export interface Config {
  port: number;
  databasePath: string;
  /** Whether the session cookie gets `Secure`. Only `COOKIE_SECURE=false` turns it off. */
  cookieSecure: boolean;
}

export function loadConfig(): Config {
  return {
    port: Number(process.env.PORT ?? 3000),
    databasePath: process.env.DATABASE_PATH ?? "./data/inventory.db",
    cookieSecure: process.env.COOKIE_SECURE !== "false",
  };
}
